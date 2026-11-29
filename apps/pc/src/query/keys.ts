/**
 * 查询键常量集合(openspec/changes/add-frontend-api-layer tasks 4.1、design.md D5)。
 *
 * spec「端点与查询键的绑定」要求:每个可查询端点 MUST 对应稳定的查询键,页面 MUST NOT 自造键。
 * 因此本文件是**唯一**的查询键来源:
 * - 键根 = `[服务名, 端点函数名]`,与 `@minsheng/api-client` 的服务命名空间 / 端点函数名一一对应
 *   (端点函数名由 `internal/naming.ts` 机械派生,见各服务端点模块文件头);
 * - 只登记 GET 类可查询端点(14 个服务共 96 个);写操作不需要键,只声明它影响哪些键;
 * - 带筛选 / 分页参数的查询用 `withQueryParams(root, params)` 把参数并进键,
 *   于是「同一端点不同参数」各自缓存,而失效时用键根做前缀匹配即可一并失效。
 *
 * design D5 的口径是「查询键由端点模块导出的常量提供」。本次写域只允许
 * `apps/pc/src/query/**`,`packages/api-client/**`(端点模块所在层)禁止修改,
 * 故常量落在本文件、按服务命名空间组织,并保持与端点函数同名——偏离原因见交付 DEVIATION。
 */

/** 查询键根:一个可查询端点一个稳定键,形如 `['acc', 'listWalletFlows']` */
export type QueryKeyRoot = readonly [service: string, endpoint: string]

/** 参数对象:只允许可 JSON 化的标量 / 简单结构,并进键参与缓存匹配 */
export type QueryKeyParams = Readonly<Record<string, unknown>>

/** 构造查询键根:服务名与端点函数名必须与 `@minsheng/api-client` 的导出同名 */
export const endpointQueryKey = (service: string, endpoint: string): QueryKeyRoot =>
  [service, endpoint] as const

/** 参数按字段名排序并丢弃 `undefined`,保证同义参数得到同一个键(不受字面量书写顺序影响) */
const normalizeParams = (params: QueryKeyParams): QueryKeyParams => {
  const entries = Object.entries(params)
    .filter(([, value]) => value !== undefined)
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
  return Object.fromEntries(entries)
}

/**
 * 把查询参数并进键根;`params` 为 `undefined` 时返回键根本身。
 * 列表筛选、分页(page / pageSize)都经这里进键,页面不拼接键数组。
 */
export const withQueryParams = (
  root: QueryKeyRoot,
  params?: QueryKeyParams,
): readonly unknown[] => (params === undefined ? root : [...root, normalizeParams(params)])

/**
 * 查询键常量集合:按服务命名空间组织,成员名 = 端点函数名。
 * 新增可查询端点时在此登记同名键(keeps `keys.test.ts` 的覆盖断言继续成立)。
 */
export const queryKeys = {
  // ── acc 账户 / 钱包 / 资金监管 ────────────────────────────────────────────────
  acc: {
    listCaptcha: endpointQueryKey('acc', 'listCaptcha'),
    listRealnameStatus: endpointQueryKey('acc', 'listRealnameStatus'),
    listMe: endpointQueryKey('acc', 'listMe'),
    listWalletFlows: endpointQueryKey('acc', 'listWalletFlows'),
    listWalletSummary: endpointQueryKey('acc', 'listWalletSummary'),
    listWalletFlowsExport: endpointQueryKey('acc', 'listWalletFlowsExport'),
    listWalletBindings: endpointQueryKey('acc', 'listWalletBindings'),
    listFundsAudit: endpointQueryKey('acc', 'listFundsAudit'),
  },
  // ── aicore 智能能力 ──────────────────────────────────────────────────────────
  aicore: {
    getTasks: endpointQueryKey('aicore', 'getTasks'),
    listVisionReviews: endpointQueryKey('aicore', 'listVisionReviews'),
    getVisionReviews: endpointQueryKey('aicore', 'getVisionReviews'),
    listKitchenAnomalies: endpointQueryKey('aicore', 'listKitchenAnomalies'),
    listRiskMerchants: endpointQueryKey('aicore', 'listRiskMerchants'),
  },
  // ── assist 首页助手 ──────────────────────────────────────────────────────────
  assist: {
    listQuickActions: endpointQueryKey('assist', 'listQuickActions'),
  },
  // ── civic 社区 / 议事 ────────────────────────────────────────────────────────
  civic: {
    listSuggestion: endpointQueryKey('civic', 'listSuggestion'),
    getSuggestions: endpointQueryKey('civic', 'getSuggestions'),
    listProjects: endpointQueryKey('civic', 'listProjects'),
    getProjects: endpointQueryKey('civic', 'getProjects'),
    getProjectsComments: endpointQueryKey('civic', 'getProjectsComments'),
    listForumPosts: endpointQueryKey('civic', 'listForumPosts'),
    getForumPosts: endpointQueryKey('civic', 'getForumPosts'),
    listShopsRecommended: endpointQueryKey('civic', 'listShopsRecommended'),
    listPosts: endpointQueryKey('civic', 'listPosts'),
  },
  // ── cred 信用 / 红黑名单 ─────────────────────────────────────────────────────
  cred: {
    listMerchants: endpointQueryKey('cred', 'listMerchants'),
    listMerchantsAudit: endpointQueryKey('cred', 'listMerchantsAudit'),
    getMerchants: endpointQueryKey('cred', 'getMerchants'),
    getMerchantsPrice: endpointQueryKey('cred', 'getMerchantsPrice'),
    getPersons: endpointQueryKey('cred', 'getPersons'),
    getScores: endpointQueryKey('cred', 'getScores'),
    listScoreMine: endpointQueryKey('cred', 'listScoreMine'),
    listRedblack: endpointQueryKey('cred', 'listRedblack'),
  },
  // ── dash 看板 ────────────────────────────────────────────────────────────────
  dash: {
    listFees: endpointQueryKey('dash', 'listFees'),
    listAlerts: endpointQueryKey('dash', 'listAlerts'),
    listRating: endpointQueryKey('dash', 'listRating'),
    listCouponsMine: endpointQueryKey('dash', 'listCouponsMine'),
  },
  // ── delivery 配送 / 骑手 / 运营 ──────────────────────────────────────────────
  delivery: {
    listOrders: endpointQueryKey('delivery', 'listOrders'),
    getOrders: endpointQueryKey('delivery', 'getOrders'),
    getOrdersTrack: endpointQueryKey('delivery', 'getOrdersTrack'),
    getOrdersRiderLocation: endpointQueryKey('delivery', 'getOrdersRiderLocation'),
    getOrdersRefund: endpointQueryKey('delivery', 'getOrdersRefund'),
    listOrdersMerchant: endpointQueryKey('delivery', 'listOrdersMerchant'),
    listRiderTasks: endpointQueryKey('delivery', 'listRiderTasks'),
    getRiderOrders: endpointQueryKey('delivery', 'getRiderOrders'),
    listRiderProfile: endpointQueryKey('delivery', 'listRiderProfile'),
    listOpsOverview: endpointQueryKey('delivery', 'listOpsOverview'),
    listOpsOrders: endpointQueryKey('delivery', 'listOpsOrders'),
    listOpsAlerts: endpointQueryKey('delivery', 'listOpsAlerts'),
    listOpsRiders: endpointQueryKey('delivery', 'listOpsRiders'),
    listOpsRidersCandidates: endpointQueryKey('delivery', 'listOpsRidersCandidates'),
    getOpsRiders: endpointQueryKey('delivery', 'getOpsRiders'),
    listOpsRidersLocations: endpointQueryKey('delivery', 'listOpsRidersLocations'),
  },
  // ── emp 雇佣 / 考勤 / 用工 ───────────────────────────────────────────────────
  emp: {
    listEmployments: endpointQueryKey('emp', 'listEmployments'),
    listAttendance: endpointQueryKey('emp', 'listAttendance'),
    listReviews: endpointQueryKey('emp', 'listReviews'),
    getLaborCredit: endpointQueryKey('emp', 'getLaborCredit'),
    listLaborCreditMine: endpointQueryKey('emp', 'listLaborCreditMine'),
    listJobs: endpointQueryKey('emp', 'listJobs'),
  },
  // ── prod 商品 ────────────────────────────────────────────────────────────────
  prod: {
    listItems: endpointQueryKey('prod', 'listItems'),
    listItemsMine: endpointQueryKey('prod', 'listItemsMine'),
    getItems: endpointQueryKey('prod', 'getItems'),
    // 商品规格列表（PRD-4，不分页）：经营端商品详情抽屉按需读取规格与库存
    // （openspec 变更 add-manage-backoffice-pages 任务 5.1 补登记）
    getItemsSkus: endpointQueryKey('prod', 'getItemsSkus'),
    getSuppliers: endpointQueryKey('prod', 'getSuppliers'),
    listFavorites: endpointQueryKey('prod', 'listFavorites'),
    listItemsRecommended: endpointQueryKey('prod', 'listItemsRecommended'),
    // 秒杀活动（PRD-6 / PRD-7）：经营端秒杀配置页的列表与详情
    // （openspec 变更 add-manage-backoffice-pages 任务 7.1 补登记）
    listSeckillActivities: endpointQueryKey('prod', 'listSeckillActivities'),
    getSeckillActivities: endpointQueryKey('prod', 'getSeckillActivities'),
  },
  // ── profile 个人中心 ─────────────────────────────────────────────────────────
  profile: {
    listMe: endpointQueryKey('profile', 'listMe'),
    listAudit: endpointQueryKey('profile', 'listAudit'),
    listFeeds: endpointQueryKey('profile', 'listFeeds'),
    listGuidance: endpointQueryKey('profile', 'listGuidance'),
    listMeHabits: endpointQueryKey('profile', 'listMeHabits'),
    getMerchants: endpointQueryKey('profile', 'getMerchants'),
  },
  // ── settle 结算 / 分账 ───────────────────────────────────────────────────────
  settle: {
    listPayrolls: endpointQueryKey('settle', 'listPayrolls'),
    listPayrollsMine: endpointQueryKey('settle', 'listPayrollsMine'),
    getPayrolls: endpointQueryKey('settle', 'getPayrolls'),
    listArrearsWarnings: endpointQueryKey('settle', 'listArrearsWarnings'),
    listSplits: endpointQueryKey('settle', 'listSplits'),
    listGigDues: endpointQueryKey('settle', 'listGigDues'),
    listFreightEscrows: endpointQueryKey('settle', 'listFreightEscrows'),
    listFlows: endpointQueryKey('settle', 'listFlows'),
  },
  // ── ticket 工单 ──────────────────────────────────────────────────────────────
  ticket: {
    listTicketsMine: endpointQueryKey('ticket', 'listTicketsMine'),
    listTicketsPending: endpointQueryKey('ticket', 'listTicketsPending'),
    listTicketsAudit: endpointQueryKey('ticket', 'listTicketsAudit'),
    getTickets: endpointQueryKey('ticket', 'getTickets'),
  },
  // ── trace 溯源 ───────────────────────────────────────────────────────────────
  trace: {
    listSuppliers: endpointQueryKey('trace', 'listSuppliers'),
    getSuppliers: endpointQueryKey('trace', 'getSuppliers'),
    listBatches: endpointQueryKey('trace', 'listBatches'),
    getScan: endpointQueryKey('trace', 'getScan'),
    listAnomalies: endpointQueryKey('trace', 'listAnomalies'),
    listInspection: endpointQueryKey('trace', 'listInspection'),
    listLives: endpointQueryKey('trace', 'listLives'),
  },
  // ── trade 交易 ───────────────────────────────────────────────────────────────
  trade: {
    listOrders: endpointQueryKey('trade', 'listOrders'),
    getOrders: endpointQueryKey('trade', 'getOrders'),
    getDisputes: endpointQueryKey('trade', 'getDisputes'),
    listHomeServices: endpointQueryKey('trade', 'listHomeServices'),
    // 订单状态事件时间轴（TRD-9）：经营端订单页的状态流转查询
    // （openspec 变更 add-manage-backoffice-pages 任务 7.1 补登记）
    getOrdersEvents: endpointQueryKey('trade', 'getOrdersEvents'),
  },
} as const

/** 全部查询键的集合类型(按服务命名空间取键时用 `QueryKeys['acc']['listMe']`) */
export type QueryKeys = typeof queryKeys

/** 服务命名空间名(acc / civic / …) */
export type QueryService = keyof QueryKeys

/** 某个服务的全部键 */
export type ServiceQueryKeys<S extends QueryService> = QueryKeys[S]