/**
 * 演示数据的契约字段表(任务 1.6;spec「契约导出的演示数据与标注」;design.md D3)。
 *
 * 为什么这算「契约导出」而不是手写 fixture:
 * 1. 出参类型的唯一来源是端点函数的调用方可见类型 `ApiData<契约路径, 方法>`
 *    ——它由 `packages/api-client/src/generated/*.d.ts` 从 `services/*\/docs/openapi.yaml` 生成,
 *    本文件不写第二套 DTO,也不新增同形类型;
 * 2. 每个演示数据块在 `data.ts` 用 `satisfies <契约类型>` 声明:多字段 / 缺必填字段 / 类型不符
 *    在 `tsc` 阶段就报错(`satisfies` 的对象字面量带多余属性检查);
 * 3. 字段名白名单 `keys` 与必填白名单 `required` 用 `AssertShape` 与契约类型做**双向类型断言**:
 *    契约新增字段而白名单没跟上(或白名单多写一个字段)时,`tsc` 直接失败;
 * 4. 运行时再由单测把白名单与演示数据逐字段比对:缺字段、多字段都报错
 *    (见 `contract.spec.ts`)。
 *
 * 字段名与类型的权威来源:
 * - `services/delivery/docs/openapi.yaml`:`RiderRealtimeLocation`(P-09 骑手位置);
 * - `services/trade/docs/openapi.yaml`:建单 / 支付 / 订单 / 状态时间轴 / 评价(P-11 第二步、P-12、P-13、P-14);
 * - `services/prod/docs/openapi.yaml`:`SeckillOrderResult`(P-11 抢购第一步的秒杀凭证出参)、
 *   `ItemReviewPage`(P-14 评价回显)。这两条出参在 PROD 契约里,不在任务给出的两份文件内;
 *   按同一份生成物取类型,不手写结构,范围说明见交付 NEEDS。
 */

import type { components } from '@minsheng/api-client'
import type { ApiBody, ApiData } from '@minsheng/api-client/src/internal'

// ── 契约出参类型:一律取端点函数的调用方可见类型(不手写同形 DTO)────────────────

/** P-09 `GET /delivery/orders/{orderId}/rider-location` 的 `Envelope.data` */
export type RiderRealtimeLocation = ApiData<'/delivery/orders/{orderId}/rider-location', 'get'>

/** P-11 第一步 `POST /prod/seckill/activities/{actId}/order` 的 `Envelope.data` */
export type SeckillOrderResult = ApiData<'/prod/seckill/activities/{actId}/order', 'post'>

/** P-11 第二步 / P-12 `POST /trade/orders` 的 `Envelope.data` */
export type OrderSubmitResult = ApiData<'/trade/orders', 'post'>

/** P-12 `POST /trade/orders/{orderId}/pay` 的 `Envelope.data` */
export type PayResult = ApiData<'/trade/orders/{orderId}/pay', 'post'>

/** P-13 `GET /trade/orders` 的 `Envelope.data`(分页 + 订单条目) */
export type OrderPage = ApiData<'/trade/orders', 'get'>

/** 订单列表条目 */
export type OrderItem = NonNullable<OrderPage['list']>[number]

/** P-13 `GET /trade/orders/{orderId}` 的 `Envelope.data`(订单 + 托管 + 分账聚合) */
export type OrderDetailResult = ApiData<'/trade/orders/{orderId}', 'get'>

/** 订单详情 */
export type OrderDetail = NonNullable<OrderDetailResult['order']>

/** 货款托管信息 */
export type EscrowInfo = NonNullable<OrderDetailResult['escrow']>

/** 分账信息 */
export type SplitInfo = NonNullable<OrderDetailResult['split']>

/** P-13 取消订单 `POST /trade/orders/{orderId}/cancel` 的 `Envelope.data`(与 `OrderDetail` 同形) */
export type OrderView = ApiData<'/trade/orders/{orderId}/cancel', 'post'>

/** P-13 `GET /trade/orders/{orderId}/events` 的 `Envelope.data`(状态时间轴) */
export type OrderEventsResult = ApiData<'/trade/orders/{orderId}/events', 'get'>

/** 一条状态事件 */
export type OrderEvent = OrderEventsResult['events'][number]

/** P-13 确认收货 `POST /trade/orders/{orderId}/accept` 的 `Envelope.data` */
export type AcceptResult = ApiData<'/trade/orders/{orderId}/accept', 'post'>

/** P-14 `POST /trade/orders/{orderId}/review` 的 `Envelope.data` */
export type TradeReviewResult = ApiData<'/trade/orders/{orderId}/review', 'post'>

/** P-14 回显 `GET /prod/items/{itemId}/reviews` 的 `Envelope.data` */
export type ItemReviewPage = ApiData<'/prod/items/{itemId}/reviews', 'get'>

/** 一条商品评价 */
export type ItemReviewView = ItemReviewPage['items'][number]

// ── 响应信封(演示通道与真实传输的信封必须同形)────────────────────────────────

type Envelope = components['schemas']['Envelope']

export const ENVELOPE_SHAPE = {
  schema: 'Envelope',
  contract: 'services/_common/openapi.yaml',
  keys: ['code', 'message', 'data', 'traceId', 'timestamp'],
  required: ['code', 'message', 'traceId', 'timestamp'],
} as const satisfies ContractShape

export type EnvelopeShapeCheck = [
  Assert<KeysEqual<Envelope, typeof ENVELOPE_SHAPE.keys>>,
  Assert<RequiredEqual<Envelope, typeof ENVELOPE_SHAPE.required>>,
]

// ── 请求体类型(演示通道按同一份契约接收入参,不做参数改名)────────────────────

/** P-11 第一步请求体:`quantity`(PROD 契约 `SeckillOrderRequest`) */
export type SeckillOrderRequest = ApiBody<'/prod/seckill/activities/{actId}/order', 'post'>

/** P-11 第二步 / P-12 请求体(PROD-8 → TRD-1 握手:可选 `seckillVoucher`) */
export type OrderCreateRequest = ApiBody<'/trade/orders', 'post'>

/** P-13 确认收货请求体(`result`:ACCEPTED / PARTIAL_REJECT / FULL_REJECT) */
export type AcceptRequest = ApiBody<'/trade/orders/{orderId}/accept', 'post'>

/** P-14 评价请求体(评分 + 内容 + 可选证据) */
export type TradeReviewRequest = ApiBody<'/trade/orders/{orderId}/review', 'post'>

// ── 双向类型断言的工具(只在编译期生效)─────────────────────────────────────────

/** 结构相等判定(对联合类型也成立,不受对象布局影响) */
type Equals<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false

/** 编译期断言:条件不成立时 `tsc` 报「Type 'false' does not satisfy the constraint 'true'」 */
type Assert<T extends true> = T

/** 契约类型的必填字段名集合(可选属性被排除) */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- 条件类型探「是否全部可选」必须用 `{}`(不要求任何属性的原语),`object` 会改变判定语义
type RequiredKeys<T> = { [P in keyof T]-?: {} extends Pick<T, P> ? never : P }[keyof T] & string

/** 一份演示数据的契约字段表 */
export interface ContractShape {
  /** 契约 schema 名(排障与点验清单直接引用) */
  readonly schema: string
  /** 该 schema 所在的契约文件 */
  readonly contract: string
  /** 契约声明的**全部**字段名(含可选字段);演示数据不得出现此名单之外的键 */
  readonly keys: readonly string[]
  /** 契约声明的**必填**字段名;演示数据不得缺少其中任何一个 */
  readonly required: readonly string[]
}

/**
 * 编译期比对(`true` = 相等):白名单字段名集合与契约字段名集合完全相等。
 *
 * 只在**具体类型**的声明处套 `Assert`(见各 `*_SHAPE_CHECK`),不把 `Assert` 写进泛型别名体内
 * ——泛型体内的条件类型是延迟求值,`Assert` 的约束会在声明处误报。
 */
export type KeysEqual<T, K extends readonly string[]> = Equals<K[number], keyof T & string>

/** 编译期比对(`true` = 相等):必填白名单集合与契约必填字段集合完全相等 */
export type RequiredEqual<T, K extends readonly string[]> = Equals<K[number], RequiredKeys<T>>

// ── 契约文件路径(与仓库内实际文件一致,点验清单可直接 grep)────────────────────

const TRADE_CONTRACT = 'services/trade/docs/openapi.yaml'
const DELIVERY_CONTRACT = 'services/delivery/docs/openapi.yaml'
const PROD_CONTRACT = 'services/prod/docs/openapi.yaml'

// ── P-09 骑手实时位置 ──────────────────────────────────────────────────────────

export const RIDER_LOCATION_SHAPE = {
  schema: 'RiderRealtimeLocation',
  contract: DELIVERY_CONTRACT,
  keys: ['orderId', 'riderName', 'vehicleType', 'lng', 'lat', 'updatedAt'],
  required: ['orderId', 'lng', 'lat', 'updatedAt'],
} as const satisfies ContractShape

export type RiderLocationShapeCheck = [
  Assert<KeysEqual<RiderRealtimeLocation, typeof RIDER_LOCATION_SHAPE.keys>>,
  Assert<RequiredEqual<RiderRealtimeLocation, typeof RIDER_LOCATION_SHAPE.required>>,
]

// ── P-11 抢购第一步:秒杀扣活动库存 → 一次性凭证 ────────────────────────────────

export const SECKILL_ORDER_RESULT_SHAPE = {
  schema: 'SeckillOrderResult',
  contract: PROD_CONTRACT,
  keys: ['orderId', 'actId', 'seckillVoucher', 'deductStatus', 'remainingStock'],
  required: ['orderId', 'actId', 'seckillVoucher', 'remainingStock'],
} as const satisfies ContractShape

export type SeckillOrderResultShapeCheck = [
  Assert<KeysEqual<SeckillOrderResult, typeof SECKILL_ORDER_RESULT_SHAPE.keys>>,
  Assert<RequiredEqual<SeckillOrderResult, typeof SECKILL_ORDER_RESULT_SHAPE.required>>,
]

// ── P-11 第二步 / P-12 建单 ────────────────────────────────────────────────────

export const ORDER_SUBMIT_RESULT_SHAPE = {
  schema: 'OrderSubmitResult',
  contract: TRADE_CONTRACT,
  keys: ['orderId', 'escrowStatus'],
  required: ['orderId', 'escrowStatus'],
} as const satisfies ContractShape

export type OrderSubmitResultShapeCheck = [
  Assert<KeysEqual<OrderSubmitResult, typeof ORDER_SUBMIT_RESULT_SHAPE.keys>>,
  Assert<RequiredEqual<OrderSubmitResult, typeof ORDER_SUBMIT_RESULT_SHAPE.required>>,
]

// ── P-12 模拟支付 ──────────────────────────────────────────────────────────────

export const PAY_RESULT_SHAPE = {
  schema: 'PayResult',
  contract: TRADE_CONTRACT,
  keys: ['orderId', 'status', 'paidAt', 'simulated'],
  required: ['orderId', 'status', 'paidAt', 'simulated'],
} as const satisfies ContractShape

export type PayResultShapeCheck = [
  Assert<KeysEqual<PayResult, typeof PAY_RESULT_SHAPE.keys>>,
  Assert<RequiredEqual<PayResult, typeof PAY_RESULT_SHAPE.required>>,
]

// ── P-13 订单列表 ──────────────────────────────────────────────────────────────

export const ORDER_PAGE_SHAPE = {
  schema: 'OrderPage',
  contract: TRADE_CONTRACT,
  keys: ['list', 'total', 'page', 'pageSize'],
  required: ['list', 'total', 'page', 'pageSize'],
} as const satisfies ContractShape

export type OrderPageShapeCheck = [
  Assert<KeysEqual<OrderPage, typeof ORDER_PAGE_SHAPE.keys>>,
  Assert<RequiredEqual<OrderPage, typeof ORDER_PAGE_SHAPE.required>>,
]

export const ORDER_ITEM_SHAPE = {
  schema: 'OrderItem',
  contract: TRADE_CONTRACT,
  keys: ['orderId', 'itemName', 'counterpartName', 'totalAmount', 'status', 'createdAt'],
  required: ['orderId', 'totalAmount', 'status', 'createdAt'],
} as const satisfies ContractShape

export type OrderItemShapeCheck = [
  Assert<KeysEqual<OrderItem, typeof ORDER_ITEM_SHAPE.keys>>,
  Assert<RequiredEqual<OrderItem, typeof ORDER_ITEM_SHAPE.required>>,
]

// ── P-13 订单详情(含托管与分账)────────────────────────────────────────────────

export const ORDER_DETAIL_SHAPE = {
  schema: 'OrderDetail',
  contract: TRADE_CONTRACT,
  keys: [
    'orderId',
    'itemId',
    'itemName',
    'buyerName',
    'sellerName',
    'qty',
    'totalAmount',
    'feeRate',
    'status',
    'createdAt',
    'shippedAt',
    'acceptedAt',
  ],
  required: ['orderId', 'itemId', 'qty', 'totalAmount', 'status', 'createdAt'],
} as const satisfies ContractShape

export type OrderDetailShapeCheck = [
  Assert<KeysEqual<OrderDetail, typeof ORDER_DETAIL_SHAPE.keys>>,
  Assert<RequiredEqual<OrderDetail, typeof ORDER_DETAIL_SHAPE.required>>,
]

/** 取消订单的出参与 `OrderDetail` 同形(`OrderView`),复用同一份字段表 */
export type OrderViewShapeCheck = [
  Assert<KeysEqual<OrderView, typeof ORDER_DETAIL_SHAPE.keys>>,
  Assert<RequiredEqual<OrderView, typeof ORDER_DETAIL_SHAPE.required>>,
]

/**
 * 取消订单的出参在契约里叫 `OrderView`,是 `OrderDetail` 的同形别名(类型断言见 `OrderViewShapeCheck`),
 * 字段表因此复用同一份,只换 schema 名 —— 点验清单按契约里的 schema 名引用,不另造字段。
 */
export const ORDER_VIEW_SHAPE: ContractShape = { ...ORDER_DETAIL_SHAPE, schema: 'OrderView' }

export const ESCROW_INFO_SHAPE = {
  schema: 'EscrowInfo',
  contract: TRADE_CONTRACT,
  keys: ['escrowId', 'status', 'amount', 'channelOrderNo'],
  required: ['escrowId', 'status', 'amount'],
} as const satisfies ContractShape

export type EscrowInfoShapeCheck = [
  Assert<KeysEqual<EscrowInfo, typeof ESCROW_INFO_SHAPE.keys>>,
  Assert<RequiredEqual<EscrowInfo, typeof ESCROW_INFO_SHAPE.required>>,
]

export const SPLIT_INFO_SHAPE = {
  schema: 'SplitInfo',
  contract: TRADE_CONTRACT,
  keys: ['splitId', 'goodsAmount', 'feeAmount', 'status'],
  required: [],
} as const satisfies ContractShape

export type SplitInfoShapeCheck = [
  Assert<KeysEqual<SplitInfo, typeof SPLIT_INFO_SHAPE.keys>>,
  Assert<RequiredEqual<SplitInfo, typeof SPLIT_INFO_SHAPE.required>>,
]

export const ORDER_DETAIL_RESULT_SHAPE = {
  schema: 'OrderDetailResult',
  contract: TRADE_CONTRACT,
  keys: ['order', 'escrow', 'split'],
  required: [],
} as const satisfies ContractShape

export type OrderDetailResultShapeCheck = [
  Assert<KeysEqual<OrderDetailResult, typeof ORDER_DETAIL_RESULT_SHAPE.keys>>,
  Assert<RequiredEqual<OrderDetailResult, typeof ORDER_DETAIL_RESULT_SHAPE.required>>,
]

// ── P-13 状态时间轴 ────────────────────────────────────────────────────────────

export const ORDER_EVENT_SHAPE = {
  schema: 'OrderEvent',
  contract: TRADE_CONTRACT,
  keys: ['eventId', 'orderId', 'status', 'actorRole', 'occurredAt', 'note'],
  required: ['eventId', 'orderId', 'status', 'actorRole', 'occurredAt'],
} as const satisfies ContractShape

export type OrderEventShapeCheck = [
  Assert<KeysEqual<OrderEvent, typeof ORDER_EVENT_SHAPE.keys>>,
  Assert<RequiredEqual<OrderEvent, typeof ORDER_EVENT_SHAPE.required>>,
]

export const ORDER_EVENTS_RESULT_SHAPE = {
  schema: 'OrderEventsResult',
  contract: TRADE_CONTRACT,
  keys: ['orderId', 'events'],
  required: ['orderId', 'events'],
} as const satisfies ContractShape

export type OrderEventsResultShapeCheck = [
  Assert<KeysEqual<OrderEventsResult, typeof ORDER_EVENTS_RESULT_SHAPE.keys>>,
  Assert<RequiredEqual<OrderEventsResult, typeof ORDER_EVENTS_RESULT_SHAPE.required>>,
]

export const ACCEPT_RESULT_SHAPE = {
  schema: 'AcceptResult',
  contract: TRADE_CONTRACT,
  keys: ['orderId', 'status', 'action'],
  required: ['orderId', 'status', 'action'],
} as const satisfies ContractShape

export type AcceptResultShapeCheck = [
  Assert<KeysEqual<AcceptResult, typeof ACCEPT_RESULT_SHAPE.keys>>,
  Assert<RequiredEqual<AcceptResult, typeof ACCEPT_RESULT_SHAPE.required>>,
]

// ── P-14 评价:写入在 TRADE,回显走 PROD 聚合 ──────────────────────────────────

export const TRADE_REVIEW_RESULT_SHAPE = {
  schema: 'TradeReviewResult',
  contract: TRADE_CONTRACT,
  keys: ['reviewId'],
  required: ['reviewId'],
} as const satisfies ContractShape

export type TradeReviewResultShapeCheck = [
  Assert<KeysEqual<TradeReviewResult, typeof TRADE_REVIEW_RESULT_SHAPE.keys>>,
  Assert<RequiredEqual<TradeReviewResult, typeof TRADE_REVIEW_RESULT_SHAPE.required>>,
]

export const ITEM_REVIEW_PAGE_SHAPE = {
  schema: 'ItemReviewPage',
  contract: PROD_CONTRACT,
  keys: ['itemId', 'reviewCount', 'positiveRate', 'page', 'pageSize', 'total', 'items'],
  required: ['itemId', 'reviewCount', 'page', 'pageSize', 'total', 'items'],
} as const satisfies ContractShape

export type ItemReviewPageShapeCheck = [
  Assert<KeysEqual<ItemReviewPage, typeof ITEM_REVIEW_PAGE_SHAPE.keys>>,
  Assert<RequiredEqual<ItemReviewPage, typeof ITEM_REVIEW_PAGE_SHAPE.required>>,
]

export const ITEM_REVIEW_VIEW_SHAPE = {
  schema: 'ItemReviewView',
  contract: PROD_CONTRACT,
  keys: ['reviewId', 'orderId', 'rating', 'content', 'buyerNameMasked', 'createdAt'],
  required: ['reviewId', 'orderId', 'rating', 'content', 'buyerNameMasked', 'createdAt'],
} as const satisfies ContractShape

export type ItemReviewViewShapeCheck = [
  Assert<KeysEqual<ItemReviewView, typeof ITEM_REVIEW_VIEW_SHAPE.keys>>,
  Assert<RequiredEqual<ItemReviewView, typeof ITEM_REVIEW_VIEW_SHAPE.required>>,
]

/**
 * 演示数据用到的全部字段表(单测按这张表逐类比对,顺序与上面声明一致)。
 */
export const DEMO_CONTRACT_SHAPES: readonly ContractShape[] = [
  ENVELOPE_SHAPE,
  RIDER_LOCATION_SHAPE,
  SECKILL_ORDER_RESULT_SHAPE,
  ORDER_SUBMIT_RESULT_SHAPE,
  PAY_RESULT_SHAPE,
  ORDER_PAGE_SHAPE,
  ORDER_ITEM_SHAPE,
  ORDER_DETAIL_SHAPE,
  ORDER_VIEW_SHAPE,
  ESCROW_INFO_SHAPE,
  SPLIT_INFO_SHAPE,
  ORDER_DETAIL_RESULT_SHAPE,
  ORDER_EVENT_SHAPE,
  ORDER_EVENTS_RESULT_SHAPE,
  ACCEPT_RESULT_SHAPE,
  TRADE_REVIEW_RESULT_SHAPE,
  ITEM_REVIEW_PAGE_SHAPE,
  ITEM_REVIEW_VIEW_SHAPE,
]
