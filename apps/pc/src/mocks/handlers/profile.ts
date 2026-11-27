/**
 * profile(画像)联调 handler —— 按契约返结构合法响应(openspec 变更 add-profile-management-page
 * 任务 5.1;design.md D6「MSW handlers 按契约形状生成」)。
 *
 * 覆盖 `services/profile/docs/openapi.yaml`(v1.4.0)的**全部 11 个前端 operation**
 * (proposal Impact 的 9 个 P1 接口 + 2 个习惯接口;父 agent R3 裁决按「页面会调用到的端点」
 * 收口,故与 `packages/api-client/src/endpoints/profile/index.ts` 的导出逐条一致):
 *
 *   GET    /profile/me                       查看画像(四权之查看)
 *   PUT    /profile/me                       修改 / 主动完善(四权之修改)
 *   DELETE /profile/me                       删除画像(四权之删除,衍生数据 30 天清理)
 *   POST   /profile/me/opt-out               关闭个性化(四权之关闭)
 *   PUT    /profile/auth                     数据源授权管理(授权 / 撤回)
 *   GET    /profile/audit                    操作审计留痕(分页)
 *   GET    /profile/feeds                    个性化信息推荐(分页 + personalized)
 *   GET    /profile/guidance                 个性化使用引导
 *   GET    /profile/me/habits                我的习惯与购买影响因素
 *   DELETE /profile/me/habits                清除我的习惯与购买影响因素
 *   GET    /profile/merchants/{merchantId}   商铺画像(M2 占位)
 *
 * 三条实现纪律(与 design.md D6、spec「画像不可用时的页面降级」一致):
 * 1. **形状以契约为唯一事实源**:每个响应都注解为 `MockData<…>`(由生成物取类型),结构写错在
 *    `pnpm typecheck` 阶段就红;枚举取值、必填项、可空项逐条对齐 `services/profile/docs/openapi.yaml`
 *    的 `components/schemas`(见各数据块注释里的行号)。
 * 2. **不在 handler 里判断开关**:启用权只归 `apps/pc/vite.config.ts`(`command === 'serve' &&
 *    VITE_MSW_ENABLED === 'true'` → 构建期常量 `__MSW_ENABLED__`)与 `main.tsx` 的条件 `import()`。
 *    单测复用同一份 handler(`setupServer(...handlers)`),所以 handler 自身读开关会把测试一起关掉。
 * 3. **写操作只改「可读回」的那两处状态**(个性化开关、六类来源授权):spec「撤回行为授权后开关变为
 *    关闭」「关闭个性化后状态与说明同步」要求读接口能反映写结果,页面用例因此不需要另造假数据
 *    (任务 5.2「测试复用同一份 handler」)。删除类写操作不改读数据 —— 契约未规定删除后的读返回,
 *    自拟「删除后空态」会与真实后端分叉,登记在交付 NEEDS。
 *
 * 与 `handlers/fallback.ts` 的关系:该文件只对 9 个**无后端服务**前缀兜底,profile 不在其中;
 * 本文件的 11 条 handler 就是 profile 通道的全部承接面,其余 `/profile/*`(内部接口
 * `POST /profile/recommend`、`/profile/internal/**`)前端永远不调,不在此承接。
 */
import { HttpResponse, http } from 'msw'
import type { profile } from '@minsheng/api-client'
import { apiPattern } from '../env'
import { MOCK_TRACE_ID, fail, ok } from '../envelope'
import type { MockEnvelope } from '../envelope'
import { collection, paginate } from '../paging'
import { applyScenario } from '../scenario'
import type { MockBody, MockData } from '../types'

type Paths = profile.ContractPaths

// ── 契约类型锚点(只索引生成物,不手写同形 DTO)────────────────────────────────

type MeResult = MockData<Paths, '/profile/me', 'get'>
type MeTag = MeResult['tags'][number]
type MeSource = MeResult['sources'][number]
type MeSourceType = MeSource['source']
type HabitSummary = NonNullable<MeResult['habits']>[number]

type MeUpdateBody = MockBody<Paths, '/profile/me', 'put'>
type MeUpdateResult = MockData<Paths, '/profile/me', 'put'>

type MeDeleteResult = MockData<Paths, '/profile/me', 'delete'>

type OptOutResult = MockData<Paths, '/profile/me/opt-out', 'post'>

type AuthResult = MockData<Paths, '/profile/auth', 'put'>

type AuditPageResult = MockData<Paths, '/profile/audit', 'get'>
type AuditItem = NonNullable<AuditPageResult['list']>[number]

type FeedResult = MockData<Paths, '/profile/feeds', 'get'>
type FeedItem = FeedResult['list'][number]

type GuidanceResult = MockData<Paths, '/profile/guidance', 'get'>
type GuidanceItem = GuidanceResult['items'][number]

type HabitResult = MockData<Paths, '/profile/me/habits', 'get'>
type HabitItem = HabitResult['habits'][number]
type HabitFactor = HabitResult['factors'][number]

type HabitPurgeResult = MockData<Paths, '/profile/me/habits', 'delete'>

type MerchantResult = MockData<Paths, '/profile/merchants/{merchantId}', 'get'>

/**
 * 契约**声明为必填**、但生成物 `profile.d.ts` 尚缺的字段(生成物是 bootstrap 时产的,落后于
 * openapi.yaml v1.4.0)。重跑 `pnpm --filter @minsheng/api-client gen:types` 之后本别名即可删除;
 * 在此之前用「生成类型 & 一个契约字段」的别名承接,而不是把结果压成 `never` 或删字段:
 * - `cleanupDeadline`:openapi.yaml:567-571(`ProfileDeleteResult.required` 含它)。
 */
type DeleteResultWithDeadline = MeDeleteResult & { cleanupDeadline: string }

/** 契约 `PUT /profile/me` 的 `personalized`(openapi.yaml:527-532):生成物 ProfileUpdateRequest 尚未含它 */
type MeUpdateBodyWithSwitch = MeUpdateBody & { personalized?: boolean }

// ── 写操作会改写的两处运行期状态 ─────────────────────────────────────────────

/**
 * 个性化开关(契约 `authStatus` 二值):初值 `ENABLED`(openapi.yaml:475-479 的示例值)。
 * 被 `POST /profile/me/opt-out` 关掉,被 `PUT /profile/me` 的 `personalized` 重新打开
 * (openapi.yaml:527-532 明示 `true` → ENABLED / `false` → DISABLED)。
 */
let personalizedEnabled = true

/**
 * 六类数据源的授权状态(契约 `ProfileSourceType` 的声明顺序,openapi.yaml:427-431)。
 *
 * 初值依据:`PUT /profile/auth` 的 description 写明「首次调用会为六类来源补齐默认授权行
 * (REALNAME / MANUAL 默认 true,其余 false)」;演示账号在此之上把**履历 / 行为**置为已授权,
 * 原因是 spec「撤回行为授权后开关变为关闭」要求行为可撤回,而画像标签只有来源已授权才可展示
 * (同一 description:「撤回后…该来源标签不再进入任何读路径与推荐权重」)。`REVIEW` 保持契约默认的
 * false,于是「评论倾向」标签在撤回前就不可见 —— 页面可据此演示授权前后的差异。
 */
const sourceAuth: Record<MeSourceType, boolean> = {
  REALNAME: true,
  RESUME: true,
  BEHAVIOR: true,
  REVIEW: false,
  PURCHASE: false,
  MANUAL: true,
}

/** 六类来源的固定展示顺序(响应里 `sources` 按此顺序返回,页面无需再排) */
const SOURCE_ORDER: readonly MeSourceType[] = [
  'REALNAME',
  'RESUME',
  'BEHAVIOR',
  'REVIEW',
  'PURCHASE',
  'MANUAL',
]

/** 可在此处切换的三类来源(openapi.yaml:572-584 `AuthUpdateRequest.source` 的 enum) */
const SWITCHABLE_SOURCES: readonly string[] = ['RESUME', 'BEHAVIOR', 'REVIEW']

/** 最近采集时间(契约 `ProfileSource.collectedAt`,可选;未采集过的来源不返回该字段) */
const SOURCE_COLLECTED_AT: Partial<Record<MeSourceType, string>> = {
  REALNAME: '2026-08-25T02:00:00Z',
  RESUME: '2026-09-01T10:00:00Z',
  BEHAVIOR: '2026-09-15T10:00:00Z',
  MANUAL: '2026-09-01T10:00:00Z',
}

/** 画像最近更新时间(契约 `ProfileMeResult.updatedAt` 必填) */
const PROFILE_UPDATED_AT = '2026-09-16T02:00:00Z'

/** 契约 `ProfileDeleteResult.cleanupDays` / `HabitPurgeResult.cleanupDays` 的示例值(30 天) */
const CLEANUP_DAYS = 30

/** 一天毫秒数:把 `cleanupDays` 换算成 `cleanupDeadline`(= 删除时刻 + 30 天,openapi.yaml:570) */
const DAY_MS = 24 * 60 * 60 * 1000

// ── 数据(字段逐个对应 openapi.yaml 的 components/schemas)────────────────────

/**
 * 维度标签(契约 `ProfileTag`:name 必填、value 可选、source 必填)。
 * 维度取 description 列出的 7 类(openapi.yaml:447-460);展示时按来源授权过滤(见 `visibleTags`)。
 */
const allTags: MeTag[] = [
  { name: '年龄段', value: '36~50', source: 'REALNAME' },
  { name: '职业', value: '餐饮经营者', source: 'MANUAL' },
  { name: '学历带', value: '高中/中专', source: 'RESUME' },
  { name: '品类偏好', value: '农资/食材', source: 'BEHAVIOR' },
  { name: '价格敏感度', value: '中', source: 'BEHAVIOR' },
  { name: '行为活跃', value: '近 90 天活跃 23 天', source: 'BEHAVIOR' },
  { name: '评论倾向', value: '偏正向', source: 'REVIEW' },
]

/** 习惯摘要(契约 `HabitSummary`:habitType / topicLabel / weight 均必填,内嵌于 GET /profile/me) */
const habitSummaries: HabitSummary[] = [
  { habitType: 'CATEGORY_PREF', topicLabel: '食材·粮油', weight: 0.72 },
  { habitType: 'PRICE_BAND', topicLabel: '单价 10~30 元', weight: 0.61 },
  { habitType: 'TIME_WINDOW', topicLabel: '周末上午', weight: 0.48 },
]

/**
 * 习惯结论(契约 `HabitItem.required` = habitId / habitType / topicKey / weight / confidence /
 * sampleCount / sampleSource)。六类 `habitType` 各一条,页面「六类习惯」因此都有可渲染样本
 * (spec「习惯与影响因素的可读呈现」);`weight` / `confidence` 落在契约的 0~1 区间。
 */
const habits: HabitItem[] = [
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
  {
    habitId: 'hab_2b3c4d5e6f7a',
    habitType: 'PRICE_BAND',
    topicKey: 'PB_10_30',
    topicLabel: '单价 10~30 元',
    weight: 0.61,
    confidence: 0.72,
    sampleCount: 24,
    sampleSource: 'BEHAVIOR',
    evidence: [{ summary: '近 30 天 14 次下单的单价落在 10~30 元区间', subjectType: 'ITEM' }],
    lastSeenAt: '2026-09-14T08:10:00Z',
  },
  {
    habitId: 'hab_3c4d5e6f7a8b',
    habitType: 'TIME_WINDOW',
    topicKey: 'TW_WEEKEND_MORNING',
    topicLabel: '周末上午',
    weight: 0.48,
    confidence: 0.66,
    sampleCount: 19,
    sampleSource: 'BEHAVIOR',
    evidence: [{ summary: '近 60 天 12 次浏览集中在周六 8:00~11:00' }],
    lastSeenAt: '2026-09-13T02:30:00Z',
  },
  {
    habitId: 'hab_4d5e6f7a8b9c',
    habitType: 'FREQUENCY',
    topicKey: 'FRQ_WEEKLY_1_2',
    topicLabel: '每周 1~2 次',
    weight: 0.55,
    confidence: 0.7,
    sampleCount: 21,
    sampleSource: 'BEHAVIOR',
    evidence: [{ summary: '近 8 周平均每周采购 1.4 次' }],
    lastSeenAt: '2026-09-12T06:20:00Z',
  },
  {
    habitId: 'hab_5e6f7a8b9c0d',
    habitType: 'SUPPLIER_TRUST',
    topicKey: 'SUP_202601001',
    topicLabel: '供应商·张*农资',
    weight: 0.66,
    confidence: 0.78,
    sampleCount: 26,
    sampleSource: 'BEHAVIOR',
    evidence: [
      { summary: '近 90 天 9 次复购集中在同一供应商', occurredAt: '2026-09-11T03:00:00Z', subjectType: 'SUPPLIER' },
    ],
    lastSeenAt: '2026-09-11T03:00:00Z',
  },
  {
    habitId: 'hab_6f7a8b9c0d1e',
    habitType: 'CHANNEL',
    topicKey: 'CHN_MARKET',
    topicLabel: '集市/门店渠道',
    weight: 0.42,
    confidence: 0.6,
    sampleCount: 15,
    sampleSource: 'BEHAVIOR',
    evidence: [{ summary: '近 60 天 8 次成交来自集市/门店渠道' }],
    lastSeenAt: '2026-09-10T11:15:00Z',
  },
]

/**
 * 购买影响因素(契约 `HabitFactor.required` = factorId / factorCode / weight / confidence /
 * sampleCount)。十类 `factorCode` 各一条,覆盖契约枚举全集(openapi.yaml:635-639)。
 */
const habitFactors: HabitFactor[] = [
  {
    factorId: 'fac_3a2b1c0d9e8f',
    factorCode: 'PRICE',
    weight: 0.42,
    confidence: 0.8,
    sampleCount: 17,
    evidence: [
      { summary: '17 次采购中 11 次在同类中选择单价较低且溯源完整的选项', subjectType: 'ITEM' },
    ],
    lastEvidenceAt: '2026-09-15T10:00:00Z',
  },
  {
    factorId: 'fac_4b3c2d1e0f9a',
    factorCode: 'CREDIT',
    weight: 0.38,
    confidence: 0.75,
    sampleCount: 12,
    evidence: [{ summary: '12 次选择里 8 次优先信用分 ≥85 的商户', subjectType: 'SUPPLIER' }],
    lastEvidenceAt: '2026-09-14T09:00:00Z',
  },
  {
    factorId: 'fac_5c4d3e2f1a0b',
    factorCode: 'TRACE',
    weight: 0.35,
    confidence: 0.7,
    sampleCount: 11,
    evidence: [{ summary: '11 次采购中 7 次查看了溯源批次信息' }],
    lastEvidenceAt: '2026-09-13T07:40:00Z',
  },
  {
    factorId: 'fac_6d5e4f3a2b1c',
    factorCode: 'REVIEW',
    weight: 0.3,
    confidence: 0.68,
    sampleCount: 9,
    evidence: [{ summary: '9 次决策前查看过购买者评价' }],
    lastEvidenceAt: '2026-09-12T05:20:00Z',
  },
  {
    factorId: 'fac_7e6f5a4b3c2d',
    factorCode: 'DELIVERY',
    weight: 0.28,
    confidence: 0.64,
    sampleCount: 8,
    evidence: [{ summary: '8 次下单中 5 次选择可次日达的商户' }],
    lastEvidenceAt: '2026-09-11T04:10:00Z',
  },
  {
    factorId: 'fac_8f7a6b5c4d3e',
    factorCode: 'BRAND',
    weight: 0.22,
    confidence: 0.6,
    sampleCount: 7,
    evidence: [{ summary: '7 次采购中 4 次为已知品牌' }],
    lastEvidenceAt: '2026-09-10T03:50:00Z',
  },
  {
    factorId: 'fac_9a8b7c6d5e4f',
    factorCode: 'PROMO',
    weight: 0.31,
    confidence: 0.66,
    sampleCount: 10,
    evidence: [{ summary: '10 次采购中 6 次使用了平台优惠' }],
    lastEvidenceAt: '2026-09-09T02:30:00Z',
  },
  {
    factorId: 'fac_ab9c8d7e6f5a',
    factorCode: 'SPEC',
    weight: 0.26,
    confidence: 0.62,
    sampleCount: 8,
    evidence: [{ summary: '8 次采购中 5 次按规格/净含量对比后下单' }],
    lastEvidenceAt: '2026-09-08T08:00:00Z',
  },
  {
    factorId: 'fac_bc0d9e8f7a6b',
    factorCode: 'FRESHNESS',
    weight: 0.45,
    confidence: 0.82,
    sampleCount: 19,
    evidence: [{ summary: '19 次生鲜采购中 15 次选择当日/次日到货' }],
    lastEvidenceAt: '2026-09-15T09:20:00Z',
  },
  {
    factorId: 'fac_cd1e0f9a8b7c',
    factorCode: 'CERT',
    weight: 0.33,
    confidence: 0.71,
    sampleCount: 13,
    evidence: [{ summary: '13 次采购中 9 次查看了证照与检测报告' }],
    lastEvidenceAt: '2026-09-14T06:10:00Z',
  },
]

/**
 * 操作审计(契约 `AuditItem.required` = auditId / action / at;action 取 5 个枚举值各一条)。
 * 按时间倒序返回(与页面「最近操作在前」的读法一致);本 mock 不改写该集合,见文件头纪律 3。
 */
const audits: AuditItem[] = [
  {
    auditId: 'aud_8f7e6d5c4b3a',
    action: 'VIEW',
    detail: '查看画像标签与数据来源',
    at: '2026-09-16T02:00:00Z',
  },
  {
    auditId: 'aud_7e6d5c4b3a29',
    action: 'AUTH',
    detail: '授权行为数据（长期记忆）',
    at: '2026-09-15T10:00:00Z',
  },
  {
    auditId: 'aud_6d5c4b3a2918',
    action: 'UPDATE',
    detail: '主动完善：兴趣/职业/城市',
    at: '2026-09-12T09:30:00Z',
  },
  {
    auditId: 'aud_5c4b3a291807',
    action: 'DELETE',
    detail: '清除习惯与影响因素',
    at: '2026-09-10T08:00:00Z',
  },
  {
    auditId: 'aud_4b3a291807f6',
    action: 'OPT_OUT',
    detail: '关闭个性化（后经修改画像重新开启）',
    at: '2026-09-05T07:20:00Z',
  },
  {
    auditId: 'aud_3a291807f6e5',
    action: 'VIEW',
    detail: '查看画像（首次）',
    at: '2026-09-01T10:00:00Z',
  },
]

/**
 * 信息流(契约 `FeedItem.required` = feedId / type / title;六类 `FeedType` 全覆盖,openapi.yaml:804-808)。
 * 条目数刻意多于缺省页大小的一半:页面与单测都能验证 `page` / `pageSize` 真的切页。
 */
const feeds: FeedItem[] = [
  {
    feedId: 'feed_8f7e6d5c4b3a',
    type: 'TRAINING',
    title: '健康证到期提醒：您的健康证将于 30 天后到期',
    summary: '请及时办理换证',
    publishedAt: '2026-09-01T08:00:00Z',
  },
  {
    feedId: 'feed_7e6d5c4b3a29',
    type: 'JOB',
    title: '附近 3 家企业发布食材采购岗位',
    summary: '按职业与履历匹配的招工信息',
    publishedAt: '2026-09-02T01:30:00Z',
  },
  {
    feedId: 'feed_6d5c4b3a2918',
    type: 'POLICY',
    title: '平台抽检结果公示（2026 年第 9 期）',
    summary: '本期抽检 42 批次，合格率 97.6%',
    publishedAt: '2026-09-03T02:10:00Z',
  },
  {
    feedId: 'feed_5c4b3a291807',
    type: 'SERVICE',
    title: '城乡居民养老保险缴费提醒',
    summary: '本年度缴费期截至 12 月 20 日',
    publishedAt: '2026-09-04T03:00:00Z',
  },
  {
    feedId: 'feed_4b3a291807f6',
    type: 'AGE_CARE',
    title: '适龄育儿服务清单已更新',
    summary: '含托育机构与儿童保健服务',
    publishedAt: '2026-09-05T04:40:00Z',
  },
  {
    feedId: 'feed_3a291807f6e5',
    type: 'INDUSTRY',
    title: '监管新政：食用农产品进货查验要求',
    summary: '自 10 月 1 日起执行新的查验记录格式',
    publishedAt: '2026-09-06T05:20:00Z',
  },
  {
    feedId: 'feed_291807f6e5d4',
    type: 'JOB',
    title: '秋季农资用工专场招聘',
    summary: '面向餐饮与农资经营者的短期用工',
    publishedAt: '2026-09-07T06:00:00Z',
  },
  {
    feedId: 'feed_1807f6e5d4c3',
    type: 'TRAINING',
    title: '食品安全管理员培训报名开放',
    summary: '线上 8 课时，考核通过后发证',
    publishedAt: '2026-09-08T07:30:00Z',
  },
]

/** 使用引导(契约 `GuidanceItem.required` = guidanceId / title / steps;targetRoute 可选) */
const guidanceItems: GuidanceItem[] = [
  {
    guidanceId: 'gd_8f7e6d5c4b3a',
    title: '新手开店三步走',
    steps: ['第一步：完成证照核验', '第二步：上架首批商品', '第三步：开通收款与对账'],
    targetRoute: '/manage/shop',
  },
  {
    guidanceId: 'gd_7e6d5c4b3a29',
    title: '高频功能直达',
    steps: ['一键进入代付', '一键开票与对账'],
    targetRoute: '/manage/payroll',
  },
  {
    guidanceId: 'gd_6d5c4b3a2918',
    title: '异常行为提醒',
    steps: ['检测到连续两期欠薪风险，请核对代付计划'],
    targetRoute: '/manage/payroll',
  },
]

/**
 * 商铺画像(契约 `MerchantProfileResult.required` = merchantId / features / updatedAt;
 * 五类特征维度见 openapi.yaml:889-904,信用分与风险分档见 :921-932)。
 * M2 简化口径:信用分从 CRED 读时派生(契约示例 90 → `LOW`),不另算。
 */
const merchantProfile: MerchantResult = {
  merchantId: 'm_20260825001',
  merchantName: '张*饭馆',
  features: [
    { dimension: '商铺信息', value: '经营 3 年，证照齐全', source: 'A-01' },
    { dimension: '购买者评价', value: '近 90 天好评率 96%', source: 'B-03' },
    { dimension: '卫生状况', value: '抽检通过', source: 'B-03' },
    { dimension: '信用', value: '信用分 90', source: 'K-05' },
    { dimension: '风险', value: '低风险', source: 'A-07' },
  ],
  creditScore: 90,
  riskLevel: 'LOW',
  updatedAt: '2026-09-01T10:00:00Z',
}

// ── 辅助函数 ─────────────────────────────────────────────────────────────────

/** 当前个性化开关的契约取值(`ProfileMeResult.authStatus` 二值) */
const currentAuthStatus = (): MeResult['authStatus'] =>
  personalizedEnabled ? 'ENABLED' : 'DISABLED'

/** 六类来源的授权快照:按固定顺序返回,`collectedAt` 只在确有采集时间时给出 */
const currentSources = (): MeSource[] =>
  collection(
    SOURCE_ORDER.map((source) => {
      const collectedAt = SOURCE_COLLECTED_AT[source]
      return collectedAt === undefined
        ? { source, authorized: sourceAuth[source] }
        : { source, authorized: sourceAuth[source], collectedAt }
    }),
  )

/** 已授权来源的标签才可展示(契约「撤回后该来源标签不再进入任何读路径」) */
const visibleTags = (): MeTag[] => collection(allTags.filter((tag) => sourceAuth[tag.source]))

/** `cleanupDeadline` = 删除时刻 + `cleanupDays`(openapi.yaml:567-571,ISO-8601 UTC 文本) */
const cleanupDeadlineFrom = (from: Date): string => new Date(from.getTime() + CLEANUP_DAYS * DAY_MS).toISOString()

/** 六类来源判定(用于把非法 `source` 说清楚:是「不是六类之一」还是「不可在此处切换」) */
const isKnownSource = (value: string): value is MeSourceType =>
  (SOURCE_ORDER as readonly string[]).includes(value)

/** 可切换来源判定(契约 `AuthUpdateRequest.source` 的 enum 只有这三类) */
const isSwitchableSource = (value: string): value is AuthResult['source'] =>
  SWITCHABLE_SOURCES.includes(value)

/**
 * 业务错误 1003 的信封:契约要求拒绝理由落在 `data.reason`
 * (openapi.yaml:214-232「此时 `data.reason` 给出拒绝理由」),而共用的 `fail()` 只给 `data=null`。
 * 只在本文件这一处用,不另立第二套错误处理(`code` 仍取契约 ErrorCode 分段)。
 */
const failWithReason = (code: number, message: string, reason: string): Response => {
  const body: MockEnvelope<{ reason: string }> = {
    code: code as MockEnvelope<{ reason: string }>['code'],
    message,
    data: { reason },
    traceId: MOCK_TRACE_ID,
    timestamp: new Date().toISOString(),
  }
  return HttpResponse.json(body)
}

/** 读请求体:非 JSON / 空体一律按 `null` 处理,不抛给页面 */
const readJsonBody = async (request: Request): Promise<unknown> => {
  try {
    return (await request.json()) as unknown
  } catch {
    return null
  }
}

export const profileHandlers = [
  /**
   * 我的习惯与购买影响因素:六类习惯 + 十类因素,只给权重/样本量/置信度/证据,不含人格推断标签。
   * **注册顺序**:`/profile/me/habits` 与 `DELETE /profile/me/habits` 排在 `/profile/me` 之前 ——
   * MSW 取第一个命中的 handler(index.ts 的顺序纪律),更具体的路径必须先登记。
   */
  http.get(apiPattern('/profile/me/habits'), async () => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked

    const result: HabitResult = {
      habits: collection(habits),
      factors: collection(habitFactors),
      personalized: personalizedEnabled,
      sampleSource: 'BEHAVIOR',
      updatedAt: PROFILE_UPDATED_AT,
    }
    return ok(result)
  }),

  /** 清除习惯与购买影响因素(四权之删除):契约标注幂等,重复调用返回同结果 `PURGED` */
  http.delete(apiPattern('/profile/me/habits'), async () => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked

    const result: HabitPurgeResult = { status: 'PURGED', cleanupDays: CLEANUP_DAYS }
    return ok(result)
  }),

  /** 查看画像(四权之查看):标签 + 来源授权状态 + 个性化开关 + 习惯摘要 + 最近更新时间 */
  http.get(apiPattern('/profile/me'), async () => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked

    const result: MeResult = {
      tags: visibleTags(),
      sources: currentSources(),
      authStatus: currentAuthStatus(),
      habits: collection(habitSummaries),
      updatedAt: PROFILE_UPDATED_AT,
    }
    return ok(result)
  }),

  /**
   * 修改 / 主动完善(四权之修改):请求体是 `ProfileUpdateRequest`(兴趣/职业/城市 + 可选 personalized)。
   * 契约写明 `personalized=true` → 重新开启个性化、`false` → 关闭,故这里真的改运行期开关,
   * 供页面在「关闭后重新开启」路径上读回状态。
   */
  http.put(apiPattern('/profile/me'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked

    const raw = await readJsonBody(request)
    if (raw === null || typeof raw !== 'object') {
      return fail(1001, '请求体不是合法的 JSON 对象：主动完善需提交 interests / occupation / city')
    }

    const body = raw as MeUpdateBodyWithSwitch
    if (typeof body.personalized === 'boolean') personalizedEnabled = body.personalized

    const result: MeUpdateResult = { status: 'UPDATED', updatedAt: new Date().toISOString() }
    return ok(result)
  }),

  /**
   * 删除画像(四权之删除):返回 `DELETED` + 清理期限(30 天)。
   * 不改读数据的原因见文件头纪律 3(契约未规定删除后的读返回,不自拟)。
   */
  http.delete(apiPattern('/profile/me'), async () => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked

    const result: DeleteResultWithDeadline = {
      status: 'DELETED',
      cleanupDays: CLEANUP_DAYS,
      cleanupDeadline: cleanupDeadlineFrom(new Date()),
    }
    return ok(result)
  }),

  /** 关闭个性化(四权之关闭):返回 `DISABLED`,并让后续读接口的 personalized / authStatus 同步为关闭 */
  http.post(apiPattern('/profile/me/opt-out'), async () => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked

    personalizedEnabled = false
    const result: OptOutResult = { status: 'DISABLED' }
    return ok(result)
  }),

  /**
   * 数据源授权管理(授权 / 撤回):六类来源可查,只有履历/行为/评论可切换。
   * - 缺 `source` / `authorized` → 1001(契约 400「参数缺失」);
   * - `source` 非六类之一,或属 REALNAME / PURCHASE / MANUAL → 1003 且 `data.reason` 给理由。
   */
  http.put(apiPattern('/profile/auth'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked

    const raw = await readJsonBody(request)
    if (raw === null || typeof raw !== 'object') {
      return fail(1001, '授权变更至少提交 source 与 authorized')
    }

    const { source, authorized } = raw as { source?: unknown; authorized?: unknown }
    if (typeof source !== 'string' || source.trim() === '') {
      return fail(1001, '缺少数据源 source')
    }
    if (typeof authorized !== 'boolean') {
      return fail(1001, '缺少授权状态 authorized')
    }

    if (!isKnownSource(source)) {
      return failWithReason(
        1003,
        `数据源 ${source} 不是契约声明的六类来源之一`,
        `数据源 ${source} 不是契约声明的六类来源之一：只接受 REALNAME/RESUME/BEHAVIOR/REVIEW/PURCHASE/MANUAL`,
      )
    }
    if (!isSwitchableSource(source)) {
      return failWithReason(
        1003,
        `数据源 ${source} 不可在此处切换`,
        `数据源 ${source} 不可在此处切换：实名按注册协议、购买按交易协议、主动完善由本人提交，均不提供撤回开关`,
      )
    }

    sourceAuth[source] = authorized
    const result: AuthResult = { source, authorized, updatedAt: new Date().toISOString() }
    return ok(result)
  }),

  /** 操作审计(分页):`AuditPage` = 契约 PageResult + `list`;`page` / `pageSize` 与真实后端同口径 */
  http.get(apiPattern('/profile/audit'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked

    const page: AuditPageResult = paginate(audits, request)
    return ok(page)
  }),

  /**
   * 个性化信息流(分页):`FeedResult` 的分页字段与 PageResult 同形,外加 `personalized`;
   * 关闭个性化后 `personalized=false`(回退通用信息流,openapi.yaml:851-854)。
   */
  http.get(apiPattern('/profile/feeds'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked

    const page: FeedResult = { ...paginate(feeds, request), personalized: personalizedEnabled }
    return ok(page)
  }),

  /** 个性化使用引导:新手步骤引导 / 熟手直达 / 异常提醒,随个性化开关翻转 `personalized` */
  http.get(apiPattern('/profile/guidance'), async () => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked

    const result: GuidanceResult = {
      items: collection(guidanceItems),
      personalized: personalizedEnabled,
    }
    return ok(result)
  }),

  /**
   * 商铺画像(路径参数):只认 `m_20260825001`(契约示例商户)。
   * 其余 id 一律 3006 对象不存在 —— 用「与常量逐字比较」而不是对象索引,顺带挡掉
   * `constructor` / `__proto__` 一类原型键把 `Object` 构造器当画像返回。
   */
  http.get(apiPattern('/profile/merchants/:merchantId'), async ({ params }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked

    const merchantId = String(params.merchantId)
    if (merchantId !== merchantProfile.merchantId) {
      return fail(3006, `商铺画像不存在:${merchantId}`)
    }
    return ok(merchantProfile)
  }),
]

export default profileHandlers