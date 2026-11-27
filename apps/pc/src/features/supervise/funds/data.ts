/**
 * 监管端「资金流水审计与对账」数据注入模块(openspec 变更 add-supervise-pages · 任务 2.1;
 * design.md D5「导出在前端生成」的取数侧由本文件承担)。
 *
 * 端点:ACC-17 `GET /acc/funds/audit`(`acc.listFundsAudit`),契约唯一来源
 * `services/acc/docs/openapi.yaml:613-655`:分页 + `from` / `to`(`format: date`)+
 * `reconcileStatus`(枚举 PENDING / RECONCILED / DIFF)。
 *
 * 本模块只包这一个**只读**端点:
 * - 对账动作 `reconcileFunds`(ACC-18)是写操作,任务 2.1 / 2.2 不含「触发对账」,本页不调用,
 *   故本模块不导出它(与经营端数据模块「没有可用的写端点就不导出写函数」同口径);
 * - 查询键取 `apps/pc/src/query/keys.ts` 已登记的 `queryKeys.acc.listFundsAudit`,不自造键;
 * - 每页条数取查询层既有缺省 `DEFAULT_PAGE_SIZE`(`query/pagination.ts:18`),不另立数值;
 * - 筛选参数只接收**已收窄**的值:`from` / `to` 由 `filters.ts` 保证是 `YYYY-MM-DD`,
 *   `reconcileStatus` 由 `display.ts` 保证是契约枚举,非法输入到不了这里(不把 1002 打给服务端)。
 *
 * 签名约定(与 `features/manage/*` 数据模块一致):
 * 读 `useXxx(params)` → `UseApiPagedQueryResult<T>`;本模块当前没有写端点,故无写函数。
 */
import { useMemo } from 'react'
import type { QueryClient } from '@tanstack/react-query'
import { useQueryClient } from '@tanstack/react-query'
import { acc as accApi } from '@minsheng/api-client'
import type { acc } from '@minsheng/api-client/src/generated'
import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  queryClient,
  queryKeys,
  useApiPagedQuery,
  withQueryParams,
} from '../../../query'
import type { QueryKeyParams, UseApiPagedQueryResult } from '../../../query'

/** 审计流水的单行:契约 `FundsAuditFlow`(= `WalletFlow` + 监管审计视图字段) */
export type FundsAuditFlow = acc.components['schemas']['FundsAuditFlow']

/** 审计流水分页结构(`FundsAuditFlowPage` = `PageResult` + `list`) */
export type FundsAuditFlowPage = acc.components['schemas']['FundsAuditFlowPage']

/** 对账状态:契约 `FundsAuditFlow.reconcileStatus` 的枚举(PENDING / RECONCILED / DIFF) */
export type FundsReconcileStatus = NonNullable<FundsAuditFlow['reconcileStatus']>

/**
 * 每页条数:直接取查询层缺省值,不按「大概一屏多少行」自拟一个数。
 * 契约上限 100 由查询层(`normalizePageSize`)统一收敛。
 */
export const FUNDS_AUDIT_PAGE_SIZE = DEFAULT_PAGE_SIZE

/**
 * 导出时的取数页大小:取契约允许的最大值(`query/pagination.ts` 的 `MAX_PAGE_SIZE` = 100),
 * 让「按当前筛选取全部命中」的翻页次数最少;列表页本身的页大小不受影响(仍是 `FUNDS_AUDIT_PAGE_SIZE`)。
 */
export const FUNDS_AUDIT_EXPORT_PAGE_SIZE = MAX_PAGE_SIZE

/** 审计页的查询条件:字段与 ACC-17 的 query 参数一一对应,且只含已收窄的值 */
export interface FundsAuditFilters {
  /** 起始日期(`YYYY-MM-DD`,东八区口径;契约 `format: date`) */
  readonly from?: string
  /** 结束日期(`YYYY-MM-DD`,东八区口径;契约 `format: date`) */
  readonly to?: string
  /** 对账状态筛选(契约枚举) */
  readonly reconcileStatus?: FundsReconcileStatus
}

/** 空页判定:本页没有流水是「空」态,不是空白 */
const isEmptyFundsPage = (page: FundsAuditFlowPage): boolean => (page.list?.length ?? 0) === 0

/**
 * 流水审计查询结果:在原分页结果上补一份「原始拒绝错误」。
 *
 * `RequestState.forbidden` 只保留 message,`traceId` / `code` 在原始 `ApiError` 上;
 * 列表被服务端拒绝时页面仍要呈现可追溯的 traceId(任务 5.1)。
 */
export interface FundsAuditQueryResult extends UseApiPagedQueryResult<FundsAuditFlowPage> {
  /** 列表请求被拒绝时的原始错误(仅 forbidden 态有值;非 forbidden 时为 undefined) */
  readonly restrictedError?: unknown
}

/**
 * 资金流水审计列表查询。
 *
 * 筛选条件并进查询键(`useApiPagedQuery` 的 `params`):同端点不同筛选各自缓存,
 * 且筛选指纹变化时页码归 1——「筛选组合生效且页码重置为 1」由查询层统一保证,
 * 页面不自持页码,也不手动 `setPage(1)`(避免出现两份页码真相)。
 *
 * 查询层封装不暴露原始 error,故 forbidden 时从同一查询键的缓存里取回原始 `ApiError`,
 * 仅供页面呈现带 traceId 的受限表达;不改查询层、不新造请求。
 */
export function useFundsAudit(filters: FundsAuditFilters): FundsAuditQueryResult {
  const { from, to, reconcileStatus } = filters

  const params = useMemo<QueryKeyParams>(
    () => ({ from, to, reconcileStatus }),
    [from, to, reconcileStatus],
  )

  const result = useApiPagedQuery<FundsAuditFlowPage>({
    queryKey: queryKeys.acc.listFundsAudit,
    query: ({ page, pageSize }) =>
      accApi.listFundsAudit({ page, pageSize, from, to, reconcileStatus }),
    params,
    pageSize: FUNDS_AUDIT_PAGE_SIZE,
    isEmpty: isEmptyFundsPage,
  })
  const client = useQueryClient()

  // 与查询层同一份键:`{ page, pageSize, ...params }` 经 withQueryParams 归一后即该次请求的缓存键
  const listError =
    result.state.status === 'forbidden'
      ? client.getQueryState(
          withQueryParams(queryKeys.acc.listFundsAudit, {
            page: result.page,
            pageSize: result.pageSize,
            from,
            to,
            reconcileStatus,
          }),
        )?.error
      : undefined

  return { ...result, ...(listError === undefined ? {} : { restrictedError: listError }) }
}

/**
 * 按当前筛选取**全部命中**(任务 2.2 的导出口径:导出「当前筛选结果」,不是「当前页」)。
 *
 * 口径:
 * - 复用查询层:`queryClient.fetchQuery` + 与列表同一个键根 `queryKeys.acc.listFundsAudit`
 *   (`withQueryParams` 把 page / pageSize / 筛选并进键),不新造第二套请求管道;
 *   已取过的页在新鲜期内复用缓存,不重复请求;
 * - 循环翻页 `page = 1, 2, …` 直到累计条数达到服务端 `total`;
 * - 任一分页失败直接抛出:**不吞错、不返回半份数据**,由页面呈现拒绝并禁止落盘;
 * - 服务端返回空页但 `total` 更大(数据在导出途中被删改)时判为「未取全」并抛出,
 *   避免静默导出一个条数对不上的文件;
 * - `client` 可注入(用例传独立实例,避免共享应用根缓存)。
 */
export async function fetchAllFundsAudit(
  filters: FundsAuditFilters,
  client: QueryClient = queryClient,
): Promise<FundsAuditFlow[]> {
  const { from, to, reconcileStatus } = filters
  const rows: FundsAuditFlow[] = []
  let page = 1
  let total = 0

  for (;;) {
    const payload = await client.fetchQuery<FundsAuditFlowPage>({
      queryKey: withQueryParams(queryKeys.acc.listFundsAudit, {
        page,
        pageSize: FUNDS_AUDIT_EXPORT_PAGE_SIZE,
        from,
        to,
        reconcileStatus,
      }),
      queryFn: () =>
        accApi.listFundsAudit({
          page,
          pageSize: FUNDS_AUDIT_EXPORT_PAGE_SIZE,
          from,
          to,
          reconcileStatus,
        }),
    })

    const list = payload.list ?? []
    total = payload.total ?? rows.length + list.length
    rows.push(...list)

    // 取空页或已够 total 即停;空页 + 未够 total 会在下面判为「未取全」
    if (list.length === 0 || rows.length >= total) break
    page += 1
  }

  if (rows.length < total) {
    throw new Error(`导出未取全：已取 ${rows.length} 条，服务端命中 ${total} 条，请重试`)
  }

  return rows
}

export default useFundsAudit