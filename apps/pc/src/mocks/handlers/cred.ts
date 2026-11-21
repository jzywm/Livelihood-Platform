/**
 * cred(信用)联调 handler —— 服务无后端实现,按契约返结构合法响应(任务 5.2)。
 *
 * 覆盖:`services/cred/docs/openapi.yaml` 的全部查询端点
 * (商户列表/审核列表/商户档案/报价单/个人档案/信用分/我的扣分/红黑榜)。
 * 写端点由 `handlers/fallback.ts` 统一返 5000(尚未提供场景)。
 *
 * 本变更(add-shared-page-kit 任务 3.1~3.3)把「联调数据可按契约参数验证」落到实处:
 * - 商户列表扩到 14 条(跨品类、跨分数档,覆盖 85/60 边界),先按
 *   `keyword`/`category`/`minScore` 过滤再分页,`total` 是过滤后的总数;
 * - 商户详情从列表数据派生(名称/分数/品类与列表一致),列表里的每个
 *   `merchantId` 都能打开,只有未知 id 才返 3006;
 * - 红黑榜按 `type`/`listType` 过滤,上榜阈值沿用契约定档(≥85 红榜、<60 黑榜)。
 */
import { http } from 'msw'
import type { cred } from '@minsheng/api-client'
import { apiPattern } from '../env'
import { fail, ok } from '../envelope'
import { paginate } from '../paging'
import { applyScenario } from '../scenario'
import type { MockData } from '../types'

type Paths = cred.ContractPaths
type MerchantPage = MockData<Paths, '/cred/merchants', 'get'>
type MerchantAuditPage = MockData<Paths, '/cred/merchants/audit', 'get'>
type MerchantDetail = MockData<Paths, '/cred/merchants/{merchantId}', 'get'>
type PriceListQueryResult = MockData<Paths, '/cred/merchants/{merchantId}/price', 'get'>
type PersonDetail = MockData<Paths, '/cred/persons/{personId}', 'get'>
type CreditScoreResult = MockData<Paths, '/cred/scores/{subjectId}', 'get'>
type ScoreMineResult = MockData<Paths, '/cred/score/mine', 'get'>
type RedBlackPage = MockData<Paths, '/cred/redblack', 'get'>

type MerchantItem = NonNullable<MerchantPage['list']>[number]
type MerchantAuditItem = NonNullable<MerchantAuditPage['list']>[number]
type RedBlackItem = NonNullable<RedBlackPage['list']>[number]
type PriceListResult = NonNullable<MerchantDetail['priceList']>
type CommitmentResult = NonNullable<MerchantDetail['commitment']>
type AgeGateResult = NonNullable<MerchantDetail['ageGate']>

/**
 * 商户列表联调数据(任务 3.1):14 条,跨 7 个品类、跨分数档。
 * 分数特意在 85/60 两个上榜阈值附近留了边界样本(85、86、84 / 60、59、56),
 * 红榜/黑榜过滤与 `minScore` 的边界行为才能被真实请求验证。
 * 列表里的每个 merchantId 都可用于详情端点(任务 3.2:详情派生自同一份数据)。
 */
const merchants: MerchantItem[] = [
  {
    merchantId: 'mer_202601001',
    name: '张*农资',
    category: '农资',
    creditScore: 92,
    reviewRate: 0.96,
    complaintRate: 0.01,
  },
  {
    merchantId: 'mer_202601002',
    name: '王*果园',
    category: '生鲜',
    creditScore: 78,
    reviewRate: 0.88,
    complaintRate: 0.05,
  },
  {
    merchantId: 'mer_202601003',
    name: '李*粮油',
    category: '粮油',
    creditScore: 65,
    reviewRate: 0.82,
    complaintRate: 0.08,
  },
  {
    merchantId: 'mer_202601004',
    name: '陈*饭店',
    category: '餐饮',
    creditScore: 86,
    reviewRate: 0.93,
    complaintRate: 0.02,
  },
  {
    merchantId: 'mer_202601005',
    name: '刘*家政',
    category: '家政',
    creditScore: 85,
    reviewRate: 0.91,
    complaintRate: 0.03,
  },
  {
    merchantId: 'mer_202601006',
    name: '赵*水产',
    category: '生鲜',
    creditScore: 41,
    reviewRate: 0.62,
    complaintRate: 0.21,
  },
  {
    merchantId: 'mer_202601007',
    name: '孙*维修',
    category: '维修',
    creditScore: 59,
    reviewRate: 0.7,
    complaintRate: 0.12,
  },
  {
    merchantId: 'mer_202601008',
    name: '周*超市',
    category: '零售',
    creditScore: 84,
    reviewRate: 0.87,
    complaintRate: 0.04,
  },
  {
    merchantId: 'mer_202601009',
    name: '吴*农家乐',
    category: '餐饮',
    creditScore: 60,
    reviewRate: 0.75,
    complaintRate: 0.1,
  },
  {
    merchantId: 'mer_202601010',
    name: '郑*农资',
    category: '农资',
    creditScore: 88,
    reviewRate: 0.94,
    complaintRate: 0.02,
  },
  {
    merchantId: 'mer_202601011',
    name: '冯*水果',
    category: '生鲜',
    creditScore: 89,
    reviewRate: 0.95,
    complaintRate: 0.01,
  },
  {
    merchantId: 'mer_202601012',
    name: '褚*早餐',
    category: '餐饮',
    creditScore: 56,
    reviewRate: 0.68,
    complaintRate: 0.15,
  },
  {
    merchantId: 'mer_202601013',
    name: '卫*五金',
    category: '维修',
    creditScore: 72,
    reviewRate: 0.8,
    complaintRate: 0.06,
  },
  {
    merchantId: 'mer_202601014',
    name: '蒋*粮油',
    category: '粮油',
    creditScore: 95,
    reviewRate: 0.97,
    complaintRate: 0.01,
  },
]

const merchantAudits: MerchantAuditItem[] = [
  {
    merchantId: 'mer_202601003',
    name: '李*粮油',
    industry: '粮油',
    certStatus: 'EXPIRING',
    creditScore: 65,
    anomalyTags: ['证照 30 天内到期', '近 90 天有 2 次投诉'],
    updatedAt: '2026-01-15T02:00:00Z',
  },
]

/** 读取查询参数:缺省或空白一律视为「未传该筛选」 */
const queryParam = (url: URL, name: string): string | null => {
  const value = url.searchParams.get(name)
  return value === null || value.trim() === '' ? null : value.trim()
}

/**
 * 按契约声明的筛选参数过滤商户列表(design.md D4:过滤在 handler 侧完成)。
 * 顺序固定为 `keyword`(名称包含)→ `category`(等值)→ `minScore`(分数下限),
 * 过滤后的集合才交给 `paginate`,因此 `total` 必然是过滤后的总数而不是全量。
 */
const filterMerchants = (items: readonly MerchantItem[], request: Request): MerchantItem[] => {
  const url = new URL(request.url)
  const keyword = queryParam(url, 'keyword')
  const category = queryParam(url, 'category')
  const rawMinScore = queryParam(url, 'minScore')
  const minScore = rawMinScore === null ? null : Number(rawMinScore)

  return items.filter((item) => {
    if (keyword !== null && !item.name.includes(keyword)) return false
    if (category !== null && item.category !== category) return false
    if (minScore !== null && Number.isFinite(minScore) && item.creditScore < minScore) return false
    return true
  })
}

/** 一店一档里的价目表/承诺/禁入标注:契约固定形状,所有商户共用一份联调样本 */
const merchantPriceList: PriceListResult = {
  version: 3,
  updatedAt: '2026-01-10T06:00:00Z',
  items: [{ name: '复合肥', spec: '50kg/袋', unit: '袋', price: 168.5 }],
}

const merchantCommitment: CommitmentResult = {
  status: 'COMMITTED',
  updatedAt: '2026-01-08T03:00:00Z',
}

const merchantAgeGate: AgeGateResult = {
  restricted: true,
  updatedAt: '2026-01-08T03:00:00Z',
}

/**
 * 商户详情从列表数据派生(任务 3.2):名称/分数/品类直接取列表项,
 * 不另写一份假数据,避免列表与详情两处漂移;`priceList`/`commitment`/`ageGate`
 * 保留契约声明的完整形状。
 */
const deriveMerchantDetail = (item: MerchantItem): MerchantDetail => ({
  archive: {
    merchantId: item.merchantId,
    name: item.name,
    category: item.category,
    creditScore: item.creditScore,
    complaintRate: item.complaintRate,
    reviewRate: item.reviewRate,
    anomalyTags: [],
    license: { licenseNo: '91330000MA2XXXXXXX', validTo: '2028-12-31' },
    punishments: [],
    inspections: [],
  },
  priceList: merchantPriceList,
  commitment: merchantCommitment,
  ageGate: merchantAgeGate,
})

const priceHistory: PriceListQueryResult = {
  history: [
    { version: 3, updatedAt: '2026-01-10T06:00:00Z' },
    { version: 2, updatedAt: '2025-12-20T06:00:00Z' },
  ],
  version: 3,
  updatedAt: '2026-01-10T06:00:00Z',
  items: [{ name: '复合肥', spec: '50kg/袋', unit: '袋', price: 168.5 }],
}

const personDetail: PersonDetail = {
  personId: 'per_20260801001',
  name: '李*华',
  occupation: '农业工人',
  healthCert: { status: 'APPROVED', validTo: '2027-06-30' },
  skillCerts: [{ name: '农机操作证', status: 'APPROVED' }],
  employmentHistory: [
    { employerName: '张*农资', startDate: '2025-03-01', endDate: '2025-12-31' },
  ],
  creditScore: 88,
}

const creditScore: CreditScoreResult = {
  subjectId: 'mer_202601001',
  subjectType: 'MERCHANT',
  score: 92,
  dims: [
    { name: '履约', weight: 0.4, score: 95 },
    { name: '评价', weight: 0.3, score: 90 },
    { name: '合规', weight: 0.3, score: 91 },
  ],
  updatedAt: '2026-01-15T00:00:00Z',
}

const scoreMine: ScoreMineResult = {
  subjectId: 'per_20260801001',
  subjectType: 'PERSON',
  score: 88,
  dims: [
    { name: '履约', weight: 0.5, score: 90 },
    { name: '评价', weight: 0.5, score: 86 },
  ],
  deductions: [
    { reason: '考勤迟到 2 次', points: 4, at: '2026-01-05T02:00:00Z', appealable: true },
  ],
  updatedAt: '2026-01-15T00:00:00Z',
}

/** 红黑榜上榜阈值(契约 A-07 已定档:信用分 ≥85 红榜、<60 黑榜) */
const RED_LIST_MIN_SCORE = 85
const BLACK_LIST_MAX_SCORE = 60

/**
 * 商户榜条目从商户列表派生:分数落进红/黑区间才上榜,与已定档阈值一致。
 * 60 ≤ 分数 < 85 的商户两边都不上,避免「中间档被硬塞进某个榜」。
 */
const merchantRedBlack: RedBlackItem[] = merchants
  .filter((item) => item.creditScore >= RED_LIST_MIN_SCORE || item.creditScore < BLACK_LIST_MAX_SCORE)
  .map(
    (item): RedBlackItem => ({
      subjectId: item.merchantId,
      name: item.name,
      subjectType: 'MERCHANT',
      score: item.creditScore,
      listType: item.creditScore >= RED_LIST_MIN_SCORE ? 'RED' : 'BLACK',
      reason: item.creditScore >= RED_LIST_MIN_SCORE ? '连续 12 个月零投诉' : '两次证照过期仍在售',
      updatedAt: '2026-01-15T00:00:00Z',
    }),
  )

/** 人员/供应商榜样本:补齐 `type` 的三个取值,分数同样遵守红 ≥85、黑 <60 */
const nonMerchantRedBlack: RedBlackItem[] = [
  {
    subjectId: 'per_20260801001',
    name: '李*华',
    subjectType: 'PERSON',
    score: 88,
    listType: 'RED',
    reason: '连续 24 个月无投诉',
    updatedAt: '2026-01-15T00:00:00Z',
  },
  {
    subjectId: 'per_20260801002',
    name: '钱*强',
    subjectType: 'PERSON',
    score: 54,
    listType: 'BLACK',
    reason: '健康证过期仍上岗',
    updatedAt: '2026-01-14T00:00:00Z',
  },
  {
    subjectId: 'sup_202601001',
    name: '张*农资',
    subjectType: 'SUPPLIER',
    score: 92,
    listType: 'RED',
    reason: '放心供应商',
    updatedAt: '2026-01-15T00:00:00Z',
  },
  {
    subjectId: 'sup_202601003',
    name: '孙*农资',
    subjectType: 'SUPPLIER',
    score: 47,
    listType: 'BLACK',
    reason: '两次抽检不合格',
    updatedAt: '2026-01-14T00:00:00Z',
  },
]

const redBlack: RedBlackItem[] = [...merchantRedBlack, ...nonMerchantRedBlack]

/**
 * 红黑榜按 `type`(MERCHANT/PERSON/SUPPLIER)与 `listType`(RED/BLACK)过滤。
 *
 * `category` 在契约 query 里有声明(商户榜品类筛选),但响应结构 `RedBlackItem`
 * 没有品类字段可回显,过滤结果与不过滤无法在响应上区分,mock 侧无法如实实现;
 * 这里明确忽略该参数,不自造 `category` 字段(会与契约不一致),缺口留给
 * 联调口径 P-19 / P-21 处置。
 */
const filterRedBlack = (items: readonly RedBlackItem[], request: Request): RedBlackItem[] => {
  const url = new URL(request.url)
  const type = queryParam(url, 'type')
  const listType = queryParam(url, 'listType')

  return items.filter((item) => {
    if (type !== null && item.subjectType !== type) return false
    if (listType !== null && item.listType !== listType) return false
    return true
  })
}

export const credHandlers = [
  http.get(apiPattern('/cred/merchants'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const page: MerchantPage = paginate(filterMerchants(merchants, request), request)
    return ok(page)
  }),

  http.get(apiPattern('/cred/merchants/audit'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const page: MerchantAuditPage = paginate(merchantAudits, request)
    return ok(page)
  }),

  http.get(apiPattern('/cred/merchants/:merchantId/price'), async () => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    return ok(priceHistory)
  }),

  http.get(apiPattern('/cred/merchants/:merchantId'), async ({ params }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const { merchantId } = params
    const merchant = merchants.find((item) => item.merchantId === String(merchantId))
    // 只有未知 id 才是「对象不存在」;列表里的每个 id 都必须能打开详情
    if (merchant === undefined) {
      return fail(3006, `商户不存在:${String(merchantId)}`)
    }
    return ok(deriveMerchantDetail(merchant))
  }),

  http.get(apiPattern('/cred/persons/:personId'), async ({ params }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const { personId } = params
    if (personId !== personDetail.personId) {
      return fail(3006, `个人档案不存在:${String(personId)}`)
    }
    return ok(personDetail)
  }),

  http.get(apiPattern('/cred/scores/:subjectId'), async () => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    return ok(creditScore)
  }),

  http.get(apiPattern('/cred/score/mine'), async () => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    return ok(scoreMine)
  }),

  http.get(apiPattern('/cred/redblack'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const page: RedBlackPage = paginate(filterRedBlack(redBlack, request), request)
    return ok(page)
  }),
]