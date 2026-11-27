/**
 * 监管端工作台（R-01 `/supervise`）四卡计数取数层 —— openspec 变更
 * `add-supervise-workbench-page` · 任务 1.1；
 * 依据 spec Requirement「计数与落地页同一口径」「单指标失败只降级该卡」、
 * design.md D2（`pageSize=1` 读 `total`，不新增 summary 端点）、D3（四卡端点与参数，唯一定档）、
 * D6（不跨域 import 经营端卡片）。
 *
 * 本模块是工作台唯一的取数入口：页面只消费这里导出的 hook 与 loader，
 * 不直连 `request()`、不自拼查询键、不本地估算计数（spec 明令不得以硬编码常量代替计数）。
 *
 * 四路计数与落地页同端点、同筛选参数（design D3 表逐行照搬，不在此另立口径）：
 * - 证照临期：CRED-3 `cred.listMerchantsAudit`，`page=1,pageSize=1,certStatus=EXPIRING` → R-02；
 * - 受信主体：CRED-2 `cred.listMerchants`，`page=1,pageSize=1` → R-04；
 * - 资金待对账：ACC-17 `acc.listFundsAudit`，`page=1,pageSize=1,reconcileStatus=PENDING` → R-11；
 * - 榜单条目：CRED-14 `cred.listRedblack`，`page=1,pageSize=1` → R-22。
 *
 * 三条硬约束（改动本文件时不得违反）：
 * 1. **只读 `total`**：`PageResult.total` 是契约必填字段，`page=1&pageSize=1` 的响应体就带全量
 *    总数（design D2）。故四条 loader 一律只取 1 条，不拉一页再在前端数条数（那会把分页契约
 *    变成前端分页），也不新增统计端点。
 * 2. **四路各自独立**：四条查询各自一条 key、各自一份四态，**不做 `Promise.all` 聚合**——
 *    聚合会把「单卡失败」变成一个「部分失败」的新状态，页面反而无法逐卡降级
 *    （spec「单指标失败只降级该卡」/ 父 agent Ruling）。
 * 3. **键不自造**：键根取 `apps/pc/src/query/keys.ts` 已登记的四个端点键，
 *    参数经查询层的 `withQueryParams` 并进键（与 `features/manage/dashboard/data.ts` 同一手法）。
 *    本次**没有新增查询键**：四个键根已存在，重复登记会让同端点出现两份缓存，
 *    也会打破 `query/keys.test.ts` 的「95 个可查询端点」覆盖断言。
 *
 * 类型一律取契约生成物（`packages/api-client/src/generated`），不手写同形 DTO。
 *
 * **口径常量只有一处来源**：`./metricModel.ts`（G2 的 D3 唯一定档，父 agent Ruling F）。
 * 本文件不重复定义筛选值 / 分页参数，只引入并**原样转出**，保持 2.x 组既有的导入面不破；
 * `metricModel.ts` 不反向 import 本文件，故不构成循环依赖。
 */
import { acc as accApi, cred as credApi } from '@minsheng/api-client'
import { COUNT_QUERY_PARAMS, EXPIRING_CERT_STATUS, PENDING_RECONCILE_STATUS } from './metricModel'
import { queryKeys, useApiQuery, withQueryParams } from '../../../query'
import type { UseApiQueryResult } from '../../../query'

// 筛选值的唯一来源是 `./metricModel.ts`（design D3 / Ruling F）。这里原样转出，
// 使 `import { EXPIRING_CERT_STATUS } from './data'` 这类既有导入继续可用，且值只有一份。
export { EXPIRING_CERT_STATUS, PENDING_RECONCILE_STATUS }

/**
 * 计数探针的分页参数：即 `metricModel` 的 `COUNT_QUERY_PARAMS`（固定第 1 页、每页 1 条）。
 *
 * 指标只关心 `PageResult.total`，拉一整页既浪费带宽，也诱导前端用「当前页条数」冒充总数
 * （design D2）。本名与 M-01 `COUNT_PAGE` 同口径，只为保持既有导入面——**此处不另定义字面量**。
 */
export const COUNT_PAGE = COUNT_QUERY_PARAMS

// ── 查询键：四个端点键根 + 与请求逐字相同的参数 ──────────────────────────────────
//
// 参数并进键后，「同端点不同筛选」各自缓存，失效时仍可用键根做前缀匹配一并失效
// （`useApiMutation` 的 invalidates 口径）。键与请求参数由下面同一组常量派生，
// 不存在「键写一套、请求发另一套」的可能。

/** 证照临期计数键（CRED-3 + `certStatus=EXPIRING`） */
export const expiringCertsCountKey = withQueryParams(queryKeys.cred.listMerchantsAudit, {
  ...COUNT_PAGE,
  certStatus: EXPIRING_CERT_STATUS,
})

/** 受信主体计数键（CRED-2，无额外筛选） */
export const trustedSubjectsCountKey = withQueryParams(queryKeys.cred.listMerchants, COUNT_PAGE)

/** 资金待对账计数键（ACC-17 + `reconcileStatus=PENDING`） */
export const pendingReconcileCountKey = withQueryParams(queryKeys.acc.listFundsAudit, {
  ...COUNT_PAGE,
  reconcileStatus: PENDING_RECONCILE_STATUS,
})

/** 榜单条目计数键（CRED-14，无额外筛选） */
export const rankingEntriesCountKey = withQueryParams(queryKeys.cred.listRedblack, COUNT_PAGE)

// ── 四路 loader：一个端点一条，互不聚合 ────────────────────────────────────────
//
// 每条 loader 单独 reject，不经过 `Promise.all` / `allSettled` 之类的聚合，
// 于是「资金流水一路失败」不会取消或拖垮另外三路（spec「单卡失败不影响其余卡」）。

/** 证照临期档案数（CRED-3 `GET /cred/merchants/audit`） */
export async function loadExpiringCertsCount(): Promise<number> {
  const page = await credApi.listMerchantsAudit({
    ...COUNT_PAGE,
    certStatus: EXPIRING_CERT_STATUS,
  })
  return page.total
}

/** 受信主体数（CRED-2 `GET /cred/merchants`） */
export async function loadTrustedSubjectsCount(): Promise<number> {
  const page = await credApi.listMerchants(COUNT_PAGE)
  return page.total
}

/** 资金待对账流水条数（ACC-17 `GET /acc/funds/audit`） */
export async function loadPendingReconcileCount(): Promise<number> {
  const page = await accApi.listFundsAudit({
    ...COUNT_PAGE,
    reconcileStatus: PENDING_RECONCILE_STATUS,
  })
  return page.total
}

/** 红黑榜条目总数（CRED-14 `GET /cred/redblack`） */
export async function loadRankingEntriesCount(): Promise<number> {
  const page = await credApi.listRedblack(COUNT_PAGE)
  return page.total
}

/**
 * 四路取数的注入面。
 *
 * 生产路径用下面的 `DEFAULT_WORKBENCH_LOADERS`；测试可注入替身把「并行取数 / 单卡失败 /
 * 只重取该卡」确定化（与 `features/home`、`features/manage/dashboard` 的注入同一做法），
 * 不必起 Service Worker。
 */
export interface WorkbenchLoaders {
  /** 证照临期档案数 */
  readonly loadExpiringCertsCount: () => Promise<number>
  /** 受信主体数 */
  readonly loadTrustedSubjectsCount: () => Promise<number>
  /** 资金待对账流水条数 */
  readonly loadPendingReconcileCount: () => Promise<number>
  /** 红黑榜条目总数 */
  readonly loadRankingEntriesCount: () => Promise<number>
}

/** 生产取数：四个端点函数各一条，互不聚合 */
export const DEFAULT_WORKBENCH_LOADERS: WorkbenchLoaders = {
  loadExpiringCertsCount,
  loadTrustedSubjectsCount,
  loadPendingReconcileCount,
  loadRankingEntriesCount,
}

/**
 * 证照临期计数查询。失败只让本卡进入错误态，不影响其余三卡（design D3 的独立降级）。
 *
 * 不设 `isEmpty`：计数 0 是有效结果（「没有临期档案」），空态文案由页面按四卡合计判定
 * （任务 2.3），本层不把 0 吞成空态。
 */
export function useExpiringCertsCount(
  load: () => Promise<number> = loadExpiringCertsCount,
): UseApiQueryResult<number> {
  return useApiQuery<number>({ queryKey: expiringCertsCountKey, query: load })
}

/** 受信主体计数查询（失败只降级本卡） */
export function useTrustedSubjectsCount(
  load: () => Promise<number> = loadTrustedSubjectsCount,
): UseApiQueryResult<number> {
  return useApiQuery<number>({ queryKey: trustedSubjectsCountKey, query: load })
}

/** 资金待对账计数查询（失败只降级本卡） */
export function usePendingReconcileCount(
  load: () => Promise<number> = loadPendingReconcileCount,
): UseApiQueryResult<number> {
  return useApiQuery<number>({ queryKey: pendingReconcileCountKey, query: load })
}

/** 榜单条目计数查询（失败只降级本卡） */
export function useRankingEntriesCount(
  load: () => Promise<number> = loadRankingEntriesCount,
): UseApiQueryResult<number> {
  return useApiQuery<number>({ queryKey: rankingEntriesCountKey, query: load })
}

/** 工作台四卡各自的查询结果（每一份都可独立处于加载 / 空 / 错误 / 无权限 / 成功态） */
export interface WorkbenchMetricQueries {
  /** 证照临期 → R-02 */
  readonly expiringCerts: UseApiQueryResult<number>
  /** 受信主体 → R-04 */
  readonly trustedSubjects: UseApiQueryResult<number>
  /** 资金待对账 → R-11 */
  readonly pendingReconcile: UseApiQueryResult<number>
  /** 榜单条目 → R-22 */
  readonly rankingEntries: UseApiQueryResult<number>
}

/**
 * 工作台计数聚合入口：四路查询并行发起，任一失败只让对应卡片进入错误态。
 *
 * 本 hook 只做「把四个查询打包返回」，**不合并 `RequestState`**：合并会重新造一个
 * 「部分失败」状态，页面反而无法逐卡降级；也不 `await` 任何一路，慢的一路只拖自己那张卡。
 *
 * 重试粒度天然是单卡：每个指标各自一条查询，`retry()` 走各自 `refetch()`，
 * 不会连带重发其余三路（spec「点重试只重新发起该路请求」）。
 */
export function useWorkbenchMetrics(
  loaders: WorkbenchLoaders = DEFAULT_WORKBENCH_LOADERS,
): WorkbenchMetricQueries {
  const expiringCerts = useExpiringCertsCount(loaders.loadExpiringCertsCount)
  const trustedSubjects = useTrustedSubjectsCount(loaders.loadTrustedSubjectsCount)
  const pendingReconcile = usePendingReconcileCount(loaders.loadPendingReconcileCount)
  const rankingEntries = useRankingEntriesCount(loaders.loadRankingEntriesCount)

  return { expiringCerts, trustedSubjects, pendingReconcile, rankingEntries }
}

export default useWorkbenchMetrics