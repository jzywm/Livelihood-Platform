/**
 * P-11 秒杀会场状态机(任务 3.1;R8:逻辑在本文件,`.vue` 只装配)。
 *
 * 页面职责(按 spec「Requirement: 秒杀会场」):
 * 1. **活动列表与详情用真接口**:`data.ts` 的四个契约 operation,列表失败不拖累详情、详情失败可单独重试;
 * 2. **倒计时以服务端时间基准**:时钟见 `countdown.ts`(服务端 `serverTime` 锚点 + 本地单调经过时间),
 *    设备墙上时钟调快 / 回调都不影响剩余时间;
 * 3. **抢购两步**:第一步扣活动库存并取得一次性 `seckillVoucher`,第二步带该凭证建单;
 * 4. **任一步失败不重复扣减**:第一步成功后凭证与幂等键被记住,重试**只重试第二步**;
 *    第一步失败(含 3007 售罄 / 超限购)直接落「不可再抢」,不再发扣减请求;
 * 5. **售罄即时置灰 + 停止轮询**:余量为 0 / 活动 ENDED / 扣减返回 3007,立即清掉轮询定时器;
 * 6. **幂等键复用**(R14):第二步的键由 `newIdempotencyKey('trade.order')` 生成一次并随重试复用,
 *    按钮在第一步发出前置灰(`purchasing`),重复点击不会再发第二个请求。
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

/** 本页对应的演示数据块(tasks.md 3.1 = P-11 抢购两步) */
export const SECKILL_DEMO_BLOCK: DemoBlockId = 'P-11'

/** 单次抢购件数:契约 `SeckillOrderRequest.quantity ≥ 1`,本页按 1 件下单 */
export const SECKILL_ORDER_QUANTITY = 1

/** 数据通道快照:演示模式与「未联调」标记(R13;不得计入联调通过) */
export interface SeckillChannelState {
  readonly isDemo: boolean
  readonly integration: 'NOT_INTEGRATED'
}

/**
 * 读本页的数据通道状态。
 *
 * 演示通道只覆盖抢购第一步(`src/demo/routes.ts:198-206`),活动列表与详情始终走真接口;
 * 无论哪条通道,本页都属于「未联调」的演示数据块,`integration` 固定 `NOT_INTEGRATED`。
 */
export const readSeckillChannel = (): SeckillChannelState => {
  const status = readDataChannelStatus()
  const block = status.pendingBlocks.find((entry) => entry.id === SECKILL_DEMO_BLOCK)
  return { isDemo: status.isDemo, integration: block?.integration ?? 'NOT_INTEGRATED' }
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

/** 页面模型(模板只读这一份形状) */
export interface SeckillModel {
  readonly actId: string | null
  /** 演示通道是否开启(R13:导出 / 埋点据此标「未联调」) */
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
  /** 单调时钟源(单测注入;生产 = `performance.now()`) */
  readonly monotonic?: () => number
  readonly pollIntervalMs?: number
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
  const pollIntervalMs = deps.pollIntervalMs ?? SECKILL_POLL_INTERVAL_MS
  const channel = readSeckillChannel()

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
   * 抢购:先扣库存取得凭证,再建单。
   *
   * 失败重试口径:第一步成功后 `pendingIntents` 里保存「凭证 + 幂等键」,
   * 后续点击只走到建单这一步,扣减接口不会再被调用(单测断言扣减次数 = 1)。
   */
  const purchase = async (): Promise<void> => {
    const id = actId.value
    const detail = detailData.value
    if (destroyed || id === null || detail === null) return
    if (purchasing.value || purchaseOrderId.value !== null) return
    if (isClosedNow()) return
    if (detail.activity.status !== 'ONGOING') return
    if (remainingQuota(detail.activity.purchaseLimit, myPurchased.value) <= 0) return

    // 按钮即时置灰:先改状态再发请求(R14)
    purchasing.value = true
    purchaseError.value = ''
    purchaseStep.value = 'idle'

    try {
      const existing = pendingIntents.get(id)
      let intent = existing ?? null

      if (intent === null) {
        purchaseStep.value = 'deducting'
        const deducted = await deduct(id, SECKILL_ORDER_QUANTITY)
        if (destroyed) return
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
      }

      purchaseStep.value = 'creating'
      const body: OrderCreateBody = {
        itemId: detail.activity.item.itemId,
        qty: SECKILL_ORDER_QUANTITY,
        seckillVoucher: intent.voucher,
      }
      // 重试复用同一把键:同一个 intent 的 idempotencyKey 不重新生成
      const created: OrderSubmitResult = await createOrder(body, intent.idempotencyKey)
      if (destroyed) return
      purchaseOrderId.value = created.orderId
      purchaseStep.value = 'succeeded'
      pendingIntents.delete(id)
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
    const detail = detailData.value
    if (detail === null) return blockedReason.value
    if (isActivitySoldOut(detail.activity)) return SECKILL_SOLD_OUT_TEXT
    if (detail.activity.status === 'ENDED') return SECKILL_ENDED_TEXT
    return blockedReason.value
  })

  const canBuy = computed<boolean>(() => {
    const detail = detailData.value
    if (detail === null || purchasing.value || purchaseOrderId.value !== null) return false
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
    onShow,
    onHide,
    onUnload,
  }
}
