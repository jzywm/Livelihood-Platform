/**
 * trace(溯源)联调 handler —— 服务无后端实现,按契约返结构合法响应(任务 5.2)。
 *
 * 覆盖:`services/trace/docs/openapi.yaml` 的 7 个查询端点
 * (供应商列表/信用详情、批次列表、扫码结果、异常单、抽检记录、直播列表)。
 */
import { http } from 'msw'
import type { trace } from '@minsheng/api-client'
import { apiPattern } from '../env'
import { fail, ok } from '../envelope'
import { paginate } from '../paging'
import { applyScenario } from '../scenario'
import type { MockData } from '../types'

type Paths = trace.ContractPaths
type SupplierPage = MockData<Paths, '/trace/suppliers', 'get'>
type SupplierCreditDetail = MockData<Paths, '/trace/suppliers/{supplierId}', 'get'>
type BatchPage = MockData<Paths, '/trace/batches', 'get'>
type ScanResult = MockData<Paths, '/trace/scan/{code}', 'get'>
type AnomalyPage = MockData<Paths, '/trace/anomalies', 'get'>
type InspectionPage = MockData<Paths, '/trace/inspection', 'get'>
type LivePage = MockData<Paths, '/trace/lives', 'get'>

type SupplierItem = NonNullable<SupplierPage['list']>[number]
type BatchItem = NonNullable<BatchPage['list']>[number]
type AnomalyItem = NonNullable<AnomalyPage['list']>[number]
type InspectionItem = NonNullable<InspectionPage['list']>[number]
type LiveItem = NonNullable<LivePage['list']>[number]

const suppliers: SupplierItem[] = [
  {
    supplierId: 'sup_202601001',
    name: '张*农资',
    category: '农资',
    creditScore: 92,
    trusted: true,
    reviewRate: 0.96,
  },
  {
    supplierId: 'sup_202601002',
    name: '李*粮油',
    category: '粮油',
    creditScore: 65,
    trusted: false,
    reviewRate: 0.8,
  },
]

/** 扫码批次码:扫码端点与批次列表共用,便于从列表跳到扫码结果 */
const TRACE_CODE = 'TRC20260115001'

const supplierCredit: SupplierCreditDetail = {
  supplierId: 'sup_202601001',
  name: '张*农资',
  category: '农资',
  score: 92,
  dims: [
    { name: '资质', weight: 0.5, score: 95 },
    { name: '抽检', weight: 0.3, score: 90 },
    { name: '投诉', weight: 0.2, score: 88 },
  ],
  trusted: true,
  deductions: [{ reason: '一次抽检报告逾期上传', points: 3, at: '2025-11-20T00:00:00Z' }],
  updatedAt: '2026-01-15T00:00:00Z',
}

const batches: BatchItem[] = [
  {
    batchId: 'bat_20260115001',
    code: TRACE_CODE,
    supplierName: '张*农资',
    category: '农资',
    batchNo: 'B20260115-01',
    progress: 4,
    createdAt: '2026-01-15T00:30:00Z',
  },
  {
    batchId: 'bat_20260114002',
    code: 'TRC20260114002',
    supplierName: '李*粮油',
    category: '粮油',
    batchNo: 'B20260114-02',
    progress: 2,
    createdAt: '2026-01-14T00:30:00Z',
  },
]

const scanResult: ScanResult = {
  code: TRACE_CODE,
  batchId: 'bat_20260115001',
  supplierName: '张*农资',
  category: '农资',
  chain: [
    { stage: '批次登记', status: 'REGISTERED', at: '2026-01-15T00:30:00Z', detail: '供应商自主登记' },
    { stage: '抽检', status: 'REGISTERED', at: '2026-01-15T02:00:00Z', detail: '平台抽检合格' },
    { stage: '冷链温度', status: 'MISSING', detail: '该品类无需冷链' },
    { stage: '终端销售', status: 'REGISTERED', at: '2026-01-16T01:00:00Z', detail: '门店上架' },
  ],
  brokenLinks: [],
  scanCount: 12,
  verified: true,
}

const anomalies: AnomalyItem[] = [
  {
    anomalyId: 'ano_20260114001',
    code: 'TRC20260114002',
    batchId: 'bat_20260114002',
    supplierName: '李*粮油',
    anomalyType: 'BROKEN_LINK',
    detail: '链条缺少「抽检」环节',
    detectedAt: '2026-01-14T03:00:00Z',
    status: 'OPEN',
  },
]

const inspections: InspectionItem[] = [
  {
    inspectionId: 'insp_20260115001',
    type: 'GOVERNMENT',
    result: 'PASSED',
    date: '2026-01-15',
    merchantName: '张*农资',
    item: '复合肥',
    reportKey: 'report/2026/01/15/insp_001.pdf',
  },
]

const lives: LiveItem[] = [
  {
    liveId: 'live_20260115001',
    merchantId: 'mer_202601001',
    merchantName: '张*农资',
    title: '明厨亮灶 · 农资仓库实时',
    type: 'SHOP',
    status: 'LIVE',
    viewerCount: 128,
    startedAt: '2026-01-15T01:00:00Z',
  },
]

export const traceHandlers = [
  http.get(apiPattern('/trace/suppliers'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const page: SupplierPage = paginate(suppliers, request)
    return ok(page)
  }),

  http.get(apiPattern('/trace/suppliers/:supplierId'), async ({ params }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const { supplierId } = params
    if (supplierId !== supplierCredit.supplierId) {
      return fail(3006, `供应商不存在:${String(supplierId)}`)
    }
    return ok(supplierCredit)
  }),

  http.get(apiPattern('/trace/batches'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const page: BatchPage = paginate(batches, request)
    return ok(page)
  }),

  http.get(apiPattern('/trace/scan/:code'), async ({ params }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const { code } = params
    // 场景:非 mock 批次码 → 3006;页面据此验证「扫码未收录」
    if (code !== TRACE_CODE) return fail(3006, `批次码不存在:${String(code)}`)
    return ok(scanResult)
  }),

  http.get(apiPattern('/trace/anomalies'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const page: AnomalyPage = paginate(anomalies, request)
    return ok(page)
  }),

  http.get(apiPattern('/trace/inspection'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const page: InspectionPage = paginate(inspections, request)
    return ok(page)
  }),

  http.get(apiPattern('/trace/lives'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const page: LivePage = paginate(lives, request)
    return ok(page)
  }),
]