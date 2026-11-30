/**
 * 演示数据的种子值与构建器(任务 1.6;design.md D3)。
 *
 * 两条硬约束:
 * 1. **不手写臆造结构**:每个出参/条目的类型都取自 `contract.ts`(即 `ApiData<路径, 方法>`),
 *    构建器带显式返回类型,字段多写、少写、类型不符都在 `tsc` 阶段失败;
 *    字段名的运行时双向比对见 `contract.spec.ts`。
 * 2. **库存口径(联调口径 P-30 / P-33)**:演示数据不体现任何库存扣减 / 回补。
 *    秒杀结果里的 `remainingStock` 是**活动账本**余量,固定不递减;订单与详情里没有库存字段,
 *    也不得在文案里暗示「已扣库存 / 已回补」。
 */

import type {
  AcceptResult,
  EscrowInfo,
  ItemReviewPage,
  ItemReviewView,
  OrderDetail,
  OrderDetailResult,
  OrderEvent,
  OrderEventsResult,
  OrderItem,
  OrderSubmitResult,
  PayResult,
  RiderRealtimeLocation,
  SeckillOrderResult,
  SplitInfo,
  TradeReviewResult,
} from './contract'

/** 演示商品(值取自 `services/trade/docs/openapi.yaml` 的 example,便于与契约对照) */
export const DEMO_ITEM_ID = 'item_20260901001'
export const DEMO_ITEM_NAME = '小麦种子（50kg/袋）'
export const DEMO_SELLER_NAME = 'XX农资'
export const DEMO_BUYER_NAME = '李*店'

/** 演示单价(元)。仅用于演示建单时折算 `totalAmount`,不是契约字段 */
const DEMO_UNIT_PRICE = 128

/** 演示服务费率(`OrderDetail.feeRate` 的示例值 0.01 = 1%) */
const DEMO_FEE_RATE = 0.01

/** 演示分页缺省(契约 `PageSize` 缺省 20、上限 100) */
export const DEMO_DEFAULT_PAGE_SIZE = 20
export const DEMO_MAX_PAGE_SIZE = 100

/** 秒杀活动库存余量:固定值,不随演示调用递减(P-30/P-33:不得暗示已扣库存或已回补) */
export const DEMO_SECKILL_REMAINING_STOCK = 36

/** 秒杀活动编号(P-11 会场里活动详情是真实接口,这里只给抢购第一步一个可用的活动号) */
export const DEMO_SECKILL_ACT_ID = 'act_20261111001'

/** 当前时间(ISO 8601 UTC)。演示数据的时间值不写死在构建期,避免「更新于 x 秒前」永远为负 */
export const nowIso = (): string => new Date().toISOString()

/** 在两个时间点之间插值:演示时间轴按种子订单的时间推算,不另造时间字段 */
const addHours = (iso: string, hours: number): string =>
  new Date(Date.parse(iso) + hours * 3_600_000).toISOString()

/** 金额保留两位小数(演示数据的托管/分账金额) */
const roundMoney = (value: number): number => Math.round(value * 100) / 100

// ── 种子订单:覆盖待支付 / 已发货 / 待验收 / 已完成四种状态 ─────────────────────

/** 演示订单详情(状态时间轴、托管与分账都由它派生) */
export const DEMO_ORDERS: readonly OrderDetail[] = [
  {
    orderId: 'O-20260901001',
    itemId: DEMO_ITEM_ID,
    itemName: DEMO_ITEM_NAME,
    buyerName: DEMO_BUYER_NAME,
    sellerName: DEMO_SELLER_NAME,
    qty: 20,
    totalAmount: 2560,
    feeRate: DEMO_FEE_RATE,
    status: 'PENDING_PAYMENT',
    createdAt: '2026-09-01T10:00:00Z',
  },
  {
    orderId: 'O-20260901002',
    itemId: 'item_20260902001',
    itemName: '有机肥（40kg/袋）',
    buyerName: DEMO_BUYER_NAME,
    sellerName: DEMO_SELLER_NAME,
    qty: 10,
    totalAmount: 1280,
    feeRate: DEMO_FEE_RATE,
    status: 'SHIPPED',
    createdAt: '2026-09-02T09:30:00Z',
    shippedAt: '2026-09-03T10:00:00Z',
  },
  {
    orderId: 'O-20260901003',
    itemId: 'item_20260903001',
    itemName: '太阳能杀虫灯',
    buyerName: DEMO_BUYER_NAME,
    sellerName: DEMO_SELLER_NAME,
    qty: 25,
    totalAmount: 3200,
    feeRate: DEMO_FEE_RATE,
    status: 'PENDING_ACCEPTANCE',
    createdAt: '2026-09-04T08:00:00Z',
    shippedAt: '2026-09-05T10:00:00Z',
  },
  {
    orderId: 'O-20260901004',
    itemId: DEMO_ITEM_ID,
    itemName: DEMO_ITEM_NAME,
    buyerName: DEMO_BUYER_NAME,
    sellerName: DEMO_SELLER_NAME,
    qty: 5,
    totalAmount: 640,
    feeRate: DEMO_FEE_RATE,
    status: 'COMPLETED',
    createdAt: '2026-09-06T14:00:00Z',
    shippedAt: '2026-09-07T10:00:00Z',
    acceptedAt: '2026-09-09T09:00:00Z',
  },
]

/** 种子评价(值取自 `ItemReviewView` 的 example;P-14 提交后追加到同一份列表) */
export const DEMO_ITEM_REVIEWS: readonly ItemReviewView[] = [
  {
    reviewId: 'rv_20260905001',
    orderId: 'O-20260904001',
    rating: 5,
    content: '到货快，包装完好',
    buyerNameMasked: '李**',
    createdAt: '2026-09-05T10:00:00Z',
  },
  {
    reviewId: 'rv_20260905002',
    orderId: 'O-20260904002',
    rating: 4,
    content: '货真价实，发货及时',
    buyerNameMasked: '王**',
    createdAt: '2026-09-05T11:00:00Z',
  },
]

// ── 构建器:每个都带契约返回类型,字段多写 / 少写 / 类型不符即编译失败 ─────────────

/** 订单详情 → 列表条目(字段集与 `OrderItem` 一致,可选字段缺省时不带键) */
export const toOrderItem = (order: OrderDetail): OrderItem => ({
  orderId: order.orderId,
  ...(order.itemName === undefined ? {} : { itemName: order.itemName }),
  ...(order.sellerName === undefined ? {} : { counterpartName: order.sellerName }),
  totalAmount: order.totalAmount,
  status: order.status,
  createdAt: order.createdAt,
})

/** 订单详情 → 货款托管信息(托管于持牌机构,平台不沉淀) */
export const toEscrowInfo = (order: OrderDetail): EscrowInfo => ({
  escrowId: `esc_${order.orderId.replace(/-/g, '')}`,
  status: order.status === 'COMPLETED' ? 'RELEASED' : 'FROZEN',
  amount: order.totalAmount,
  channelOrderNo: `wx4200${order.orderId.replace(/[^0-9]/g, '')}`,
})

/** 订单详情 → 分账信息(验收通过后由 SETTLE 执行;仅已完成订单给 demo 值) */
export const toSplitInfo = (order: OrderDetail): SplitInfo => {
  const feeRate = order.feeRate ?? DEMO_FEE_RATE
  const feeAmount = roundMoney(order.totalAmount * feeRate)
  return {
    splitId: `spl_${order.orderId.replace(/-/g, '')}`,
    goodsAmount: roundMoney(order.totalAmount - feeAmount),
    feeAmount,
    status: 'SUCCESS',
  }
}

/** 订单详情 → 详情聚合(订单 + 托管 + 分账);未完成订单不给分账键 */
export const toOrderDetailResult = (order: OrderDetail): OrderDetailResult => ({
  order,
  escrow: toEscrowInfo(order),
  ...(order.status === 'COMPLETED' ? { split: toSplitInfo(order) } : {}),
})

/** 演示数据里的时间轴:按订单既有时间点派生,不新造时间字段 */
export const toOrderEvents = (order: OrderDetail): OrderEvent[] => {
  const events: OrderEvent[] = [
    {
      eventId: `evt_${order.orderId.replace(/-/g, '')}_1`,
      orderId: order.orderId,
      status: 'PENDING_PAYMENT',
      actorRole: 'CONSUMER',
      occurredAt: order.createdAt,
      note: null,
    },
  ]
  if (order.status === 'PENDING_PAYMENT') return events

  events.push({
    eventId: `evt_${order.orderId.replace(/-/g, '')}_2`,
    orderId: order.orderId,
    status: 'PAID',
    actorRole: 'CONSUMER',
    occurredAt: addHours(order.createdAt, 1),
    note: null,
  })
  if (order.shippedAt === undefined) return events

  events.push({
    eventId: `evt_${order.orderId.replace(/-/g, '')}_3`,
    orderId: order.orderId,
    status: 'SHIPPED',
    actorRole: 'MERCHANT',
    occurredAt: order.shippedAt,
    note: null,
  })
  if (order.status === 'SHIPPED') return events

  events.push({
    eventId: `evt_${order.orderId.replace(/-/g, '')}_4`,
    orderId: order.orderId,
    status: 'PENDING_ACCEPTANCE',
    actorRole: 'OPERATOR',
    occurredAt: addHours(order.shippedAt, 48),
    note: null,
  })
  if (order.acceptedAt === undefined) return events

  events.push({
    eventId: `evt_${order.orderId.replace(/-/g, '')}_5`,
    orderId: order.orderId,
    status: order.status,
    actorRole: 'CONSUMER',
    occurredAt: order.acceptedAt,
    note: null,
  })
  return events
}

/** 状态时间轴出参(`OrderEventsResult`) */
export const toOrderEventsResult = (orderId: string, events: OrderEvent[]): OrderEventsResult => ({
  orderId,
  events: [...events].sort((left, right) => left.occurredAt.localeCompare(right.occurredAt)),
})

/** 建单成功出参:货款进托管(冻结) */
export const toOrderSubmitResult = (orderId: string): OrderSubmitResult => ({
  orderId,
  escrowStatus: 'FROZEN',
})

/** 模拟支付出参:`simulated` 固定 true,`paidAt` 为首次支付时间(D6 幂等不改写) */
export const toPayResult = (orderId: string, paidAt: string): PayResult => ({
  orderId,
  status: 'PAID',
  paidAt,
  simulated: true,
})

/** 验收/确认收货出参:ACCEPTED → 全额放款 */
export const toAcceptResult = (orderId: string, accepted: boolean): AcceptResult => ({
  orderId,
  status: accepted ? 'COMPLETED' : 'REFUNDING',
  action: accepted ? 'RELEASE' : 'REFUND',
})

/** 评价提交出参(评价写入在 TRADE,读回显走 PROD 聚合) */
export const toTradeReviewResult = (reviewId: string): TradeReviewResult => ({ reviewId })

/** 商品评价聚合:好评率按演示评价现算(四位小数字符串);无评价时按契约缺省该字段 */
export const toItemReviewPage = (
  itemId: string,
  reviews: readonly ItemReviewView[],
  page: number,
  pageSize: number,
): ItemReviewPage => {
  const positive = reviews.filter((review) => review.rating >= 4).length
  const start = (page - 1) * pageSize
  return {
    itemId,
    reviewCount: reviews.length,
    ...(reviews.length === 0 ? {} : { positiveRate: (positive / reviews.length).toFixed(4) }),
    page,
    pageSize,
    total: reviews.length,
    items: reviews.slice(start, start + pageSize).map((review) => ({ ...review })),
  }
}

/** 新增的评价条目(提交后回显用) */
export const toItemReviewView = (
  reviewId: string,
  orderId: string,
  rating: number,
  content: string,
  createdAt: string,
): ItemReviewView => ({
  reviewId,
  orderId,
  rating,
  content,
  buyerNameMasked: '李**',
  createdAt,
})

/** 骑手实时位置:`updatedAt` 取调用时刻,让「更新于 x 秒前」有意义;坐标固定(不动库存、不动订单) */
export const toRiderLocation = (
  orderId: string,
  updatedAt: string = nowIso(),
): RiderRealtimeLocation => ({
  orderId,
  riderName: '王*傅',
  vehicleType: 'E_BIKE',
  lng: 114.511,
  lat: 38.042,
  updatedAt,
})

/** 秒杀扣活动库存结果:`orderId` 为 null 表示未代建单,页面必须拿凭证走 `POST /trade/orders` */
export const toSeckillOrderResult = (
  actId: string,
  seckillVoucher: string,
): SeckillOrderResult => ({
  orderId: null,
  actId,
  seckillVoucher,
  deductStatus: 'DEDUCTED',
  // 活动账本余量固定,演示不递减(P-30/P-33:不得暗示已扣库存)
  remainingStock: DEMO_SECKILL_REMAINING_STOCK,
})

/** 新建订单的详情:由建单请求体折算,状态从待支付开始 */
export const toCreatedOrderDetail = (
  orderId: string,
  input: { readonly itemId: string; readonly qty: number; readonly remark?: string },
): OrderDetail => ({
  orderId,
  itemId: input.itemId,
  itemName: DEMO_ITEM_NAME,
  buyerName: DEMO_BUYER_NAME,
  sellerName: DEMO_SELLER_NAME,
  qty: input.qty,
  totalAmount: roundMoney(DEMO_UNIT_PRICE * input.qty),
  feeRate: DEMO_FEE_RATE,
  status: 'PENDING_PAYMENT',
  createdAt: nowIso(),
})

// ── 可变状态(演示会话内有效):取消 / 支付 / 验收 / 评价会改写它 ─────────────────

export interface DemoDataState {
  readonly orders: Map<string, OrderDetail>
  readonly events: Map<string, OrderEvent[]>
  readonly reviews: Map<string, ItemReviewView[]>
  readonly paidAt: Map<string, string>
  /** 演示标识自增序号(订单号 / 凭证号 / 评价号 / 事件号共用) */
  sequence: number
}

/** 新建一份干净的演示状态(每个单测独占一份,互不串味) */
export const createDemoDataState = (): DemoDataState => ({
  orders: new Map(DEMO_ORDERS.map((order) => [order.orderId, { ...order }])),
  events: new Map(DEMO_ORDERS.map((order) => [order.orderId, toOrderEvents(order)])),
  reviews: new Map([[DEMO_ITEM_ID, DEMO_ITEM_REVIEWS.map((review) => ({ ...review }))]]),
  paidAt: new Map(),
  sequence: 0,
})

let currentState: DemoDataState = createDemoDataState()

/** 读当前演示状态(路由处理器每次调用都重读,便于 `resetDemoDataState` 生效) */
export const readDemoDataState = (): DemoDataState => currentState

/** 重置演示状态:开关从关到开、或单测之间需要干净数据时调用 */
export const resetDemoDataState = (): void => {
  currentState = createDemoDataState()
}

/** 取一个演示标识:只用于演示数据里的编号,不参与契约字段定义 */
export const nextDemoSequence = (): number => {
  currentState.sequence += 1
  return currentState.sequence
}

/** 演示订单号:形态对齐契约 example(`O-<日期><序号>`) */
export const nextDemoOrderId = (): string =>
  `O-2026111100${String(nextDemoSequence()).padStart(1, '0')}`

/** 演示秒杀凭证号:形态对齐契约 example(`skv_<串>`) */
export const nextDemoVoucher = (): string => `skv_demo_${nextDemoSequence().toString(16)}`

/** 演示评价号:形态对齐契约 example(`rv_<日期><序号>`) */
export const nextDemoReviewId = (): string => `rv_2026111100${nextDemoSequence()}`
