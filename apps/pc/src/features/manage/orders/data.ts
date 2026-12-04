/**
 * 经营端「订单处理」数据注入模块(openspec 变更 add-manage-backoffice-pages · 任务 1.2;
 * spec Requirement「订单处理」、design.md D1 / D2 / D6 / D8)。
 *
 * 取数只经端点函数(TRADE 订单列表 / 详情 / 状态时间轴),页面不直连 `request()`(D2):
 * - 列表:`trade.listOrders` + `useApiPagedQuery`,按状态筛选、地址栏页码受控;
 * - 详情:`trade.getOrders`;状态时间轴:`trade.getOrdersEvents`(TRD-9)。
 *
 * 写操作与幂等(design.md D6;complete-trade-service 1.2 / 1.6 已把契约补齐):
 * - 取消 / 验收两个动作都由页面经 `useIntentKey` 取键(D6),页面不自行生成键;
 * - 契约对 `POST /trade/orders/{orderId}/cancel` 与 `/accept` 均已声明 `Idempotency-Key`
 *   (`$ref` 到 `_common`,键作用域 `orderId + operation`),`packages/api-client` 的
 *   `cancelOrders` / `acceptOrders` 都接受 `{ idempotencyKey }` 并原样透传为请求头;
 *   因此本模块两个写函数都把键作为必填参数透传,不生成兜底键、不绕过端点层;
 * - 发货(契约未声明键)不接收键;3007(订单非待付款 / 重复取消)= 订单状态已变更,
 *   页面刷新列表后不提示成功(D8)。
 *
 * 签名约定(六个经营端数据模块一致):
 * - 读:`useXxx(...)` → `UseApiPagedQueryResult<T>` / `UseApiQueryResult<T>`;
 * - 写:`xxx...(..., intentKey: string)`(契约要求键的写操作)或 `xxx(..., body)`(不要求键的写操作)。
 */
import { useEffect, useMemo } from 'react'
import { trade as tradeApi } from '@minsheng/api-client'
import type { trade } from '@minsheng/api-client/src/generated'
import {
  queryKeys,
  useApiPagedQuery,
  useApiQuery,
  withQueryParams,
} from '../../../query'
import type {
  QueryKeyParams,
  UseApiPagedQueryResult,
  UseApiQueryResult,
} from '../../../query'

/** 订单列表条目(生成物 `OrderItem`) */
export type OrderListItem = trade.components['schemas']['OrderItem']

/** 订单分页结构(`OrderPage` = `PageResult` + `list`) */
export type OrderListPage = trade.components['schemas']['OrderPage']

/** 订单状态(9 值状态机;动作可用性由页面按状态判定) */
export type OrderStatus = trade.components['schemas']['OrderStatus']

/**
 * 每页条数:页面密度取值(与其他经营端列表页一致,取查询层缺省 20),
 * 不是契约值;契约只约束上限 100(由查询层收敛)。
 */
export const ORDER_PAGE_SIZE = 20

/** 订单详情聚合(订单 + 托管 + 分账) */
export type OrderDetail = trade.components['schemas']['OrderDetailResult']

/** 订单状态事件时间轴(TRD-9) */
export type OrderEvents = trade.components['schemas']['OrderEventsResult']

/** 取消订单的出参(契约 `OrderView`,取消成功后 `status` 固定为 `CLOSED`) */
export type OrderCancelResult = trade.components['schemas']['OrderView']

/** 发货请求体 / 结果(ShipRequest / ShipResult) */
export type OrderShipRequest = trade.components['schemas']['ShipRequest']
export type OrderShipResult = trade.components['schemas']['ShipResult']

/** 验收请求体 / 结果(AcceptRequest / AcceptResult) */
export type OrderAcceptRequest = trade.components['schemas']['AcceptRequest']
export type OrderAcceptResult = trade.components['schemas']['AcceptResult']

/**
 * 状态时间轴查询键：任务 7.1 已把 `getOrdersEvents` 登记进 `query/keys.ts`
 * （`queryKeys.trade.getOrdersEvents`，键根 = `['trade', 'getOrdersEvents']`），
 * 本文件直接引用常量，不再用 `endpointQueryKey` 现场派生等价键。
 */
const orderEventsKeyRoot = queryKeys.trade.getOrdersEvents

/**
 * 订单列表取数入参:字段与 TRADE 订单列表 query 参数一一对应。
 * `page` / `pageSize` 由页面从地址栏解析后传入。
 */
export interface OrderListParams {
  /** 订单状态筛选(缺省即不筛) */
  readonly status?: OrderStatus
  /** 页码(从 1 开始,受控值) */
  readonly page: number
  /** 每页条数(页面给,上限 100) */
  readonly pageSize: number
}

/** 空页判定:本页没有订单是「空」态 */
const isEmptyOrderPage = (payload: OrderListPage): boolean => (payload.list?.length ?? 0) === 0

/**
 * 订单列表查询(本模块唯一的分页取数入口)。
 *
 * 筛选指纹只含 `status`(页码并入指纹会让翻页被当成筛选变化而重置页码);
 * 地址栏 `page` 与查询层内部页码对齐,翻页 / 刷新 / 前进后退只有一份页码真相。
 */
export function useOrdersQuery(params: OrderListParams): UseApiPagedQueryResult<OrderListPage> {
  const { status, page, pageSize } = params

  const filters = useMemo<QueryKeyParams>(() => ({ status }), [status])

  const result = useApiPagedQuery<OrderListPage>({
    queryKey: queryKeys.trade.listOrders,
    query: ({ page: requestPage, pageSize: requestPageSize }) =>
      tradeApi.listOrders({ page: requestPage, pageSize: requestPageSize, status }),
    params: filters,
    pageSize,
    initialPage: page,
    isEmpty: isEmptyOrderPage,
  })

  const { page: currentPage, setPage } = result

  useEffect(() => {
    if (currentPage !== page) setPage(page)
  }, [currentPage, page, setPage])

  return result
}

/** 订单详情查询;`orderId` 为空时不发请求(避免 `/trade/orders/` 这种无意义地址) */
export function useOrderDetail(orderId: string): UseApiQueryResult<OrderDetail> {
  return useApiQuery<OrderDetail>({
    queryKey: withQueryParams(queryKeys.trade.getOrders, { orderId }),
    query: () => tradeApi.getOrders(orderId),
    enabled: orderId !== '',
  })
}

/** 订单状态时间轴查询(TRD-9);`orderId` 为空时不发请求 */
export function useOrderEvents(orderId: string): UseApiQueryResult<OrderEvents> {
  return useApiQuery<OrderEvents>({
    queryKey: withQueryParams(orderEventsKeyRoot, { orderId }),
    query: () => tradeApi.getOrdersEvents(orderId),
    enabled: orderId !== '',
  })
}

/**
 * 取消未支付订单(写操作):`POST /trade/orders/{orderId}/cancel`。
 *
 * 契约只允许 `PENDING_PAYMENT` 取消,成功后状态固定 `CLOSED`,库存回补由服务端异步执行;
 * 服务端拒绝(3007 / 2002 / 3006)由 `request()` 统一抛 `ApiError`,本函数不判码。
 *
 * 契约已声明 `Idempotency-Key`(complete-trade-service 1.2,键作用域 `orderId + operation`):
 * `intentKey` 由 `useIntentKey` 给出并经 `cancelOrders` 透传为请求头,同键重放返回首次结果、
 * 不重复写时间轴事件;本函数**不生成兜底键**,重试必须复用同一把键。
 */
export function cancelOrder(
  orderId: string,
  intentKey: string,
): Promise<OrderCancelResult> {
  return tradeApi.cancelOrders(orderId, { idempotencyKey: intentKey })
}

/**
 * 发货(写操作):`POST /trade/orders/{orderId}/ship`。
 * 契约未给该 operation 声明 `Idempotency-Key`,故不接收 `intentKey`;状态校验由服务端负责。
 */
export function shipOrder(
  orderId: string,
  body: OrderShipRequest,
): Promise<OrderShipResult> {
  return tradeApi.shipOrders(orderId, body)
}

/**
 * 到货验收(写操作,资金流向):`POST /trade/orders/{orderId}/accept`。
 * `intentKey` 由 `useIntentKey` 给出,经端点函数透传为 `Idempotency-Key`(D6);
 * 本函数不生成兜底键,重试必须复用同一把键。
 */
export function acceptOrder(
  orderId: string,
  body: OrderAcceptRequest,
  intentKey: string,
): Promise<OrderAcceptResult> {
  return tradeApi.acceptOrders(orderId, body, { idempotencyKey: intentKey })
}

export default useOrdersQuery