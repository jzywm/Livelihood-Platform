/**
 * 演示数据 ↔ 契约一致性单测(任务 1.6;spec Scenario「演示数据与契约一致」)。
 *
 * 三件事:
 * 1. **静态比对**:种子数据与构建器的出参逐类过一遍字段白名单 —— 缺字段、多字段、值为 `undefined`
 *    都点名报错;字段名白名单与契约类型的**双向**一致性由 `contract.ts` 的 `*_SHAPE_CHECK`
 *    在 `tsc` 阶段保证(列表少一个 / 多一个都在 `pnpm typecheck` 时失败)。
 * 2. **路由比对**:每条演示路由真实跑一次处理器,校验信封同形(`Envelope`)且出参落在对应 schema 的
 *    字段表内 —— 覆盖 `OrderPage` 等只在运行时拼出来的出参。
 * 3. **反向自检**:确认比对器本身能发现缺字段与多字段(避免「永远通过」的假断言)。
 */

import { describe, expect, it } from 'vitest'
import type { ContractShape } from './contract'
import {
  ACCEPT_RESULT_SHAPE,
  DEMO_CONTRACT_SHAPES,
  ENVELOPE_SHAPE,
  ESCROW_INFO_SHAPE,
  ITEM_REVIEW_PAGE_SHAPE,
  ITEM_REVIEW_VIEW_SHAPE,
  ORDER_DETAIL_RESULT_SHAPE,
  ORDER_DETAIL_SHAPE,
  ORDER_EVENTS_RESULT_SHAPE,
  ORDER_EVENT_SHAPE,
  ORDER_ITEM_SHAPE,
  ORDER_PAGE_SHAPE,
  ORDER_SUBMIT_RESULT_SHAPE,
  PAY_RESULT_SHAPE,
  RIDER_LOCATION_SHAPE,
  SECKILL_ORDER_RESULT_SHAPE,
  SPLIT_INFO_SHAPE,
  TRADE_REVIEW_RESULT_SHAPE,
} from './contract'
import {
  DEMO_ITEM_ID,
  DEMO_ITEM_REVIEWS,
  DEMO_ORDERS,
  DEMO_SECKILL_ACT_ID,
  resetDemoDataState,
  toAcceptResult,
  toEscrowInfo,
  toItemReviewPage,
  toItemReviewView,
  toOrderDetailResult,
  toOrderEvents,
  toOrderEventsResult,
  toOrderItem,
  toOrderSubmitResult,
  toPayResult,
  toRiderLocation,
  toSeckillOrderResult,
  toSplitInfo,
  toTradeReviewResult,
} from './data'
import { DEMO_ROUTES } from './routes'
import type { DemoRouteContext } from './routes'

/** 一次字段比对的结果:缺必填字段 / 契约外字段 / 值为 undefined 的字段 */
interface KeyDiff {
  readonly missing: string[]
  readonly extra: string[]
  readonly undefinedKeys: string[]
}

/** 双向比对:演示数据对象的键集与契约字段表逐项对照 */
const diffKeys = (shape: ContractShape, value: unknown): KeyDiff => {
  if (typeof value !== 'object' || value === null) {
    return { missing: [...shape.required], extra: [], undefinedKeys: [] }
  }
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  return {
    missing: shape.required.filter((key) => !keys.includes(key)),
    extra: keys.filter((key) => !shape.keys.includes(key)),
    undefinedKeys: keys.filter((key) => record[key] === undefined),
  }
}

/** 断言一份演示数据与契约字段表完全对得上(缺字段 / 多字段都点名) */
const expectContractShaped = (shape: ContractShape, label: string, value: unknown): void => {
  const diff = diffKeys(shape, value)
  expect({ label, ...diff }).toEqual({ label, missing: [], extra: [], undefinedKeys: [] })
}

interface FixtureCase {
  readonly label: string
  readonly shape: ContractShape
  readonly value: unknown
}

/** 静态演示数据:种子订单、派生条目、评价、骑手位置、秒杀凭证、建单/支付/验收出参 */
const buildStaticCases = (): FixtureCase[] => {
  const cases: FixtureCase[] = []

  for (const order of DEMO_ORDERS) {
    cases.push({ label: `订单详情 ${order.orderId}`, shape: ORDER_DETAIL_SHAPE, value: order })
    cases.push({
      label: `订单条目 ${order.orderId}`,
      shape: ORDER_ITEM_SHAPE,
      value: toOrderItem(order),
    })
    cases.push({
      label: `货款托管 ${order.orderId}`,
      shape: ESCROW_INFO_SHAPE,
      value: toEscrowInfo(order),
    })
    cases.push({
      label: `分账信息 ${order.orderId}`,
      shape: SPLIT_INFO_SHAPE,
      value: toSplitInfo(order),
    })
    cases.push({
      label: `订单详情聚合 ${order.orderId}`,
      shape: ORDER_DETAIL_RESULT_SHAPE,
      value: toOrderDetailResult(order),
    })
    toOrderEvents(order).forEach((event, index) => {
      cases.push({
        label: `状态事件 ${order.orderId}#${index}`,
        shape: ORDER_EVENT_SHAPE,
        value: event,
      })
    })
    cases.push({
      label: `状态时间轴 ${order.orderId}`,
      shape: ORDER_EVENTS_RESULT_SHAPE,
      value: toOrderEventsResult(order.orderId, toOrderEvents(order)),
    })
  }

  for (const review of DEMO_ITEM_REVIEWS) {
    cases.push({
      label: `评价条目 ${review.reviewId}`,
      shape: ITEM_REVIEW_VIEW_SHAPE,
      value: review,
    })
  }
  cases.push({
    label: '新增评价条目',
    shape: ITEM_REVIEW_VIEW_SHAPE,
    value: toItemReviewView(
      'rv_demo_1',
      'O-20260901004',
      5,
      '货真价实，发货及时',
      '2026-11-29T12:00:00Z',
    ),
  })
  cases.push({
    label: '评价聚合',
    shape: ITEM_REVIEW_PAGE_SHAPE,
    value: toItemReviewPage(DEMO_ITEM_ID, DEMO_ITEM_REVIEWS, 1, 20),
  })
  cases.push({
    label: '评价聚合(无评价)',
    shape: ITEM_REVIEW_PAGE_SHAPE,
    value: toItemReviewPage('item_20260999001', [], 1, 20),
  })
  cases.push({
    label: '骑手位置',
    shape: RIDER_LOCATION_SHAPE,
    value: toRiderLocation('D-2026090801', '2026-09-08T12:30:00Z'),
  })
  cases.push({
    label: '秒杀扣库存结果',
    shape: SECKILL_ORDER_RESULT_SHAPE,
    value: toSeckillOrderResult(DEMO_SECKILL_ACT_ID, 'skv_8f7e6d5c4b3a'),
  })
  cases.push({
    label: '建单结果',
    shape: ORDER_SUBMIT_RESULT_SHAPE,
    value: toOrderSubmitResult('O-20260901001'),
  })
  cases.push({
    label: '模拟支付结果',
    shape: PAY_RESULT_SHAPE,
    value: toPayResult('O-20260901001', '2026-09-01T10:05:00Z'),
  })
  cases.push({
    label: '确认收货结果(放款)',
    shape: ACCEPT_RESULT_SHAPE,
    value: toAcceptResult('O-20260901003', true),
  })
  cases.push({
    label: '确认收货结果(全拒退款)',
    shape: ACCEPT_RESULT_SHAPE,
    value: toAcceptResult('O-20260901003', false),
  })
  cases.push({
    label: '评价提交结果',
    shape: TRADE_REVIEW_RESULT_SHAPE,
    value: toTradeReviewResult('rv_8f7e6d5c4b3a'),
  })

  return cases
}

/** 每条演示路由的一次可执行调用上下文(处理器会按路径参数 / 请求体行事) */
const ROUTE_CONTEXTS: Readonly<Record<string, DemoRouteContext>> = {
  'GET /delivery/orders/{orderId}/rider-location': {
    params: { orderId: 'D-2026090801' },
    query: new URLSearchParams(),
    body: undefined,
  },
  'POST /prod/seckill/activities/{actId}/order': {
    params: { actId: DEMO_SECKILL_ACT_ID },
    query: new URLSearchParams(),
    body: { quantity: 1 },
  },
  'POST /trade/orders/{orderId}/pay': {
    params: { orderId: 'O-20260901001' },
    query: new URLSearchParams(),
    body: undefined,
  },
  'POST /trade/orders/{orderId}/cancel': {
    params: { orderId: 'O-20260901001' },
    query: new URLSearchParams(),
    body: undefined,
  },
  'POST /trade/orders/{orderId}/accept': {
    params: { orderId: 'O-20260901003' },
    query: new URLSearchParams(),
    body: { result: 'ACCEPTED' },
  },
  'POST /trade/orders/{orderId}/review': {
    params: { orderId: 'O-20260901004' },
    query: new URLSearchParams(),
    body: { rating: 5, comment: '货真价实，发货及时' },
  },
  'POST /trade/orders': {
    params: {},
    query: new URLSearchParams(),
    body: { itemId: DEMO_ITEM_ID, qty: 2 },
  },
  'GET /trade/orders': {
    params: {},
    query: new URLSearchParams('status=COMPLETED&page=1&pageSize=20'),
    body: undefined,
  },
  'GET /trade/orders/{orderId}': {
    params: { orderId: 'O-20260901004' },
    query: new URLSearchParams(),
    body: undefined,
  },
  'GET /trade/orders/{orderId}/events': {
    params: { orderId: 'O-20260901004' },
    query: new URLSearchParams(),
    body: undefined,
  },
  'GET /prod/items/{itemId}/reviews': {
    params: { itemId: DEMO_ITEM_ID },
    query: new URLSearchParams('page=1&pageSize=20'),
    body: undefined,
  },
}

const shapeOf = (schema: string): ContractShape => {
  const found = DEMO_CONTRACT_SHAPES.find((shape) => shape.schema === schema)
  if (found === undefined) throw new Error(`字段表缺失:${schema}`)
  return found
}

describe('演示数据与契约一致', () => {
  it('静态演示数据的字段名与契约 schema 一致,且没有契约外字段', () => {
    const cases = buildStaticCases()
    expect(cases.length).toBeGreaterThan(0)
    for (const testCase of cases) {
      expectContractShaped(testCase.shape, testCase.label, testCase.value)
    }
  })

  it('每条演示路由都返回契约同形信封,出参落在对应 schema 的字段表内', () => {
    expect(DEMO_ROUTES.length).toBeGreaterThan(0)

    for (const route of DEMO_ROUTES) {
      const context = ROUTE_CONTEXTS[`${route.method} ${route.path}`]
      expect(context, `缺少路由用例:${route.method} ${route.path}`).toBeDefined()

      resetDemoDataState()
      const response = route.respond(context as DemoRouteContext)
      const envelope = response.data

      expect(response.status, `${route.path} 状态码`).toBe(200)
      expectContractShaped(ENVELOPE_SHAPE, `信封 ${route.path}`, envelope)
      expect((envelope as { code: number }).code, `${route.path} 业务码`).toBe(0)
      expectContractShaped(
        shapeOf(route.schema),
        `出参 ${route.method} ${route.path}`,
        (envelope as { data: unknown }).data,
      )
    }
  })

  it('订单列表按契约分页字段出参,页大小不超过契约上限 100', () => {
    resetDemoDataState()
    const route = DEMO_ROUTES.find((item) => item.method === 'GET' && item.path === '/trade/orders')
    expect(route).toBeDefined()

    const response = route?.respond({
      params: {},
      query: new URLSearchParams('page=1&pageSize=1000'),
      body: undefined,
    })
    const payload = (response?.data as { data: { pageSize: number; page: number } }).data
    expect(payload.pageSize).toBe(100)
    expect(payload.page).toBe(1)
    expectContractShaped(ORDER_PAGE_SHAPE, '订单分页', payload)
  })

  it('反向自检:缺必填字段、多出契约外字段、值为 undefined 都会被点名', () => {
    const incomplete = diffKeys(ORDER_DETAIL_SHAPE, { orderId: 'O-20260901001' })
    expect(incomplete.missing).toContain('itemId')
    expect(incomplete.missing).toContain('status')

    const withExtra = diffKeys(ORDER_DETAIL_SHAPE, { ...DEMO_ORDERS[0], stock: 0 })
    expect(withExtra.extra).toEqual(['stock'])

    const withUndefined = diffKeys(ORDER_DETAIL_SHAPE, {
      ...DEMO_ORDERS[0],
      itemName: undefined,
    })
    expect(withUndefined.undefinedKeys).toEqual(['itemName'])
  })
})
