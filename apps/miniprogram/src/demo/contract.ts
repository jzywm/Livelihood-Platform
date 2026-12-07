/**
 * 演示数据的契约字段表(任务 2.1/2.2;spec「契约导出的演示数据与标注」;design.md D2)。
 *
 * 为什么这算「契约导出」而不是手写 fixture:
 * 1. 出参类型的唯一来源是端点函数的调用方可见类型 `ApiData<契约路径, 方法>`
 *    ——它由 `packages/api-client/src/generated/*.d.ts` 从 `services/*\/docs/openapi.yaml` 生成,
 *    本文件不写第二套 DTO,也不新增同形类型;
 * 2. 每个演示数据块在 `data.ts` 用显式返回类型声明:多字段 / 缺必填字段 / 类型不符
 *    在 `tsc` 阶段就报错;
 * 3. 字段名白名单 `keys` 与必填白名单 `required` 用 `AssertShape` 与契约类型做**双向类型断言**:
 *    契约新增字段而白名单没跟上(或白名单多写一个字段)时,`tsc` 直接失败;
 * 4. 运行时再由单测把白名单与演示数据逐字段比对:缺字段、多字段都报错
 *    (见 `contract.spec.ts`)。
 *
 * 覆盖面(design D2):演示通道只覆盖 DELIVERY 的两个 operation,字段表也只保留它们的 schema:
 * `RiderRealtimeLocation`(实时位置)、`TrackResult` / `TrackPoint`(历史轨迹 + 每点 `hash`)。
 * TRADE / PROD 已落地、不再有演示数据,原先为 P-11/P-12/P-13/P-14 写的字段表随路由一并删除。
 * `OrderDetail` 表单独保留给页面侧的契约字段参考(任务 2.1 的收尾口径),不进入演示字段表清单。
 */

import type { ApiData, components } from '@minsheng/api-client'

// ── 契约出参类型:一律取端点函数的调用方可见类型(不手写同形 DTO)────────────────

/** P-09 `GET /delivery/orders/{orderId}/rider-location` 的 `Envelope.data` */
export type RiderRealtimeLocation = ApiData<'/delivery/orders/{orderId}/rider-location', 'get'>

/** P-09 `GET /delivery/orders/{orderId}/track` 的 `Envelope.data`(轨迹点 + 存证哈希) */
export type TrackResult = ApiData<'/delivery/orders/{orderId}/track', 'get'>

/** 一个轨迹点(契约 `TrackPoint`:坐标 + 时间 + 可选存证哈希) */
export type TrackPoint = TrackResult['points'][number]

/** P-13 `GET /trade/orders/{orderId}` 的出参(订单 + 托管 + 分账聚合;演示通道已不覆盖) */
export type OrderDetailResult = ApiData<'/trade/orders/{orderId}', 'get'>

/** 订单详情(给页面侧 / 字段表校对用,不属于 P-09 演示数据) */
export type OrderDetail = NonNullable<OrderDetailResult['order']>

/** 取消订单的出参与 `OrderDetail` 同形(契约 `OrderView` 是 `OrderDetail` 的别名) */
export type OrderView = ApiData<'/trade/orders/{orderId}/cancel', 'post'>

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

const DELIVERY_CONTRACT = 'services/delivery/docs/openapi.yaml'
const TRADE_CONTRACT = 'services/trade/docs/openapi.yaml'

// ── P-09 骑手实时位置 ──────────────────────────────────────────────────────────

/**
 * 骑手实时位置字段表。
 *
 * `dropoff`(`{detail,lng,lat}`,可空)与 `distanceMeters`(整数,可空)是契约 v1.4.0 新增的
 * **可选**字段:只进 `keys`、不进 `required`——旧演示样本不带这两个字段仍算契约同形,
 * 但契约一旦新增字段而这里没跟上,`KeysEqual` 会在 `tsc` 阶段直接失败。
 */
export const RIDER_LOCATION_SHAPE = {
  schema: 'RiderRealtimeLocation',
  contract: DELIVERY_CONTRACT,
  keys: [
    'orderId',
    'riderName',
    'vehicleType',
    'lng',
    'lat',
    'updatedAt',
    'dropoff',
    'distanceMeters',
  ],
  required: ['orderId', 'lng', 'lat', 'updatedAt'],
} as const satisfies ContractShape

export type RiderLocationShapeCheck = [
  Assert<KeysEqual<RiderRealtimeLocation, typeof RIDER_LOCATION_SHAPE.keys>>,
  Assert<RequiredEqual<RiderRealtimeLocation, typeof RIDER_LOCATION_SHAPE.required>>,
]

// ── P-09 历史轨迹:轨迹点 + 每点存证哈希 ───────────────────────────────────────

export const TRACK_POINT_SHAPE = {
  schema: 'TrackPoint',
  contract: DELIVERY_CONTRACT,
  keys: ['lng', 'lat', 'at', 'hash'],
  required: ['lng', 'lat', 'at'],
} as const satisfies ContractShape

export type TrackPointShapeCheck = [
  Assert<KeysEqual<TrackPoint, typeof TRACK_POINT_SHAPE.keys>>,
  Assert<RequiredEqual<TrackPoint, typeof TRACK_POINT_SHAPE.required>>,
]

export const TRACK_RESULT_SHAPE = {
  schema: 'TrackResult',
  contract: DELIVERY_CONTRACT,
  keys: ['orderId', 'points', 'hash', 'chainHead', 'chainTail', 'nextCursor', 'hasMore'],
  required: ['orderId', 'points', 'hasMore'],
} as const satisfies ContractShape

export type TrackResultShapeCheck = [
  Assert<KeysEqual<TrackResult, typeof TRACK_RESULT_SHAPE.keys>>,
  Assert<RequiredEqual<TrackResult, typeof TRACK_RESULT_SHAPE.required>>,
]

// ── TRADE 订单详情字段表(不属演示覆盖;保留给页面侧参考 + 防契约漂移)────────────

/**
 * 订单详情字段表(`OrderDetail`)。
 *
 * `deliveryOrderId` 来自 `wire-trade-delivery` 口径 **C-20**:DELIVERY 建单后回写的只读单号,
 * 未建单（历史订单 / 未带收货坐标 / 供应商未登记取货点 / DELIVERY 不可用）时为 `null`,
 * 契约明确 MUST NOT 用交易单号或空串兜底。它可空,故只进 `keys`、不进 `required`。
 */
export const ORDER_DETAIL_SHAPE = {
  schema: 'OrderDetail',
  contract: TRADE_CONTRACT,
  keys: [
    'orderId',
    'itemId',
    'itemName',
    'buyerName',
    'sellerName',
    'receiverName',
    'receiverPhone',
    'receiverAddress',
    'qty',
    'totalAmount',
    'feeRate',
    'status',
    'createdAt',
    'shippedAt',
    'acceptedAt',
    'deliveryOrderId',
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
 * 演示数据用到的全部字段表(单测按这张表逐类比对)。
 * 只列演示通道真正覆盖的 schema;`ORDER_DETAIL_SHAPE` 不在此列。
 */
export const DEMO_CONTRACT_SHAPES: readonly ContractShape[] = [
  ENVELOPE_SHAPE,
  RIDER_LOCATION_SHAPE,
  TRACK_POINT_SHAPE,
  TRACK_RESULT_SHAPE,
]
