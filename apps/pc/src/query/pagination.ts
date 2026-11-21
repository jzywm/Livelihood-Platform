/**
 * 分页约定(openspec/changes/add-frontend-api-layer tasks 4.3、design.md D5)。
 *
 * 契约里所有分页端点共用 `page`(从 1 开始)/ `pageSize`(上限 100)两个查询参数,
 * 响应体是分页结构(`PageResult` + 业务字段)。本文件把约定收敛成一处,并提供:
 * - `pageQueryKey`:把页码并进查询键——不同页各自缓存,已加载过的页在新鲜期内不再请求;
 * - `normalizePage` / `normalizePageSize`:入参护栏,避免 `page=0` / 负页 / 超上限落到请求上。
 *
 * 页面不自造分页参数名,也不自己拼查询键。
 */
import { withQueryParams } from './keys'
import type { QueryKeyRoot } from './keys'

/** 契约页码从 1 开始 */
export const DEFAULT_PAGE = 1

/** 缺省每页条数(契约未给缺省值,取 20 是页面列表的常用密度) */
export const DEFAULT_PAGE_SIZE = 20

/** 契约 `PageSize` 上限(见各服务 openapi.yaml 的 components/parameters/PageSize) */
export const MAX_PAGE_SIZE = 100

/** 一页的请求参数:固定 `page` / `pageSize` 两个名字,不按端点评变体 */
export interface PageParams {
  readonly page: number
  readonly pageSize: number
}

/** 页码归一:非整数 / 小于 1 / 非有限值一律回到第 1 页 */
export const normalizePage = (page: number | undefined): number =>
  page !== undefined && Number.isFinite(page) && page >= DEFAULT_PAGE
    ? Math.floor(page)
    : DEFAULT_PAGE

/** 每页条数归一:限定在 `[1, MAX_PAGE_SIZE]`,非有限值取缺省 */
export const normalizePageSize = (pageSize: number | undefined): number => {
  if (pageSize === undefined || !Number.isFinite(pageSize) || pageSize < 1) return DEFAULT_PAGE_SIZE
  return Math.min(Math.floor(pageSize), MAX_PAGE_SIZE)
}

/**
 * 带页码的查询键:`[...键根, { page, pageSize }]`。
 * 失效时用键根做前缀匹配即覆盖全部分页(见 `useApiMutation` 的 `invalidates`)。
 */
export const pageQueryKey = (root: QueryKeyRoot, params: PageParams): readonly unknown[] =>
  withQueryParams(root, { page: params.page, pageSize: params.pageSize })