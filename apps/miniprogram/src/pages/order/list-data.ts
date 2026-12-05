/**
 * P-13 我的订单页的数据面(任务 3.3;spec「我的订单页」;R8:逻辑在 `list-*.ts`,`list.vue` 只装配)。
 *
 * 契约出处(`services/trade/docs/openapi.yaml`):
 * - 订单列表 `GET /trade/orders`(:110-137):query 含 `status`(=`OrderStatus`,:118-123)与公共
 *   `page` / `pageSize`,出参 `OrderPage`(:1010-1018);
 * - 订单详情 `GET /trade/orders/{orderId}`(:138-170),出参 `OrderDetailResult`(:1110-1119,`order` /
 *   `escrow` / `split` 三段,契约里三段都可缺省);
 * - 状态时间轴 `GET /trade/orders/{orderId}/events`(:281-318),出参 `OrderEventsResult`(:1176-1188)与
 *   `OrderEvent`(:1146-1175):`occurredAt` 升序、`actorRole` 必填、`note` 可空;
 * - 取消 `POST /trade/orders/{orderId}/cancel`(:227-280):仅 `PENDING_PAYMENT` 可取消,成功回
 *   `OrderView.status=CLOSED`(:251、:1066-1072);
 * - 确认收货 `POST /trade/orders/{orderId}/accept`(:373-426),出参 `AcceptResult`(:1246-1259);
 *   `SHIPPED` 的两跳兼容见联调口径 P-34(`docs/联调口径/pending.md:63`)。
 *
 * 可点性矩阵**由 `OrderStatus` 派生**(不使用任何本地开关):
 * - 取消:仅 `PENDING_PAYMENT`(cancel 契约 :233-240);
 * - 确认收货:`SHIPPED` / `PENDING_ACCEPTANCE`(spec :239 要求「已发货订单 MUST 提供确认收货入口」;
 *   accept 契约 :377-380 的默认口径是「非待验收 → 3007」,P-34 的
 *   `SHIPPED → PENDING_ACCEPTANCE → COMPLETED` 同事务两跳兼容使 `SHIPPED` 也可确认);
 * - 评价:仅 `COMPLETED`(spec P-14 :256-263「仅已收货状态」;与 `src/pages/review/data.ts` 同一判据);
 *   不可评价时入口**置灰不可点**,而不是点击后弹错(spec :246-249);
 * - 物流(P-09):仅 `SHIPPED` / `PENDING_ACCEPTANCE` 可点——这两个是契约 `OrderStatus` 里配送在途的
 *   状态;其余状态入口置灰、点击不跳转(spec「从订单进入物流」「不可进入的入口不可点」);
 * - `REFUNDING` 是事实终态(口径 P-36,`docs/联调口径/pending.md:65`):只展示「退款处理中」,
 *   不驱动、不给任何可点入口;`REFUNDED` / `DISPUTING` / `CLOSED` 同理只展示。
 *
 * 本文件只做「契约字段 → 展示视图」的取值、格式化与派生,不引入契约外字段。
 */

import type { trade } from '@minsheng/api-client'
import { DEFAULT_PAGE_SIZE, FIRST_PAGE, PAGE_SIZE_MAX } from '../../router'
import type { RawQuery } from '../../router'

/** 契约类型别名(唯一来源:OpenAPI 生成物) */
type OrderStatus = trade.components['schemas']['OrderStatus']
type OrderItem = trade.components['schemas']['OrderItem']
type OrderPage = trade.components['schemas']['OrderPage']
type OrderDetail = trade.components['schemas']['OrderDetail']
type OrderDetailResult = trade.components['schemas']['OrderDetailResult']
type OrderView = trade.components['schemas']['OrderView']
type OrderEventsResult = trade.components['schemas']['OrderEventsResult']
type OrderEvent = trade.components['schemas']['OrderEvent']
type AcceptRequest = trade.components['schemas']['AcceptRequest']
type AcceptResult = trade.components['schemas']['AcceptResult']
type ActorRole = trade.components['schemas']['ActorRole']
type EscrowStatus = trade.components['schemas']['EscrowStatus']
type SplitStatus = NonNullable<trade.components['schemas']['SplitInfo']['status']>

/** 契约类型对控制器 / 单测开放(不另建同形 DTO) */
export type {
  OrderStatus,
  OrderItem,
  OrderPage,
  OrderDetailResult,
  OrderView,
  OrderEventsResult,
  OrderEvent,
  AcceptRequest,
  AcceptResult,
}

/** 契约 operation 的 path(键名与 `docs/02-页面接口映射.md` P-13 段一致;路径参数手工拼) */
export const ORDER_LIST_PATH = '/trade/orders'
export const orderDetailPath = (orderId: string): string => `/trade/orders/${orderId}`
export const orderEventsPath = (orderId: string): string =>
  `/trade/orders/${orderId}/events`
export const orderCancelPath = (orderId: string): string =>
  `/trade/orders/${orderId}/cancel`
export const orderAcceptPath = (orderId: string): string =>
  `/trade/orders/${orderId}/accept`

/* ────────────────────────── 状态枚举与筛选(契约 OrderStatus) ────────────────────────── */

/** 契约 `OrderStatus` 的九个值(`services/trade/docs/openapi.yaml:983`),顺序即状态机推进顺序 */
export const ORDER_STATUSES = [
  'PENDING_PAYMENT',
  'PAID',
  'SHIPPED',
  'PENDING_ACCEPTANCE',
  'COMPLETED',
  'REFUNDING',
  'REFUNDED',
  'DISPUTING',
  'CLOSED',
] as const satisfies readonly OrderStatus[]

/**
 * 状态文案。
 * `SHIPPED` 在契约里的描述是「已发货(在途)」(:978-980),消费者侧按 spec 场景用词(:243
 * 「选择『待收货』」)展示为「待收货」;筛选与请求仍然发送契约值 `SHIPPED`。
 */
export const ORDER_STATUS_LABELS = {
  PENDING_PAYMENT: '待付款',
  PAID: '已付款',
  SHIPPED: '待收货',
  PENDING_ACCEPTANCE: '待验收',
  COMPLETED: '已完成',
  REFUNDING: '退款处理中',
  REFUNDED: '已退款',
  DISPUTING: '争议中',
  CLOSED: '已关闭',
} as const satisfies Record<OrderStatus, string>

/** 当前状态的可用操作说明(纯展示,同样由 `OrderStatus` 派生) */
const ORDER_STATUS_HINTS = {
  PENDING_PAYMENT: '待付款：可取消订单',
  PAID: '已付款：等待卖家发货',
  SHIPPED: '已发货：可确认收货',
  PENDING_ACCEPTANCE: '待验收：可确认收货',
  COMPLETED: '已完成：可评价',
  REFUNDING: '退款处理中：仅展示状态，页面不驱动',
  REFUNDED: '已退款：仅展示状态',
  DISPUTING: '争议中：等待平台处理',
  CLOSED: '已关闭：无可用操作',
} as const satisfies Record<OrderStatus, string>

/** 「全部」筛选项:不代表任何 `OrderStatus`,仅用于省略请求的 `status` 查询参数 */
export const ALL_ORDER_STATUS = 'ALL' as const
export type OrderStatusFilter = typeof ALL_ORDER_STATUS | OrderStatus

export interface OrderStatusFilterOption {
  readonly value: OrderStatusFilter
  readonly label: string
}

/** 筛选项:全部 + 契约九个状态(值即请求参数,标签只影响展示) */
export const ORDER_STATUS_FILTERS: readonly OrderStatusFilterOption[] = [
  { value: ALL_ORDER_STATUS, label: '全部' },
  ...ORDER_STATUSES.map((status): OrderStatusFilterOption => ({
    value: status,
    label: ORDER_STATUS_LABELS[status],
  })),
]

/** 状态文案;运行期收到契约外取值时按原值显示,不白屏 */
export const orderStatusLabel = (status: OrderStatus): string => {
  const labels = ORDER_STATUS_LABELS as Readonly<Record<string, string>>
  return labels[status] ?? '状态未知'
}

/** 操作说明文案;运行期收到契约外取值时降级为空串 */
export const orderStatusHint = (status: OrderStatus): string => {
  const hints = ORDER_STATUS_HINTS as Readonly<Record<string, string>>
  return hints[status] ?? ''
}

const isOrderStatus = (value: string): value is OrderStatus =>
  (ORDER_STATUSES as readonly string[]).includes(value)

/** 单页查询的可选 `status`:非法值回退「全部」,不报错(spec「按状态筛选」) */
export const parseOrderStatusFilter = (value: unknown): OrderStatusFilter => {
  if (typeof value !== 'string') return ALL_ORDER_STATUS
  const trimmed = value.trim()
  return isOrderStatus(trimmed) ? trimmed : ALL_ORDER_STATUS
}

/* ────────────────────────── 查询参数(分页 + 状态筛选) ────────────────────────── */

/** 页面自身的查询状态(query 名与 `src/router/routes.ts` 的 P-13 注册项一致) */
export interface OrderListQueryState {
  readonly status: OrderStatusFilter
  readonly page: number
  readonly pageSize: number
}

/**
 * `GET /trade/orders` 的查询参数。
 * 用类型别名而不是 interface:请求层的 `query` 是 `Record<string, string | number | …>`,
 * 映射类型才有隐式索引签名(与 `mine-data.ts` 的 `WalletFlowQuery` 同一口径)。
 */
export type OrderListQuery = {
  readonly status?: OrderStatus
  readonly page: number
  readonly pageSize: number
}

const readPositiveInt = (raw: RawQuery, key: string, fallback: number, max: number): number => {
  const value = raw[key]
  const text =
    typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : ''
  if (text === '') return fallback
  const parsed = Number(text)
  if (!Number.isInteger(parsed) || parsed < 1) return fallback
  return Math.min(parsed, max)
}

/** 归一页大小:缺省 20、上限 100(契约公共 `PageSize`),非法值回退缺省 */
export const normalizeOrderPageSize = (value: number): number => {
  if (!Number.isFinite(value)) return DEFAULT_PAGE_SIZE
  return Math.min(PAGE_SIZE_MAX, Math.max(1, Math.trunc(value)))
}

/** 归一页码:非法 / 小于 1 → 1(契约 `page` 从 1 起) */
export const normalizeOrderPage = (value: number): number => {
  if (!Number.isFinite(value)) return FIRST_PAGE
  return Math.max(FIRST_PAGE, Math.trunc(value))
}

/** `onLoad` 原始 query → 页面查询状态;非法值一律回退默认,不抛错 */
export const parseOrderListQuery = (raw: RawQuery = {}): OrderListQueryState => ({
  status: parseOrderStatusFilter(raw.status),
  page: readPositiveInt(raw, 'page', FIRST_PAGE, Number.MAX_SAFE_INTEGER),
  pageSize: readPositiveInt(raw, 'pageSize', DEFAULT_PAGE_SIZE, PAGE_SIZE_MAX),
})

/** 页面查询状态 → 请求参数;「全部」时**不出现** `status` 键(不是发空串) */
export const buildOrderListQuery = (state: OrderListQueryState): OrderListQuery =>
  state.status === ALL_ORDER_STATUS
    ? { page: normalizeOrderPage(state.page), pageSize: normalizeOrderPageSize(state.pageSize) }
    : {
        status: state.status,
        page: normalizeOrderPage(state.page),
        pageSize: normalizeOrderPageSize(state.pageSize),
      }

/* ────────────────────────── 可点性矩阵(由状态派生) ────────────────────────── */

export type OrderActionKind = 'cancel' | 'accept' | 'review' | 'logistics'

export interface OrderAction {
  readonly kind: OrderActionKind
  readonly label: string
  /** 是否可以点:由当前 `OrderStatus` 派生,**不**由点击后的报错决定 */
  readonly enabled: boolean
  /** 不可点原因(展示用;不可点时按钮 `disabled`) */
  readonly disabledReason: string
}

export interface OrderActions {
  readonly cancel: OrderAction
  readonly accept: OrderAction
  readonly review: OrderAction
  /** 物流入口(P-09):详情区展示,可配送状态才可点 */
  readonly logistics: OrderAction
}

/**
 * 状态 → 四个入口的可点性(spec :239、:246-249;口径 P-36)。
 *
 * 物流入口的「可配送」取值直接落在契约 `OrderStatus` 上:
 * - `SHIPPED`(已发货/在途)与 `PENDING_ACCEPTANCE`(待验收,货已到途中/到货待确认)
 *   才是配送在途的两个状态,与确认收货入口同一判据;
 * - `PAID` 尚未发货、`COMPLETED` 之后骑手已停止共享位置、`REFUNDING` 是事实终态(P-36),
 *   一律置灰不可点(spec「不可进入的入口不可点」)。
 */
export const buildOrderActions = (status: OrderStatus): OrderActions => ({
  cancel: {
    kind: 'cancel',
    label: '取消订单',
    enabled: status === 'PENDING_PAYMENT',
    disabledReason: '仅待付款订单可取消',
  },
  accept: {
    kind: 'accept',
    label: '确认收货',
    enabled: status === 'SHIPPED' || status === 'PENDING_ACCEPTANCE',
    disabledReason: '仅已发货或待验收订单可确认收货',
  },
  review: {
    kind: 'review',
    label: '去评价',
    // 与 `src/pages/review/data.ts` 同一判据:`COMPLETED` 唯一放行
    // (PENDING_ACCEPTANCE 尚未收货、REFUNDING 是事实终态,均不臆造流转;P-35/P-36)
    enabled: status === 'COMPLETED',
    disabledReason: '仅已完成订单可评价',
  },
  logistics: {
    kind: 'logistics',
    label: '查看物流',
    enabled: status === 'SHIPPED' || status === 'PENDING_ACCEPTANCE',
    disabledReason: '仅已发货或待验收订单可查看物流',
  },
})

/* ────────────────────────── 格式化(只截字面量,不换算时区) ────────────────────────── */

const ISO_DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/

/** `date-time` → `YYYY-MM-DD HH:mm`;服务端给 UTC,页面不擅自加 8 小时 */
export const formatDateTime = (value: string | undefined): string => {
  if (value === undefined || value === '') return '时间未提供'
  const matched = ISO_DATE_TIME.exec(value)
  if (matched === null) return value
  return `${matched[1]}-${matched[2]}-${matched[3]} ${matched[4]}:${matched[5]}`
}

/** 可缺省的日期:缺省时返回 null(详情面板据此不渲染该行,而不是显示占位噪声) */
export const formatOptionalDateTime = (value: string | undefined): string | null =>
  value === undefined || value === '' ? null : formatDateTime(value)

/** 金额(契约是 number,元)→ 两位小数;缺省 / 非有限值显示占位符,不猜 0 */
export const formatAmount = (value: number | undefined): string => {
  if (value === undefined || !Number.isFinite(value)) return '—'
  return `¥${value.toFixed(2)}`
}

/* ────────────────────────── 列表条目 → 视图 ────────────────────────── */

export interface OrderRow {
  readonly orderId: string
  readonly itemName: string
  readonly counterpartName: string
  readonly totalAmountText: string
  readonly status: OrderStatus
  readonly statusLabel: string
  readonly createdAtText: string
  readonly statusHint: string
  readonly actions: OrderActions
}

/** `OrderItem` → 列表卡片视图(字段全部来自契约,缺省给「未提供」占位而不是空串) */
export const toOrderRow = (item: OrderItem): OrderRow => ({
  orderId: item.orderId,
  itemName: item.itemName ?? '商品名称未提供',
  counterpartName: item.counterpartName ?? '对方名称未提供',
  totalAmountText: formatAmount(item.totalAmount),
  status: item.status,
  statusLabel: orderStatusLabel(item.status),
  createdAtText: formatDateTime(item.createdAt),
  statusHint: orderStatusHint(item.status),
  actions: buildOrderActions(item.status),
})

/** 写操作成功后按服务端返回的状态重算同一行(可点性随状态一起变) */
export const applyOrderStatus = (row: OrderRow, status: OrderStatus): OrderRow => ({
  ...row,
  status,
  statusLabel: orderStatusLabel(status),
  statusHint: orderStatusHint(status),
  actions: buildOrderActions(status),
})

/* ────────────────────────── 详情 → 视图(三段聚合,每段都可缺省) ────────────────────────── */

const ESCROW_STATUS_LABELS = {
  FROZEN: '冻结中',
  RELEASED: '已放款',
  REFUNDED: '已退款',
} as const satisfies Record<EscrowStatus, string>

const SPLIT_STATUS_LABELS = {
  PENDING: '待分账',
  SUCCESS: '已分账',
  FAILED: '分账失败',
} as const satisfies Record<SplitStatus, string>

export interface EscrowView {
  readonly escrowId: string
  readonly statusLabel: string
  readonly amountText: string
  readonly channelOrderNo: string | null
}

export interface SplitView {
  readonly splitId: string
  readonly goodsAmountText: string
  readonly feeAmountText: string
  readonly statusLabel: string
}

export interface OrderDetailView {
  readonly orderId: string
  readonly itemName: string
  readonly buyerName: string
  readonly sellerName: string
  readonly qtyText: string
  readonly totalAmountText: string
  readonly feeRateText: string | null
  readonly status: OrderStatus
  readonly statusLabel: string
  /** 详情区入口的可点性(物流 → P-09),按详情里的状态派生 */
  readonly actions: OrderActions
  readonly createdAtText: string
  readonly shippedAtText: string | null
  readonly acceptedAtText: string | null
  readonly escrow: EscrowView | null
  readonly split: SplitView | null
}

const toEscrowView = (result: OrderDetailResult): EscrowView | null => {
  const escrow = result.escrow
  if (escrow === undefined) return null
  const labels = ESCROW_STATUS_LABELS as Readonly<Record<string, string>>
  return {
    escrowId: escrow.escrowId,
    statusLabel: labels[escrow.status] ?? '状态未知',
    amountText: formatAmount(escrow.amount),
    channelOrderNo: escrow.channelOrderNo ?? null,
  }
}

const toSplitView = (result: OrderDetailResult): SplitView | null => {
  const split = result.split
  if (split === undefined) return null
  const labels = SPLIT_STATUS_LABELS as Readonly<Record<string, string>>
  return {
    splitId: split.splitId ?? '—',
    goodsAmountText: formatAmount(split.goodsAmount),
    feeAmountText: formatAmount(split.feeAmount),
    statusLabel: split.status === undefined ? '状态未知' : labels[split.status] ?? '状态未知',
  }
}

/**
 * `OrderDetailResult` → 详情面板视图。
 * 契约里 `order` 可缺省:缺省时返回 null,由页面渲染空态,不白屏、不编造订单字段。
 */
export const toOrderDetailView = (
  result: OrderDetailResult | null | undefined,
): OrderDetailView | null => {
  const order: OrderDetail | undefined = result?.order
  if (order === undefined) return null
  return {
    orderId: order.orderId,
    itemName: order.itemName ?? '商品名称未提供',
    buyerName: order.buyerName ?? '买方名称未提供',
    sellerName: order.sellerName ?? '卖方名称未提供',
    qtyText: `${order.qty}`,
    totalAmountText: formatAmount(order.totalAmount),
    feeRateText:
      order.feeRate === undefined || !Number.isFinite(order.feeRate)
        ? null
        : `服务费率 ${(order.feeRate * 100).toFixed(2)}%`,
    status: order.status,
    statusLabel: orderStatusLabel(order.status),
    actions: buildOrderActions(order.status),
    createdAtText: formatDateTime(order.createdAt),
    shippedAtText: formatOptionalDateTime(order.shippedAt),
    acceptedAtText: formatOptionalDateTime(order.acceptedAt),
    escrow: toEscrowView(result ?? {}),
    split: toSplitView(result ?? {}),
  }
}

/** 写操作后同步详情面板的状态展示(入口可点性随状态一起变) */
export const applyDetailStatus = (detail: OrderDetailView, status: OrderStatus): OrderDetailView => ({
  ...detail,
  status,
  statusLabel: orderStatusLabel(status),
  actions: buildOrderActions(status),
})

/* ────────────────────────── 状态时间轴(契约 OrderEvent) ────────────────────────── */

/** 操作者角色文案(契约 `ActorRole`,:1189-1196;不新增角色词) */
export const ACTOR_ROLE_LABELS = {
  CONSUMER: '消费者',
  MERCHANT: '商户',
  SUPPLIER: '供应商',
  WORKER: '工作人员',
  REGULATOR: '监管方',
  OPERATOR: '平台',
} as const satisfies Record<ActorRole, string>

export const actorRoleLabel = (role: ActorRole): string => {
  const labels = ACTOR_ROLE_LABELS as Readonly<Record<string, string>>
  return labels[role] ?? '操作方未提供'
}

/** 无事件时的降级文案(契约 :1178「无事件时 events 为空数组」) */
export const EMPTY_TIMELINE_TEXT = '暂无状态记录'

export interface TimelineRow {
  readonly eventId: string
  readonly status: OrderStatus
  readonly statusLabel: string
  readonly actorRoleLabel: string
  readonly occurredAtText: string
  /** 排序键(毫秒);时间缺失时排到末尾,不抛错 */
  readonly occurredAtMs: number
  readonly note: string | null
}

const toTimestamp = (occurredAt: string | undefined): number => {
  if (occurredAt === undefined) return Number.POSITIVE_INFINITY
  const parsed = Date.parse(occurredAt)
  return Number.isNaN(parsed) ? Number.POSITIVE_INFINITY : parsed
}

/**
 * `OrderEventsResult` → 时间轴视图。
 * 契约保证 `occurredAt` 升序(:1186);这里按同一键做一次稳定排序,服务端顺序异常时仍正确。
 * 出参 / 单条事件缺字段时降级为占位文案,不白屏。
 */
export const toTimelineRows = (result: OrderEventsResult | null | undefined): TimelineRow[] => {
  const events: readonly OrderEvent[] = result?.events ?? []
  return events
    .map((event, index) => ({
      eventId: event.eventId === '' ? `event-${index}` : event.eventId,
      status: event.status,
      statusLabel: orderStatusLabel(event.status),
      actorRoleLabel: actorRoleLabel(event.actorRole),
      occurredAtText: formatDateTime(event.occurredAt),
      occurredAtMs: toTimestamp(event.occurredAt),
      note: event.note ?? null,
    }))
    .sort((left, right) => left.occurredAtMs - right.occurredAtMs)
}
