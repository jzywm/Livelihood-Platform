/**
 * trade(交易)联调 handler —— 服务无后端实现,按契约返结构合法响应(任务 5.2)。
 *
 * 覆盖:`services/trade/docs/openapi.yaml` 的 4 个查询端点
 * (订单列表 / 订单详情 / 纠纷详情 / 家政服务单列表),
 * 以及关键写端点 `POST /trade/orders` 的手写场景(成功 + 典型业务错误)。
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
type OrderDetailResult = MockData<Paths, '/trade/orders/{orderId}', 'get'>
type DisputeDetail = MockData<Paths, '/trade/disputes/{disputeId}', 'get'>
type HomeServicePage = MockData<Paths, '/trade/home-services', 'get'>
type OrderSubmitResult = MockData<Paths, '/trade/orders', 'post'>
type OrderCreateBody = MockBody<Paths, '/trade/orders', 'post'>

type OrderItem = NonNullable<OrderPage['list']>[number]
type HomeServiceItem = NonNullable<HomeServicePage['list']>[number]

/** 订单编号:列表、详情、纠纷共用 */
const ORDER_ID = 'order_20260115001'

const orders: OrderItem[] = [
  {
    orderId: ORDER_ID,
    itemName: '有机复合肥',
    counterpartName: '张*农资',
    totalAmount: 337,
    status: 'SHIPPED',
    createdAt: '2026-01-15T02:00:00Z',
  },
  {
    orderId: 'order_20260114002',
    itemName: '当季脐橙(礼盒)',
    counterpartName: '王*果园',
    totalAmount: 88,
    status: 'PENDING_ACCEPTANCE',
    createdAt: '2026-01-14T02:00:00Z',
  },
]

const orderDetail: OrderDetailResult = {
  order: {
    orderId: ORDER_ID,
    itemId: 'item_20260115001',
    itemName: '有机复合肥',
    buyerName: '李*华',
    sellerName: '张*农资',
    qty: 2,
    totalAmount: 337,
    feeRate: 0.04,
    status: 'SHIPPED',
    createdAt: '2026-01-15T02:00:00Z',
    shippedAt: '2026-01-15T06:00:00Z',
  },
  escrow: {
    escrowId: 'esc_20260115001',
    status: 'FROZEN',
    amount: 337,
    channelOrderNo: 'wx4200009876543210',
  },
  split: {
    splitId: 'split_20260115001',
    goodsAmount: 323.52,
    feeAmount: 13.48,
    status: 'PENDING',
  },
}

const disputeDetail: DisputeDetail = {
  disputeId: 'dsp_20260115001',
  orderId: ORDER_ID,
  claim: '收到商品与描述规格不符,申请仲裁',
  evidenceKeys: ['evidence/2026/01/15/dispute_001.jpg'],
  status: 'DISPUTING',
}

const homeServices: HomeServiceItem[] = [
  {
    orderId: 'hsvc_20260115001',
    serviceType: '家电清洗',
    address: '宁波市鄞州区某小区 3 幢 501',
    time: '2026-01-18T02:00:00Z',
    status: 'PENDING_ACCEPT',
    counterpartName: '民生甄选 · 家政',
    createdAt: '2026-01-15T03:00:00Z',
  },
]

export const tradeHandlers = [
  http.get(apiPattern('/trade/orders'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const page: OrderPage = paginate(orders, request)
    return ok(page)
  }),

  http.get(apiPattern('/trade/orders/:orderId'), async ({ params }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const { orderId } = params
    if (orderId !== ORDER_ID) return fail(3006, `订单不存在:${String(orderId)}`)
    return ok(orderDetail)
  }),

  http.get(apiPattern('/trade/disputes/:disputeId'), async ({ params }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const { disputeId } = params
    if (disputeId !== disputeDetail.disputeId) {
      return fail(3006, `纠纷不存在:${String(disputeId)}`)
    }
    return ok(disputeDetail)
  }),

  http.get(apiPattern('/trade/home-services'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const page: HomeServicePage = paginate(homeServices, request)
    return ok(page)
  }),

  /**
   * 关键写端点手写场景(下单):
   * - 成功:返回订单号与托管状态(资金进托管,平台不碰钱);
   * - 典型业务错误:`qty` 超过 99 → 1003 枚举/范围非法(数量超限);
   * - `remark` 含 `minor` → 3010 违规对象(未成年人限制,契约有 age-check 端点)。
   */
  http.post(apiPattern('/trade/orders'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const body = (await request.json()) as OrderCreateBody
    if (body.qty > 99) return fail(1003, '购买数量超出单笔上限(99 件)')
    if ((body.remark ?? '').includes('minor')) {
      return fail(3010, '该商品不支持未成年人购买')
    }
    const result: OrderSubmitResult = {
      orderId: `order_mock_${Date.now().toString(36)}`,
      escrowStatus: 'FROZEN',
    }
    return ok(result)
  }),
]