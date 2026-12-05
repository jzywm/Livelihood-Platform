/**
 * P-11 秒杀会场状态机(任务 3.1;R8:逻辑在本文件,`.vue` 只装配)。
 *
 * 页面职责(按 spec「Requirement: 秒杀会场」):
 * 1. **活动列表与详情用真接口**:`data.ts` 的四个契约 operation,列表失败不拖累详情、详情失败可单独重试;
 * 2. **倒计时以服务端时间基准**:时钟见 `countdown.ts`(服务端 `serverTime` 锚点 + 本地单调经过时间),
 *    设备墙上时钟调快 / 回调都不影响剩余时间;
 * 3. **抢购两步**:第一步扣活动库存并取得一次性 `seckillVoucher`,第二步带该凭证建单;
 * 4. **任一步失败不重复扣减**:第一步成功后凭证与幂等键被记住,重试**只重试第二步**;
 *    第一步被服务端明确拒绝(3007 售罄 / 超限购 / 未开始)直接落「不可再抢」,不再发扣减请求;
 * 5. **售罄即时置灰 + 停止轮询**:余量为 0 / 活动 ENDED / 扣减返回 3007,立即清掉轮询定时器;
 * 6. **幂等键复用**(R14 + spec「扣减超时按同一幂等键重放」):第一步先取一把键再扣减,
 *    **超时(结果未知)时以同一把键重放一次**,绝不生成新键(新键 = 新请求身份 = 可能二次扣减);
 *    重放仍失败才落「不可再抢」。第二步的键由 `newIdempotencyKey('trade.order')` 生成一次并随重试复用,
 *    按钮在第一步发出前置灰(`purchasing`),重复点击不会再发第二个请求;
 * 7. **建单前补收货信息**(任务 5.8 / spec「秒杀建单补收货信息」):录入 / 校验 / 本地留存复用
 *    P-12 的 `../order/receiver`(`useReceiverForm`)与 `../order/ReceiverForm.vue`,本页不再另写一套。
 *    校验位置在**扣减之后、建单之前**:若三次必填缺失,停在「待补录」态并保留已到手的凭证,
 *    补录后**只重建单**(扣减调用次数仍为 1),既不空值建单,也不重复扣减。
 *
 * 库存口径(P-30 / P-33):本页**不做任何回补**,扣减后余量只按服务端回传值刷新,
 * 取消 / 超时关单的回补是服务端机制(登记在 docs/联调口径/pending.md 的 P-30),页面不臆造。
 */

import { computed, ref } from 'vue'
import type { ComputedRef } from 'vue'
import { ApiError, newIdempotencyKey } from '@minsheng/api-client'
import { describeRequestError } from '../../request'
import { readDataChannelStatus } from '../../demo'
import type { DemoBlockId } from '../../demo'
import { DEFAULT_PAGE_SIZE, FIRST_PAGE } from '../../router'
import type { RawQuery } from '../../router'
import {
  createSeckillOrder,
  deductSeckillStock,
  getSeckillActivity,
  listSeckillActivities,
} from './data'
import type {
  OrderCreateBody,
  OrderSubmitResult,
  SeckillActivity,
  SeckillActivityDetailResult,
  SeckillActivityPage,
  SeckillDeductFn,
  SeckillDetailFetcher,
  SeckillListFetcher,
  SeckillOrderFn,
  SeckillOrderResult,
} from './data'
import { UNKNOWN_COUNTDOWN, createServerClock } from './countdown'
import type { SeckillCountdown, ServerClock } from './countdown'
import { parseSeckillQuery } from './params'
import { useReceiverForm } from '../order/receiver'
import type { ReceiverFieldKey, ReceiverFormView, ReceiverStorage } from '../order/receiver'
import {
  SECKILL_ENDED_TEXT,
  SECKILL_SOLD_OUT_TEXT,
  isActivityClosed,
  isActivitySoldOut,
  remainingQuota,
  toSeckillCardView,
  toSeckillDetailView,
} from './view'
import type { SeckillCardView, SeckillDetailView } from './view'

/** 四态容器的状态名(与 `DataState.vue` 的 `DataStateName` 同值) */
export type SeckillDataState = 'loading' | 'ready' | 'empty' | 'error' | 'forbidden'

/** 错误态只区分「网络」与「服务」两类文案(与 `DataState` 的 `errorKind` 同值) */
export type SeckillErrorKind = 'network' | 'service'

/** 抢购两步的阶段(模板据此显示「正在锁定库存 / 正在创建订单」) */
export type SeckillPurchaseStep = 'idle' | 'deducting' | 'creating' | 'succeeded'

/** 详情 / 列表轮询间隔:契约未给数值,取会场页可接受的 5s(记入交付 NEEDS 待统一) */
export const SECKILL_POLL_INTERVAL_MS = 5_000

/** 抢购第二步的幂等场景 slug(与 `packages/api-client/src/idempotency.ts` 的 `trade.order` 一致) */
export const SECKILL_ORDER_INTENT = 'trade.order'

/**
 * 抢购第一步(秒杀扣减)的幂等场景 slug。
 *
 * 契约 `POST /prod/seckill/activities/{actId}/order` 已声明可选 `Idempotency-Key`(任务 1.5 / P-44),
 * 键作用域 `actId + accountId`:同键重放返回同一凭证,缺键时服务端按一人一单天然幂等。
 */
export const SECKILL_DEDUCT_INTENT = 'prod.seckill'

/**
 * 扣减超时且同键重放仍失败时的落态文案。
 *
 * 两次尝试都拿不到确定结果 → 库存是否已扣未知,页面 MUST NOT 再自动发第三次,
 * 立即置灰(落「不可再抢」)并要求刷新活动余量后人工确认。
 */
export const SECKILL_DEDUCT_UNKNOWN_TEXT = '扣减结果未确认，已不可再抢；请刷新活动余量后再试'

/**
 * 库存已扣到手、但收货信息三项缺失时的「待补录」提示。
 *
 * 此时凭证与第二步幂等键已保存在 `pendingIntents` 里,补录后只重建单(MUST NOT 再扣减);
 * 文案显式说明「不会重复扣减」,避免用户以为又抢了一次。
 */
export const SECKILL_RECEIVER_REQUIRED_TEXT =
  '收货信息未填写：活动库存已锁定，补全后只提交订单，不会重复扣减库存'

/** 本页对应的演示数据块(tasks.md 3.1 = P-11 抢购两步) */
export const SECKILL_DEMO_BLOCK: DemoBlockId = 'P-11'

/** 单次抢购件数:契约 `SeckillOrderRequest.quantity ≥ 1`,本页按 1 件下单 */
export const SECKILL_ORDER_QUANTITY = 1

/** 数据通道快照:演示标记与「未联调」标记(R13;不得计入联调通过) */
export interface SeckillChannelState {
  /** 本页是否有 operation 仍走演示通道(P-11 演示路由已移除 → 恒 false) */
  readonly isDemo: boolean
  readonly integration: 'NOT_INTEGRATED'
}

/**
 * 读本页的数据通道状态。
 *
 * 演示通道只覆盖**后端尚未落地**的 operation(design D2 / spec「仅覆盖后端缺口」);
 * P-11 的四个 operation(列表 / 详情 / 扣减 / 建单)后端均已就绪、演示路由已整组移除,
 * 因此本页的 `isDemo` **恒为 false**:即使整端开关打开也不渲染「演示数据」标注
 * (标注只在「本页确有走演示通道的 operation」时才出现,避免「标了演示、喝的却是真数据」)。
 */
export const readSeckillChannel = (): SeckillChannelState => {
  const status = readDataChannelStatus()
  const block = status.pendingBlocks.find((entry) => entry.id === SECKILL_DEMO_BLOCK)
  const coveredByDemo = status.routes.some((route) => route.block === SECKILL_DEMO_BLOCK)
  return {
    isDemo: status.isDemo && coveredByDemo,
    integration: block?.integration ?? 'NOT_INTEGRATED',
  }
}

/** 一次失败落到页面上的三件事(文案一律来自 `describeRequestError`) */
export interface SeckillFailureView {
  readonly state: 'error' | 'forbidden'
  readonly errorKind: SeckillErrorKind
  readonly message: string
}

/** 异常 → 失败视图;403 走无权限态,其余按网络 / 服务两档落错误态 */
export const toSeckillFailure = (error: unknown): SeckillFailureView => {
  const copy = describeRequestError(error)
  if (copy.kind === 'forbidden') {
    return { state: 'forbidden', errorKind: 'service', message: copy.message }
  }
  const errorKind: SeckillErrorKind =
    copy.kind === 'network' || copy.kind === 'timeout' ? 'network' : 'service'
  return { state: 'error', errorKind, message: copy.message }
}

/** 3007 状态不允许该操作:售罄 / 未开始 / 已结束 / 超限购 / 凭证失效都落在这一码(契约既有码) */
const isStateNotAllowed = (error: unknown): boolean =>
  error instanceof ApiError && error.code === 3007

/**
 * 超时 = 扣减「结果未知」:只有这一档才允许拿同一把键重放一次。
 *
 * 明确失败(3007 / 限购 / 参数错)不重放——重放只会得到同一个拒绝,还多一次扣减风险。
 */
const isTimeoutError = (error: unknown): boolean =>
  error instanceof ApiError && error.kind === 'timeout'

/** 页面模型(模板只读这一份形状) */
export interface SeckillModel {
  readonly actId: string | null
  /** 本页是否有 operation 走演示通道(false → 不渲染「演示数据」标注) */
  readonly isDemo: boolean
  readonly integration: 'NOT_INTEGRATED'
  readonly listState: SeckillDataState
  readonly listErrorKind: SeckillErrorKind
  readonly listErrorMessage: string
  readonly cards: readonly SeckillCardView[]
  readonly detailState: SeckillDataState
  readonly detailErrorKind: SeckillErrorKind
  readonly detailErrorMessage: string
  readonly detail: SeckillDetailView | null
  readonly countdown: SeckillCountdown
  /** 售罄 / 已结束 / 已被服务端拒绝:按钮必须立即置灰 */
  readonly closed: boolean
  readonly closedReason: string
  readonly canBuy: boolean
  readonly purchasing: boolean
  readonly purchaseStep: SeckillPurchaseStep
  readonly purchaseStepText: string
  /** 收货信息表单(值 + 逐项错误):录入组件 `ReceiverForm.vue` 的唯一数据源 */
  readonly receiver: ReceiverFormView
  /** 库存已锁定、只差收货信息:true 时页面提示补录(补录后再点只重建单) */
  readonly receiverRequired: boolean
  readonly receiverPrompt: string
  readonly purchaseError: string
  readonly purchaseOrderId: string | null
  readonly purchaseButtonText: string
}

/** 页面装配依赖(单测注入替身;生产走契约端点) */
export interface SeckillControllerDeps {
  readonly fetchActivities?: SeckillListFetcher
  readonly fetchActivity?: SeckillDetailFetcher
  readonly deduct?: SeckillDeductFn
  readonly createOrder?: SeckillOrderFn
  /** 幂等键生成器(生产 = `newIdempotencyKey('trade.order')`) */
  readonly issueKey?: () => string
  /**
   * 第一步(秒杀扣减)的幂等键生成器(生产 = `newIdempotencyKey('prod.seckill')`)。
   *
   * 每次**新的**抢购意图只取一把;超时重放必须复用同一把(单测断言生成器只调一次)。
   */
  readonly issueDeductKey?: () => string
  /** 单调时钟源(单测注入;生产 = `performance.now()`) */
  readonly monotonic?: () => number
  readonly pollIntervalMs?: number
  /**
   * 收货信息本地留存的存储实现(单测注入内存实现,避免读到设备上的真实留存)。
   * 缺省 = `useReceiverForm()` 自带的 `uni` 存储适配(非小程序环境退化为不落盘)。
   */
  readonly receiverStorage?: ReceiverStorage
}

/** 一步抢购留下的待重试状态:凭证 + 幂等键必须与首次一致(R14) */
interface PendingIntent {
  readonly voucher: string
  readonly idempotencyKey: string
}

/** 页面控制器 */
export interface SeckillController {
  readonly model: ComputedRef<SeckillModel>
  readonly load: (rawQuery?: RawQuery) => Promise<void>
  readonly selectActivity: (actId: string) => Promise<void>
  readonly retryList: () => Promise<void>
  readonly retryDetail: () => Promise<void>
  readonly purchase: () => Promise<void>
  /** 收货信息单项录入(转给 `useReceiverForm`,顺带回写本地留存) */
  readonly setReceiver: (field: ReceiverFieldKey, value: string) => void
  readonly onShow: () => void
  readonly onHide: () => void
  readonly onUnload: () => void
}

/**
 * 建一个秒杀会场控制器。
 *
 * 定时器口径:轮询用 `setTimeout` 逐次排期(同一时刻至多一个),倒计时用 `setInterval(1s)`
 * 只负责触发重算;两者在 `onHide` / `onUnload` / 进入不可抢状态时立即清掉。
 */
export const createSeckillController = (
  deps: SeckillControllerDeps = {},
): SeckillController => {
  const fetchActivities = deps.fetchActivities ?? listSeckillActivities
  const fetchActivity = deps.fetchActivity ?? getSeckillActivity
  const deduct = deps.deduct ?? deductSeckillStock
  const createOrder = deps.createOrder ?? createSeckillOrder
  const issueKey = deps.issueKey ?? ((): string => newIdempotencyKey(SECKILL_ORDER_INTENT))
  const issueDeductKey =
    deps.issueDeductKey ?? ((): string => newIdempotencyKey(SECKILL_DEDUCT_INTENT))
  const pollIntervalMs = deps.pollIntervalMs ?? SECKILL_POLL_INTERVAL_MS
  const channel = readSeckillChannel()
  /** 收货信息录入 / 校验 / 留存:与 P-12 共用同一模块,本页不另写一套口径 */
  const receiver = useReceiverForm(deps.receiverStorage)

  const actId = ref<string | null>(null)
  const listState = ref<SeckillDataState>('loading')
  const listError = ref<unknown>(null)
  const activities = ref<readonly SeckillActivity[]>([])

  const detailState = ref<SeckillDataState>('loading')
  const detailError = ref<unknown>(null)
  const detailData = ref<SeckillActivityDetailResult | null>(null)

  const myPurchased = ref(0)
  const purchasing = ref(false)
  const purchaseStep = ref<SeckillPurchaseStep>('idle')
  const purchaseError = ref('')
  const purchaseOrderId = ref<string | null>(null)
  /** 服务端已经明确拒绝再抢(3007):立即置灰,不再轮询 */
  const blockedReason = ref('')
  /** 倒计时重算触发器:时钟本身不可响应,由 1s 定时器推进 */
  const tick = ref(0)

  /** 每个活动各自的待重试意图:切换活动不会丢掉已经扣到手的凭证 */
  const pendingIntents = new Map<string, PendingIntent>()
  /** `pendingIntents` 是普通 Map(非响应式):增删时推进版本号,让按钮 / 提示跟着重算 */
  const pendingVersion = ref(0)

  let clock: ServerClock | null = null
  let pollTimer: ReturnType<typeof setTimeout> | null = null
  let tickerTimer: ReturnType<typeof setInterval> | null = null
  let listSeq = 0
  let detailSeq = 0
  let hidden = false
  let destroyed = false

  const clearPoll = (): void => {
    if (pollTimer !== null) {
      clearTimeout(pollTimer)
      pollTimer = null
    }
  }

  const clearTicker = (): void => {
    if (tickerTimer !== null) {
      clearInterval(tickerTimer)
      tickerTimer = null
    }
  }

  /** 当前详情是否已进入不可抢状态(售罄 / 结束 / 被拒) */
  const isClosedNow = (): boolean => {
    if (blockedReason.value !== '') return true
    const detail = detailData.value
    return detail === null ? false : isActivityClosed(detail.activity)
  }

  /** 当前活动是否已有「已扣到手、只待建单」的凭证(有则 MUST NOT 再发扣减) */
  const pendingIntent = computed<PendingIntent | null>(() => {
    void pendingVersion.value
    const id = actId.value
    return id === null ? null : pendingIntents.get(id) ?? null
  })

  /** 待补录态:凭证已锁定,但收货信息三项还没填全 */
  const receiverRequired = computed<boolean>(
    () => pendingIntent.value !== null && !receiver.validation.value.valid,
  )

  /** 还该不该轮询:有详情、未不可抢、页面可见、未卸载 */
  const shouldPoll = (): boolean =>
    !destroyed && !hidden && actId.value !== null && detailData.value !== null && !isClosedNow()

  const schedulePoll = (): void => {
    clearPoll()
    if (!shouldPoll()) return
    pollTimer = setTimeout(() => {
      pollTimer = null
      void pollDetail()
    }, pollIntervalMs)
  }

  const startTicker = (): void => {
    clearTicker()
    if (destroyed || hidden) return
    tickerTimer = setInterval(() => {
      tick.value += 1
    }, 1_000)
  }

  /** 详情落库:重建服务端时钟锚点,并刷新本账号已抢件数 */
  const applyDetail = (result: SeckillActivityDetailResult): void => {
    detailData.value = result
    myPurchased.value = result.myPurchasedQuantity ?? 0
    const nextClock = createServerClock(result.serverTime, { monotonic: deps.monotonic })
    if (nextClock !== null) clock = nextClock
    detailState.value = 'ready'
    if (result.activity !== undefined && isActivityClosed(result.activity)) {
      clearPoll()
    }
  }

  /** 轮询详情:失败保留上一次详情(不闪错误态),下个周期再试 */
  const pollDetail = async (): Promise<void> => {
    const id = actId.value
    if (id === null || destroyed || !shouldPoll()) return
    const seq = ++detailSeq
    try {
      const result = await fetchActivity(id)
      if (destroyed || seq !== detailSeq || id !== actId.value) return
      applyDetail(result)
    } catch {
      // 轮询失败不改写页面状态:上一次详情仍在,进度条不会跳成错误态
    }
    schedulePoll()
  }

  /** 列表独立装载:失败只改列表区,不影响详情 */
  const loadList = async (): Promise<void> => {
    const seq = ++listSeq
    listState.value = 'loading'
    listError.value = null
    try {
      const page: SeckillActivityPage = await fetchActivities({
        page: FIRST_PAGE,
        pageSize: DEFAULT_PAGE_SIZE,
      })
      if (destroyed || seq !== listSeq) return
      const list = page.list ?? []
      activities.value = list
      listState.value = list.length === 0 ? 'empty' : 'ready'
    } catch (error) {
      if (destroyed || seq !== listSeq) return
      activities.value = []
      listError.value = error
      listState.value = toSeckillFailure(error).state
    }
  }

  /** 详情独立装载:失败只改详情区,列表仍在 */
  const loadDetail = async (id: string): Promise<void> => {
    const seq = ++detailSeq
    detailState.value = 'loading'
    detailError.value = null
    try {
      const result = await fetchActivity(id)
      if (destroyed || seq !== detailSeq || id !== actId.value) return
      applyDetail(result)
    } catch (error) {
      if (destroyed || seq !== detailSeq || id !== actId.value) return
      detailData.value = null
      detailError.value = error
      detailState.value = toSeckillFailure(error).state
    }
  }

  /** 一次解析 query:先取列表,再取选中(或第一场)活动的详情并开始轮询 */
  const load = async (rawQuery: RawQuery = {}): Promise<void> => {
    const parsed = parseSeckillQuery(rawQuery)
    actId.value = parsed.actId
    blockedReason.value = ''
    purchaseError.value = ''
    purchaseOrderId.value = null
    // 进入页只装载一次本地留存的收货信息(无留存 → 空表单,不预填任何默认值)
    receiver.reload()
    startTicker()

    await loadList()

    const target =
      parsed.actId ?? activities.value[0]?.actId ?? null
    if (target === null) {
      detailData.value = null
      detailState.value = listState.value === 'error' ? 'error' : 'empty'
      detailError.value = listError.value
      return
    }

    actId.value = target
    await loadDetail(target)
    schedulePoll()
  }

  /** 切换活动:停掉旧轮询、清掉旧活动自己的购买提示(凭证按活动各自保留) */
  const selectActivity = async (nextActId: string): Promise<void> => {
    if (destroyed || nextActId === actId.value) return
    clearPoll()
    actId.value = nextActId
    detailData.value = null
    detailError.value = null
    detailState.value = 'loading'
    blockedReason.value = ''
    purchaseError.value = ''
    purchaseOrderId.value = null
    await loadDetail(nextActId)
    schedulePoll()
  }

  const retryList = async (): Promise<void> => {
    if (destroyed) return
    await loadList()
    if (actId.value === null && activities.value.length > 0) {
      await selectActivity(activities.value[0].actId)
    }
  }

  const retryDetail = async (): Promise<void> => {
    const id = actId.value
    if (destroyed || id === null) return
    await loadDetail(id)
    schedulePoll()
  }

  /** 第一步成功后刷新服务端回传的活动余量(售罄则立即置灰并停止轮询) */
  const applyDeducted = (result: SeckillOrderResult): void => {
    const detail = detailData.value
    if (detail !== null && typeof result.remainingStock === 'number') {
      detailData.value = {
        ...detail,
        activity: { ...detail.activity, remainingStock: result.remainingStock },
      }
      if (isActivitySoldOut(detailData.value.activity)) clearPoll()
    }
  }

  /**
   * 扣活动库存(带同键重放):超时「结果未知」时以**同一把键**再发一次,最多一次。
   *
   * - 不重放非超时失败(3007 / 限购 / 参数错):重放只会得到同一个拒绝;
   * - 两次都没拿到确定结果 → `ok=false` + `replayed=true`,调用方据此落「不可再抢」,
   *   MUST NOT 再自动发第三次(spec「扣减超时按同一幂等键重放」)。
   */
  const deductWithReplay = async (
    id: string,
    idempotencyKey: string,
  ): Promise<
    | { readonly ok: true; readonly result: SeckillOrderResult }
    | { readonly ok: false; readonly error: unknown; readonly replayed: boolean }
  > => {
    try {
      return { ok: true, result: await deduct(id, SECKILL_ORDER_QUANTITY, idempotencyKey) }
    } catch (error) {
      if (!isTimeoutError(error)) return { ok: false, error, replayed: false }
      try {
        return { ok: true, result: await deduct(id, SECKILL_ORDER_QUANTITY, idempotencyKey) }
      } catch (replayError) {
        return { ok: false, error: replayError, replayed: true }
      }
    }
  }

  /**
   * 抢购:先扣库存取得凭证,再建单。
   *
   * 失败重试口径:第一步成功后 `pendingIntents` 里保存「凭证 + 幂等键」,
   * 后续点击只走到建单这一步,扣减接口不会再被调用(单测断言扣减次数 = 1)。
   * 第一步超时则同键重放一次(见 `deductWithReplay`);重放仍失败落「不可再抢」。
   *
   * 收货信息的校验位点(任务 5.8):在**扣减之后、建单之前**。缺项时逐项提示并停在「待补录」,
   * 凭证留在 `pendingIntents`;补录后再次点击只重建单,MUST NOT 重新扣减。
   * 校验 MUST NOT 提前到扣减之前:那会改变「这单扣没扣」的语义,与 spec「缺收货信息不建单」的
   * 场景(扣减已成功、仅建单被拦下)不一致,也让库存与意向脱节。
   */
  const purchase = async (): Promise<void> => {
    const id = actId.value
    const detail = detailData.value
    if (destroyed || id === null || detail === null) return
    if (purchasing.value || purchaseOrderId.value !== null) return

    // 凭证已扣到手时只剩建单:即使活动此刻售罄 / 结束 / 达限购也要允许提交,
    // 否则用户已经扣掉的库存会卡在「不可抢」上(白扣一次)。
    if (pendingIntent.value === null) {
      if (isClosedNow()) return
      if (detail.activity.status !== 'ONGOING') return
      if (remainingQuota(detail.activity.purchaseLimit, myPurchased.value) <= 0) return
    }

    // 按钮即时置灰:先改状态再发请求(R14)
    purchasing.value = true
    purchaseError.value = ''
    purchaseStep.value = 'idle'

    try {
      let intent = pendingIntent.value

      if (intent === null) {
        purchaseStep.value = 'deducting'
        // 键只在此处取一次:超时重放复用同一把,绝不生成新请求身份
        const deductKey = issueDeductKey()
        const attempt = await deductWithReplay(id, deductKey)
        if (destroyed) return

        if (!attempt.ok) {
          purchaseError.value = describeRequestError(attempt.error).message
          if (attempt.replayed) {
            // 超时 + 同键重放仍失败:结果仍未确认 → 落「不可再抢」,不再自动发第三次
            blockedReason.value = isTimeoutError(attempt.error)
              ? SECKILL_DEDUCT_UNKNOWN_TEXT
              : purchaseError.value
            clearPoll()
          } else if (isStateNotAllowed(attempt.error)) {
            // 扣库存就被明确拒绝(售罄 / 未开始 / 已结束 / 超限购):立即置灰并停止轮询
            blockedReason.value = purchaseError.value
            clearPoll()
          }
          return
        }

        const deducted = attempt.result
        applyDeducted(deducted)

        // 契约允许服务端同步代建单(orderId 非 null):此时无需第二步
        if (typeof deducted.orderId === 'string' && deducted.orderId !== '') {
          purchaseOrderId.value = deducted.orderId
          purchaseStep.value = 'succeeded'
          clearPoll()
          return
        }

        intent = {
          voucher: deducted.seckillVoucher,
          idempotencyKey: issueKey(),
        }
        pendingIntents.set(id, intent)
        pendingVersion.value += 1
      }

      // 建单前收货信息必填(P-12 共用模块):校验不过就地逐项提示并停在「待补录」。
      // 凭证已保存在 pendingIntents,补录后只重建单:MUST NOT 空值建单、MUST NOT 重复扣减。
      receiver.showErrors()
      const receiverValue = receiver.validation.value
      if (!receiverValue.valid) return

      purchaseStep.value = 'creating'
      const body: OrderCreateBody = {
        itemId: detail.activity.item.itemId,
        qty: SECKILL_ORDER_QUANTITY,
        receiverName: receiverValue.value.receiverName,
        receiverPhone: receiverValue.value.receiverPhone,
        receiverAddress: receiverValue.value.receiverAddress,
        seckillVoucher: intent.voucher,
      }
      // 重试复用同一把键:同一个 intent 的 idempotencyKey 不重新生成
      const created: OrderSubmitResult = await createOrder(body, intent.idempotencyKey)
      if (destroyed) return
      purchaseOrderId.value = created.orderId
      purchaseStep.value = 'succeeded'
      pendingIntents.delete(id)
      pendingVersion.value += 1
      clearPoll()
    } catch (error) {
      if (destroyed) return
      purchaseError.value = describeRequestError(error).message
      if (purchaseStep.value === 'deducting') {
        // 扣库存就被拒(售罄 / 未开始 / 已结束 / 超限购):立即置灰并停止轮询
        if (isStateNotAllowed(error)) {
          blockedReason.value = purchaseError.value
          clearPoll()
        }
      } else if (isStateNotAllowed(error)) {
        // 凭证一次性失效 / 已使用:丢弃该意图,下次点击是新的抢购意图(不自动再扣)
        pendingIntents.delete(id)
        pendingVersion.value += 1
      }
    } finally {
      purchasing.value = false
      if (purchaseStep.value === 'deducting' || purchaseStep.value === 'creating') {
        purchaseStep.value = 'idle'
      }
    }
  }

  const onShow = (): void => {
    if (destroyed) return
    hidden = false
    startTicker()
    schedulePoll()
  }

  const onHide = (): void => {
    hidden = true
    clearPoll()
    clearTicker()
  }

  const onUnload = (): void => {
    destroyed = true
    clearPoll()
    clearTicker()
  }

  const countdown = computed<SeckillCountdown>(() => {
    // 依赖 tick:每秒推进,剩余时间只按服务端锚点 + 单调经过时间重算
    void tick.value
    const detail = detailData.value
    if (detail === null || clock === null) return UNKNOWN_COUNTDOWN
    return clock.countdown(detail.activity.startAt, detail.activity.endAt)
  })

  const closed = computed<boolean>(() => {
    const detail = detailData.value
    if (detail === null) return blockedReason.value !== ''
    return isActivityClosed(detail.activity) || blockedReason.value !== ''
  })

  const closedReason = computed<string>(() => {
    // 凭证已扣到手:库存是这单的,不再把活动侧的售罄 / 结束当成「不可抢」理由
    if (pendingIntent.value !== null) return ''
    const detail = detailData.value
    if (detail === null) return blockedReason.value
    if (isActivitySoldOut(detail.activity)) return SECKILL_SOLD_OUT_TEXT
    if (detail.activity.status === 'ENDED') return SECKILL_ENDED_TEXT
    return blockedReason.value
  })

  const canBuy = computed<boolean>(() => {
    const detail = detailData.value
    if (detail === null || purchasing.value || purchaseOrderId.value !== null) return false
    // 库存已锁定:只剩建单(可能是补收货信息后再提交),不受活动侧售罄 / 结束 / 限购影响
    if (pendingIntent.value !== null) return true
    if (closed.value) return false
    if (detail.activity.status !== 'ONGOING') return false
    return remainingQuota(detail.activity.purchaseLimit, myPurchased.value) > 0
  })

  const purchaseStepText = computed<string>(() => {
    if (purchaseStep.value === 'deducting') return '正在锁定活动库存…'
    if (purchaseStep.value === 'creating') return '正在创建订单…'
    if (purchaseStep.value === 'succeeded') return '抢购成功'
    return ''
  })

  const purchaseButtonText = computed<string>(() => {
    if (purchaseStep.value === 'deducting') return '正在锁定库存…'
    if (purchaseStep.value === 'creating') return '正在创建订单…'
    if (purchaseOrderId.value !== null) return '已抢到'
    // 待补录:按钮仍可点(点一次只重建单);补录齐全后回到「提交订单」
    if (receiverRequired.value) return '补全收货信息后提交'
    if (pendingIntent.value !== null) return '提交订单'
    if (closed.value) return '不可抢购'
    if (purchasing.value) return '抢购中…'
    return '立即抢购'
  })

  const model = computed<SeckillModel>(() => {
    const detail = detailData.value
    const detailView =
      detail === null ? null : toSeckillDetailView(detail.activity, myPurchased.value)
    const listFailure = listError.value === null ? null : toSeckillFailure(listError.value)
    const detailFailure = detailError.value === null ? null : toSeckillFailure(detailError.value)

    return {
      actId: actId.value,
      isDemo: channel.isDemo,
      integration: channel.integration,
      listState: listState.value,
      listErrorKind: listFailure?.errorKind ?? 'service',
      listErrorMessage: listFailure?.message ?? '',
      cards: activities.value.map(toSeckillCardView),
      detailState: detailState.value,
      detailErrorKind: detailFailure?.errorKind ?? 'service',
      detailErrorMessage: detailFailure?.message ?? '',
      detail: detailView,
      countdown: countdown.value,
      closed: closed.value,
      closedReason: closedReason.value,
      canBuy: canBuy.value,
      purchasing: purchasing.value,
      purchaseStep: purchaseStep.value,
      purchaseStepText: purchaseStepText.value,
      receiver: receiver.model.value,
      receiverRequired: receiverRequired.value,
      receiverPrompt: receiverRequired.value ? SECKILL_RECEIVER_REQUIRED_TEXT : '',
      purchaseError: purchaseError.value,
      purchaseOrderId: purchaseOrderId.value,
      purchaseButtonText: purchaseButtonText.value,
    }
  })

  return {
    model,
    load,
    selectActivity,
    retryList,
    retryDetail,
    purchase,
    setReceiver: receiver.setReceiver,
    onShow,
    onHide,
    onUnload,
  }
}
