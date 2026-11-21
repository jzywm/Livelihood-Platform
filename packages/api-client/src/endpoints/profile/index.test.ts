import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ApiBody, ApiData } from '../../internal/api-types'
import { deriveEndpointNames } from '../../internal'
import { API_CODE_SUCCESS, setTransportAdapter } from '../../request'
import type { TransportAdapterConfig } from '../../transport'
import {
  getMerchants,
  listAudit,
  listFeeds,
  listGuidance,
  listMe,
  listMeHabits,
  optOutMe,
  removeMe,
  removeMeHabits,
  updateAuth,
  updateMe,
} from './index'
import * as profileEndpoints from './index'

/**
 * profile 端点模块的表驱动测试(任务 3.11)。
 *
 * 每个导出函数至少一条用例,断言三件事:
 * 1. 路径正确——查询参数拼进 URL、路径参数替换 `{param}`、真实地址里不留 `{`;
 * 2. 方法正确——GET 用 query、写操作用 body(body 以 JSON 文本发出,断言往返一致);
 * 3. 返回值是 `request()` 解包后的 `Envelope.data`(而不是整个信封)。
 *
 * 假 adapter 是传输层既有注入点(与 `src/internal/endpoint-usage.test.ts`、
 * `src/request.test.ts` 同款),只用于测试,生产代码不这样做。
 */

interface RecordedCall {
  readonly url: string
  readonly method?: string
  readonly data?: string
}

interface AdapterResult {
  readonly status: number
  readonly data: unknown
}

let calls: RecordedCall[] = []
let respond: (call: RecordedCall) => AdapterResult = () => ({ status: 200, data: null })

const testAdapter = async (config: TransportAdapterConfig): Promise<AdapterResult> => {
  const call: RecordedCall = { url: config.url, method: config.method, data: config.data }
  calls.push(call)
  return respond(call)
}

/** 成功信封;`data` 由各用例按端点补 */
const envelope = (data: unknown, code: number = API_CODE_SUCCESS): AdapterResult => ({
  status: 200,
  data: { code, message: 'ok', data },
})

beforeEach(() => {
  calls = []
  respond = () => envelope(null)
  setTransportAdapter(testAdapter)
})

afterEach(() => {
  setTransportAdapter(null)
})

// ── 契约 operation 清单(顺序同 services/profile/docs/openapi.yaml 的 paths)──────

const CONTRACT_OPERATIONS = [
  { method: 'GET', path: '/profile/me' },
  { method: 'PUT', path: '/profile/me' },
  { method: 'DELETE', path: '/profile/me' },
  { method: 'POST', path: '/profile/me/opt-out' },
  { method: 'PUT', path: '/profile/auth' },
  { method: 'GET', path: '/profile/audit' },
  { method: 'GET', path: '/profile/feeds' },
  { method: 'GET', path: '/profile/guidance' },
  { method: 'GET', path: '/profile/me/habits' },
  { method: 'DELETE', path: '/profile/me/habits' },
  { method: 'GET', path: '/profile/merchants/{merchantId}' },
] as const

/** 派生器对这 11 个 operation 给出的函数名(与导出逐条比对) */
const DERIVED_NAMES = [
  'listMe',
  'updateMe',
  'removeMe',
  'optOutMe',
  'updateAuth',
  'listAudit',
  'listFeeds',
  'listGuidance',
  'listMeHabits',
  'removeMeHabits',
  'getMerchants',
] as const

// ── 夹具(入参/出参类型全部取自生成物)──────────────────────────────────────

const profileBody: ApiBody<'/profile/me', 'put'> = {
  interests: ['有机食材'],
  occupation: '餐饮经营者',
  city: '石家庄',
}

const profileMe: ApiData<'/profile/me', 'get'> = {
  tags: [{ name: '品类偏好', value: '农资/食材', source: 'RESUME' }],
  sources: [
    { source: 'REALNAME', authorized: true, collectedAt: '2026-09-01T10:00:00Z' },
    { source: 'BEHAVIOR', authorized: false },
  ],
  authStatus: 'ENABLED',
  habits: [{ habitType: 'CATEGORY_PREF', topicLabel: '食材·粮油', weight: 0.72 }],
  updatedAt: '2026-09-01T10:00:00Z',
}

const profileUpdated: ApiData<'/profile/me', 'put'> = {
  status: 'UPDATED',
  updatedAt: '2026-09-01T10:05:00Z',
}

const profileDeleted: ApiData<'/profile/me', 'delete'> = {
  status: 'DELETED',
  cleanupDays: 30,
}

const optedOut: ApiData<'/profile/me/opt-out', 'post'> = { status: 'DISABLED' }

const authBody: ApiBody<'/profile/auth', 'put'> = { source: 'BEHAVIOR', authorized: false }

const authUpdated: ApiData<'/profile/auth', 'put'> = {
  source: 'BEHAVIOR',
  authorized: false,
  updatedAt: '2026-09-01T10:10:00Z',
}

const auditPage: ApiData<'/profile/audit', 'get'> = {
  list: [
    {
      auditId: 'aud_8f7e6d5c4b3a',
      action: 'AUTH',
      detail: '撤回行为数据授权',
      at: '2026-09-01T10:10:00Z',
    },
  ],
  total: 1,
  page: 2,
  pageSize: 20,
}

const feedResult: ApiData<'/profile/feeds', 'get'> = {
  list: [
    {
      feedId: 'feed_8f7e6d5c4b3a',
      type: 'TRAINING',
      title: '健康证到期提醒:您的健康证将于 30 天后到期',
      summary: '请及时办理换证',
      publishedAt: '2026-09-01T08:00:00Z',
    },
  ],
  total: 25,
  page: 1,
  pageSize: 20,
  personalized: true,
}

const guidanceResult: ApiData<'/profile/guidance', 'get'> = {
  items: [
    {
      guidanceId: 'gd_8f7e6d5c4b3a',
      title: '新手开店三步走',
      steps: ['第一步：完成证照核验', '第二步：上架首批商品'],
      targetRoute: '/manage/shop',
    },
  ],
  personalized: true,
}

const habitResult: ApiData<'/profile/me/habits', 'get'> = {
  habits: [
    {
      habitId: 'hab_8f7e6d5c4b3a',
      habitType: 'CATEGORY_PREF',
      topicKey: 'CAT_FOOD_GRAIN',
      topicLabel: '食材·粮油',
      weight: 0.72,
      confidence: 0.85,
      sampleCount: 37,
      sampleSource: 'BEHAVIOR',
      evidence: [
        {
          summary: '近 90 天内 11 次在同类中选择了溯源链完整的选项',
          occurredAt: '2026-09-10T09:30:00Z',
          subjectType: 'CATEGORY',
        },
      ],
      lastSeenAt: '2026-09-15T10:00:00Z',
    },
  ],
  factors: [
    {
      factorId: 'fac_3a2b1c0d9e8f',
      factorCode: 'PRICE',
      weight: 0.42,
      confidence: 0.8,
      sampleCount: 17,
      lastEvidenceAt: '2026-09-15T10:00:00Z',
    },
  ],
  personalized: true,
  sampleSource: 'BEHAVIOR',
  updatedAt: '2026-09-16T02:00:00Z',
}

const habitPurged: ApiData<'/profile/me/habits', 'delete'> = {
  status: 'PURGED',
  cleanupDays: 30,
}

const merchantId = 'm_20260825001'

const merchantProfile: ApiData<'/profile/merchants/{merchantId}', 'get'> = {
  merchantId,
  merchantName: '张*饭馆',
  features: [
    { dimension: '卫生状况', value: '抽检通过', source: 'B-03' },
    { dimension: '信用', value: '信用分 90', source: 'K-05' },
  ],
  creditScore: 90,
  riskLevel: 'LOW',
  updatedAt: '2026-09-01T10:00:00Z',
}

// ── 用例表:每个导出函数一条「路径/方法/参数正确 + 返回值解包」────────────────

interface EndpointCase {
  readonly name: string
  readonly method: 'GET' | 'POST' | 'PUT' | 'DELETE'
  /** 期望的真实请求地址(含查询串、路径参数已替换) */
  readonly url: string
  /** 期望的请求体(JSON 往返后);读接口与无体写接口为 undefined */
  readonly body?: unknown
  /** 服务端返回并被解包的 data */
  readonly data: unknown
  readonly call: () => Promise<unknown>
}

const endpointCases: readonly EndpointCase[] = [
  {
    name: 'listMe',
    method: 'GET',
    url: '/profile/me',
    data: profileMe,
    call: () => listMe(),
  },
  {
    name: 'updateMe',
    method: 'PUT',
    url: '/profile/me',
    body: profileBody,
    data: profileUpdated,
    call: () => updateMe(profileBody),
  },
  {
    name: 'removeMe',
    method: 'DELETE',
    url: '/profile/me',
    data: profileDeleted,
    call: () => removeMe(),
  },
  {
    name: 'optOutMe',
    method: 'POST',
    url: '/profile/me/opt-out',
    data: optedOut,
    call: () => optOutMe(),
  },
  {
    name: 'updateAuth',
    method: 'PUT',
    url: '/profile/auth',
    body: authBody,
    data: authUpdated,
    call: () => updateAuth(authBody),
  },
  {
    name: 'listAudit',
    method: 'GET',
    url: '/profile/audit?page=2&pageSize=20',
    data: auditPage,
    call: () => listAudit({ page: 2, pageSize: 20 }),
  },
  {
    name: 'listFeeds',
    method: 'GET',
    url: '/profile/feeds?page=1&pageSize=20',
    data: feedResult,
    call: () => listFeeds({ page: 1, pageSize: 20 }),
  },
  {
    name: 'listGuidance',
    method: 'GET',
    url: '/profile/guidance',
    data: guidanceResult,
    call: () => listGuidance(),
  },
  {
    name: 'listMeHabits',
    method: 'GET',
    url: '/profile/me/habits',
    data: habitResult,
    call: () => listMeHabits(),
  },
  {
    name: 'removeMeHabits',
    method: 'DELETE',
    url: '/profile/me/habits',
    data: habitPurged,
    call: () => removeMeHabits(),
  },
  {
    name: 'getMerchants',
    method: 'GET',
    url: `/profile/merchants/${merchantId}`,
    data: merchantProfile,
    call: () => getMerchants(merchantId),
  },
]

describe('profile 端点模块:路径 / 方法 / 参数 / 解包', () => {
  for (const testCase of endpointCases) {
    it(`${testCase.name}:${testCase.method} ${testCase.url}`, async () => {
      respond = () => envelope(testCase.data)

      const result = await testCase.call()

      expect(calls).toHaveLength(1)
      expect(calls[0].url).toBe(testCase.url)
      // 传输层(axios)把 method 规范为小写,断言与大小写无关
      expect(calls[0].method?.toUpperCase()).toBe(testCase.method)
      // 契约路径里的 `{param}` 只是类型键,真实地址里必须已替换为值
      expect(calls[0].url).not.toContain('{')

      if (testCase.body === undefined) {
        // 读接口与无请求体的写接口都不带 body
        expect(calls[0].data).toBeUndefined()
      } else {
        expect(JSON.parse(calls[0].data ?? '')).toEqual(testCase.body)
      }

      // 返回值是 Envelope.data,信封已在 request() 内解开
      expect(result).toEqual(testCase.data)
    })
  }

  it('可省略的查询参数不出现时,URL 不带空查询串', async () => {
    respond = () => envelope(auditPage)
    await listAudit()
    expect(calls[0].url).toBe('/profile/audit')

    calls = []
    respond = () => envelope(feedResult)
    await listFeeds()
    expect(calls[0].url).toBe('/profile/feeds')
  })

  it('业务失败由 request() 统一抛出,端点不自带第二套错误处理', async () => {
    respond = () => ({
      status: 200,
      data: { code: 2002, message: '无权限访问该资源', data: null },
    })

    await expect(listMeHabits()).rejects.toThrow('无权限访问该资源')
  })
})

/** 按名字取命名空间成员的运行时形态(`ContractPaths` 等纯类型导出不会出现在这里) */
const exportedValue = (name: string): unknown =>
  (profileEndpoints as unknown as Record<string, unknown>)[name]

describe('profile 端点模块的导出面与命名派生器', () => {
  it('恰好导出 11 个具名函数,且函数名与契约 operation 一一对应', () => {
    const exportedNames = Object.keys(profileEndpoints)
      .filter((name) => typeof exportedValue(name) === 'function')
      .sort()

    expect(exportedNames).toHaveLength(11)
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