/**
 * P-12 下单确认取数(任务 3.2;R8:取数逻辑在本文件,`.vue` 只装配)。
 *
 * 四条契约 operation(docs/02-页面接口映射.md §十一 P-12):
 * - 商品主信息:`GET /prod/items/{itemId}` → `ItemDetailResult`(展示商品名与供应商);
 * - 规格与价格:`GET /prod/items/{itemId}/skus` → `SkuList`(`price` 为字符串小数,原样展示);
 * - 建单:`POST /trade/orders` → `OrderSubmitResult`(**必须带 `Idempotency-Key`**);
 * - 订单详情:`GET /trade/orders/{orderId}` → `OrderDetailResult`(取服务端 `totalAmount`,前端不重算);
 * - 模拟支付:`POST /trade/orders/{orderId}/pay` → `PayResult`(`simulated` 固定 true)。
 *
 * 唯一请求出口是 `@minsheng/api-client` 的端点函数(内部走统一 `request`),本页 MUST NOT
 * 直接调用小程序原生请求 API。类型取端点函数的调用方可见类型,不手写同形 DTO。
 *
 * 幂等:R14 要求复用 `@minsheng/api-client` 的既有能力。建单键的**生成与复用判定在
 * `confirm-page.ts`**(`createIntentKeyState` / `nextKeyState` / `rotate`);本文件只负责把
 * 调用方给出的键原样透传给 `trade.createOrders`,不在传输层另生成兜底键——每次重试换新键
 * 会把同一笔下单变成第二张订单。
 */

import { prod, trade } from '@minsheng/api-client'

/** 契约 `ItemDetailResult`(services/prod/docs/openapi.yaml:1054-1061) */
export type ItemDetailResult = Awaited<ReturnType<typeof prod.getItems>>

/** 契约 `ItemDetail`(同上:954-1012) */
export type ItemDetail = NonNullable<ItemDetailResult['item']>

/** 契约 `SkuList`(同上:1092-1107) */
export type SkuList = Awaited<ReturnType<typeof prod.getItemsSkus>>

/** 契约 `SkuView`(同上:1062-1091);`price` 为字符串小数 */
export type SkuView = SkuList['skus'][number]

/** 建单请求体 `OrderCreateRequest`(services/trade/docs/openapi.yaml:932-959) */
export type OrderCreateBody = Parameters<typeof trade.createOrders>[0]

/** 契约 `OrderSubmitResult`(同上:960-969) */
export type OrderSubmitResult = Awaited<ReturnType<typeof trade.createOrders>>

/** 契约 `OrderDetailResult`(同上:1110-1119) */
export type OrderDetailResult = Awaited<ReturnType<typeof trade.getOrders>>

/** 契约 `OrderDetail`(同上:1019-1065);`totalAmount` 为 number,是唯一金额口径 */
export type OrderDetail = NonNullable<OrderDetailResult['order']>

/** 契约 `PayResult`(同上:1120-1145);`simulated` 在契约里固定 true */
export type PayResult = Awaited<ReturnType<typeof trade.createOrdersPay>>

/** 路径参数编码:只编码契约路径段,页面不二次改名 */
export const encodeItemId = (itemId: string): string => encodeURIComponent(itemId)

/** 路径参数编码(订单号同样按单段编码,避免特殊字符打断路径) */
export const encodeOrderId = (orderId: string): string => encodeURIComponent(orderId)

/** 商品主信息 + 供应商聚合 */
export const fetchItemDetail = (itemId: string): Promise<ItemDetailResult> =>
  prod.getItems(encodeItemId(itemId))

/** 规格与价格(全量、不分页) */
export const fetchItemSkus = (itemId: string): Promise<SkuList> =>
  prod.getItemsSkus(encodeItemId(itemId))

/**
 * 建单:键由意图层给出并原样透传,重试复用同一键(R14)。
 * 请求体含契约必填的 `itemId` + `qty` 与本页采集的收货信息三项
 * (`receiverName` / `receiverPhone` / `receiverAddress`;P-33:无 `skuId`)。
 */
export const createOrder = (
  body: OrderCreateBody,
  idempotencyKey: string,
): Promise<OrderSubmitResult> => trade.createOrders(body, { idempotencyKey })

/** 订单详情:取服务端 `totalAmount` 作为页面金额,前端不按单价 × 数量重算 */
export const fetchOrderDetail = (orderId: string): Promise<OrderDetailResult> =>
  trade.getOrders(encodeOrderId(orderId))

/** 模拟支付:请求体为空,支付参数由服务端按订单生成(契约 /pay 无请求体) */
export const payOrder = (orderId: string): Promise<PayResult> =>
  trade.createOrdersPay(encodeOrderId(orderId))
