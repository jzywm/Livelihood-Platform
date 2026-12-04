/**
 * trade 服务端点模块(openspec/changes/add-frontend-api-layer 任务 3.9)。
 *
 * 覆盖 `services/trade/docs/openapi.yaml` 的 19 个前端 operation,一个 operation 一个具名导出
 * 异步函数;函数名由 `src/internal/naming.ts` 的 `deriveEndpointNames` 按「方法 + 路径」机械
 * 派生(design.md D3,`nameOverrides` 保持为空),本文件不另写一份「路径 → 函数名」映射表:
 *
 *   GET    /trade/orders                              listOrders
 *   POST   /trade/orders                              createOrders
 *   GET    /trade/orders/{orderId}                    getOrders
 *   POST   /trade/orders/{orderId}/pay                createOrdersPay
 *   POST   /trade/orders/{orderId}/cancel             cancelOrders
 *   GET    /trade/orders/{orderId}/events             getOrdersEvents
 *   POST   /trade/orders/{orderId}/ship               shipOrders
 *   POST   /trade/orders/{orderId}/accept             acceptOrders
 *   POST   /trade/orders/{orderId}/refund             createOrdersRefund
 *   POST   /trade/orders/{orderId}/dispute            disputeOrders
 *   GET    /trade/disputes/{disputeId}                getDisputes
 *   POST   /trade/orders/{orderId}/return             returnOrders
 *   POST   /trade/returns/{returnId}/review           reviewReturns
 *   POST   /trade/returns/{returnId}/ship-back        shipBackReturns
 *   POST   /trade/orders/{orderId}/review             reviewOrders
 *   POST   /trade/home-service                        createHomeService
 *   GET    /trade/home-services                       listHomeServices
 *   POST   /trade/home-services/{orderId}/accept      acceptHomeServices
 *   POST   /trade/order/age-check                     ageCheckOrder
 *
 * 调用契约(spec「接口端点模块的组织与调用契约」):
 * - 入参/出参类型全部取自生成物:`ApiData<'/path', 'method'>` / `ApiBody<'/path', 'method'>`
 *   与 `trade.paths[...]`,不手写同形 DTO;
 * - 一律经 `request()` 发请求(唯一数据访问层),不自带第二套传输、判码或错误处理;
 * - GET 用 `query`、写操作用 `body`;路径参数手工拼进 URL(契约路径里的 `{param}` 只是类型键);
 * - 返回值是 `request()` 已解包的 `Envelope.data`(design.md D4),调用方不再判 `code`。
 *
 * 幂等(design.md D7 / `src/idempotency.ts`;`complete-trade-service` 1.2/1.6):本服务在契约里声明
 * `Idempotency-Key` 的写操作有 `POST /trade/orders`(slug `trade.order`)与
 * `POST /trade/orders/{orderId}/review`、`/cancel`、`/accept`(slug `trade.review` / `trade.cancel` /
 * `trade.accept`,键作用域 `orderId + operation`)。这四条必须由意图层给键并原样透传,
 * 端点函数不生成兜底键;`.../refund`(拒收退款)契约未声明表头(且属裁剪版不实现),
 * 仅在调用方给出时透传。
 */

import type { trade } from '../../generated'
import type { ApiBody, ApiData } from '../../internal'
import { request } from '../../request'

/**
 * 本服务的契约命名空间随端点函数一起从包根导出(complete-miniprogram-consumer 7.1):
 * 端侧写 `import type { trade } from '@minsheng/api-client'`,再取 `trade.components` /
 * `trade.paths`,不再深导入 `src/generated/trade`。
 */
export type * from '../../generated/trade'

/** 本服务的契约 `paths` 类型(端点函数 Path 参数的来源;服务前缀 trade 已含在其中) */
export type ContractPaths = trade.paths

/**
 * 资金类写操作的调用选项。
 *
 * 键由意图层(`src/idempotency.ts` 的 `newIdempotencyKey`)生成并原样透传,重试时复用同一键;
 * 端点函数不生成兜底键——每次重试换新键会把资金类写操作变成第二笔。
 */
export interface TradeWriteOptions {
  /** 幂等键(形态 `<场景 slug>:<uuid v4>`),缺省时按传输层既有规则处理 */
  readonly idempotencyKey?: string
}

// ── 查询参数类型:一律取生成物,不另写 DTO ──────────────────────────────────────

/** GET /trade/orders 的查询参数(分页 + 订单状态筛选),类型取自生成物 */
type OrderListQuery = NonNullable<trade.paths['/trade/orders']['get']['parameters']['query']>

/** GET /trade/home-services 的查询参数(分页 + 服务单状态筛选),类型取自生成物 */
type HomeServiceListQuery = NonNullable<
  trade.paths['/trade/home-services']['get']['parameters']['query']
>

// ── 担保交易订单(T-11)────────────────────────────────────────────────────────

/** 订单列表:买家(采购/消费)与卖家(供货/收款)按角色自动过滤,按状态筛选,分页。 */
export const listOrders = (query: OrderListQuery = {}): Promise<ApiData<'/trade/orders', 'get'>> =>
  request<ApiData<'/trade/orders', 'get'>>('/trade/orders', { method: 'GET', query })

/**
 * 担保下单:货款进第三方持牌通道托管,平台不沉淀、不做二清。
 *
 * 契约强制 `Idempotency-Key`,重复提交按 3008 返回原订单,故键必须由意图层给出并透传;
 * 通道失败/超时(4002)重试时复用同一键。
 */
export const createOrders = (
  body: ApiBody<'/trade/orders', 'post'>,
  options: TradeWriteOptions = {},
): Promise<ApiData<'/trade/orders', 'post'>> =>
  request<ApiData<'/trade/orders', 'post'>>('/trade/orders', {
    method: 'POST',
    body,
    idempotencyKey: options.idempotencyKey,
  })

/** 订单详情(订单 + 托管 + 分账状态聚合):仅交易双方/监管可见,`orderId` 是路径参数。 */
export const getOrders = (orderId: string): Promise<ApiData<'/trade/orders/{orderId}', 'get'>> =>
  request<ApiData<'/trade/orders/{orderId}', 'get'>>(`/trade/orders/${orderId}`, {
    method: 'GET',
  })

/**
 * 模拟支付(待付款 → 已付款)【本期新增 · 来源 TRD-7 / D20/D6】:
 * POST /trade/orders/{orderId}/pay。
 *
 * 本期为模拟支付(D20):不接三方通道、不做回调验签,响应以 `simulated=true` 显式标记;
 * 请求体为空——支付参数(通道 / 金额 / 流水号)一律由服务端按订单生成,不接受前端自报。
 * 状态机 `PENDING_PAYMENT → PAID`;**已 `PAID` 重复调用按幂等成功返回**(D6),回首次相同的
 * `paidAt` 且不改写时间;其他状态(`SHIPPED` / `PENDING_ACCEPTANCE` / `COMPLETED` / `REFUNDING` /
 * `REFUNDED` / `DISPUTING` / `CLOSED`)→ 3007(422),非本人 → 2002(403),订单不存在 → 3006(404),
 * 均由 `request()` 统一抛 `ApiError`,本函数不判码。
 *
 * 派生器对 `POST /trade/orders/{orderId}/pay` 取不到动作段(`pay` 不在 `ACTION_SEGMENTS`),
 * 按 `create*` 兜底得 `createOrdersPay`;语义上更贴近 `payOrders`,与 `refundOrders` 候选一并
 * 登记在任务书 NEEDS,本文件不自行改名。契约 `/pay` 未声明 `Idempotency-Key`(幂等由订单状态机保证);
 * 本端点不自造幂等键:调用方传入则原样透传,缺省时由传输层按既有规则兜底生成。
 */
export const createOrdersPay = (
  orderId: string,
  options: TradeWriteOptions = {},
): Promise<ApiData<'/trade/orders/{orderId}/pay', 'post'>> =>
  request<ApiData<'/trade/orders/{orderId}/pay', 'post'>>(`/trade/orders/${orderId}/pay`, {
    method: 'POST',
    idempotencyKey: options.idempotencyKey,
  })

/**
 * 取消未支付订单(待付款 → 已关闭)【本期新增 · TRD-8 / D20】:
 * POST /trade/orders/{orderId}/cancel。
 *
 * 仅 `PENDING_PAYMENT` 可取消,成功后 `status` 固定为 `CLOSED`;库存回补由服务端异步执行,
 * 响应不含回补结果,库存以商品/SKU 查询接口为准。非本人 → 2002,订单不存在 → 3006,
 * 非待付款状态(含重复取消)→ 3007,均由 `request()` 统一抛 `ApiError`。无请求体。
 *
 * 契约要求 `Idempotency-Key`(键作用域 `orderId + operation`,`complete-trade-service` 1.2),
 * 同键重放返回首次结果、不写第二次时间轴事件;键由意图层给出并原样透传。
 */
export const cancelOrders = (
  orderId: string,
  options: TradeWriteOptions = {},
): Promise<ApiData<'/trade/orders/{orderId}/cancel', 'post'>> =>
  request<ApiData<'/trade/orders/{orderId}/cancel', 'post'>>(
    `/trade/orders/${orderId}/cancel`,
    { method: 'POST', idempotencyKey: options.idempotencyKey },
  )

/**
 * 订单事件时间轴(状态机可视化)【本期新增 · TRD-9 / D20】:
 * GET /trade/orders/{orderId}/events。
 *
 * 返回全部状态事件、按 `occurredAt` 升序;每条必带 `eventId` / `status` / `actorRole` /
 * `occurredAt`,`note` 可空(系统动作写原因)。无事件时 `events` 为空数组。仅交易双方/监管可见
 * (2002),订单不存在 → 3006。
 */
export const getOrdersEvents = (
  orderId: string,
): Promise<ApiData<'/trade/orders/{orderId}/events', 'get'>> =>
  request<ApiData<'/trade/orders/{orderId}/events', 'get'>>(`/trade/orders/${orderId}/events`, {
    method: 'GET',
  })

/** 卖家发货(已付款 → 已发货):非已付款状态由服务端以 3007 拒绝。 */
export const shipOrders = (
  orderId: string,
  body: ApiBody<'/trade/orders/{orderId}/ship', 'post'>,
): Promise<ApiData<'/trade/orders/{orderId}/ship', 'post'>> =>
  request<ApiData<'/trade/orders/{orderId}/ship', 'post'>>(`/trade/orders/${orderId}/ship`, {
    method: 'POST',
    body,
  })

/**
 * 到货验收(48h 内可部分/全额拒收):`action` 为 `RELEASE`(放款给卖方)或 `REFUND`(退回买家),
 * 属资金流向写操作,契约已声明 `Idempotency-Key`(`complete-trade-service` 1.2,键作用域
 * `orderId + operation`),故接受并透传幂等键;同键重放返回首次结果、不重复写事件与托管变更。
 */
export const acceptOrders = (
  orderId: string,
  body: ApiBody<'/trade/orders/{orderId}/accept', 'post'>,
  options: TradeWriteOptions = {},
): Promise<ApiData<'/trade/orders/{orderId}/accept', 'post'>> =>
  request<ApiData<'/trade/orders/{orderId}/accept', 'post'>>(`/trade/orders/${orderId}/accept`, {
    method: 'POST',
    body,
    idempotencyKey: options.idempotencyKey,
  })

/**
 * 拒收退款(资金回退给买家)。
 *
 * 派生器对 `POST /trade/orders/{orderId}/refund` 取不到动作段(`refund` 不在
 * `ACTION_SEGMENTS`),按 `create*` 兜底得 `createOrdersRefund`;语义不自然但属既定派生规则,
 * 候选覆写 `refundOrders` 已登记在交付 NEEDS,本文件不自行改名。
 */
export const createOrdersRefund = (
  orderId: string,
  body: ApiBody<'/trade/orders/{orderId}/refund', 'post'>,
  options: TradeWriteOptions = {},
): Promise<ApiData<'/trade/orders/{orderId}/refund', 'post'>> =>
  request<ApiData<'/trade/orders/{orderId}/refund', 'post'>>(`/trade/orders/${orderId}/refund`, {
    method: 'POST',
    body,
    idempotencyKey: options.idempotencyKey,
  })

// ── 争议与仲裁(T-15)─────────────────────────────────────────────────────────

/** 发起争议(状态进入 `DISPUTING`,冻结分账);`claim` 为必填诉求。 */
export const disputeOrders = (
  orderId: string,
  body: ApiBody<'/trade/orders/{orderId}/dispute', 'post'>,
): Promise<ApiData<'/trade/orders/{orderId}/dispute', 'post'>> =>
  request<ApiData<'/trade/orders/{orderId}/dispute', 'post'>>(`/trade/orders/${orderId}/dispute`, {
    method: 'POST',
    body,
  })

/** 争议详情与仲裁结论公示;`disputeId` 是路径参数(契约里的 `{disputeId}` 只是类型键)。 */
export const getDisputes = (
  disputeId: string,
): Promise<ApiData<'/trade/disputes/{disputeId}', 'get'>> =>
  request<ApiData<'/trade/disputes/{disputeId}', 'get'>>(`/trade/disputes/${disputeId}`, {
    method: 'GET',
  })

// ── 退货(D-04)───────────────────────────────────────────────────────────────

/** 退货申请(验收通过后):返回待商家审核的退货单号,状态 `PENDING_REVIEW`。 */
export const returnOrders = (
  orderId: string,
  body: ApiBody<'/trade/orders/{orderId}/return', 'post'>,
): Promise<ApiData<'/trade/orders/{orderId}/return', 'post'>> =>
  request<ApiData<'/trade/orders/{orderId}/return', 'post'>>(`/trade/orders/${orderId}/return`, {
    method: 'POST',
    body,
  })

/** 商家审核退货(通过 / 驳回);`returnId` 是路径参数。 */
export const reviewReturns = (
  returnId: string,
  body: ApiBody<'/trade/returns/{returnId}/review', 'post'>,
): Promise<ApiData<'/trade/returns/{returnId}/review', 'post'>> =>
  request<ApiData<'/trade/returns/{returnId}/review', 'post'>>(
    `/trade/returns/${returnId}/review`,
    { method: 'POST', body },
  )

/** 买家寄回 / 上门取回确认(状态落 `RETURNED`);`returnId` 是路径参数。 */
export const shipBackReturns = (
  returnId: string,
  body: ApiBody<'/trade/returns/{returnId}/ship-back', 'post'>,
): Promise<ApiData<'/trade/returns/{returnId}/ship-back', 'post'>> =>
  request<ApiData<'/trade/returns/{returnId}/ship-back', 'post'>>(
    `/trade/returns/${returnId}/ship-back`,
    { method: 'POST', body },
  )

// ── 交易互评(T-13)───────────────────────────────────────────────────────────

/**
 * 交易互评(评分 + 评价内容 + 可选证据),信用联动;`orderId` 是路径参数。
 *
 * 契约要求 `Idempotency-Key`(`complete-trade-service` 1.2,键作用域 `orderId + operation`):
 * 同键重放返回首次结果,该方评价行仍为 1 条、不重复写评价与信用事件;键由意图层给出并原样透传。
 */
export const reviewOrders = (
  orderId: string,
  body: ApiBody<'/trade/orders/{orderId}/review', 'post'>,
  options: TradeWriteOptions = {},
): Promise<ApiData<'/trade/orders/{orderId}/review', 'post'>> =>
  request<ApiData<'/trade/orders/{orderId}/review', 'post'>>(`/trade/orders/${orderId}/review`, {
    method: 'POST',
    body,
    idempotencyKey: options.idempotencyKey,
  })

// ── 上门服务(T-23)───────────────────────────────────────────────────────────

/** 上门服务预约(家政/维修等):服务类型不存在由服务端以 3006 拒绝,返回待接单服务单号。 */
export const createHomeService = (
  body: ApiBody<'/trade/home-service', 'post'>,
): Promise<ApiData<'/trade/home-service', 'post'>> =>
  request<ApiData<'/trade/home-service', 'post'>>('/trade/home-service', {
    method: 'POST',
    body,
  })

/** 上门服务单列表:消费者(我的预约)与服务方(待接单/进行中)按角色过滤,分页。 */
export const listHomeServices = (
  query: HomeServiceListQuery = {},
): Promise<ApiData<'/trade/home-services', 'get'>> =>
  request<ApiData<'/trade/home-services', 'get'>>('/trade/home-services', { method: 'GET', query })

/** 服务方接单(仅服务方角色;已接单由服务端以 3007 拒绝);无请求体。 */
export const acceptHomeServices = (
  orderId: string,
): Promise<ApiData<'/trade/home-services/{orderId}/accept', 'post'>> =>
  request<ApiData<'/trade/home-services/{orderId}/accept', 'post'>>(
    `/trade/home-services/${orderId}/accept`,
    { method: 'POST' },
  )

// ── 未成年人下单拦截(A-09)──────────────────────────────────────────────────

/** 未成年人下单拦截校验:不通过时 `allowed=false` 并给 `reason`,由页面阻断下单。 */
export const ageCheckOrder = (
  body: ApiBody<'/trade/order/age-check', 'post'>,
): Promise<ApiData<'/trade/order/age-check', 'post'>> =>
  request<ApiData<'/trade/order/age-check', 'post'>>('/trade/order/age-check', {
    method: 'POST',
    body,
  })