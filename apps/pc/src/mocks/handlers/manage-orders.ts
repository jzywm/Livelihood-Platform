/**
 * 经营端「订单处理」开发态假数据 handler(openspec 变更 add-manage-backoffice-pages ·
 * 任务 5.2;design.md D2「开发态分支由 MSW 承接」)。
 *
 * 承接页面真正使用的六个端点(契约均已有,不臆造):
 * - `GET  /trade/orders`(TRD-2 列表,支持 `status` 筛选 + 分页);
 * - `GET  /trade/orders/{orderId}`(订单详情:订单 + 托管 + 应分金额,complete-trade-service 8.1);
 * - `GET  /trade/orders/{orderId}/events`(状态时间轴,TRD-9,complete-trade-service 8.1);
 * - `POST /trade/orders/{orderId}/cancel`(仅待付款成功,重复取消 → 3007);
 * - `POST /trade/orders/{orderId}/ship`(仅已付款成功,其余 → 3007);
 * - `POST /trade/orders/{orderId}/accept`(仅待验收成功,其余 → 3007)。
 *
 * 状态是**有状态**的:取消 / 发货 / 验收成功后会改内存里的订单状态,因此「连点第二次」或
 * 「同一订单重复提交」在联调环境里会真实走到状态机 3007 —— 这正是 D8「取消不做幂等键、
 * 以状态机 3007 兜底」在开发态的可验证形态。
 *
 * 详情与时间轴的开发态口径(complete-trade-service 8.1 / 8.2):
 * - **收货快照**:`OrderDetail` 的三个收货字段是下单快照(R-03),样本给全,以便买家视角下
 *   详情抽屉能演示「收货人 / 电话 / 地址」;非买家视角是否渲染由页面判定
 *   (后端对非买家本人直接 `403 + 2002`,本 mock 无鉴权上下文,不模拟该 403);
 * - **托管**:订单与托管 1:1(契约数据不变量),故每单都有 `escrow`;状态按订单状态派生
 *   (已完成 → RELEASED,已退款 → REFUNDED,其余 → FROZEN);
 * - **应分金额**:按固定费率算 `feeAmount = total × 费率`、`goodsAmount = total − feeAmount`,
 *   `split.status` 恒 `PENDING`(design.md D9:展示口径,不输出 `splitId`);
 * - **时间轴**:按订单状态派生事件流,其中 7 号样本(已关闭)与 5 号样本(已完成)各带一条
 *   **系统动作**(`actorRole = OPERATOR`),用来演示「超时关单 / 自动确认」的差异化文案;
 *   其余事件都是买卖双方的普通事件。
 *
 * 注册说明:本文件只导出 handler 数组;`apps/pc/src/mocks/handlers/index.ts` 不在本组写域,
 * 汇总注册由该文件的所有者完成(已记入交付 NEEDS)。注册时请放在既有 `trade.ts` 之前:
 * 后者也声明了 `GET /trade/orders` 与 `GET /trade/orders/{orderId}`,MSW 按注册顺序取第一个匹配,
 * 本文件的状态更全(且详情/时间轴是本页真正消费的样本)。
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
type OrderDetailResult = MockData<Paths, '/trade/orders/{orderId}', 'get'>
type OrderEventsResult = MockData<Paths, '/trade/orders/{orderId}/events', 'get'>
type OrderEventItem = OrderEventsResult['events'][number]
type ShipResult = MockData<Paths, '/trade/orders/{orderId}/ship', 'post'>
type AcceptResult = MockData<Paths, '/trade/orders/{orderId}/accept', 'post'>
type AcceptBody = MockBody<Paths, '/trade/orders/{orderId}/accept', 'post'>

/**
 * 演示订单:覆盖三种「有动作」状态(待付款 / 已付款 / 待验收)与四种「无动作」状态
 * (已发货 / 已完成 / 争议中 / 已关闭),页面按状态渲染可用动作时七种分支都能在联调里看到;
 * 已关闭一单专门用来演示「超时未支付系统自动关单」的时间轴文案。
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
  {
    orderId: 'order_20260109007',
    itemName: '复合微生物菌剂',
    counterpartName: '孙*农资',
    totalAmount: 199,
    status: 'CLOSED',
    createdAt: '2026-01-09T02:00:00Z',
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
  order_20260109007: {
    itemId: 'item_20260115007',
    buyerName: '周*涛',
    sellerName: '孙*农资',
    qty: 1,
  },
}

/**
 * 下单时的收货快照(契约 `OrderDetail` 的 `receiverName` / `receiverPhone` / `receiverAddress`)。
 * R-03:这三项只对买家本人可见;本 mock 没有鉴权上下文,一律给全,
 * 由前端按视角决定是否渲染(非买家视角整块不出现)。
 */
const RECEIVER_SNAPSHOT: Readonly<
  Record<
    string,
    {
      readonly receiverName: string
      readonly receiverPhone: string
      readonly receiverAddress: string
    }
  >
> = {
  order_20260115001: {
    receiverName: '李*华',
    receiverPhone: '138****8000',
    receiverAddress: '河北省石家庄市裕华区 XX 路 88 号',
  },
  order_20260114002: {
    receiverName: '周*敏',
    receiverPhone: '139****2233',
    receiverAddress: '湖南省长沙市岳麓区 YY 大道 12 号',
  },
  order_20260113003: {
    receiverName: '吴*强',
    receiverPhone: '137****6688',
    receiverAddress: '山东省烟台市芝罘区 ZZ 街 6 号',
  },
  order_20260112004: {
    receiverName: '郑*红',
    receiverPhone: '136****1010',
    receiverAddress: '河南省郑州市金水区 AA 路 301 号',
  },
  order_20260111005: {
    receiverName: '孙*兰',
    receiverPhone: '135****7799',
    receiverAddress: '江苏省南京市江宁区 BB 巷 77 号',
  },
  order_20260110006: {
    receiverName: '钱*军',
    receiverPhone: '134****5566',
    receiverAddress: '四川省成都市武侯区 CC 段 45 号',
  },
  order_20260109007: {
    receiverName: '周*涛',
    receiverPhone: '133****4321',
    receiverAddress: '安徽省合肥市蜀山区 DD 路 9 号',
  },
}

/** 服务费率:与本组样本的展示口径一致(0.5%~1% 分品类公开,P-01);只用于算展示金额 */
const DEMO_FEE_RATE = 0.01

/** 金额按两位小数取整(展示口径,不做资金运算) */
const round2 = (value: number): number => Math.round(value * 100) / 100

/** 托管状态按订单状态派生:已完成放款、已退款退回,其余仍冻结 */
const escrowStatusOf = (status: OrderStatus): 'FROZEN' | 'RELEASED' | 'REFUNDED' => {
  if (status === 'COMPLETED') return 'RELEASED'
  if (status === 'REFUNDED') return 'REFUNDED'
  return 'FROZEN'
}

/** 找到订单;未知订单号返回 undefined(详情 / cancel / ship / accept 统一按 3006 处理) */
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

/**
 * 详情聚合:订单 + 托管 + 应分金额(契约 `OrderDetailResult`)。
 * `split` 只给 `goodsAmount` / `feeAmount` / `status`(D9:展示口径,`splitId` 权威在 SETTLE,不输出)。
 */
const toDetailResult = (order: OrderItem): OrderDetailResult => {
  const receiver = RECEIVER_SNAPSHOT[order.orderId]
  const feeAmount = round2(order.totalAmount * DEMO_FEE_RATE)
  const goodsAmount = round2(order.totalAmount - feeAmount)
  return {
    order: {
      ...toOrderView(order, order.status),
      feeRate: DEMO_FEE_RATE,
      // 收货快照:契约三项均可选,样本给全(可见性由前端视角 + 后端鉴权共同决定)
      ...(receiver ?? {}),
    },
    escrow: {
      escrowId: `esc_${order.orderId}`,
      status: escrowStatusOf(order.status),
      amount: order.totalAmount,
      channelOrderNo: `wx4200${order.orderId.slice(-8)}`,
    },
    split: { goodsAmount, feeAmount, status: 'PENDING' },
  }
}

/** 时间轴事件种子:事件后状态 + 操作方 + 相对下单时间的分钟偏移 + 备注 */
interface EventSeed {
  readonly status: OrderStatus
  readonly actorRole: OrderEventItem['actorRole']
  readonly minutesAfterCreated: number
  readonly note?: string
}

/** 系统动作的两条固定原因(与 spec 的两个阈值一致:15 分钟 / 48 小时) */
const AUTO_CLOSE_REASON = '超过 15 分钟未支付，系统自动关闭订单'
const AUTO_ACCEPT_REASON = '超过 48 小时未验收，系统自动确认收货并放款给卖方'

/** 下单事件:所有状态的事件流都从它开始 */
const CREATED_EVENT: EventSeed = {
  status: 'PENDING_PAYMENT',
  actorRole: 'CONSUMER',
  minutesAfterCreated: 0,
  note: '买家下单',
}

/** 状态 → 事件流(升序):系统动作只在「已关闭」与「已完成」两个终态出现 */
const EVENT_FLOW: Readonly<Record<OrderStatus, readonly EventSeed[]>> = {
  PENDING_PAYMENT: [CREATED_EVENT],
  PAID: [
    CREATED_EVENT,
    { status: 'PAID', actorRole: 'CONSUMER', minutesAfterCreated: 12, note: '买家完成支付（模拟支付）' },
  ],
  SHIPPED: [
    CREATED_EVENT,
    { status: 'PAID', actorRole: 'CONSUMER', minutesAfterCreated: 12, note: '买家完成支付（模拟支付）' },
    { status: 'SHIPPED', actorRole: 'MERCHANT', minutesAfterCreated: 720, note: '卖家已发货' },
  ],
  PENDING_ACCEPTANCE: [
    CREATED_EVENT,
    { status: 'PAID', actorRole: 'CONSUMER', minutesAfterCreated: 12, note: '买家完成支付（模拟支付）' },
    { status: 'SHIPPED', actorRole: 'MERCHANT', minutesAfterCreated: 720, note: '卖家已发货' },
  ],
  COMPLETED: [
    CREATED_EVENT,
    { status: 'PAID', actorRole: 'CONSUMER', minutesAfterCreated: 12, note: '买家完成支付（模拟支付）' },
    { status: 'SHIPPED', actorRole: 'MERCHANT', minutesAfterCreated: 720, note: '卖家已发货' },
    // 系统动作:超期未验收自动确认(spec「超期未验收自动确认」)
    {
      status: 'COMPLETED',
      actorRole: 'OPERATOR',
      minutesAfterCreated: 720 + 48 * 60,
      note: AUTO_ACCEPT_REASON,
    },
  ],
  REFUNDING: [
    CREATED_EVENT,
    { status: 'PAID', actorRole: 'CONSUMER', minutesAfterCreated: 12, note: '买家完成支付（模拟支付）' },
    { status: 'SHIPPED', actorRole: 'MERCHANT', minutesAfterCreated: 720, note: '卖家已发货' },
    {
      status: 'REFUNDING',
      actorRole: 'CONSUMER',
      minutesAfterCreated: 1440,
      note: '买家验收拒收，进入售后处理（裁剪版无自动退款）',
    },
  ],
  REFUNDED: [
    CREATED_EVENT,
    { status: 'PAID', actorRole: 'CONSUMER', minutesAfterCreated: 12, note: '买家完成支付（模拟支付）' },
    { status: 'SHIPPED', actorRole: 'MERCHANT', minutesAfterCreated: 720, note: '卖家已发货' },
    { status: 'REFUNDING', actorRole: 'CONSUMER', minutesAfterCreated: 1440, note: '买家验收拒收' },
    { status: 'REFUNDED', actorRole: 'MERCHANT', minutesAfterCreated: 1500, note: '退货完成，货款已退回买家' },
  ],
  DISPUTING: [
    CREATED_EVENT,
    { status: 'PAID', actorRole: 'CONSUMER', minutesAfterCreated: 12, note: '买家完成支付（模拟支付）' },
    { status: 'SHIPPED', actorRole: 'MERCHANT', minutesAfterCreated: 720, note: '卖家已发货' },
    { status: 'DISPUTING', actorRole: 'CONSUMER', minutesAfterCreated: 1440, note: '买家发起争议' },
  ],
  CLOSED: [
    CREATED_EVENT,
    // 系统动作:超时未支付自动关单(spec「超时未支付自动关单」)
    {
      status: 'CLOSED',
      actorRole: 'OPERATOR',
      minutesAfterCreated: 15,
      note: AUTO_CLOSE_REASON,
    },
  ],
}

/** 偏移分钟数 → UTC ISO 8601(与订单 `createdAt` 同一时基,时间轴按它升序) */
const occurredAtOf = (createdAt: string, minutes: number): string => {
  const base = Date.parse(createdAt)
  if (Number.isNaN(base)) return createdAt
  return new Date(base + minutes * 60_000).toISOString()
}

/** 时间轴:按订单状态派生事件流(契约:按 `occurredAt` 升序,无事件回空数组) */
const toEventsResult = (order: OrderItem): OrderEventsResult => {
  const flow = EVENT_FLOW[order.status]
  return {
    orderId: order.orderId,
    events: flow.map((seed, index) => ({
      eventId: `evt_${order.orderId}_${index + 1}`,
      orderId: order.orderId,
      status: seed.status,
      actorRole: seed.actorRole,
      occurredAt: occurredAtOf(order.createdAt, seed.minutesAfterCreated),
      note: seed.note ?? null,
    })),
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

  // 详情:契约 `OrderDetailResult`(订单 + 托管 + 应分金额);未知订单号 → 3006
  http.get(apiPattern('/trade/orders/:orderId'), async ({ params }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked

    const order = findOrder(String(params.orderId))
    if (order === undefined) return fail(3006, `订单不存在:${String(params.orderId)}`)
    return ok(toDetailResult(order))
  }),

  // 时间轴:契约 `OrderEventsResult`;未知订单号 → 3006,无事件回空数组
  http.get(apiPattern('/trade/orders/:orderId/events'), async ({ params }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked

    const order = findOrder(String(params.orderId))
    if (order === undefined) return fail(3006, `订单不存在:${String(params.orderId)}`)
    return ok(toEventsResult(order))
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