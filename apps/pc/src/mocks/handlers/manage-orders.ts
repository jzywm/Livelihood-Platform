/**
 * 经营端「订单处理」开发态假数据 handler(openspec 变更 add-manage-backoffice-pages ·
 * 任务 5.2;design.md D2「开发态分支由 MSW 承接」)。
 *
 * 承接页面真正使用的四个端点(契约均已有,不臆造):
 * - `GET  /trade/orders`(TRD-2 列表,支持 `status` 筛选 + 分页);
 * - `POST /trade/orders/{orderId}/cancel`(仅待付款成功,重复取消 → 3007);
 * - `POST /trade/orders/{orderId}/ship`(仅已付款成功,其余 → 3007);
 * - `POST /trade/orders/{orderId}/accept`(仅待验收成功,其余 → 3007)。
 *
 * 状态是**有状态**的:取消 / 发货 / 验收成功后会改内存里的订单状态,因此「连点第二次」或
 * 「同一订单重复提交」在联调环境里会真实走到状态机 3007 —— 这正是 D8「取消不做幂等键、
 * 以状态机 3007 兜底」在开发态的可验证形态。
 *
 * 注册说明:本文件只导出 handler 数组;`apps/pc/src/mocks/handlers/index.ts` 不在本组写域,
 * 汇总注册由该文件的所有者完成(已记入交付 NEEDS)。注册时请放在既有 `trade.ts` 之前:
 * 后者也声明了 `GET /trade/orders`,MSW 按注册顺序取第一个匹配,本文件的状态更全。
 */
import { http } from 'msw'
import type { trade } from '@minsheng/api-client'
import { apiPattern } from '../env'
import { fail, ok } from '../envelope'
import { paginate } from '../paging'
import { applyScenario } from '../scenario'
import type { MockBody, MockData } from '../types'

type Paths = trade.ContractPaths
type OrderPage = MockData<Paths, '/trade/orders', 'get'>
type OrderItem = NonNullable<OrderPage['list']>[number]
type OrderStatus = OrderItem['status']
type OrderView = MockData<Paths, '/trade/orders/{orderId}/cancel', 'post'>
type ShipResult = MockData<Paths, '/trade/orders/{orderId}/ship', 'post'>
type AcceptResult = MockData<Paths, '/trade/orders/{orderId}/accept', 'post'>
type AcceptBody = MockBody<Paths, '/trade/orders/{orderId}/accept', 'post'>

/**
 * 演示订单:覆盖三种「有动作」状态(待付款 / 已付款 / 待验收)与三种「无动作」状态
 * (已发货 / 已完成 / 争议中),页面按状态渲染可用动作时六种分支都能在联调里看到。
 */
const orders: OrderItem[] = [
  {
    orderId: 'order_20260115001',
    itemName: '有机复合肥',
    counterpartName: '张*农资',
    totalAmount: 337,
    status: 'PENDING_PAYMENT',
    createdAt: '2026-01-15T02:00:00Z',
  },
  {
    orderId: 'order_20260114002',
    itemName: '当季脐橙（礼盒）',
    counterpartName: '王*果园',
    totalAmount: 88,
    status: 'PAID',
    createdAt: '2026-01-14T02:00:00Z',
  },
  {
    orderId: 'order_20260113003',
    itemName: '山地散养土鸡蛋',
    counterpartName: '王*果园',
    totalAmount: 168.5,
    status: 'PENDING_ACCEPTANCE',
    createdAt: '2026-01-13T02:00:00Z',
  },
  {
    orderId: 'order_20260112004',
    itemName: '小麦种子（50kg/袋）',
    counterpartName: '李*农资',
    totalAmount: 45,
    status: 'SHIPPED',
    createdAt: '2026-01-12T02:00:00Z',
  },
  {
    orderId: 'order_20260111005',
    itemName: '绿色蔬菜套餐',
    counterpartName: '陈*蔬菜',
    totalAmount: 120,
    status: 'COMPLETED',
    createdAt: '2026-01-11T02:00:00Z',
  },
  {
    orderId: 'order_20260110006',
    itemName: '农用喷雾器',
    counterpartName: '赵*农机',
    totalAmount: 260,
    status: 'DISPUTING',
    createdAt: '2026-01-10T02:00:00Z',
  },
]

/**
 * 订单写操作出参是 `OrderDetail`(契约 `OrderView`):列表条目没有 `itemId` / 买卖方 / 数量,
 * 这里按订单号补齐写操作真正需要的聚合字段;不自造列表里没有的字段。
 */
const ORDER_DETAIL_EXTRA: Readonly<
  Record<string, { readonly itemId: string; readonly buyerName: string; readonly sellerName: string; readonly qty: number }>
> = {
  order_20260115001: {
    itemId: 'item_20260115001',
    buyerName: '李*华',
    sellerName: '张*农资',
    qty: 2,
  },
  order_20260114002: {
    itemId: 'item_20260115002',
    buyerName: '周*敏',
    sellerName: '王*果园',
    qty: 1,
  },
  order_20260113003: {
    itemId: 'item_20260115003',
    buyerName: '吴*强',
    sellerName: '王*果园',
    qty: 2,
  },
  order_20260112004: {
    itemId: 'item_20260115004',
    buyerName: '郑*红',
    sellerName: '李*农资',
    qty: 1,
  },
  order_20260111005: {
    itemId: 'item_20260115005',
    buyerName: '孙*兰',
    sellerName: '陈*蔬菜',
    qty: 2,
  },
  order_20260110006: {
    itemId: 'item_20260115006',
    buyerName: '钱*军',
    sellerName: '赵*农机',
    qty: 1,
  },
}

/** 找到订单;未知订单号返回 undefined(cancel / ship / accept 统一按 3006 处理) */
const findOrder = (orderId: string): OrderItem | undefined =>
  orders.find((order) => order.orderId === orderId)

/** 把订单条目组装成写操作出参 `OrderView`(状态用本次迁移后的值) */
const toOrderView = (order: OrderItem, status: OrderStatus): OrderView => {
  const extra = ORDER_DETAIL_EXTRA[order.orderId]
  return {
    orderId: order.orderId,
    itemId: extra?.itemId ?? `item_${order.orderId}`,
    itemName: order.itemName,
    buyerName: extra?.buyerName,
    sellerName: extra?.sellerName,
    qty: extra?.qty ?? 1,
    totalAmount: order.totalAmount,
    status,
    createdAt: order.createdAt,
  }
}

export const manageOrdersHandlers = [
  http.get(apiPattern('/trade/orders'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked

    const status = new URL(request.url).searchParams.get('status')
    const visible =
      status === null || status.trim() === ''
        ? orders
        : orders.filter((order) => order.status === status)
    const page: OrderPage = paginate(visible, request)
    return ok(page)
  }),

  http.post(apiPattern('/trade/orders/:orderId/cancel'), async ({ params }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked

    const order = findOrder(String(params.orderId))
    if (order === undefined) return fail(3006, `订单不存在:${String(params.orderId)}`)
    // 契约只允许 PENDING_PAYMENT 取消;重复取消 / 其他状态 → 3007(D8 的兜底来源)
    if (order.status !== 'PENDING_PAYMENT') {
      return fail(3007, '订单状态已变更，当前状态不可取消')
    }
    order.status = 'CLOSED'
    return ok(toOrderView(order, 'CLOSED'))
  }),

  http.post(apiPattern('/trade/orders/:orderId/ship'), async ({ params }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked

    const order = findOrder(String(params.orderId))
    if (order === undefined) return fail(3006, `订单不存在:${String(params.orderId)}`)
    if (order.status !== 'PAID') return fail(3007, '订单状态已变更，当前状态不可发货')
    order.status = 'SHIPPED'
    const result: ShipResult = {
      orderId: order.orderId,
      status: 'SHIPPED',
      shippedAt: new Date().toISOString(),
    }
    return ok(result)
  }),

  http.post(apiPattern('/trade/orders/:orderId/accept'), async ({ request, params }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked

    const order = findOrder(String(params.orderId))
    if (order === undefined) return fail(3006, `订单不存在:${String(params.orderId)}`)
    if (order.status !== 'PENDING_ACCEPTANCE') {
      return fail(3007, '订单状态已变更，当前状态不可验收')
    }

    const body = (await request.json()) as AcceptBody
    const result: AcceptResult = {
      orderId: order.orderId,
      // 契约口径(FULL_REJECT → REFUND,其余 → RELEASE);页面当前只提交 ACCEPTED
      status: body.result === 'FULL_REJECT' ? 'REFUNDED' : 'COMPLETED',
      action: body.result === 'FULL_REJECT' ? 'REFUND' : 'RELEASE',
    }
    order.status = result.status
    return ok(result)
  }),
]