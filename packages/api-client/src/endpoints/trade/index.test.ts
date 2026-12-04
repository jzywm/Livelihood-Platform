import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ApiBody, ApiData } from '../../internal/api-types'
import { deriveEndpointNames } from '../../internal'
import { API_CODE_SUCCESS, setTransportAdapter } from '../../request'
import type { TransportAdapterConfig } from '../../transport'
import {
  acceptHomeServices,
  acceptOrders,
  ageCheckOrder,
  cancelOrders,
  createHomeService,
  createOrders,
  createOrdersPay,
  createOrdersRefund,
  disputeOrders,
  getDisputes,
  getOrders,
  getOrdersEvents,
  listHomeServices,
  listOrders,
  returnOrders,
  reviewOrders,
  reviewReturns,
  shipBackReturns,
  shipOrders,
} from './index'
import * as tradeEndpoints from './index'

/**
 * trade 端点模块的表驱动测试(任务 3.9)。
 *
 * 每个导出函数至少一条用例,断言四件事:
 * 1. 路径正确——查询参数拼进 URL、路径参数替换 `{param}`、真实地址里不留 `{`;
 * 2. 方法正确——GET 用 query、写操作用 body(body 以 JSON 文本发出,断言往返一致);
 * 3. 资金类写操作把调用方的 `idempotencyKey` 原样放进 `Idempotency-Key` 头;
 * 4. 返回值是 `request()` 解包后的 `Envelope.data`(而不是整个信封)。
 *
 * 假 adapter 是传输层既有注入点(与 `src/internal/endpoint-usage.test.ts`、
 * `src/request.test.ts` 同款),只用于测试,生产代码不这样做。
 *
 * 本机受限 shell 里 vitest 起不来(esbuild spawn EPERM),用例按仓库既有写法编写,
 * 由 `pnpm run test:coverage` 在正常环境执行。
 */

interface RecordedCall {
  readonly url: string
  readonly method?: string
  readonly data?: string
  readonly headers: Readonly<Record<string, string>>
}

interface AdapterResult {
  readonly status: number
  readonly data: unknown
}

/** 假 adapter 收到的调用记录(每个用例开始清空) */
let calls: RecordedCall[] = []

/** 成功信封里的 `data`,由各用例指定 */
let payload: unknown = null

/** 非空时让假 adapter 返回失败信封,用于断言业务码错误照常上抛 */
let failure: { readonly code: number; readonly message: string } | null = null

const testAdapter = async (config: TransportAdapterConfig): Promise<AdapterResult> => {
  calls.push({
    url: config.url,
    method: config.method,
    data: config.data,
    headers: { ...config.headers },
  })
  if (failure !== null) {
    return { status: 200, data: { code: failure.code, message: failure.message, data: null } }
  }
  return { status: 200, data: { code: API_CODE_SUCCESS, message: 'ok', data: payload } }
}

beforeEach(() => {
  calls = []
  payload = null
  failure = null
  setTransportAdapter(testAdapter)
})

afterEach(() => {
  setTransportAdapter(null)
})

// ── 契约 operation 清单(顺序同 services/trade/docs/openapi.yaml 的 paths)────────

const CONTRACT_OPERATIONS = [
  { method: 'GET', path: '/trade/orders' },
  { method: 'POST', path: '/trade/orders' },
  { method: 'GET', path: '/trade/orders/{orderId}' },
  { method: 'POST', path: '/trade/orders/{orderId}/pay' },
  { method: 'POST', path: '/trade/orders/{orderId}/cancel' },
  { method: 'GET', path: '/trade/orders/{orderId}/events' },
  { method: 'POST', path: '/trade/orders/{orderId}/ship' },
  { method: 'POST', path: '/trade/orders/{orderId}/accept' },
  { method: 'POST', path: '/trade/orders/{orderId}/refund' },
  { method: 'POST', path: '/trade/orders/{orderId}/dispute' },
  { method: 'GET', path: '/trade/disputes/{disputeId}' },
  { method: 'POST', path: '/trade/orders/{orderId}/return' },
  { method: 'POST', path: '/trade/returns/{returnId}/review' },
  { method: 'POST', path: '/trade/returns/{returnId}/ship-back' },
  { method: 'POST', path: '/trade/orders/{orderId}/review' },
  { method: 'POST', path: '/trade/home-service' },
  { method: 'GET', path: '/trade/home-services' },
  { method: 'POST', path: '/trade/home-services/{orderId}/accept' },
  { method: 'POST', path: '/trade/order/age-check' },
] as const

/** 派生器对这 19 个 operation 给出的函数名(与导出逐条比对) */
const DERIVED_NAMES = [
  'listOrders',
  'createOrders',
  'getOrders',
  'createOrdersPay',
  'cancelOrders',
  'getOrdersEvents',
  'shipOrders',
  'acceptOrders',
  'createOrdersRefund',
  'disputeOrders',
  'getDisputes',
  'returnOrders',
  'reviewReturns',
  'shipBackReturns',
  'reviewOrders',
  'createHomeService',
  'listHomeServices',
  'acceptHomeServices',
  'ageCheckOrder',
] as const

// ── 路径参数(契约里的 `{orderId}` 只是类型键)──────────────────────────────────

const orderId = 'O-20260901001'
const disputeId = 'DSP-20260901001'
const returnId = 'RET-20260901001'
const homeServiceOrderId = 'HS-20260901001'

// ── 请求体与响应样例:类型取自生成物,写错字段在编译期就失败 ──────────────────────

const orderCreateBody: ApiBody<'/trade/orders', 'post'> = {
  itemId: 'item_20260901001',
  qty: 2,
  receiverName: '王小明',
  receiverPhone: '13800138000',
  receiverAddress: '河北省石家庄市裕华区 XX 路 88 号',
  remark: '工作日送货',
}

const orderSubmitResult: ApiData<'/trade/orders', 'post'> = {
  orderId,
  escrowStatus: 'FROZEN',
}

const orderPage: ApiData<'/trade/orders', 'get'> = {
  list: [
    {
      orderId,
      itemName: '有机蔬菜礼盒',
      counterpartName: '张*饭馆',
      totalAmount: 199,
      status: 'PAID',
      createdAt: '2026-01-15T10:30:00Z',
    },
  ],
  total: 1,
  page: 2,
  pageSize: 20,
}

const orderDetail: ApiData<'/trade/orders/{orderId}', 'get'> = {
  order: {
    orderId,
    itemId: 'item_20260901001',
    itemName: '有机蔬菜礼盒',
    buyerName: '王*',
    sellerName: '张*饭馆',
    receiverName: '王小明',
    receiverPhone: '13800138000',
    receiverAddress: '河北省石家庄市裕华区 XX 路 88 号',
    qty: 2,
    totalAmount: 199,
    feeRate: 0.005,
    status: 'SHIPPED',
    createdAt: '2026-01-15T10:30:00Z',
    shippedAt: '2026-01-16T09:00:00Z',
  },
  escrow: { escrowId: 'esc_20260901001', status: 'FROZEN', amount: 199 },
  split: { splitId: 'spl_20260901001', goodsAmount: 198.01, feeAmount: 0.99, status: 'PENDING' },
}

const orderCancelResult: ApiData<'/trade/orders/{orderId}/cancel', 'post'> = {
  orderId,
  itemId: 'item_20260901001',
  itemName: '有机蔬菜礼盒',
  buyerName: '王*',
  sellerName: '张*饭馆',
  qty: 2,
  totalAmount: 199,
  feeRate: 0.005,
  status: 'CLOSED',
  createdAt: '2026-01-15T10:30:00Z',
}

const orderPayResult: ApiData<'/trade/orders/{orderId}/pay', 'post'> = {
  orderId,
  status: 'PAID',
  paidAt: '2026-01-15T10:30:00Z',
  simulated: true,
}

const orderEvents: ApiData<'/trade/orders/{orderId}/events', 'get'> = {
  orderId,
  events: [
    {
      eventId: 'evt_20260901001',
      orderId,
      status: 'PENDING_PAYMENT',
      actorRole: 'CONSUMER',
      occurredAt: '2026-01-15T10:30:00Z',
      note: null,
    },
    {
      eventId: 'evt_20260901002',
      orderId,
      status: 'CLOSED',
      actorRole: 'OPERATOR',
      occurredAt: '2026-01-15T11:00:00Z',
      note: '超时未支付自动关闭',
    },
  ],
}

const shipBody: ApiBody<'/trade/orders/{orderId}/ship', 'post'> = {
  logisticsNo: 'SF1234567890',
  carrier: '顺丰',
}

const shipResult: ApiData<'/trade/orders/{orderId}/ship', 'post'> = {
  orderId,
  status: 'SHIPPED',
  shippedAt: '2026-01-16T09:00:00Z',
}

const acceptBody: ApiBody<'/trade/orders/{orderId}/accept', 'post'> = {
  result: 'ACCEPTED',
  evidenceKeys: [],
}

const acceptResult: ApiData<'/trade/orders/{orderId}/accept', 'post'> = {
  orderId,
  status: 'COMPLETED',
  action: 'RELEASE',
}

const refundBody: ApiBody<'/trade/orders/{orderId}/refund', 'post'> = {
  reason: '到货破损',
  evidenceKeys: ['evidence/20260116/1.jpg'],
}

const refundResult: ApiData<'/trade/orders/{orderId}/refund', 'post'> = {
  orderId,
  status: 'REFUNDING',
}

const disputeBody: ApiBody<'/trade/orders/{orderId}/dispute', 'post'> = {
  claim: '货不对板,申请全额退款',
}

const disputeSubmitResult: ApiData<'/trade/orders/{orderId}/dispute', 'post'> = {
  disputeId,
  status: 'DISPUTING',
}

const disputeDetail: ApiData<'/trade/disputes/{disputeId}', 'get'> = {
  disputeId,
  orderId,
  claim: '货不对板,申请全额退款',
  evidenceKeys: ['evidence/20260116/1.jpg'],
  status: 'ARBITRATED',
  verdict: '支持买家,全额退款',
  publishedAt: '2026-01-18T10:00:00Z',
}

const returnBody: ApiBody<'/trade/orders/{orderId}/return', 'post'> = {
  reason: '验收后发现质量问题',
}

const returnSubmitResult: ApiData<'/trade/orders/{orderId}/return', 'post'> = {
  returnId,
  status: 'PENDING_REVIEW',
}

const returnReviewBody: ApiBody<'/trade/returns/{returnId}/review', 'post'> = {
  approve: true,
  reason: '情况属实',
}

const returnReviewResult: ApiData<'/trade/returns/{returnId}/review', 'post'> = {
  returnId,
  status: 'APPROVED',
}

const shipBackBody: ApiBody<'/trade/returns/{returnId}/ship-back', 'post'> = {
  shipBackType: 'EXPRESS',
  trackingNo: 'YT9876543210',
}

const shipBackResult: ApiData<'/trade/returns/{returnId}/ship-back', 'post'> = {
  returnId,
  status: 'RETURNED',
}

const tradeReviewBody: ApiBody<'/trade/orders/{orderId}/review', 'post'> = {
  rating: 5,
  comment: '发货及时,包装完好',
}

const tradeReviewResult: ApiData<'/trade/orders/{orderId}/review', 'post'> = {
  reviewId: 'REV-20260119-001',
}

const homeServiceBody: ApiBody<'/trade/home-service', 'post'> = {
  serviceType: '清洁',
  address: '石家庄市长安区某小区 3-2-501',
  time: '2026-01-20T09:00:00Z',
  remark: '有宠物,请提前告知',
}

const homeServiceSubmitResult: ApiData<'/trade/home-service', 'post'> = {
  orderId: homeServiceOrderId,
}

const homeServicePage: ApiData<'/trade/home-services', 'get'> = {
  list: [
    {
      orderId: homeServiceOrderId,
      serviceType: '清洁',
      address: '石家庄市长安区某小区 3-2-501',
      time: '2026-01-20T09:00:00Z',
      status: 'PENDING_ACCEPT',
      counterpartName: '李*',
      createdAt: '2026-01-15T10:30:00Z',
    },
  ],
  total: 1,
  page: 1,
  pageSize: 20,
}

const homeServiceAcceptResult: ApiData<'/trade/home-services/{orderId}/accept', 'post'> = {
  orderId: homeServiceOrderId,
  status: 'ACCEPTED',
}

const ageCheckBody: ApiBody<'/trade/order/age-check', 'post'> = {
  accountId: 'u_20260901001',
  itemId: 'item_20260901001',
}

const ageCheckResult: ApiData<'/trade/order/age-check', 'post'> = {
  allowed: false,
  reason: '未成年人不允许购买酒类商品',
}

/** 资金类写操作的幂等键:形态取自 `newIdempotencyKey`(`<场景 slug>:<uuid v4>`) */
const ORDER_IDEMPOTENCY_KEY = 'trade.order:11111111-2222-4333-8444-555555555555'
const ACCEPT_IDEMPOTENCY_KEY = 'trade.accept:66666666-7777-4888-8999-000000000000'
const REFUND_IDEMPOTENCY_KEY = 'trade.refund:99999999-aaaa-4bbb-8ccc-dddddddddddd'
const CANCEL_IDEMPOTENCY_KEY = 'trade.cancel:aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const REVIEW_IDEMPOTENCY_KEY = 'trade.review:bbbbbbbb-cccc-4ddd-8eee-ffffffffffff'

// ── 用例表:每个导出函数一条「路径 / 方法 / 参数正确 + 返回值解包」────────────────

interface EndpointCase {
  readonly name: string
  readonly method: 'GET' | 'POST'
  /** 期望的真实请求地址(含查询串、路径参数已替换) */
  readonly url: string
  /** 期望的请求体(JSON 往返后);无请求体的接口为 undefined */
  readonly body?: unknown
  /** 期望透传的幂等键(仅资金类写操作) */
  readonly idempotencyKey?: string
  /** 服务端返回并被解包的 data */
  readonly data: unknown
  readonly call: () => Promise<unknown>
}

const endpointCases: readonly EndpointCase[] = [
  {
    name: 'listOrders',
    method: 'GET',
    url: '/trade/orders?page=2&pageSize=20&status=PAID',
    data: orderPage,
    call: () => listOrders({ page: 2, pageSize: 20, status: 'PAID' }),
  },
  {
    name: 'createOrders',
    method: 'POST',
    url: '/trade/orders',
    body: orderCreateBody,
    idempotencyKey: ORDER_IDEMPOTENCY_KEY,
    data: orderSubmitResult,
    call: () => createOrders(orderCreateBody, { idempotencyKey: ORDER_IDEMPOTENCY_KEY }),
  },
  {
    name: 'getOrders',
    method: 'GET',
    url: `/trade/orders/${orderId}`,
    data: orderDetail,
    call: () => getOrders(orderId),
  },
  {
    name: 'createOrdersPay',
    method: 'POST',
    url: `/trade/orders/${orderId}/pay`,
    data: orderPayResult,
    call: () => createOrdersPay(orderId),
  },
  {
    name: 'cancelOrders',
    method: 'POST',
    url: `/trade/orders/${orderId}/cancel`,
    idempotencyKey: CANCEL_IDEMPOTENCY_KEY,
    data: orderCancelResult,
    call: () => cancelOrders(orderId, { idempotencyKey: CANCEL_IDEMPOTENCY_KEY }),
  },
  {
    name: 'getOrdersEvents',
    method: 'GET',
    url: `/trade/orders/${orderId}/events`,
    data: orderEvents,
    call: () => getOrdersEvents(orderId),
  },
  {
    name: 'shipOrders',
    method: 'POST',
    url: `/trade/orders/${orderId}/ship`,
    body: shipBody,
    data: shipResult,
    call: () => shipOrders(orderId, shipBody),
  },
  {
    name: 'acceptOrders',
    method: 'POST',
    url: `/trade/orders/${orderId}/accept`,
    body: acceptBody,
    idempotencyKey: ACCEPT_IDEMPOTENCY_KEY,
    data: acceptResult,
    call: () => acceptOrders(orderId, acceptBody, { idempotencyKey: ACCEPT_IDEMPOTENCY_KEY }),
  },
  {
    name: 'createOrdersRefund',
    method: 'POST',
    url: `/trade/orders/${orderId}/refund`,
    body: refundBody,
    idempotencyKey: REFUND_IDEMPOTENCY_KEY,
    data: refundResult,
    call: () => createOrdersRefund(orderId, refundBody, { idempotencyKey: REFUND_IDEMPOTENCY_KEY }),
  },
  {
    name: 'disputeOrders',
    method: 'POST',
    url: `/trade/orders/${orderId}/dispute`,
    body: disputeBody,
    data: disputeSubmitResult,
    call: () => disputeOrders(orderId, disputeBody),
  },
  {
    name: 'getDisputes',
    method: 'GET',
    url: `/trade/disputes/${disputeId}`,
    data: disputeDetail,
    call: () => getDisputes(disputeId),
  },
  {
    name: 'returnOrders',
    method: 'POST',
    url: `/trade/orders/${orderId}/return`,
    body: returnBody,
    data: returnSubmitResult,
    call: () => returnOrders(orderId, returnBody),
  },
  {
    name: 'reviewReturns',
    method: 'POST',
    url: `/trade/returns/${returnId}/review`,
    body: returnReviewBody,
    data: returnReviewResult,
    call: () => reviewReturns(returnId, returnReviewBody),
  },
  {
    name: 'shipBackReturns',
    method: 'POST',
    url: `/trade/returns/${returnId}/ship-back`,
    body: shipBackBody,
    data: shipBackResult,
    call: () => shipBackReturns(returnId, shipBackBody),
  },
  {
    name: 'reviewOrders',
    method: 'POST',
    url: `/trade/orders/${orderId}/review`,
    body: tradeReviewBody,
    idempotencyKey: REVIEW_IDEMPOTENCY_KEY,
    data: tradeReviewResult,
    call: () => reviewOrders(orderId, tradeReviewBody, { idempotencyKey: REVIEW_IDEMPOTENCY_KEY }),
  },
  {
    name: 'createHomeService',
    method: 'POST',
    url: '/trade/home-service',
    body: homeServiceBody,
    data: homeServiceSubmitResult,
    call: () => createHomeService(homeServiceBody),
  },
  {
    name: 'listHomeServices',
    method: 'GET',
    url: '/trade/home-services?page=1&pageSize=20&status=PENDING_ACCEPT',
    data: homeServicePage,
    call: () => listHomeServices({ page: 1, pageSize: 20, status: 'PENDING_ACCEPT' }),
  },
  {
    name: 'acceptHomeServices',
    method: 'POST',
    url: `/trade/home-services/${homeServiceOrderId}/accept`,
    data: homeServiceAcceptResult,
    call: () => acceptHomeServices(homeServiceOrderId),
  },
  {
    name: 'ageCheckOrder',
    method: 'POST',
    url: '/trade/order/age-check',
    body: ageCheckBody,
    data: ageCheckResult,
    call: () => ageCheckOrder(ageCheckBody),
  },
]

describe('trade 端点模块:路径 / 方法 / 参数 / 解包', () => {
  for (const testCase of endpointCases) {
    it(`${testCase.name}:${testCase.method} ${testCase.url}`, async () => {
      payload = testCase.data

      const result = await testCase.call()

      expect(calls).toHaveLength(1)
      expect(calls[0].url).toBe(testCase.url)
      // 传输层(axios)把 method 规范为小写,断言与大小写无关
      expect(calls[0].method?.toUpperCase()).toBe(testCase.method)
      // 契约路径里的 `{param}` 只是类型键,真实地址里必须已替换为值
      expect(calls[0].url).not.toContain('{')

      if (testCase.body === undefined) {
        // 无请求体的接口(读接口 / 服务方接单)不带 body
        expect(calls[0].data).toBeUndefined()
      } else {
        expect(JSON.parse(calls[0].data ?? '')).toEqual(testCase.body)
      }

      if (testCase.idempotencyKey !== undefined) {
        // 资金类写操作:调用方的键原样透传,端点不改写
        expect(calls[0].headers['Idempotency-Key']).toBe(testCase.idempotencyKey)
      }

      // 返回值是 Envelope.data,信封已在 request() 内解开
      expect(result).toEqual(testCase.data)
    })
  }

  it('可省略的查询参数不出现时,URL 不带空查询串', async () => {
    payload = orderPage
    await listOrders()
    expect(calls[0].url).toBe('/trade/orders')

    calls = []
    payload = homeServicePage
    await listHomeServices()
    expect(calls[0].url).toBe('/trade/home-services')
  })

  it('同一幂等键在重试中复用,端点不改写、不重新生成', async () => {
    payload = orderSubmitResult

    await createOrders(orderCreateBody, { idempotencyKey: ORDER_IDEMPOTENCY_KEY })
    await createOrders(orderCreateBody, { idempotencyKey: ORDER_IDEMPOTENCY_KEY })

    expect(calls).toHaveLength(2)
    expect(calls[0].headers['Idempotency-Key']).toBe(ORDER_IDEMPOTENCY_KEY)
    expect(calls[1].headers['Idempotency-Key']).toBe(ORDER_IDEMPOTENCY_KEY)
  })

  it('建单请求体带秒杀凭证(seckillVoucher)时原样透传(D8 握手)', async () => {
    payload = orderSubmitResult
    const seckillOrderCreateBody: ApiBody<'/trade/orders', 'post'> = {
      ...orderCreateBody,
      seckillVoucher: 'skv_8f7e6d5c4b3a',
    }

    await createOrders(seckillOrderCreateBody, { idempotencyKey: ORDER_IDEMPOTENCY_KEY })

    expect(calls).toHaveLength(1)
    expect(calls[0].url).toBe('/trade/orders')
    expect(calls[0].method?.toUpperCase()).toBe('POST')
    // 端点不做二次加工:凭证随请求体原样发出,不拆分、不改写
    expect(JSON.parse(calls[0].data ?? '')).toEqual(seckillOrderCreateBody)
  })

  it('非资金类写操作不给键时,幂等键仍由传输层按既有规则生成;读接口不带该头', async () => {
    payload = shipResult

    await shipOrders(orderId, shipBody)
    expect(typeof calls[0].headers['Idempotency-Key']).toBe('string')
    expect(calls[0].headers['Idempotency-Key']).not.toBe('')

    calls = []
    payload = orderPage
    await listOrders()
    expect(calls[0].headers['Idempotency-Key']).toBeUndefined()
  })

  it('业务失败由 request() 统一抛出,端点不自带第二套错误处理', async () => {
    failure = { code: 3008, message: '幂等键冲突,返回原结果' }

    await expect(
      createOrders(orderCreateBody, { idempotencyKey: ORDER_IDEMPOTENCY_KEY }),
    ).rejects.toThrow('幂等键冲突,返回原结果')
  })
})

/** 按名字取命名空间成员的运行时形态(`ContractPaths` / `TradeWriteOptions` 等纯类型导出不在此) */
const exportedValue = (name: string): unknown =>
  (tradeEndpoints as unknown as Record<string, unknown>)[name]

describe('trade 端点模块的导出面与命名派生器', () => {
  it('恰好导出 19 个具名函数,且函数名与契约 operation 一一对应', () => {
    const exportedNames = Object.keys(tradeEndpoints)
      .filter((name) => typeof exportedValue(name) === 'function')
      .sort()

    expect(exportedNames).toHaveLength(19)
    expect(exportedNames).toEqual([...DERIVED_NAMES].sort())
  })

  it('函数名与 deriveEndpointNames 对同一批 operation 的派生结果逐条一致', () => {
    const derived = deriveEndpointNames(CONTRACT_OPERATIONS)

    expect(derived.map((endpoint) => endpoint.name)).toEqual([...DERIVED_NAMES])
    for (const endpoint of derived) {
      expect(typeof exportedValue(endpoint.name)).toBe('function')
    }
  })
})