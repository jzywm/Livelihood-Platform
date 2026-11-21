import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ApiError } from '../../error'
import { deriveEndpointNames } from '../../internal'
import type { EndpointOperation } from '../../internal/naming'
import { API_CODE_SUCCESS, setTransportAdapter } from '../../request'
import type { TransportAdapterConfig } from '../../transport'
import * as aicoreApi from './index'

/**
 * aicore 服务端点模块的表驱动用例(tasks 3.14)。
 *
 * 每个导出函数至少一条「路径 / 方法 / 参数正确 + 返回值经 `request()` 解包」用例;
 * 另加两条结构性用例:运行时导出恰好 11 个函数、函数名与 `src/internal/naming.ts`
 * 派生器逐个一致(名字不是在本模块手抄的),以及一条「失败由 `request()` 统一抛 ApiError」。
 *
 * 本服务契约没有 SSE 与二进制下载类 operation(见模块注释「未实现的接口」);
 * `POST /aicore/ocr` 的成功响应是 202,单独一条用例断言该状态码下返回值同样被解包。
 *
 * 传输层用 `setTransportAdapter` 注入内存适配器(与 `request.test.ts` /
 * `internal/endpoint-usage.test.ts` 同一个既有注入点),不落真实网络。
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
let respond: (call: RecordedCall) => AdapterResult = () => ({
  status: 200,
  data: { code: API_CODE_SUCCESS, message: 'ok', data: null },
})

const testAdapter = async (config: TransportAdapterConfig): Promise<AdapterResult> => {
  const call: RecordedCall = { url: config.url, method: config.method, data: config.data }
  calls.push(call)
  return respond(call)
}

/** 成功信封;`data` 与状态码由各用例按端点补 */
const envelope = (data: unknown, code: number = API_CODE_SUCCESS, status = 200): AdapterResult => ({
  status,
  data: { code, message: 'ok', data },
})

/** 一条端点的用例:契约方法 / 契约路径 / 真实请求地址 / 调用 / 契约形状响应体 */
interface EndpointCase {
  /** 端点函数名(由 `internal/naming.ts` 派生,测试会与派生器结果二次比对) */
  readonly name: string
  readonly method: 'GET' | 'POST'
  /** 契约路径(`{taskId}` / `{reviewId}` 是类型键,不是真实地址) */
  readonly path: string
  /** 真实请求地址:路径参数已替换、查询参数已拼好 */
  readonly url: string
  readonly call: () => Promise<unknown>
  /** 请求体(GET 无请求体时为 `undefined`) */
  readonly body?: unknown
  /** 契约形状的响应 `data`(断言「返回值已解包」) */
  readonly data: unknown
}

const taskId = 'task_2026019f2e7c1a3b4d5e6f7a8b9'
const reviewId = 'rev_c1d2e3f4a5b6'
const merchantId = 'm_20260825001'

const CASES: readonly EndpointCase[] = [
  {
    name: 'createOcr',
    method: 'POST',
    path: '/aicore/ocr',
    url: '/aicore/ocr',
    call: () =>
      aicoreApi.createOcr({
        imageKey: 'cert/oss/2026/01/abc123.jpg',
        docType: 'BUSINESS_LICENSE',
        scene: 'MERCHANT_ONBOARDING',
      }),
    body: {
      imageKey: 'cert/oss/2026/01/abc123.jpg',
      docType: 'BUSINESS_LICENSE',
      scene: 'MERCHANT_ONBOARDING',
    },
    data: { taskId, status: 'PROCESSING' },
  },
  {
    name: 'createOcrTasksCorrections',
    method: 'POST',
    path: '/aicore/ocr/tasks/{taskId}/corrections',
    url: `/aicore/ocr/tasks/${taskId}/corrections`,
    call: () =>
      aicoreApi.createOcrTasksCorrections(taskId, {
        fields: [{ fieldName: '统一社会信用代码', humanValue: '91130100123456789X' }],
        comment: '统一社会信用代码与执照影像不符，已按纸质件更正',
      }),
    body: {
      fields: [{ fieldName: '统一社会信用代码', humanValue: '91130100123456789X' }],
      comment: '统一社会信用代码与执照影像不符，已按纸质件更正',
    },
    data: {
      taskId,
      corrections: [{ fieldName: '统一社会信用代码', correctionId: 'cor_5f3a9b1c2d4e' }],
      correctedAt: '2026-01-15T11:20:00Z',
    },
  },
  {
    name: 'getTasks',
    method: 'GET',
    path: '/aicore/tasks/{taskId}',
    url: `/aicore/tasks/${taskId}`,
    call: () => aicoreApi.getTasks(taskId),
    data: {
      taskId,
      type: 'OCR',
      status: 'SUCCEEDED',
      progress: 100,
      result: {
        fields: [{ fieldName: '统一社会信用代码', value: '911301********1234', confidence: 0.98 }],
        matchResult: {
          validity: 'VALID',
          categoryMatch: true,
          summary: '证照在有效期内，经营范围与申报类目一致',
        },
        needsManualReview: false,
      },
      createdAt: '2026-01-15T10:30:00Z',
      finishedAt: '2026-01-15T10:30:05Z',
    },
  },
  {
    name: 'listVisionReviews',
    method: 'GET',
    path: '/aicore/vision/reviews',
    url: '/aicore/vision/reviews?page=1&pageSize=20&status=PENDING&confidenceLevel=HIGH&bizType=RAW_MATERIAL',
    call: () =>
      aicoreApi.listVisionReviews({
        page: 1,
        pageSize: 20,
        status: 'PENDING',
        confidenceLevel: 'HIGH',
        bizType: 'RAW_MATERIAL',
      }),
    data: {
      list: [
        {
          reviewId,
          taskId,
          bizType: 'RAW_MATERIAL',
          merchantId,
          imageKeys: ['review/oss/2026/01/a.jpg'],
          status: 'PENDING',
          confidenceLevel: 'HIGH',
          confidence: 0.93,
          markersCount: 3,
          createdAt: '2026-01-15T10:30:00Z',
        },
      ],
      total: 1,
      page: 1,
      pageSize: 20,
    },
  },
  {
    name: 'createVisionReviews',
    method: 'POST',
    path: '/aicore/vision/reviews',
    url: '/aicore/vision/reviews',
    call: () =>
      aicoreApi.createVisionReviews({
        images: ['review/oss/2026/01/a.jpg'],
        bizType: 'RAW_MATERIAL',
        merchantId,
        batchId: 'b_20260801001',
      }),
    body: {
      images: ['review/oss/2026/01/a.jpg'],
      bizType: 'RAW_MATERIAL',
      merchantId,
      batchId: 'b_20260801001',
    },
    data: { taskId, status: 'PROCESSING' },
  },
  {
    name: 'getVisionReviews',
    method: 'GET',
    path: '/aicore/vision/reviews/{reviewId}',
    url: `/aicore/vision/reviews/${reviewId}`,
    call: () => aicoreApi.getVisionReviews(reviewId),
    data: {
      reviewId,
      taskId,
      bizType: 'RAW_MATERIAL',
      merchantId,
      imageKeys: ['review/oss/2026/01/a.jpg'],
      status: 'CONFIRMED',
      confidenceLevel: 'HIGH',
      confidence: 0.93,
      markersCount: 1,
      markers: [
        {
          label: '疑似过期',
          level: 'HIGH',
          confidence: 0.93,
          bbox: { x: 0.12, y: 0.34, width: 0.3, height: 0.25 },
          suggestion: '建议人工核对商品保质期并生成核查单',
        },
      ],
      audit: {
        verdict: 'CONFIRM',
        comment: '已确认过期，生成核查单',
        reviewedBy: '王*员',
        reviewedAt: '2026-01-15T11:00:00Z',
      },
      createdAt: '2026-01-15T10:30:00Z',
      reviewedAt: '2026-01-15T11:00:00Z',
    },
  },
  {
    name: 'createVisionReviewsVerdict',
    method: 'POST',
    path: '/aicore/vision/reviews/{reviewId}/verdict',
    url: `/aicore/vision/reviews/${reviewId}/verdict`,
    call: () =>
      aicoreApi.createVisionReviewsVerdict(reviewId, {
        action: 'CONFIRM',
        comment: '已确认包装违规，生成核查单',
      }),
    body: { action: 'CONFIRM', comment: '已确认包装违规，生成核查单' },
    data: {
      reviewId,
      status: 'CONFIRMED',
      reviewedBy: '王*员',
      reviewedAt: '2026-01-15T11:00:00Z',
    },
  },
  {
    name: 'createVisionQa',
    method: 'POST',
    path: '/aicore/vision/qa',
    url: '/aicore/vision/qa',
    call: () =>
      aicoreApi.createVisionQa({
        imageKey: 'qa/oss/2026/01/img001.jpg',
        question: '这袋化肥包装合规吗',
      }),
    body: { imageKey: 'qa/oss/2026/01/img001.jpg', question: '这袋化肥包装合规吗' },
    data: {
      answer: '从包装标识看，未见明显缺失项，建议以官方鉴定为准',
      confidence: 0.81,
      disclaimer: '本回答仅作辅助判断，不作执法/鉴定结论，以监管或专业机构意见为准',
    },
  },
  {
    name: 'listKitchenAnomalies',
    method: 'GET',
    path: '/aicore/kitchen/anomalies',
    url: '/aicore/kitchen/anomalies?page=2&pageSize=10&status=PENDING&merchantKeyword=zhang',
    call: () =>
      aicoreApi.listKitchenAnomalies({
        page: 2,
        pageSize: 10,
        status: 'PENDING',
        merchantKeyword: 'zhang',
      }),
    data: {
      list: [
        {
          anomalyId: 'kan_8f7e6d5c4b3a',
          reviewId,
          merchantId,
          merchantName: '张*饭馆',
          streamId: 'live_20260115_001',
          anomalyType: '未穿工装',
          confidence: 0.88,
          confidenceLevel: 'MEDIUM',
          status: 'PENDING',
          detectedAt: '2026-01-15T10:30:00Z',
        },
      ],
      total: 1,
      page: 2,
      pageSize: 10,
    },
  },
  {
    name: 'listRiskMerchants',
    method: 'GET',
    path: '/aicore/risk/merchants',
    url: '/aicore/risk/merchants?page=1&pageSize=20&riskLevel=HIGH',
    call: () => aicoreApi.listRiskMerchants({ page: 1, pageSize: 20, riskLevel: 'HIGH' }),
    data: {
      list: [
        {
          merchantId,
          merchantName: '张*饭馆',
          riskScore: 82.5,
          riskLevel: 'HIGH',
          factors: ['欠薪风险：连续 2 期代付超时'],
          suggestions: ['建议人工核查工资代付记录'],
          predictedAt: '2026-01-15T10:30:00Z',
        },
      ],
      total: 1,
      page: 1,
      pageSize: 20,
    },
  },
  {
    name: 'predictRisk',
    method: 'POST',
    path: '/aicore/risk/predict',
    url: '/aicore/risk/predict',
    call: () => aicoreApi.predictRisk({ merchantId }),
    body: { merchantId },
    data: {
      merchantId,
      riskScore: 82.5,
      riskLevel: 'HIGH',
      factors: ['欠费风险：连续 2 期代付超时'],
      suggestions: ['触发人工处置，联动 A-08 分级监管'],
      predictedAt: '2026-01-15T10:30:00Z',
    },
  },
]

beforeEach(() => {
  calls = []
  respond = () => envelope(null)
  setTransportAdapter(testAdapter)
})

afterEach(() => {
  setTransportAdapter(null)
})

describe('aicore 端点(契约 11 个 operation)', () => {
  for (const endpointCase of CASES) {
    it(`${endpointCase.name}:${endpointCase.method} ${endpointCase.path} 的路径/方法/参数正确且返回值已解包`, async () => {
      respond = () => envelope(endpointCase.data)

      const result = await endpointCase.call()

      expect(calls).toHaveLength(1)
      const [call] = calls
      expect(call.url).toBe(endpointCase.url)
      // 契约路径里的 `{taskId}` / `{reviewId}` 只是类型键,真实地址里必须已替换
      expect(call.url).not.toContain('{')
      // 传输层(axios)把 method 规范为小写,断言与大小写无关
      expect(call.method?.toUpperCase()).toBe(endpointCase.method)

      const sentBody = call.data === undefined ? undefined : (JSON.parse(call.data) as unknown)
      expect(sentBody).toEqual(endpointCase.body)

      // 返回值是信封内已解包的 data,不是 Envelope
      expect(result).toEqual(endpointCase.data)
    })
  }

  it('createOcr 的成功响应是 202(不是 200),返回值同样由 request() 解包为 TaskAccepted', async () => {
    const accepted = { taskId, status: 'PROCESSING' }
    respond = () => envelope(accepted, API_CODE_SUCCESS, 202)

    const result = await aicoreApi.createOcr({
      imageKey: 'cert/oss/2026/01/abc123.jpg',
      docType: 'BUSINESS_LICENSE',
    })

    expect(calls[0].url).toBe('/aicore/ocr')
    expect(calls[0].method?.toUpperCase()).toBe('POST')
    expect(result).toEqual(accepted)
  })

  const listWithoutQuery: readonly {
    readonly label: string
    readonly url: string
    readonly call: () => Promise<unknown>
  }[] = [
    {
      label: 'listVisionReviews',
      url: '/aicore/vision/reviews',
      call: () => aicoreApi.listVisionReviews(),
    },
    {
      label: 'listKitchenAnomalies',
      url: '/aicore/kitchen/anomalies',
      call: () => aicoreApi.listKitchenAnomalies(),
    },
    {
      label: 'listRiskMerchants',
      url: '/aicore/risk/merchants',
      call: () => aicoreApi.listRiskMerchants(),
    },
  ]

  for (const { label, url, call } of listWithoutQuery) {
    it(`${label} 不传查询参数时不拼 \`?\`(与 request() 的 query 选项口径一致)`, async () => {
      respond = () => envelope({ list: [], total: 0, page: 1, pageSize: 20 })

      await call()

      expect(calls[0].url).toBe(url)
    })
  }

  it('业务失败由 request() 统一抛 ApiError,端点不另做错误处理', async () => {
    respond = () => ({
      status: 409,
      data: { code: 3007, message: '状态不允许该操作', data: null },
    })

    await expect(
      aicoreApi.createVisionReviewsVerdict(reviewId, { action: 'CONFIRM' }),
    ).rejects.toMatchObject({
      kind: 'business',
      code: 3007,
      message: '状态不允许该操作',
    })
    await expect(
      aicoreApi.createVisionReviewsVerdict(reviewId, { action: 'CONFIRM' }),
    ).rejects.toBeInstanceOf(ApiError)
  })
})

describe('aicore 端点的导出面与命名', () => {
  it('运行时导出恰好 11 个函数(类型导出不计入)', () => {
    const exportedFunctions = Object.entries(aicoreApi).filter(
      ([, value]) => typeof value === 'function',
    )
    expect(exportedFunctions).toHaveLength(11)
    expect(exportedFunctions.map(([name]) => name).sort()).toEqual(
      CASES.map((endpointCase) => endpointCase.name).sort(),
    )
  })

  it('11 个函数名全部由 internal/naming.ts 派生器给出(无覆写、无同名冲突后缀)', () => {
    const operations: readonly EndpointOperation[] = CASES.map(({ method, path }) => ({
      method,
      path,
    }))

    const derived = deriveEndpointNames(operations)

    expect(derived).toHaveLength(11)
    expect(derived.map((endpoint) => endpoint.name)).toEqual(
      CASES.map((endpointCase) => endpointCase.name),
    )
    expect(derived.every((endpoint) => !endpoint.overridden)).toBe(true)
    expect(new Set(derived.map((endpoint) => endpoint.name)).size).toBe(11)

    const api = aicoreApi as unknown as Record<string, unknown>
    for (const endpointCase of CASES) {
      expect(typeof api[endpointCase.name]).toBe('function')
    }
  })
})
