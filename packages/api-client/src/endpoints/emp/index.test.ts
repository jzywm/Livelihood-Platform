import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ApiBody, ApiData } from '../../internal/api-types'
import { deriveEndpointNames } from '../../internal'
import { API_CODE_SUCCESS, setTransportAdapter } from '../../request'
import type { TransportAdapterConfig } from '../../transport'
import {
  createAttendance,
  createAttendanceMakeup,
  createEmployment,
  getLaborCredit,
  listAttendance,
  listEmployments,
  listJobs,
  listLaborCreditMine,
  listReviews,
  review,
  reviewAttendanceMakeup,
} from './index'
import * as empEndpoints from './index'

/**
 * emp 端点模块的表驱动测试(任务 3.5)。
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

// ── 契约 operation 清单(顺序同 services/emp/docs/openapi.yaml 的 paths)────────

const CONTRACT_OPERATIONS = [
  { method: 'POST', path: '/emp/employment' },
  { method: 'GET', path: '/emp/employments' },
  { method: 'POST', path: '/emp/attendance' },
  { method: 'GET', path: '/emp/attendance' },
  { method: 'POST', path: '/emp/attendance/makeup' },
  { method: 'POST', path: '/emp/attendance/makeup/{makeupId}/review' },
  { method: 'POST', path: '/emp/review' },
  { method: 'GET', path: '/emp/reviews' },
  { method: 'GET', path: '/emp/labor-credit/{subjectId}' },
  { method: 'GET', path: '/emp/labor-credit/mine' },
  { method: 'GET', path: '/emp/jobs' },
] as const

/** 派生器对这 11 个 operation 给出的函数名(与导出逐条比对) */
const DERIVED_NAMES = [
  'createEmployment',
  'listEmployments',
  'createAttendance',
  'listAttendance',
  'createAttendanceMakeup',
  'reviewAttendanceMakeup',
  'review',
  'listReviews',
  'getLaborCredit',
  'listLaborCreditMine',
  'listJobs',
] as const

// ── 夹具(入参/出参类型全部取自生成物)──────────────────────────────────────

const onboardBody: ApiBody<'/emp/employment', 'post'> = {
  personId: 'p_20260115001',
  merchantId: 'm_20260825001',
  ageCheck: true,
}

const employmentSubmit: ApiData<'/emp/employment', 'post'> = {
  employmentId: 'emp_20260801001',
  blocked: false,
  ageVerified: true,
  message: '年龄 28 岁 ≥16,核验通过',
}

const employmentPage: ApiData<'/emp/employments', 'get'> = {
  list: [
    {
      employmentId: 'emp_20260801001',
      employeeName: '李*华',
      position: '厨师',
      status: 'ACTIVE',
      monthHours: 168,
      todayClock: 'CLOCKED_OUT',
      startDate: '2025-03-01',
    },
  ],
  total: 1,
  page: 2,
  pageSize: 20,
}

const attendanceBody: ApiBody<'/emp/attendance', 'post'> = {
  employmentId: 'emp_20260801001',
  type: 'IN',
}

const attendanceResult: ApiData<'/emp/attendance', 'post'> = {
  attendanceId: 'att_8f7e6d5c4b3a',
  type: 'IN',
  clockedAt: '2026-01-15T08:30:00Z',
  monthHours: 168,
}

const attendanceQueryResult: ApiData<'/emp/attendance', 'get'> = {
  list: [
    {
      attendanceId: 'att_8f7e6d5c4b3a',
      date: '2026-01-15',
      clockInAt: '2026-01-15T08:30:00Z',
      clockOutAt: '2026-01-15T18:00:00Z',
      hours: 9.5,
    },
  ],
  total: 1,
  page: 1,
  pageSize: 20,
  monthHours: 168,
}

const makeupBody: ApiBody<'/emp/attendance/makeup', 'post'> = {
  employmentId: 'emp_20260801001',
  date: '2026-01-14',
  type: 'OUT',
  reason: '手机故障未能打卡',
}

const makeupResult: ApiData<'/emp/attendance/makeup', 'post'> = {
  makeupId: 'mk_8f7e6d5c4b3a',
  status: 'PENDING',
}

const makeupId = 'mk_8f7e6d5c4b3a'

const makeupReviewBody: ApiBody<'/emp/attendance/makeup/{makeupId}/review', 'post'> = {
  approve: true,
}

const makeupReviewResult: ApiData<'/emp/attendance/makeup/{makeupId}/review', 'post'> = {
  makeupId,
  status: 'APPROVED',
}

const reviewBody: ApiBody<'/emp/review', 'post'> = {
  employmentId: 'emp_20260801001',
  fromRole: 'EMPLOYER',
  score: 5,
  comment: '出勤准时、手艺好',
}

const reviewResult: ApiData<'/emp/review', 'post'> = { reviewId: 'rev_9f8e7d6c5b4a' }

const reviewPage: ApiData<'/emp/reviews', 'get'> = {
  list: [
    {
      reviewId: 'rev_9f8e7d6c5b4a',
      employmentId: 'emp_20260801001',
      counterpartName: '李*华',
      fromRole: 'EMPLOYER',
      score: 5,
      comment: '出勤准时、手艺好',
      status: 'PENDING',
      createdAt: '2026-01-15T10:30:00Z',
    },
  ],
  total: 1,
  page: 1,
  pageSize: 20,
}

const subjectId = 'm_20260825001'

const laborCredit: ApiData<'/emp/labor-credit/{subjectId}', 'get'> = {
  subjectId,
  subjectType: 'EMPLOYER',
  score: 88,
  dims: [
    { name: '发薪履约', weight: 0.4, score: 95 },
    { name: '纠纷', weight: 0.2, score: 80 },
    { name: '用工评价', weight: 0.2, score: 90 },
    { name: '资质合规', weight: 0.2, score: 85 },
  ],
  updatedAt: '2026-01-15T10:30:00Z',
}

const jobPage: ApiData<'/emp/jobs', 'get'> = {
  list: [
    {
      jobId: 'job_8f7e6d5c4b3a',
      title: '厨师',
      industry: '餐饮',
      city: '石家庄',
      wage: '月结 6000 起',
      requirements: '2 年以上经验,健康证齐全',
      merchantName: '张*饭馆',
      postedAt: '2026-01-15T10:30:00Z',
    },
  ],
  total: 1,
  page: 1,
  pageSize: 10,
}

// ── 用例表:每个导出函数一条「路径/方法/参数正确 + 返回值解包」────────────────

interface EndpointCase {
  readonly name: string
  readonly method: 'GET' | 'POST'
  /** 期望的真实请求地址(含查询串、路径参数已替换) */
  readonly url: string
  /** 期望的请求体(JSON 往返后);读接口为 undefined */
  readonly body?: unknown
  /** 服务端返回并被解包的 data */
  readonly data: unknown
  readonly call: () => Promise<unknown>
}

const endpointCases: readonly EndpointCase[] = [
  {
    name: 'createEmployment',
    method: 'POST',
    url: '/emp/employment',
    body: onboardBody,
    data: employmentSubmit,
    call: () => createEmployment(onboardBody),
  },
  {
    name: 'listEmployments',
    method: 'GET',
    url: '/emp/employments?page=2&pageSize=20&status=ACTIVE',
    data: employmentPage,
    call: () => listEmployments({ page: 2, pageSize: 20, status: 'ACTIVE' }),
  },
  {
    name: 'createAttendance',
    method: 'POST',
    url: '/emp/attendance',
    body: attendanceBody,
    data: attendanceResult,
    call: () => createAttendance(attendanceBody),
  },
  {
    name: 'listAttendance',
    method: 'GET',
    url: '/emp/attendance?employmentId=emp_20260801001&month=2026-01&page=1&pageSize=20',
    data: attendanceQueryResult,
    call: () =>
      listAttendance({ employmentId: 'emp_20260801001', month: '2026-01', page: 1, pageSize: 20 }),
  },
  {
    name: 'createAttendanceMakeup',
    method: 'POST',
    url: '/emp/attendance/makeup',
    body: makeupBody,
    data: makeupResult,
    call: () => createAttendanceMakeup(makeupBody),
  },
  {
    name: 'reviewAttendanceMakeup',
    method: 'POST',
    url: `/emp/attendance/makeup/${makeupId}/review`,
    body: makeupReviewBody,
    data: makeupReviewResult,
    call: () => reviewAttendanceMakeup(makeupId, makeupReviewBody),
  },
  {
    name: 'review',
    method: 'POST',
    url: '/emp/review',
    body: reviewBody,
    data: reviewResult,
    call: () => review(reviewBody),
  },
  {
    name: 'listReviews',
    method: 'GET',
    url: '/emp/reviews?page=1&pageSize=20&status=PENDING',
    data: reviewPage,
    call: () => listReviews({ page: 1, pageSize: 20, status: 'PENDING' }),
  },
  {
    name: 'getLaborCredit',
    method: 'GET',
    url: `/emp/labor-credit/${subjectId}`,
    data: laborCredit,
    call: () => getLaborCredit(subjectId),
  },
  {
    name: 'listLaborCreditMine',
    method: 'GET',
    url: '/emp/labor-credit/mine',
    data: laborCredit,
    call: () => listLaborCreditMine(),
  },
  {
    name: 'listJobs',
    method: 'GET',
    url: '/emp/jobs?page=1&pageSize=10&industry=catering',
    data: jobPage,
    call: () => listJobs({ page: 1, pageSize: 10, industry: 'catering' }),
  },
]

describe('emp 端点模块:路径 / 方法 / 参数 / 解包', () => {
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
        // 读接口不带请求体
        expect(calls[0].data).toBeUndefined()
      } else {
        expect(JSON.parse(calls[0].data ?? '')).toEqual(testCase.body)
      }

      // 返回值是 Envelope.data,信封已在 request() 内解开
      expect(result).toEqual(testCase.data)
    })
  }

  it('可省略的查询参数不出现时,URL 不带空查询串', async () => {
    respond = () => envelope(employmentPage)

    await listEmployments()

    expect(calls[0].url).toBe('/emp/employments')
  })

  it('业务失败由 request() 统一抛出,端点不自带第二套错误处理', async () => {
    respond = () => ({
      status: 200,
      data: { code: 3010, message: '违规对象(未成年人)', data: null },
    })

    await expect(createEmployment(onboardBody)).rejects.toThrow('违规对象(未成年人)')
  })
})

/** 按名字取命名空间成员的运行时形态(`ContractPaths` 等纯类型导出不会出现在这里) */
const exportedValue = (name: string): unknown =>
  (empEndpoints as unknown as Record<string, unknown>)[name]

describe('emp 端点模块的导出面与命名派生器', () => {
  it('恰好导出 11 个具名函数,且函数名与契约 operation 一一对应', () => {
    const exportedNames = Object.keys(empEndpoints)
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