import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ApiBody, ApiData } from '../../internal/api-types'
import { deriveEndpointNames } from '../../internal/naming'
import type { HttpMethod } from '../../internal/naming'
import { API_CODE_SUCCESS, setTransportAdapter } from '../../request'
import type { TransportAdapterConfig } from '../../transport'
import * as endpoints from './index'

/**
 * dash 服务端点用例(任务 3.10):表驱动,8 个导出函数每个至少一条
 * 「路径 / 方法 / 参数正确 + 返回值解包」用例。
 *
 * 三条断言口径来自本变更的调用契约:
 * - 路径参数进 URL、查询参数进 query 串(GET 用 query、写操作用 body);
 * - 一律经 `request()` 发请求,故断言的是传输层收到的 URL / 方法 / 请求体 / 幂等键头,
 *   不自建第二套通道;
 * - 信封在 `request()` 内解开,端点函数直接返回 `data`,用例断言它与造好的响应一致。
 *
 * 夹具类型不用手写:`ApiBody` 校验请求体,`ApiData` 校验响应体,二者都取自生成物;
 * 函数名不写死期望值,而是与 `naming.ts` 的派生结果对照(design.md D3)。
 *
 * 假 adapter 是传输层既有注入点(与 `src/internal/endpoint-usage.test.ts`、`request.test.ts` 同款),
 * 生产代码里不出现。
 */

interface RecordedCall {
  readonly url: string
  readonly method?: string
  readonly data?: string
  readonly headers: Record<string, string>
}

interface AdapterResult {
  readonly status: number
  readonly data: unknown
}

type Responder = (call: RecordedCall) => AdapterResult

let calls: RecordedCall[] = []

/** 成功信封:`request()` 解包后返回里面的 data */
const envelopeBody = (data: unknown): unknown => ({
  code: API_CODE_SUCCESS,
  message: 'ok',
  data,
  traceId: 'trace-dash-1',
  timestamp: '2026-01-15T10:30:00Z',
})

const ok = (data: unknown): AdapterResult => ({ status: 200, data: envelopeBody(data) })

let respond: Responder = () => ok(null)

const testAdapter = async (config: TransportAdapterConfig): Promise<AdapterResult> => {
  const call: RecordedCall = {
    url: config.url,
    method: config.method,
    data: config.data,
    headers: config.headers,
  }
  calls.push(call)
  return respond(call)
}

/** 头名大小写不敏感读取(axios 会把头规范化);缺省取最近一次调用 */
const headerOf = (name: string, index: number = calls.length - 1): string | undefined => {
  const call = calls[index]
  if (call === undefined) return undefined
  const key = Object.keys(call.headers).find((item) => item.toLowerCase() === name.toLowerCase())
  return key === undefined ? undefined : call.headers[key]
}

beforeEach(() => {
  calls = []
  respond = () => ok(null)
  setTransportAdapter(testAdapter)
})

afterEach(() => {
  setTransportAdapter(null)
})

// ── 请求体夹具:用生成物的 `ApiBody` 校验(不手写同形类型)────────────────────────────

const alertDisposeBody = {
  conclusion: '已通知商户更新证照',
  note: '商户承诺 3 日内补传',
} satisfies ApiBody<'/dash/alerts/{alertId}/dispose', 'post'>

const couponIssueBody = {
  batchId: 'cb_20260901',
  rule: {
    amount: '10.00',
    validFrom: '2026-09-01',
    validTo: '2026-12-31',
    total: 10000,
    merchantScope: '参与活动的餐饮商户',
  },
  authorizedBy: 'SZ2026-001',
} satisfies ApiBody<'/dash/coupon/issue', 'post'>

const couponClaimBody = {
  batchId: 'cb_20260901',
} satisfies ApiBody<'/dash/coupons/claim', 'post'>

const couponRedeemBody = {
  couponCode: 'MZCP-8F7E6D5C',
  merchantId: 'm_20260825001',
} satisfies ApiBody<'/dash/coupon/redeem', 'post'>

// ── 幂等键夹具:键由意图层生成,端点只透传(`src/idempotency.ts` D2 形态)───────────
const CLAIM_IDEMPOTENCY_KEY = 'dash.coupon:0f1e2d3c-4b5a-4c6d-8e9f-0a1b2c3d4e5f'
const ISSUE_IDEMPOTENCY_KEY = 'dash.coupon:1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d'
const REDEEM_IDEMPOTENCY_KEY = 'dash.coupon:2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e'

// ── 端点表:8 个 operation 各一行 ────────────────────────────────────────────────

interface EndpointCase {
  /** 端点函数名(必须等于 naming.ts 对该 (方法, 路径) 的派生结果) */
  readonly name: keyof typeof endpoints
  readonly method: HttpMethod
  /** 契约路径(`{param}` 只是类型键) */
  readonly path: string
  /** 按契约给最小合法参数后真正调用端点函数 */
  readonly call: () => Promise<unknown>
  /** 传输层应收到的 URL(路径参数已替换、查询参数已拼接) */
  readonly expectedUrl: string
  /** 写操作应发出的 JSON 体;GET 无请求体 */
  readonly expectedBody?: unknown
  /** 调用方给出的幂等键(仅资金类 / 重复提交敏感的写操作);应原样出现在请求头上 */
  readonly idempotencyKey?: string
  /** 造好的成功信封 data(类型经 `ApiData` 校验),也是端点函数的返回值 */
  readonly response: unknown
}

const alertId = 'al_8f7e6d5c4b3a'

const ENDPOINT_CASES: readonly EndpointCase[] = [
  {
    name: 'listFees',
    method: 'GET',
    path: '/dash/fees',
    call: () => endpoints.listFees({ category: 'catering' }),
    expectedUrl: '/dash/fees?category=catering',
    response: {
      items: [
        {
          category: '餐饮',
          rateMin: 0.005,
          rateMax: 0.01,
          description: '按成交额比例收取,仅撮合服务费,无隐性扣费',
          updatedAt: '2026-09-01T10:00:00Z',
        },
      ],
      rules: '费率调整前提前 30 天公示并告知商户',
      updatedAt: '2026-09-01T10:00:00Z',
    } satisfies ApiData<'/dash/fees', 'get'>,
  },
  {
    name: 'listAlerts',
    method: 'GET',
    path: '/dash/alerts',
    call: () =>
      endpoints.listAlerts({
        page: 1,
        pageSize: 20,
        type: 'CERT_EXPIRING',
        level: 'WARNING',
        status: 'OPEN',
      }),
    expectedUrl: '/dash/alerts?page=1&pageSize=20&type=CERT_EXPIRING&level=WARNING&status=OPEN',
    response: {
      list: [
        {
          alertId,
          type: 'CERT_EXPIRING',
          level: 'WARNING',
          merchantName: '张*饭馆',
          title: '营业执照将于 7 天后到期',
          detail: '营业执照有效期至 2026-09-08',
          status: 'OPEN',
          createdAt: '2026-09-01T08:00:00Z',
        },
      ],
      total: 1,
      page: 1,
      pageSize: 20,
    } satisfies ApiData<'/dash/alerts', 'get'>,
  },
  {
    name: 'disposeAlerts',
    method: 'POST',
    path: '/dash/alerts/{alertId}/dispose',
    call: () => endpoints.disposeAlerts(alertId, alertDisposeBody),
    expectedUrl: `/dash/alerts/${alertId}/dispose`,
    expectedBody: alertDisposeBody,
    response: {
      alertId,
      status: 'DISPOSED',
      disposedBy: '王*员',
      disposedAt: '2026-09-02T09:00:00Z',
    } satisfies ApiData<'/dash/alerts/{alertId}/dispose', 'post'>,
  },
  {
    name: 'listRating',
    method: 'GET',
    path: '/dash/rating',
    call: () => endpoints.listRating({ page: 2, pageSize: 10, scoreMin: 0, scoreMax: 60 }),
    expectedUrl: '/dash/rating?page=2&pageSize=10&scoreMin=0&scoreMax=60',
    response: {
      list: [
        {
          merchantId: 'm_20260825001',
          merchantName: '张*饭馆',
          creditScore: 78,
          riskLevel: 'MEDIUM',
          inspectFrequency: 'NORMAL',
          updatedAt: '2026-09-01T10:00:00Z',
        },
      ],
      total: 1,
      page: 2,
      pageSize: 10,
    } satisfies ApiData<'/dash/rating', 'get'>,
  },
  {
    name: 'issueCoupon',
    method: 'POST',
    path: '/dash/coupon/issue',
    call: () => endpoints.issueCoupon(couponIssueBody, { idempotencyKey: ISSUE_IDEMPOTENCY_KEY }),
    expectedUrl: '/dash/coupon/issue',
    expectedBody: couponIssueBody,
    idempotencyKey: ISSUE_IDEMPOTENCY_KEY,
    response: {
      batchId: 'cb_20260901',
      status: 'ISSUED',
    } satisfies ApiData<'/dash/coupon/issue', 'post'>,
  },
  {
    name: 'claimCoupons',
    method: 'POST',
    path: '/dash/coupons/claim',
    call: () => endpoints.claimCoupons(couponClaimBody, { idempotencyKey: CLAIM_IDEMPOTENCY_KEY }),
    expectedUrl: '/dash/coupons/claim',
    expectedBody: couponClaimBody,
    idempotencyKey: CLAIM_IDEMPOTENCY_KEY,
    response: {
      couponId: 'cp_8f7e6d5c4b3a',
      couponCode: 'MZCP-8F7E6D5C',
      amount: '10.00',
      validTo: '2026-12-31',
    } satisfies ApiData<'/dash/coupons/claim', 'post'>,
  },
  {
    name: 'listCouponsMine',
    method: 'GET',
    path: '/dash/coupons/mine',
    call: () => endpoints.listCouponsMine({ page: 1, pageSize: 20, status: 'AVAILABLE' }),
    expectedUrl: '/dash/coupons/mine?page=1&pageSize=20&status=AVAILABLE',
    response: {
      list: [
        {
          couponId: 'cp_8f7e6d5c4b3a',
          couponCode: 'MZCP-8F7E6D5C',
          amount: '10.00',
          validFrom: '2026-09-01',
          validTo: '2026-12-31',
          status: 'AVAILABLE',
        },
      ],
      total: 1,
      page: 1,
      pageSize: 20,
    } satisfies ApiData<'/dash/coupons/mine', 'get'>,
  },
  {
    name: 'redeemCoupon',
    method: 'POST',
    path: '/dash/coupon/redeem',
    call: () =>
      endpoints.redeemCoupon(couponRedeemBody, { idempotencyKey: REDEEM_IDEMPOTENCY_KEY }),
    expectedUrl: '/dash/coupon/redeem',
    expectedBody: couponRedeemBody,
    idempotencyKey: REDEEM_IDEMPOTENCY_KEY,
    response: {
      couponId: 'cp_8f7e6d5c4b3a',
      status: 'USED',
      redeemedAt: '2026-09-10T12:00:00Z',
      discountAmount: '10.00',
    } satisfies ApiData<'/dash/coupon/redeem', 'post'>,
  },
]

describe('dash 端点:路径 / 方法 / 参数正确,返回值已解包', () => {
  for (const testCase of ENDPOINT_CASES) {
    it(`${testCase.method} ${testCase.path} → ${testCase.name}`, async () => {
      respond = () => ok(testCase.response)

      const result = await testCase.call()

      expect(calls).toHaveLength(1)
      const call = calls[0]

      // 路径参数已替换进 URL:契约路径里的 `{param}` 不会出现在真实地址里
      expect(call.url).toBe(testCase.expectedUrl)
      expect(call.url).not.toContain('{')
      expect(call.method?.toUpperCase()).toBe(testCase.method)

      if (testCase.expectedBody === undefined) {
        // GET 不带请求体
        expect(call.data).toBeUndefined()
      } else {
        expect(JSON.parse(call.data as string)).toEqual(testCase.expectedBody)
      }

      if (testCase.idempotencyKey !== undefined) {
        // 幂等键原样透传,端点不重新生成(design.md 幂等键口径)
        expect(headerOf('Idempotency-Key')).toBe(testCase.idempotencyKey)
      }

      // 信封在 request() 内解开:端点函数直接返回 data
      expect(result).toEqual(testCase.response)
    })
  }
})

describe('dash 端点:导出与命名契约', () => {
  const exportedFunctionNames = (): string[] =>
    Object.entries(endpoints)
      .filter(([, value]) => typeof value === 'function')
      .map(([name]) => name)
      .sort()

  it('导出函数数为 8,与契约 operation 数一致', () => {
    expect(exportedFunctionNames()).toHaveLength(8)
    expect(ENDPOINT_CASES).toHaveLength(8)
  })

  it('导出函数名与 naming.ts 的派生结果逐一对应(未自行命名、未登记覆写)', () => {
    const derived = deriveEndpointNames(
      ENDPOINT_CASES.map(({ method, path }) => ({ method, path })),
    )

    expect(derived).toHaveLength(8)
    // 同服务命名空间内无同名冲突,故不带数字后缀
    expect(new Set(derived.map((entry) => entry.name)).size).toBe(8)
    expect(derived.map((entry) => entry.name).sort()).toEqual(exportedFunctionNames())
    expect(ENDPOINT_CASES.map((testCase) => testCase.name).sort()).toEqual(exportedFunctionNames())
  })

  it('逐条:用例登记的端点函数名等于该 (方法, 路径) 的派生名', () => {
    for (const testCase of ENDPOINT_CASES) {
      const [exercised] = deriveEndpointNames([{ method: testCase.method, path: testCase.path }])

      expect(exercised.name).toBe(testCase.name)
      expect(exercised.method).toBe(testCase.method)
      expect(exercised.path).toBe(testCase.path)
      expect(exercised.overridden).toBe(false)
    }
  })
})

describe('dash 端点:资金类写操作的幂等键', () => {
  it('领取消费券(契约声明 Idempotency-Key)给出的键原样透传', async () => {
    respond = () =>
      ok({
        couponId: 'cp_8f7e6d5c4b3a',
        couponCode: 'MZCP-8F7E6D5C',
        amount: '10.00',
        validTo: '2026-12-31',
      })

    await endpoints.claimCoupons(couponClaimBody, { idempotencyKey: CLAIM_IDEMPOTENCY_KEY })

    expect(headerOf('Idempotency-Key')).toBe(CLAIM_IDEMPOTENCY_KEY)
  })

  it('同一意图重放两次复用同一把键(端点不换键)', async () => {
    respond = () =>
      ok({
        couponId: 'cp_8f7e6d5c4b3a',
        status: 'USED',
        redeemedAt: '2026-09-10T12:00:00Z',
      })

    await endpoints.redeemCoupon(couponRedeemBody, { idempotencyKey: REDEEM_IDEMPOTENCY_KEY })
    await endpoints.redeemCoupon(couponRedeemBody, { idempotencyKey: REDEEM_IDEMPOTENCY_KEY })

    expect(calls).toHaveLength(2)
    expect(headerOf('Idempotency-Key', 0)).toBe(REDEEM_IDEMPOTENCY_KEY)
    expect(headerOf('Idempotency-Key', 1)).toBe(REDEEM_IDEMPOTENCY_KEY)
  })

  it('未给键的发券写操作仍带一把非空幂等键(由传输层兜底,端点不自己造键)', async () => {
    respond = () => ok({ batchId: 'cb_20260901', status: 'ISSUED' })

    await endpoints.issueCoupon(couponIssueBody)

    expect(headerOf('Idempotency-Key')).toBeTruthy()
    expect(headerOf('Idempotency-Key')).not.toBe('')
  })
})

describe('dash 端点:错误原样上抛', () => {
  it('业务失败信封由 request() 解释成 ApiError,端点不自带第二套错误处理', async () => {
    respond = () => ({
      status: 422,
      data: {
        code: 3007,
        message: '状态不允许该操作',
        data: null,
        traceId: 'trace-dash-1',
        timestamp: '2026-01-15T10:30:00Z',
      },
    })

    await expect(endpoints.disposeAlerts(alertId, alertDisposeBody)).rejects.toMatchObject({
      name: 'ApiError',
      kind: 'business',
      code: 3007,
      status: 422,
    })

    expect(calls).toHaveLength(1)
  })
})
