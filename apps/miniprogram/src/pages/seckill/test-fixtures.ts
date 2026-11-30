/**
 * P-11 单测夹具(仅测试用,不进页面运行时)。
 *
 * 出参形状照抄契约生成物的类型:`SeckillActivity`(services/prod/docs/openapi.yaml:1582)、
 * `SeckillActivityDetailResult`(同上 :1662)、`SeckillOrderResult`(同上 :1701)、
 * `OrderSubmitResult`(services/trade/docs/openapi.yaml:960)。字段多写 / 少写编译期即失败,
 * 因此夹具也顺手证明页面没有读契约外字段。
 */

import type {
  OrderSubmitResult,
  SeckillActivity,
  SeckillActivityDetailResult,
  SeckillActivityPage,
  SeckillOrderResult,
} from './data'

/** 活动详情返回的服务端时间(倒计时基准) */
export const SERVER_TIME = '2026-11-11T00:30:00Z'

/** 一场进行中的秒杀活动;`overrides` 只改需要的契约字段 */
export const makeActivity = (overrides: Partial<SeckillActivity> = {}): SeckillActivity => ({
  actId: 'act_1',
  item: {
    itemId: 'item_1',
    name: '小麦种子（50kg/袋）',
    category: '农资',
    price: '128.00',
    unit: '袋',
    creditScore: 92,
    traceComplete: false,
  },
  seckillPrice: '99.00',
  totalStock: 100,
  remainingStock: 37,
  soldRatio: 0.63,
  purchaseLimit: 2,
  status: 'ONGOING',
  startAt: '2026-11-11T00:00:00Z',
  endAt: '2026-11-11T02:00:00Z',
  ...overrides,
})

/** 活动详情聚合:活动 + 服务端时间 + 本账号已抢件数 */
export const makeDetail = (
  activityOverrides: Partial<SeckillActivity> = {},
  serverTime: string = SERVER_TIME,
  myPurchasedQuantity = 1,
): SeckillActivityDetailResult => ({
  activity: makeActivity(activityOverrides),
  serverTime,
  myPurchasedQuantity,
})

/** 活动列表分页 */
export const makeListPage = (
  list: SeckillActivity[] = [makeActivity()],
): SeckillActivityPage => ({
  list,
  total: list.length,
  page: 1,
  pageSize: 20,
})

/** 扣库存结果:默认拿到一次性凭证、余量 36、未代建单(orderId=null) */
export const makeDeductResult = (
  overrides: Partial<SeckillOrderResult> = {},
): SeckillOrderResult => ({
  orderId: null,
  actId: 'act_1',
  seckillVoucher: 'skv_1',
  deductStatus: 'DEDUCTED',
  remainingStock: 36,
  ...overrides,
})

/** 建单成功结果 */
export const ORDER_SUBMIT_RESULT: OrderSubmitResult = {
  orderId: 'O-1',
  escrowStatus: 'FROZEN',
}
