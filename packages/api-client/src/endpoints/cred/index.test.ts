import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ApiBody, ApiData } from '../../internal/api-types'
import { deriveEndpointNames } from '../../internal/naming'
import type { HttpMethod } from '../../internal/naming'
import { API_CODE_SUCCESS, setTransportAdapter } from '../../request'
import type { TransportAdapterConfig } from '../../transport'
import * as endpoints from './index'

/**
 * cred 服务端点用例(任务 3.4):表驱动,每个导出函数至少一条
 * 「路径 / 方法 / 参数正确 + 返回值解包」用例。
 *
 * 三条断言口径来自本变更的调用契约:
 * - 路径参数进 URL、查询参数进 query 串(GET 用 query、写操作用 body);
 * - 一律经 `request()` 发请求,故断言的是传输层收到的 URL / 方法 / 请求体,不自建第二套通道;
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
  traceId: 'trace-cred-1',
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

/** 头名大小写不敏感读取(axios 会把头规范化) */
const headerOf = (name: string): string | undefined => {
  const call = calls[calls.length - 1]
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

const merchantOnboardBody = {
  licenseNo: '91130100MA0XXXXXXX',
  licenseImageKey: 'cert/oss/2026/01/license001.jpg',
  legalPerson: '张*',
  scope: '餐饮服务；食品销售',
  category: '餐饮',
} satisfies ApiBody<'/cred/merchant', 'post'>

const merchantUpdateBody = {
  scope: '餐饮服务；食品销售',
  contact: '13800000000',
} satisfies ApiBody<'/cred/merchants/{merchantId}', 'put'>

const priceListUpdateBody = {
  items: [{ name: '农药(除草剂)', spec: '500ml/瓶', unit: '瓶', price: '15.5' }],
  version: 3,
} satisfies ApiBody<'/cred/merchants/{merchantId}/price', 'put'>

const commitmentUpdateBody = {
  commit: false,
  reason: '停业撤销承诺',
} satisfies ApiBody<'/cred/merchants/{merchantId}/commitment', 'put'>

const ageGateBody = {
  restricted: true,
} satisfies ApiBody<'/cred/merchants/{merchantId}/age-gate', 'put'>

const personOnboardBody = {
  occupation: '厨师',
  healthCertKeys: ['cert/oss/2026/01/health001.jpg'],
} satisfies ApiBody<'/cred/persons', 'post'>

// ── 端点表:14 个 operation 各一行 ────────────────────────────────────────────────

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
  /** 造好的成功信封 data(类型经 `ApiData` 校验),也是端点函数的返回值 */
  readonly response: unknown
}

const merchantId = 'm_20260825001'
const personId = 'p_20260115001'

const ENDPOINT_CASES: readonly EndpointCase[] = [
  {
    name: 'createMerchant',
    method: 'POST',
    path: '/cred/merchant',
    call: () => endpoints.createMerchant(merchantOnboardBody),
    expectedUrl: '/cred/merchant',
    expectedBody: merchantOnboardBody,
    response: {
      merchantId,
      auditStatus: 'PENDING',
    } satisfies ApiData<'/cred/merchant', 'post'>,
  },
  {
    name: 'listMerchants',
    method: 'GET',
    path: '/cred/merchants',
    call: () =>
      endpoints.listMerchants({
        page: 1,
        pageSize: 20,
        category: 'food',
        keyword: 'zhang',
        minScore: 85,
      }),
    expectedUrl: '/cred/merchants?page=1&pageSize=20&category=food&keyword=zhang&minScore=85',
    response: {
      list: [{ merchantId, name: '张*饭馆', category: '餐饮', creditScore: 90, reviewRate: 0.95 }],
      total: 1,
      page: 1,
      pageSize: 20,
    } satisfies ApiData<'/cred/merchants', 'get'>,
  },
  {
    name: 'listMerchantsAudit',
    method: 'GET',
    path: '/cred/merchants/audit',
    call: () =>
      endpoints.listMerchantsAudit({
        page: 2,
        pageSize: 50,
        industry: 'catering',
        certStatus: 'EXPIRING',
        keyword: 'm_2026',
      }),
    expectedUrl:
      '/cred/merchants/audit?page=2&pageSize=50&industry=catering&certStatus=EXPIRING&keyword=m_2026',
    response: {
      list: [
        {
          merchantId,
          name: '张*饭馆',
          industry: '餐饮',
          certStatus: 'EXPIRING',
          creditScore: 88,
          updatedAt: '2026-01-15T10:30:00Z',
        },
      ],
      total: 1,
      page: 2,
      pageSize: 50,
    } satisfies ApiData<'/cred/merchants/audit', 'get'>,
  },
  {
    name: 'getMerchants',
    method: 'GET',
    path: '/cred/merchants/{merchantId}',
    call: () => endpoints.getMerchants(merchantId),
    expectedUrl: `/cred/merchants/${merchantId}`,
    response: {
      archive: { merchantId, name: '张*饭馆', category: '餐饮', creditScore: 90 },
    } satisfies ApiData<'/cred/merchants/{merchantId}', 'get'>,
  },
  {
    name: 'updateMerchants',
    method: 'PUT',
    path: '/cred/merchants/{merchantId}',
    call: () => endpoints.updateMerchants(merchantId, merchantUpdateBody),
    expectedUrl: `/cred/merchants/${merchantId}`,
    expectedBody: merchantUpdateBody,
    response: {
      merchantId,
      updatedAt: '2026-01-15T10:30:00Z',
    } satisfies ApiData<'/cred/merchants/{merchantId}', 'put'>,
  },
  {
    name: 'getMerchantsPrice',
    method: 'GET',
    path: '/cred/merchants/{merchantId}/price',
    call: () => endpoints.getMerchantsPrice(merchantId),
    expectedUrl: `/cred/merchants/${merchantId}/price`,
    response: {
      items: [{ name: '农药(除草剂)', price: '15.5' }],
      version: 4,
      updatedAt: '2026-01-15T10:30:00Z',
      history: [{ version: 3, updatedAt: '2026-01-08T09:00:00Z' }],
    } satisfies ApiData<'/cred/merchants/{merchantId}/price', 'get'>,
  },
  {
    name: 'updateMerchantsPrice',
    method: 'PUT',
    path: '/cred/merchants/{merchantId}/price',
    call: () => endpoints.updateMerchantsPrice(merchantId, priceListUpdateBody),
    expectedUrl: `/cred/merchants/${merchantId}/price`,
    expectedBody: priceListUpdateBody,
    response: {
      version: 4,
      updatedAt: '2026-01-15T10:30:00Z',
    } satisfies ApiData<'/cred/merchants/{merchantId}/price', 'put'>,
  },
  {
    name: 'updateMerchantsCommitment',
    method: 'PUT',
    path: '/cred/merchants/{merchantId}/commitment',
    call: () => endpoints.updateMerchantsCommitment(merchantId, commitmentUpdateBody),
    expectedUrl: `/cred/merchants/${merchantId}/commitment`,
    expectedBody: commitmentUpdateBody,
    response: {
      status: 'REVOKED',
      updatedAt: '2026-01-15T10:30:00Z',
    } satisfies ApiData<'/cred/merchants/{merchantId}/commitment', 'put'>,
  },
  {
    name: 'updateMerchantsAgeGate',
    method: 'PUT',
    path: '/cred/merchants/{merchantId}/age-gate',
    call: () => endpoints.updateMerchantsAgeGate(merchantId, ageGateBody),
    expectedUrl: `/cred/merchants/${merchantId}/age-gate`,
    expectedBody: ageGateBody,
    response: {
      restricted: true,
      updatedAt: '2026-01-15T10:30:00Z',
    } satisfies ApiData<'/cred/merchants/{merchantId}/age-gate', 'put'>,
  },
  {
    name: 'createPersons',
    method: 'POST',
    path: '/cred/persons',
    call: () => endpoints.createPersons(personOnboardBody),
    expectedUrl: '/cred/persons',
    expectedBody: personOnboardBody,
    response: {
      personId,
      auditStatus: 'PENDING',
    } satisfies ApiData<'/cred/persons', 'post'>,
  },
  {
    name: 'getPersons',
    method: 'GET',
    path: '/cred/persons/{personId}',
    call: () => endpoints.getPersons(personId),
    expectedUrl: `/cred/persons/${personId}`,
    response: {
      personId,
      name: '李*华',
      occupation: '厨师',
      creditScore: 88,
    } satisfies ApiData<'/cred/persons/{personId}', 'get'>,
  },
  {
    name: 'getScores',
    method: 'GET',
    path: '/cred/scores/{subjectId}',
    call: () => endpoints.getScores(merchantId),
    expectedUrl: `/cred/scores/${merchantId}`,
    response: {
      subjectId: merchantId,
      subjectType: 'MERCHANT',
      score: 90,
      dims: [{ name: '基础合规', weight: 0.6, score: 92 }],
      updatedAt: '2026-01-15T10:30:00Z',
    } satisfies ApiData<'/cred/scores/{subjectId}', 'get'>,
  },
  {
    name: 'listScoreMine',
    method: 'GET',
    path: '/cred/score/mine',
    call: () => endpoints.listScoreMine(),
    expectedUrl: '/cred/score/mine',
    response: {
      subjectId: personId,
      subjectType: 'PERSON',
      score: 88,
      dims: [{ name: '经营行为', weight: 0.4, score: 86 }],
      updatedAt: '2026-01-15T10:30:00Z',
      deductions: [
        { reason: '投诉办结扣分', points: -2, at: '2026-01-10T09:00:00Z', appealable: true },
      ],
    } satisfies ApiData<'/cred/score/mine', 'get'>,
  },
  {
    name: 'listRedblack',
    method: 'GET',
    path: '/cred/redblack',
    call: () =>
      endpoints.listRedblack({
        page: 1,
        pageSize: 20,
        type: 'MERCHANT',
        listType: 'RED',
        category: 'food',
      }),
    expectedUrl: '/cred/redblack?page=1&pageSize=20&type=MERCHANT&listType=RED&category=food',
    response: {
      list: [
        {
          subjectId: merchantId,
          name: '张*饭馆',
          subjectType: 'MERCHANT',
          score: 90,
          listType: 'RED',
        },
      ],
      total: 1,
      page: 1,
      pageSize: 20,
    } satisfies ApiData<'/cred/redblack', 'get'>,
  },
]

describe('cred 端点:路径 / 方法 / 参数正确,返回值已解包', () => {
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

      // 信封在 request() 内解开:端点函数直接返回 data
      expect(result).toEqual(testCase.response)
    })
  }
})

describe('cred 端点:导出与命名契约', () => {
  const exportedFunctionNames = (): string[] =>
    Object.entries(endpoints)
      .filter(([, value]) => typeof value === 'function')
      .map(([name]) => name)
      .sort()

  it('导出函数数为 14,与契约 operation 数一致', () => {
    expect(exportedFunctionNames()).toHaveLength(14)
    expect(ENDPOINT_CASES).toHaveLength(14)
  })

  it('导出函数名与 naming.ts 的派生结果逐一对应(未自行命名、未登记覆写)', () => {
    const derived = deriveEndpointNames(
      ENDPOINT_CASES.map(({ method, path }) => ({ method, path })),
    )

    expect(derived).toHaveLength(14)
    // 同服务命名空间内无同名冲突,故不带数字后缀
    expect(new Set(derived.map((entry) => entry.name)).size).toBe(14)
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

describe('cred 端点:写操作的幂等键', () => {
  it('调用方给出的 idempotencyKey 原样透传为 Idempotency-Key 头', async () => {
    respond = () => ok({ merchantId, updatedAt: '2026-01-15T10:30:00Z' })

    await endpoints.updateMerchants(merchantId, merchantUpdateBody, 'cred.merchant:0f1e2d3c')

    expect(headerOf('Idempotency-Key')).toBe('cred.merchant:0f1e2d3c')
  })

  it('未给键时写操作仍带一把非空幂等键(由传输层兜底,端点不自己造键)', async () => {
    respond = () => ok({ personId, auditStatus: 'PENDING' })

    await endpoints.createPersons(personOnboardBody)

    expect(headerOf('Idempotency-Key')).toBeTruthy()
    expect(headerOf('Idempotency-Key')).not.toBe('')
  })
})

describe('cred 端点:错误原样上抛', () => {
  it('业务失败信封由 request() 解释成 ApiError,端点不自带第二套错误处理', async () => {
    respond = () => ({
      status: 200,
      data: {
        code: 3005,
        message: '商户未入驻',
        data: null,
        traceId: 'trace-cred-1',
        timestamp: '2026-01-15T10:30:00Z',
      },
    })

    await expect(
      endpoints.updateMerchantsCommitment(merchantId, commitmentUpdateBody),
    ).rejects.toMatchObject({ name: 'ApiError', kind: 'business', code: 3005, status: 200 })

    expect(calls).toHaveLength(1)
  })
})
