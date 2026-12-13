/**
 * P-13 我的订单页的状态机(任务 3.3;R8:逻辑在 `.ts`,`list.vue` 只装配)。
 *
 * 职责:
 * 1. 持有筛选 / 分页 / 详情 / 写操作状态,并归一成契约查询参数(`list-data.ts`);
 * 2. 取数只经统一请求层 `../../request`(R8:禁止 `uni.request`),请求实现可注入给单测(R9);
 * 3. 四态(`loading` / `ready` / `empty` / `error` / `forbidden`)交给 `DataState.vue` 渲染,
 *    错误文案只来自 `describeRequestError()`,本文件不拟第二份文案表;
 * 4. 写操作(取消 / 确认收货)按 `OrderStatus` 派生可点性,并在请求在途时置灰防重复;
 *    两条写操作都带 `Idempotency-Key`(契约 `services/trade/docs/openapi.yaml:252`、`:403`
 *    声明该头可选、建议携带;`packages/api-client/src/idempotency.ts` 的 `IDEMPOTENT_WRITES`
 *    已登记 `trade.cancel` / `trade.accept`),键由 `newIdempotencyKey` 生成、
 *    `createIntentKeyState` / `nextKeyState` / `rotate` 管「重试复用同键、成功后才换键」(design D4);
 * 5. 详情区的物流入口(P-09)先按订单号取一次订单详情,拿到只读的 `deliveryOrderId` 才跳转;
 *    缺号或详情请求失败时入口置灰并提示「物流信息暂不可用」,MUST NOT 回退用交易单号。
 *
 * 口径:
 * - 切换状态筛选 → `page` 重置为 1(只发 `status` / `page` / `pageSize` 三个查询参数);
 * - 翻页 → `page` 递增并追加列表,失败保留已加载行、只提示;
 * - 写操作成功后按服务端返回的 `status` 重算该行可点性,不本地猜状态;
 * - `REFUNDING` 是事实终态(口径 P-36):只展示,不提供任何驱动入口。
 */

import {
  createIntentKeyState,
  fingerprint,
  nextKeyState,
  rotate,
} from '@minsheng/api-client'
import type { IntentKeyState, IntentKeyStateOptions } from '@minsheng/api-client'
import { computed, ref } from 'vue'
import { readDataChannelStatus } from '../../demo'
import type { DemoBlockId } from '../../demo'
import { describeRequestError, request } from '../../request'
import type { RequestErrorCopy, RequestOptions } from '../../request'
import { createRequestSeq } from '../../utils/request-seq'
import { FIRST_PAGE, PAGE_PATHS, PAGE_SIZE_MAX, buildPageUrl } from '../../router'
import type { QueryInput, RawQuery } from '../../router'
import {
  ALL_ORDER_STATUS,
  EMPTY_TIMELINE_TEXT,
  LOGISTICS_UNAVAILABLE_TEXT,
  ORDER_STATUS_FILTERS,
  applyDetailStatus,
  applyOrderStatus,
  buildOrderListQuery,
  orderAcceptPath,
  orderCancelPath,
  orderDetailPath,
  orderEventsPath,
  ORDER_LIST_PATH,
  parseOrderListQuery,
  toOrderDetailView,
  toOrderRow,
  toTimelineRows,
} from './list-data'
import type {
  AcceptRequest,
  AcceptResult,
  OrderDetailResult,
  OrderListQuery,
  OrderPage,
  OrderRow,
  OrderStatus,
  OrderStatusFilter,
  OrderView,
  OrderEventsResult,
  TimelineRow,
} from './list-data'

/** `DataState.vue` 认的五个状态名(列表与详情各自一份) */
export type OrderListState = 'loading' | 'ready' | 'empty' | 'error' | 'forbidden'

/** `DataState.vue` 的错误态只分网络与服务两类 */
export type OrderErrorKind = 'network' | 'service'

/** 一次取数失败落到页面上的三件事 */
export interface OrderFailure {
  readonly status: 'error' | 'forbidden'
  readonly errorKind: OrderErrorKind
  readonly message: string
}

/** 在途写操作:同一时刻只允许一个,重复点击直接被拦下(不到请求层) */
export interface PendingOrderAction {
  readonly orderId: string
  readonly kind: 'cancel' | 'accept'
}

/** 统一请求出口的可注入形态(生产即 `../../request` 的 `request`,单测注入替身) */
export type OrderRequest = <T>(path: string, options?: RequestOptions) => Promise<T>

/** 本页用到的五条契约 operation,一个函数一条(取数与单测注入的唯一接缝) */
export interface OrderApi {
  readonly list: (query: OrderListQuery) => Promise<OrderPage>
  readonly detail: (orderId: string) => Promise<OrderDetailResult>
  readonly events: (orderId: string) => Promise<OrderEventsResult>
  /** 取消:幂等键按请求头下发(契约 `Idempotency-Key` 可选、建议携带,D6) */
  readonly cancel: (orderId: string, idempotencyKey: string) => Promise<OrderView>
  readonly accept: (
    orderId: string,
    body: AcceptRequest,
    idempotencyKey: string,
  ) => Promise<AcceptResult>
}

/**
 * 默认实现:一律经统一请求层 `request()`。
 * `cancel` / `accept` 带 `Idempotency-Key`:契约 `services/trade/docs/openapi.yaml:252` 与
 * `:403` 为两条 operation 声明了该头(可选、建议携带),`idempotencyKey` 由 `request.ts`
 * 落成请求头(与 P-12 `/trade/orders` 同一通道),本层不手写表头。
 */
export const createOrderApi = (requestImpl: OrderRequest = request): OrderApi => ({
  list: (query) => requestImpl<OrderPage>(ORDER_LIST_PATH, { method: 'GET', query }),
  detail: (orderId) =>
    requestImpl<OrderDetailResult>(orderDetailPath(orderId), { method: 'GET' }),
  events: (orderId) =>
    requestImpl<OrderEventsResult>(orderEventsPath(orderId), { method: 'GET' }),
  cancel: (orderId, idempotencyKey) =>
    requestImpl<OrderView>(orderCancelPath(orderId), { method: 'POST', idempotencyKey }),
  accept: (orderId, body, idempotencyKey) =>
    requestImpl<AcceptResult>(orderAcceptPath(orderId), { method: 'POST', body, idempotencyKey }),
})

/** 异常 → 数据区状态(文案只来自 `describeRequestError`) */
export const toOrderFailure = (error: unknown): OrderFailure => {
  const copy: RequestErrorCopy = describeRequestError(error)
  if (copy.kind === 'forbidden') {
    return { status: 'forbidden', errorKind: 'service', message: copy.message }
  }
  const errorKind: OrderErrorKind =
    copy.kind === 'network' || copy.kind === 'timeout' ? 'network' : 'service'
  return { status: 'error', errorKind, message: copy.message }
}

export interface OrderListControllerOptions {
  /** `onLoad` 收到的原始 query;缺省为空(全部走默认值) */
  readonly rawQuery?: RawQuery
  /** 取数实现;缺省走统一请求层 */
  readonly api?: OrderApi
  /** 跳转实现;缺省 `uni.navigateTo`(单测注入以断言「不可点时不跳」) */
  readonly navigate?: (url: string) => void
  /** 演示数据标注判据;缺省按「本页是否有 operation 走演示通道」判定(见 `hasDemoOperations`) */
  readonly demo?: boolean
  /** 幂等键生成器;缺省走 api-client 的 `newIdempotencyKey`(单测注入确定性序列) */
  readonly generateKey?: (intent: string) => string
  /** 单测固定页大小 */
  readonly pageSize?: number
}

/**
 * P-13 的演示数据块编号(与 `src/demo/routes.ts` 的 `DemoBlockId` 同值)。
 * 与 P-11 / P-14 同一判据:标注只看「本页确有 operation 走演示通道」,不看整端开关。
 */
export const ORDER_LIST_DEMO_BLOCK: DemoBlockId = 'P-13'

/**
 * 本页是否有 operation 走演示通道。
 * P-13 依赖的 9 条 TRADE operation 已全部就绪、演示路由已整组移除,故**恒为 false**:
 * 即使整端开关打开也不渲染「演示数据」标注,避免「标着演示、吃的却是真数据」
 * (spec「已就绪的服务 MUST NOT 再走演示数据」)。
 */
const hasDemoOperations = (): boolean =>
  readDataChannelStatus().routes.some((route) => route.block === ORDER_LIST_DEMO_BLOCK)

/**
 * 写操作各自的场景 slug。
 * 与 `packages/api-client/src/idempotency.ts` 的 `IDEMPOTENT_WRITES` 表项逐字一致
 * (`trade.cancel` / `trade.accept`),后端按 `orderId + operation` 作键作用域。
 */
export const ORDER_ACTION_SLUGS = {
  cancel: 'trade.cancel',
  accept: 'trade.accept',
} as const

export type OrderActionKeyKind = keyof typeof ORDER_ACTION_SLUGS

/** 默认跳转:小程序页面栈 `uni.navigateTo`(页面不自行拼 URL) */
const defaultNavigate = (url: string): void => {
  uni.navigateTo({ url })
}

/** 建一个「我的订单」页控制器;页面与单测共用同一份实现 */
export const createOrderListController = (options: OrderListControllerOptions = {}) => {
  const api = options.api ?? createOrderApi()
  const navigate = options.navigate ?? defaultNavigate
  const initialRaw = options.rawQuery ?? {}
  const initial = parseOrderListQuery(initialRaw)

  const status = ref<OrderStatusFilter>(initial.status)
  const page = ref(initial.page)
  const pageSize = ref(
    options.pageSize === undefined
      ? initial.pageSize
      : Math.min(PAGE_SIZE_MAX, Math.max(1, options.pageSize)),
  )

  const items = ref<OrderRow[]>([])
  const total = ref(0)
  const state = ref<OrderListState>('loading')
  const errorCopy = ref<RequestErrorCopy | null>(null)
  const loadingMore = ref(false)
  const loadMoreError = ref('')

  const pending = ref<PendingOrderAction | null>(null)
  const actionError = ref('')

  const detailOrderId = ref<string | null>(null)
  const detailState = ref<OrderListState>('loading')
  const detail = ref<ReturnType<typeof toOrderDetailView>>(null)
  const detailErrorCopy = ref<RequestErrorCopy | null>(null)
  const timeline = ref<TimelineRow[]>([])
  const timelineMessage = ref('')
  /** 物流入口在途(点击后正在取订单详情)与「取不到配送单号」两档状态 */
  const logisticsPending = ref(false)
  const logisticsUnavailable = ref(false)

  /**
   * 不透明序号:只有最后一次列表请求能写状态。
   * 列表首屏 / 重试 / 切筛选 / 加载更多共用同一把守卫(design D4):后发的请求一 `next()`,
   * 在途的旧响应到达时比对失败即整份丢弃 —— 不追加 `items`、不改 `page`、不写 `error`。
   */
  const guard = createRequestSeq()

  /**
   * 幂等键状态机(design D4):每「订单 + 操作」一把键。
   * - 首次提交 → `createIntentKeyState` 落下新键;
   * - 失败后重试 → 指纹未变,`nextKeyState` 原样返回同一把键,服务端按同键重放;
   * - 成功后 → `rotate` 换新键,同一订单的下一笔写操作不会复用已用掉的键。
   * 键值不进日志、不落本地存储:服务端仍是唯一权威(端侧不建去重表)。
   */
  const keyOptions: IntentKeyStateOptions =
    options.generateKey === undefined ? {} : { generateKey: options.generateKey }
  const keyStates = new Map<string, IntentKeyState>()

  const keySlot = (kind: OrderActionKeyKind, orderId: string): string =>
    `${ORDER_ACTION_SLUGS[kind]}:${orderId}`

  /** 取本次提交的幂等键(同一意图复用同一把) */
  const resolveActionKey = (kind: OrderActionKeyKind, orderId: string): string => {
    const intent = ORDER_ACTION_SLUGS[kind]
    const signature = fingerprint({ orderId, operation: intent })
    const slot = keySlot(kind, orderId)
    const prev = keyStates.get(slot)
    const next =
      prev === undefined
        ? createIntentKeyState(intent, signature, keyOptions)
        : nextKeyState(prev, signature, keyOptions)
    keyStates.set(slot, next)
    return next.key
  }

  /** 成功后换键(只有成功才换:失败重试仍复用同一把) */
  const rotateActionKey = (kind: OrderActionKeyKind, orderId: string): void => {
    const slot = keySlot(kind, orderId)
    const prev = keyStates.get(slot)
    if (prev !== undefined) keyStates.set(slot, rotate(prev, keyOptions))
  }

  const filters = ORDER_STATUS_FILTERS

  const errorKind = computed<OrderErrorKind>(() =>
    errorCopy.value?.kind === 'network' || errorCopy.value?.kind === 'timeout'
      ? 'network'
      : 'service',
  )
  const permissionReason = computed(
    () => errorCopy.value?.message ?? '当前账号无权查看订单，请联系管理员开通权限。',
  )
  const detailErrorKind = computed<OrderErrorKind>(() =>
    detailErrorCopy.value?.kind === 'network' || detailErrorCopy.value?.kind === 'timeout'
      ? 'network'
      : 'service',
  )
  const detailMessage = computed(
    () => detailErrorCopy.value?.message ?? '当前账号无权查看该订单，请联系管理员。',
  )
  const hasMore = computed(() => items.value.length > 0 && items.value.length < total.value)

  /** 物流入口最终可点性:详情可配送、已回显配送单号、且没有在途请求 / 已知缺号 */
  const logisticsEnabled = computed<boolean>(() => {
    const view = detail.value
    if (view === null || logisticsPending.value || logisticsUnavailable.value) return false
    return view.actions.logistics.enabled
  })

  /** 物流入口提示:缺号 / 取详情失败 → 「物流信息暂不可用」;否则沿用状态不可点的原因 */
  const logisticsHint = computed<string>(() => {
    const view = detail.value
    if (view === null) return ''
    if (logisticsUnavailable.value) return LOGISTICS_UNAVAILABLE_TEXT
    return view.actions.logistics.disabledReason
  })

  const findRow = (orderId: string): OrderRow | undefined =>
    items.value.find((row) => row.orderId === orderId)

  const isPending = (orderId: string, kind: PendingOrderAction['kind']): boolean =>
    pending.value !== null && pending.value.orderId === orderId && pending.value.kind === kind

  const closeDetail = (): void => {
    detailOrderId.value = null
    detail.value = null
    detailErrorCopy.value = null
    timeline.value = []
    timelineMessage.value = ''
    logisticsPending.value = false
    logisticsUnavailable.value = false
  }

  /** 取第一页并替换列表:首屏 / 重试 / 切筛选共用 */
  const load = async (): Promise<void> => {
    const token = guard.next()
    state.value = 'loading'
    errorCopy.value = null
    loadMoreError.value = ''
    loadingMore.value = false
    try {
      const result = await api.list(
        buildOrderListQuery({ status: status.value, page: page.value, pageSize: pageSize.value }),
      )
      // 旧请求的响应到达:整份丢弃(不写 items / page / error,design D4)
      if (!guard.isCurrent(token)) return
      items.value = (result.list ?? []).map(toOrderRow)
      total.value = Number.isFinite(result.total) ? result.total : items.value.length
      page.value = Number.isInteger(result.page) && result.page > 0 ? result.page : page.value
      pageSize.value =
        Number.isInteger(result.pageSize) && result.pageSize > 0
          ? result.pageSize
          : pageSize.value
      state.value = items.value.length === 0 ? 'empty' : 'ready'
    } catch (error) {
      if (!guard.isCurrent(token)) return
      const failure = toOrderFailure(error)
      errorCopy.value = describeRequestError(error)
      state.value = failure.status
    }
  }

  /** `onLoad` 入口:归一 query(非法值回退默认、不报错)后按 query 的页码取数 */
  const start = async (raw: RawQuery = initialRaw): Promise<void> => {
    const normalized = parseOrderListQuery(raw)
    status.value = normalized.status
    page.value = normalized.page
    pageSize.value = options.pageSize ?? normalized.pageSize
    closeDetail()
    await load()
  }

  /** 重试:沿用当前筛选与页码 */
  const retry = (): Promise<void> => load()

  /** 切状态:回到第 1 页重新取数(spec「按状态筛选」) */
  const selectStatus = async (next: OrderStatusFilter): Promise<void> => {
    if (next === status.value && state.value !== 'error') return
    status.value = next
    page.value = FIRST_PAGE
    closeDetail()
    await load()
  }

  /** 翻页:page 递增并追加;没有更多时直接返回,不发请求 */
  const loadMore = async (): Promise<void> => {
    if (state.value !== 'ready' || !hasMore.value || loadingMore.value) return
    // 与 load 共用守卫:切筛选 / 重试一发出,在途的旧「下一页」立即失效
    const token = guard.next()
    const nextPage = page.value + 1
    loadingMore.value = true
    loadMoreError.value = ''
    try {
      const result = await api.list(
        buildOrderListQuery({
          status: status.value,
          page: nextPage,
          pageSize: pageSize.value,
        }),
      )
      // 旧筛选的下一页:不追加、不改页码、不写总数(design D4 / BUG-016)
      if (!guard.isCurrent(token)) return
      items.value = [...items.value, ...(result.list ?? []).map(toOrderRow)]
      total.value = Number.isFinite(result.total) ? result.total : items.value.length
      page.value = Number.isInteger(result.page) && result.page > 0 ? result.page : nextPage
    } catch (error) {
      // 增量失败只写就地错误,保留已加载内容(design D5)
      if (!guard.isCurrent(token)) return
      loadMoreError.value = describeRequestError(error).message
    } finally {
      // 旧请求不得在新请求在途时把「加载中」提前清掉
      if (guard.isCurrent(token)) loadingMore.value = false
    }
  }

  /** 只刷新时间轴(写操作成功后让时间轴跟上服务端留痕) */
  const refreshTimeline = async (orderId: string): Promise<void> => {
    try {
      const result = await api.events(orderId)
      const rows = toTimelineRows(result)
      timeline.value = rows
      timelineMessage.value = rows.length === 0 ? EMPTY_TIMELINE_TEXT : ''
    } catch (error) {
      timeline.value = []
      timelineMessage.value = describeRequestError(error).message
    }
  }

  /**
   * 拉订单详情 + 状态时间轴;两者互不拖累(时间轴失败只降级时间轴)。
   *
   * loading 的退出**不依赖任何后续事件**:成功、失败、以及契约可空字段(null)导致的
   * 转换异常三条路径都由 `finally` 兜底收口。此前 P-13 实测 `detail`/`events` 均 200,
   * 面板却一直停在骨架 —— 原因是详情聚合里的可空段(`escrow`/`split` 为 `null`)让转换层
   * 抛错,异常冒泡后没人再写 `detailState`,面板就永远等不到下一个事件。
   */
  const loadDetail = async (orderId: string): Promise<void> => {
    detailState.value = 'loading'
    detailErrorCopy.value = null
    logisticsPending.value = false
    logisticsUnavailable.value = false
    try {
      const [detailResult, eventsResult] = await Promise.allSettled([
        api.detail(orderId),
        api.events(orderId),
      ])
      // 请求在途时用户已收起 / 切换到别的订单:丢弃本次结果
      if (detailOrderId.value !== orderId) return

      if (detailResult.status === 'rejected') {
        const failure = toOrderFailure(detailResult.reason)
        detailErrorCopy.value = describeRequestError(detailResult.reason)
        detailState.value = failure.status
        timeline.value = []
        timelineMessage.value = ''
        return
      }

      const view = toOrderDetailView(detailResult.value)
      detail.value = view
      detailState.value = view === null ? 'empty' : 'ready'

      if (eventsResult.status === 'fulfilled') {
        const rows = toTimelineRows(eventsResult.value)
        timeline.value = rows
        timelineMessage.value = rows.length === 0 ? EMPTY_TIMELINE_TEXT : ''
      } else {
        timeline.value = []
        timelineMessage.value = describeRequestError(eventsResult.reason).message
      }
    } catch (error) {
      // 详情已到手但转换 / 渲染数据在中途抛错(如可空的 escrow / split):按失败收口,
      // 保留可重试入口,而不是让面板停在 loading。
      if (detailOrderId.value !== orderId) return
      detail.value = null
      timeline.value = []
      timelineMessage.value = ''
      detailErrorCopy.value = describeRequestError(error)
      detailState.value = toOrderFailure(error).status
    } finally {
      // 兜底:任何提前 return / 未预期分支退出时都不得停在 loading(finally 语义)
      if (detailOrderId.value === orderId && detailState.value === 'loading') {
        detailState.value = 'error'
      }
    }
  }

  /** 展开 / 收起详情面板(同一订单再点一次即收起) */
  const toggleDetail = async (orderId: string): Promise<void> => {
    if (detailOrderId.value === orderId) {
      closeDetail()
      return
    }
    detailOrderId.value = orderId
    detail.value = null
    timeline.value = []
    timelineMessage.value = ''
    await loadDetail(orderId)
  }

  /** 详情重试:沿用当前展开的订单 */
  const retryDetail = async (): Promise<void> => {
    const orderId = detailOrderId.value
    if (orderId === null) return
    await loadDetail(orderId)
  }

  /**
   * 写操作成功后按服务端返回状态刷新列表行与详情面板。
   * 处在具体状态筛选下时,新状态不再符合筛选的行要移出列表(不能留在结果里显示新状态),
   * 只本地剔除、不整页重拉;已加载行与总数同步减一,翻页边界不因此错位。
   * 「全部」筛选不做剔除(行仍在,只是状态更新)。
   */
  const applyServerStatus = async (orderId: string, nextStatus: OrderStatus): Promise<void> => {
    if (status.value !== ALL_ORDER_STATUS && nextStatus !== status.value) {
      const before = items.value.length
      items.value = items.value.filter((row) => row.orderId !== orderId)
      if (items.value.length !== before) {
        total.value = Math.max(0, total.value - 1)
        if (items.value.length === 0) state.value = 'empty'
      }
    } else {
      items.value = items.value.map((row) =>
        row.orderId === orderId ? applyOrderStatus(row, nextStatus) : row,
      )
    }
    if (detail.value !== null && detail.value.orderId === orderId) {
      detail.value = applyDetailStatus(detail.value, nextStatus)
      await refreshTimeline(orderId)
    }
  }

  /** 取消待支付订单:不可点 / 在途时直接返回,不发请求 */
  const cancel = async (orderId: string): Promise<void> => {
    const row = findRow(orderId)
    if (row === undefined || !row.actions.cancel.enabled) return
    if (pending.value !== null) return
    pending.value = { orderId, kind: 'cancel' }
    actionError.value = ''
    try {
      // 契约 `Idempotency-Key` 可选、建议携带:重试复用同键,服务端按同键重放(不二次变更)
      const view = await api.cancel(orderId, resolveActionKey('cancel', orderId))
      // 成功后才换键:同一订单的下一笔取消不会复用已成功的键
      rotateActionKey('cancel', orderId)
      // 契约 :251 取消成功固定回 `CLOSED`;按服务端返回值刷新,不本地猜
      await applyServerStatus(orderId, view.status)
    } catch (error) {
      // 失败不换键:下一次重试仍用同一把,避免把重试变成第二笔
      actionError.value = describeRequestError(error).message
    } finally {
      pending.value = null
    }
  }

  /** 确认收货:仅已发货 / 待验收可点;提交契约 `AcceptRequest.result=ACCEPTED` */
  const accept = async (orderId: string): Promise<void> => {
    const row = findRow(orderId)
    if (row === undefined || !row.actions.accept.enabled) return
    if (pending.value !== null) return
    pending.value = { orderId, kind: 'accept' }
    actionError.value = ''
    try {
      const result = await api.accept(
        orderId,
        { result: 'ACCEPTED' },
        resolveActionKey('accept', orderId),
      )
      rotateActionKey('accept', orderId)
      await applyServerStatus(orderId, result.status)
    } catch (error) {
      actionError.value = describeRequestError(error).message
    } finally {
      pending.value = null
    }
  }

  /**
   * 详情区的物流入口 → P-09(spec「从订单进入物流」,P-61)。
   *
   * 点击时**先按交易单号取一次订单详情**,只认详情回显的只读 `deliveryOrderId`:
   * - 拿到非空单号 → 带该单号打开物流页(P-09 的 `GET /delivery/orders/{deliveryOrderId}/track`);
   * - 单号为 `null`(历史订单 / 未建配送单)或详情请求失败 → 入口置灰并提示「物流信息暂不可用」,
   *   MUST NOT 把交易单号传进物流页、MUST NOT 伪造单号。
   * 不可配送状态与在途点击同样不跳转、不弹错(spec「不可进入的入口不可点」)。
   */
  const openLogistics = async (): Promise<void> => {
    const view = detail.value
    if (view === null || !logisticsEnabled.value) return
    logisticsPending.value = true
    logisticsUnavailable.value = false
    try {
      let fresh: ReturnType<typeof toOrderDetailView> = null
      try {
        fresh = toOrderDetailView(await api.detail(view.orderId))
      } catch {
        fresh = null
      }
      // 请求在途时用户已收起 / 切换到别的订单:本次结果作废
      if (detailOrderId.value !== view.orderId) return
      if (fresh === null) {
        logisticsUnavailable.value = true
        return
      }
      // 以点击时取到的最新详情为准(状态 / 配送单号都可能已变化)
      detail.value = fresh
      const deliveryOrderId = fresh.deliveryOrderId
      if (deliveryOrderId === null) {
        logisticsUnavailable.value = true
        return
      }
      if (!fresh.actions.logistics.enabled) return
      navigate(buildPageUrl(PAGE_PATHS.logistics, { orderId: deliveryOrderId }))
    } finally {
      logisticsPending.value = false
    }
  }

  /**
   * 评价入口:仅 `COMPLETED` 可点。
   * 不可评价时**不跳转、不弹错**(spec :246-249);按钮在 `.vue` 里同时是 `disabled`。
   */
  const openReview = (orderId: string): void => {
    const row = findRow(orderId)
    if (row === undefined || !row.actions.review.enabled) return
    const query: QueryInput = { orderId }
    navigate(buildPageUrl(PAGE_PATHS.review, query))
  }

  return {
    // 筛选与分页
    status,
    page,
    pageSize,
    filters,
    items,
    total,
    hasMore,
    loadingMore,
    loadMoreError,
    // 列表四态
    state,
    errorKind,
    permissionReason,
    // 详情与时间轴
    detailOrderId,
    detailState,
    detail,
    detailErrorKind,
    detailMessage,
    timeline,
    timelineMessage,
    // 物流入口(P-09):靠 deliveryOrderId,不靠交易单号
    logisticsEnabled,
    logisticsHint,
    logisticsPending,
    // 写操作
    pending,
    actionError,
    isPending,
    // 动作
    start,
    load,
    retry,
    selectStatus,
    loadMore,
    toggleDetail,
    retryDetail,
    cancel,
    accept,
    openReview,
    openLogistics,
    // 演示标注(本页确有 operation 走演示通道才标;P-13 已转真接口 → 恒 false)
    demoEnabled: options.demo ?? hasDemoOperations(),
  }
}

export type OrderListController = ReturnType<typeof createOrderListController>
