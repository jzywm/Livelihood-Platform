/**
 * 翻页式分页查询(openspec/changes/add-frontend-api-layer tasks 4.3;
 * 筛选参数与页码归 1 见 openspec/changes/add-shared-page-kit tasks 2.1 / 2.2、design.md D3)。
 *
 * 适用:表格 / 列表的页码翻页(第 1、2、3… 页)。
 * 关键性质:
 * - 每页一个独立查询键(`withQueryParams`),已加载过的页回到新鲜期内不重复请求;
 * - 筛选参数并入查询键并原样传给 `query`(排序、丢弃 `undefined` 由 `keys.ts` 统一处理),
 *   同一端点的不同筛选各自缓存;
 * - 筛选参数指纹变化时页码归 1,且重置发生在渲染期 —— 不会先用旧页码发一次请求;
 * - `params` 缺省时行为与只传 `page` / `pageSize` 时完全一致;
 * - 返回的 `state` 仍是 api-client 的 `RequestState`(翻页后的加载 / 空 / 错误 / 无权限一致)。
 *
 * 滚动加载用 `useApiInfiniteQuery`(同一套 `page` / `pageSize` 约定,页数据累加)。
 */
import { useQuery } from '@tanstack/react-query'
import { useCallback, useMemo, useState } from 'react'
import { toRequestState } from './client'
import {
  DEFAULT_PAGE,
  normalizePage,
  normalizePageSize,
} from './pagination'
import type { PageParams } from './pagination'
import { withQueryParams } from './keys'
import type { QueryKeyParams, QueryKeyRoot } from './keys'
import type { RequestState } from '@minsheng/api-client'

/** 分页状态:页码 + 产生它的筛选参数指纹 */
interface PagerState {
  readonly page: number
  /** 参数指纹:同一筛选下翻页不变,筛选变化时据此把页码归 1 */
  readonly fingerprint: string
}

/**
 * 筛选参数指纹:排序后的 JSON,不含页码。
 * 复用 `withQueryParams` 的参数归一(按字段名排序、丢弃 `undefined`),
 * 因此「新对象、同内容」的筛选不会触发页码重置。
 */
const paramsFingerprint = (root: QueryKeyRoot, params?: QueryKeyParams): string =>
  JSON.stringify(withQueryParams(root, params).slice(root.length))

export interface UseApiPagedQueryOptions<T> {
  /** 端点键根(`keys.ts`),分页与筛选参数自动并进键 */
  readonly queryKey: QueryKeyRoot
  /**
   * 取数函数:收到 `{ page, pageSize, ...params }`,通常是
   * `(params) => acc.listWalletFlows(params)`;筛选参数类型由端点函数入参推导
   */
  readonly query: (params: PageParams & QueryKeyParams) => Promise<T>
  /** 筛选参数:并入查询键并原样传给 `query`;缺省时行为与原来一致 */
  readonly params?: QueryKeyParams
  /** 每页条数,缺省 20(上限 100) */
  readonly pageSize?: number
  /** 起始页,缺省 1 */
  readonly initialPage?: number
  /** 成功后判定是否算「空」,如 `(page) => page.rows.length === 0` */
  readonly isEmpty?: (data: T) => boolean
  readonly enabled?: boolean
}

export interface UseApiPagedQueryResult<T> {
  /** 当前页的四态(翻页后重新映射) */
  readonly state: RequestState<T>
  /** 当前页数据 */
  readonly data: T | undefined
  /** 当前页码 */
  readonly page: number
  readonly pageSize: number
  /** 跳到指定页(归一为 >= 1 的整数) */
  readonly setPage: (page: number) => void
  readonly nextPage: () => void
  readonly previousPage: () => void
  /** 是否还能往前翻(第 1 页时为 false) */
  readonly hasPreviousPage: boolean
  /** 当前页重新取数 */
  readonly retry: () => void
}

/** 翻页查询:页码变化即换一份缓存;同一页重复渲染不产生第二次请求 */
export function useApiPagedQuery<T>({
  queryKey,
  query,
  params,
  pageSize,
  initialPage,
  isEmpty,
  enabled = true,
}: UseApiPagedQueryOptions<T>): UseApiPagedQueryResult<T> {
  const size = normalizePageSize(pageSize)
  const fingerprint = paramsFingerprint(queryKey, params)
  const [pager, setPager] = useState<PagerState>(() => ({
    page: normalizePage(initialPage),
    fingerprint,
  }))

  // 渲染期重置(design D3):筛选变化时直接改成第 1 页,本次渲染也按第 1 页取数,
  // 所以不会先用旧页码发一次请求。重置后指纹一致,只发生一次,不会循环渲染。
  if (pager.fingerprint !== fingerprint) {
    setPager({ page: DEFAULT_PAGE, fingerprint })
  }
  const page = pager.fingerprint === fingerprint ? pager.page : DEFAULT_PAGE

  const setPage = useCallback((next: number) => {
    setPager((current) => ({ ...current, page: normalizePage(next) }))
  }, [])

  const nextPage = useCallback(() => {
    setPager((current) => ({ ...current, page: current.page + 1 }))
  }, [])

  const previousPage = useCallback(() => {
    setPager((current) => ({
      ...current,
      page: Math.max(DEFAULT_PAGE, current.page - 1),
    }))
  }, [])

  // 查询键与 `query` 入参同出一份:`{ page, pageSize, ...params }`(design D3)
  const requestParams: PageParams & QueryKeyParams = { page, pageSize: size, ...params }
  const key = withQueryParams(queryKey, requestParams)

  const { isPending, isError, error, data, refetch } = useQuery<T>({
    queryKey: key,
    queryFn: () => query(requestParams),
    enabled,
  })

  const state = useMemo(
    () => toRequestState<T>({ isPending, isError, error, data }, isEmpty),
    [isPending, isError, error, data, isEmpty],
  )

  const retry = useCallback(() => {
    void refetch()
  }, [refetch])

  return {
    state,
    data,
    page,
    pageSize: size,
    setPage,
    nextPage,
    previousPage,
    hasPreviousPage: page > DEFAULT_PAGE,
    retry,
  }
}

export default useApiPagedQuery