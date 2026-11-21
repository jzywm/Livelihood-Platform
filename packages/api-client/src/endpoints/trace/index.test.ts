import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ApiBody, ApiData } from '../../internal'
import { deriveEndpointNames } from '../../internal'
import { API_CODE_SUCCESS, setTransportAdapter } from '../../request'
import type { TransportAdapterConfig } from '../../transport'
import {
  createBatch,
  createBatchEvent,
  createLive,
  createSupplier,
  getScan,
  getSuppliers,
  listAnomalies,
  listBatches,
  listInspection,
  listLives,
  listSuppliers,
} from './index'
import * as traceEndpoints from './index'

/**
 * trace 端点模块(任务 3.7)的表驱动测试:11 个 operation 各一条
 * 「路径 / 方法 / 参数正确 + 返回值经 request() 解包」的用例。
 *
 * 断言口径与 `src/internal/endpoint-usage.test.ts` 一致:
 * 1. 路径正确——查询参数拼进 URL、路径参数替换 `{param}`、真实地址里不留 `{`;
 * 2. 方法正确——GET 用 query、写操作用 body(body 以 JSON 文本发出,断言往返一致);
 * 3. 返回值是 `request()` 解包后的 `Envelope.data`(而不是整个信封)。
 *
 * 假 adapter 是传输层既有注入点(`setTransportAdapter`),只用于测试;
 * 本机受限 shell 起来不了 vitest(esbuild spawn EPERM),用例按仓库既有写法编写,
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

// ── 契约 operation 清单(顺序同 services/trace/docs/openapi.yaml 的 paths)──────

const CONTRACT_OPERATIONS = [
  { method: 'POST', path: '/trace/supplier' },
  { method: 'GET', path: '/trace/suppliers' },
  { method: 'GET', path: '/trace/suppliers/{supplierId}' },
  { method: 'POST', path: '/trace/batch' },
  { method: 'GET', path: '/trace/batches' },
  { method: 'POST', path: '/trace/batch/{code}/event' },
  { method: 'GET', path: '/trace/scan/{code}' },
  { method: 'GET', path: '/trace/anomalies' },
  { method: 'GET', path: '/trace/inspection' },
  { method: 'POST', path: '/trace/live' },
  { method: 'GET', path: '/trace/lives' },
] as const

/** 派生器对这 11 个 operation 给出的函数名(与导出逐条比对) */
const DERIVED_NAMES = [
  'createSupplier',
  'listSuppliers',
  'getSuppliers',
  'createBatch',
  'listBatches',
  'createBatchEvent',
  'getScan',
  'listAnomalies',
  'listInspection',
  'createLive',
  'listLives',
] as const

// ── 请求体夹具:类型取自生成物,写错字段在编译期就失败 ──────────────────────────

const supplierOnboardBody: ApiBody<'/trace/supplier', 'post'> = {
  licenseNo: '91130100MA0XXXXXXX',
  licenseImageKey: 'cert/oss/2026/01/license001.jpg',
  category: '农资',
  permitImageKeys: ['cert/oss/2026/01/permit001.jpg'],
}

const batchCreateBody: ApiBody<'/trace/batch', 'post'> = {
  supplierId: 's_20260825001',
  category: '农资',
  batchNo: 'B20260901-01',
  quantity: 500,
  unit: '袋',
}

const eventBody: ApiBody<'/trace/batch/{code}/event', 'post'> = {
  eventType: 'TEMPERATURE',
  data: { temperature: 8.5, unit: '°C' },
  operator: '仓库管理员',
}

const liveCreateBody: ApiBody<'/trace/live', 'post'> = {
  merchantId: 'm_20260825001',
  title: '后厨明厨亮灶实况',
  type: 'KITCHEN',
}

// ── 响应 data 夹具:同样取生成物类型,保证解包后的形状与契约一致 ────────────────

const supplierSubmitResult: ApiData<'/trace/supplier', 'post'> = {
  supplierId: 's_20260825001',
  auditStatus: 'PENDING',
}

const supplierPage: ApiData<'/trace/suppliers', 'get'> = {
  list: [
    {
      supplierId: 's_20260825001',
      name: 'XX农资',
      category: '农资',
      creditScore: 92,
      trusted: true,
      reviewRate: 0.96,
    },
  ],
  total: 1,
  page: 2,
  pageSize: 20,
}

const supplierCreditDetail: ApiData<'/trace/suppliers/{supplierId}', 'get'> = {
  supplierId: 's_20260825001',
  name: 'XX农资',
  category: '农资',
  score: 92,
  dims: [
    { name: '资质合规', weight: 0.3, score: 95 },
    { name: '交易履约', weight: 0.3, score: 90 },
    { name: '质量口碑', weight: 0.3, score: 88 },
    { name: '正向贡献', weight: 0.1, score: 92 },
  ],
  trusted: true,
  deductions: [{ reason: '质量投诉 -2 分', points: -2, at: '2026-01-10T09:00:00Z' }],
  updatedAt: '2026-01-15T10:30:00Z',
}

const batchSubmitResult: ApiData<'/trace/batch', 'post'> = {
  batchId: 'b_20260901001',
  code: 'MZ-AGR-B20260901-01',
}

const batchPage: ApiData<'/trace/batches', 'get'> = {
  list: [
    {
      batchId: 'b_20260901001',
      code: 'MZ-AGR-B20260901-01',
      supplierName: 'XX农资',
      category: '农资',
      batchNo: 'B20260901-01',
      progress: 3,
      createdAt: '2026-09-01T10:00:00Z',
    },
  ],
  total: 1,
  page: 1,
  pageSize: 20,
}

const eventSubmitResult: ApiData<'/trace/batch/{code}/event', 'post'> = {
  eventId: 'ev_9f8e7d6c5b4a',
  eventType: 'TEMPERATURE',
  recordedAt: '2026-09-02T10:00:00Z',
}

const scanResult: ApiData<'/trace/scan/{code}', 'get'> = {
  code: 'MZ-AGR-B20260901-01',
  batchId: 'b_20260901001',
  supplierName: 'XX农资',
  category: '农资',
  chain: [
    {
      stage: '① 批号登记',
      status: 'REGISTERED',
      at: '2026-09-01T10:00:00Z',
      detail: '批号 B20260901-01',
    },
    { stage: '③ 流通温控', status: 'MISSING' },
  ],
  brokenLinks: ['③ 流通温控'],
  scanCount: 3,
  verified: false,
}

const anomalyPage: ApiData<'/trace/anomalies', 'get'> = {
  list: [
    {
      anomalyId: 'an_8f7e6d5c4b3a',
      code: 'MZ-AGR-B20260901-01',
      batchId: 'b_20260901001',
      supplierName: 'XX农资',
      anomalyType: 'BROKEN_LINK',
      detail: '环节缺失：流通温控',
      detectedAt: '2026-09-03T08:00:00Z',
      status: 'OPEN',
    },
  ],
  total: 1,
  page: 1,
  pageSize: 20,
}

const inspectionPage: ApiData<'/trace/inspection', 'get'> = {
  list: [
    {
      inspectionId: 'insp_8f7e6d5c4b3a',
      merchantName: 'XX农资',
      type: 'GOVERNMENT',
      result: 'PASSED',
      item: '农药残留',
      date: '2026-09-05',
      reportKey: 'inspection/oss/2026/09/r001.pdf',
    },
  ],
  total: 1,
  page: 1,
  pageSize: 10,
}

const liveSubmitResult: ApiData<'/trace/live', 'post'> = {
  liveId: 'live_8f7e6d5c4b3a',
  status: 'LIVE',
  startedAt: '2026-09-08T10:00:00Z',
}

const livePage: ApiData<'/trace/lives', 'get'> = {
  list: [
    {
      liveId: 'live_8f7e6d5c4b3a',
      merchantId: 'm_20260825001',
      merchantName: '张*饭馆',
      title: '后厨明厨亮灶实况',
      type: 'KITCHEN',
      status: 'LIVE',
      viewerCount: 1024,
      startedAt: '2026-09-08T10:00:00Z',
    },
  ],
  total: 1,
  page: 1,
  pageSize: 20,
}

// ── 路径参数夹具(契约里的 `{supplierId}` / `{code}` 只是类型键)─────────────────

const supplierId = 's_20260825001'
const scanCode = 'MZ-AGR-B20260901-01'

// ── 用例表:每个导出函数一条「路径 / 方法 / 参数正确 + 返回值解包」────────────────

interface EndpointCase {
  /** 端点函数名;同时用于「11 个导出函数齐备」的断言 */
  readonly name: (typeof DERIVED_NAMES)[number]
  /** 夹具标题 */
  readonly title: string
  /** 契约路径(动态段保留 `{param}`),用于核对函数名确实由派生器产出 */
  readonly path: string
  readonly method: 'GET' | 'POST'
  /** 期望的完整 URL(含查询串、路径参数已替换) */
  readonly url: string
  /** 期望请求体(仅写操作);`undefined` 表示无请求体 */
  readonly body?: unknown
  /** 信封 data 与期望返回值 */
  readonly data: unknown
  readonly run: () => Promise<unknown>
}

const endpointCases: readonly EndpointCase[] = [
  {
    name: 'createSupplier',
    title: 'createSupplier:POST /trace/supplier,请求体为入驻与资质核验入参',
    path: '/trace/supplier',
    method: 'POST',
    url: '/trace/supplier',
    body: supplierOnboardBody,
    data: supplierSubmitResult,
    run: () => createSupplier(supplierOnboardBody),
  },
  {
    name: 'listSuppliers',
    title: 'listSuppliers:GET /trace/suppliers,分页与筛选条件进入查询串',
    path: '/trace/suppliers',
    method: 'GET',
    url: '/trace/suppliers?page=2&pageSize=20&category=agri&trustedOnly=true&minScore=85',
    data: supplierPage,
    run: () =>
      listSuppliers({ page: 2, pageSize: 20, category: 'agri', trustedOnly: true, minScore: 85 }),
  },
  {
    name: 'getSuppliers',
    title: 'getSuppliers:GET /trace/suppliers/{supplierId},路径参数替换进 URL',
    path: '/trace/suppliers/{supplierId}',
    method: 'GET',
    url: `/trace/suppliers/${supplierId}`,
    data: supplierCreditDetail,
    run: () => getSuppliers(supplierId),
  },
  {
    name: 'createBatch',
    title: 'createBatch:POST /trace/batch,请求体为建批次入参',
    path: '/trace/batch',
    method: 'POST',
    url: '/trace/batch',
    body: batchCreateBody,
    data: batchSubmitResult,
    run: () => createBatch(batchCreateBody),
  },
  {
    name: 'listBatches',
    title: 'listBatches:GET /trace/batches,分页与品类筛选进入查询串',
    path: '/trace/batches',
    method: 'GET',
    url: '/trace/batches?page=1&pageSize=20&category=agri',
    data: batchPage,
    run: () => listBatches({ page: 1, pageSize: 20, category: 'agri' }),
  },
  {
    name: 'createBatchEvent',
    title: 'createBatchEvent:POST /trace/batch/{code}/event,路径参数替换 + 请求体',
    path: '/trace/batch/{code}/event',
    method: 'POST',
    url: `/trace/batch/${scanCode}/event`,
    body: eventBody,
    data: eventSubmitResult,
    run: () => createBatchEvent(scanCode, eventBody),
  },
  {
    name: 'getScan',
    title: 'getScan:GET /trace/scan/{code},溯源码替换进 URL',
    path: '/trace/scan/{code}',
    method: 'GET',
    url: `/trace/scan/${scanCode}`,
    data: scanResult,
    run: () => getScan(scanCode),
  },
  {
    name: 'listAnomalies',
    title: 'listAnomalies:GET /trace/anomalies,分页与异常类型 / 状态进入查询串',
    path: '/trace/anomalies',
    method: 'GET',
    url: '/trace/anomalies?page=1&pageSize=20&anomalyType=BROKEN_LINK&status=OPEN',
    data: anomalyPage,
    run: () => listAnomalies({ page: 1, pageSize: 20, anomalyType: 'BROKEN_LINK', status: 'OPEN' }),
  },
  {
    name: 'listInspection',
    title: 'listInspection:GET /trace/inspection,分页与商户 / 品类筛选进入查询串',
    path: '/trace/inspection',
    method: 'GET',
    url: '/trace/inspection?page=1&pageSize=10&merchantId=m_20260825001&category=agri',
    data: inspectionPage,
    run: () =>
      listInspection({ page: 1, pageSize: 10, merchantId: 'm_20260825001', category: 'agri' }),
  },
  {
    name: 'createLive',
    title: 'createLive:POST /trace/live,请求体为开播入参',
    path: '/trace/live',
    method: 'POST',
    url: '/trace/live',
    body: liveCreateBody,
    data: liveSubmitResult,
    run: () => createLive(liveCreateBody),
  },
  {
    name: 'listLives',
    title: 'listLives:GET /trace/lives,分页与类型 / 状态筛选进入查询串',
    path: '/trace/lives',
    method: 'GET',
    url: '/trace/lives?page=1&pageSize=20&type=KITCHEN&status=LIVE',
    data: livePage,
    run: () => listLives({ page: 1, pageSize: 20, type: 'KITCHEN', status: 'LIVE' }),
  },
]

// ── 导出面与命名派生器 ────────────────────────────────────────────────────────

/** 按名字取命名空间成员的运行时形态(`ContractPaths` 等纯类型导出不会出现在这里) */
const exportedValue = (name: string): unknown =>
  (traceEndpoints as unknown as Record<string, unknown>)[name]

const exportedFunctionNames = (): string[] =>
  Object.keys(traceEndpoints)
    .filter((name) => typeof exportedValue(name) === 'function')
    .sort()

describe('trace 端点模块:导出面与命名派生器', () => {
  it('恰好导出 11 个具名函数,且与 11 个契约 operation 一一对应', () => {
    expect(exportedFunctionNames()).toHaveLength(11)
    expect(new Set(exportedFunctionNames()).size).toBe(11)
    expect(exportedFunctionNames()).toEqual([...DERIVED_NAMES].sort())
    expect(endpointCases).toHaveLength(11)
  })

  it('函数名全部由 deriveEndpointNames 给出(未手写映射、未登记覆写)', () => {
    const derived = deriveEndpointNames(CONTRACT_OPERATIONS)

    expect(derived).toHaveLength(11)
    expect(derived.map((endpoint) => endpoint.name)).toEqual([...DERIVED_NAMES])
    // 同服务命名空间内无同名冲突,故不应出现数字后缀
    expect(new Set(derived.map((endpoint) => endpoint.name)).size).toBe(11)
    for (const endpoint of derived) {
      expect(endpoint.overridden).toBe(false)
      expect(typeof exportedValue(endpoint.name)).toBe('function')
    }
  })

  it('逐条:用例登记的端点名等于该 (方法, 路径) 的派生名', () => {
    for (const testCase of endpointCases) {
      const [derived] = deriveEndpointNames([{ method: testCase.method, path: testCase.path }])

      expect(derived.name).toBe(testCase.name)
      expect(derived.method).toBe(testCase.method)
      expect(derived.path).toBe(testCase.path)
    }
  })
})

// ── 路径 / 方法 / 参数 / 解包 ─────────────────────────────────────────────────

describe('trace 端点:路径 / 方法 / 参数正确 + 返回值经 request() 解包', () => {
  for (const testCase of endpointCases) {
    it(testCase.title, async () => {
      payload = testCase.data

      const result = await testCase.run()

      expect(calls).toHaveLength(1)
      const [call] = calls
      // 契约路径里的 `{param}` 只是类型键:真实地址必须已替换
      expect(call.url).not.toContain('{')
      expect(call.url).toBe(testCase.url)
      expect(call.method?.toUpperCase()).toBe(testCase.method)

      if (testCase.body === undefined) {
        expect(call.data).toBeUndefined()
      } else {
        expect(JSON.parse(call.data ?? 'null')).toEqual(testCase.body)
      }

      // 信封在 request() 内解开:返回的就是 data,不是 Envelope
      // (`code` 是 trace 契约的业务字段,不能用作「是否返回整只信封」的判据,故断言 traceId)
      expect(result).toEqual(testCase.data)
      expect(result).not.toHaveProperty('traceId')
    })
  }

  it('可省略的查询参数不给时,URL 不带空查询串', async () => {
    payload = supplierPage

    await listSuppliers()

    expect(calls[0].url).toBe('/trace/suppliers')
  })
})

// ── 幂等键口径 ────────────────────────────────────────────────────────────────

describe('trace 端点:写操作的幂等键', () => {
  it('trace 无资金类写操作,写请求的键由传输层兜底(端点不接收、不自造键)', async () => {
    payload = batchSubmitResult

    await createBatch(batchCreateBody)

    expect(calls[0].headers['Idempotency-Key']).toBeTruthy()
    expect(calls[0].headers['Idempotency-Key']).not.toBe('')
  })
})

// ── 错误原样上抛 ──────────────────────────────────────────────────────────────

describe('trace 端点:业务失败由 request() 统一抛出', () => {
  it('资质核验不通过(3003)照常上抛,端点层不做第二套错误处理', async () => {
    failure = { code: 3003, message: '资质核验不通过' }

    await expect(createSupplier(supplierOnboardBody)).rejects.toThrow('资质核验不通过')
  })

  it('溯源码无效(3006)照常上抛,扫码端点不自行兜底', async () => {
    failure = { code: 3006, message: '对象不存在' }

    await expect(getScan(scanCode)).rejects.toThrow('对象不存在')
  })
})