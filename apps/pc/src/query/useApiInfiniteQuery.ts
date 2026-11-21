/**
 * 滚动加载式分页查询(openspec/changes/add-frontend-api-layer tasks 4.3)。
 *
 * 适用:移动式无限列表 / 聊天记录 / 流水滚动加载。
 * 与 `useApiPagedQuery` 共用 `page` / `pageSize` 约定与同一套查询键根:
 * - 只维护一条无限查询缓存(`[键根, { pageSize }]`),页数据累加在 `pages` 里;
 * - `loadMore()` 取下一页,页码由上一页页码 +1 得出,已加载的页不会重复请求;
 * - `hasNextPage` 可由调用方按 `total` 判断,缺省按「上一页是否为空」停页;
 * - 返回的 `state` 仍映射成 api-client 的 `RequestState`(空态 = 一页都没有)。
 */
import { useInfiniteQuery } from '@tanstack/react-query'
import type { InfiniteData } from '@tanstack/react-query'
import { useCallback, useMemo } from 'react'
import { toRequestState } from './client'
import { normalizePage, normalizePageSize } from './pagination'
import type { PageParams } from './pagination'
import { withQueryParams } from './keys'
import type { QueryKeyRoot } from './keys'
import type { RequestState } from '@minsheng/api-client'

export interface UseApiInfiniteQueryOptions<T> {
  /** 端点键根(`keys.ts`),`pageSize` 自动并进键 */
  readonly queryKey: QueryKeyRoot
  /** 取数函数:收到 `{ page, pageSize }` */
  readonly query: (params: PageParams) => Promise<T>
  /** 每页条数,缺省 20(上限 100) */
  readonly pageSize?: number
  /** 起始页,缺省 1 */
  readonly initialPage?: number
  /** 成功后判定是否算「空」,如 `(page) => page.rows.length === 0` */
  readonly isEmpty?: (data: T) => boolean
  /**
   * 是否还有下一页:按响应里的 `total` 判断(如 `(page, all) => all.reduce((n, p) => n + p.rows.length, 0) < page.total`)。
   * 缺省用「上一页是否为空」停页。
   */
  readonly hasNextPage?: (lastPage: T, pages: readonly T[]) => boolean
  readonly enabled?: boolean
}

export interface UseApiInfiniteQueryResult<T> {
  /** 已加载页的四态:全空 = empty;错误 / 无权限与查询层一致 */
  readonly state: RequestState<readonly T[]>
  /** 已加载的页(按页序) */
  readonly pages: readonly T[]
  /** 取下一页(已无下一页或正在取下一页时为空操作,不会重复请求) */
  readonly loadMore: () => void
  /** 是否还有下一页(TanStack Query 判定,已用 `hasNextPage` 选项收窄) */
  readonly hasNextPage: boolean
  /** 下一页是否在途 */
  readonly isFetchingNextPage: boolean
  /** 已加载的页重新取数 */
  readonly retry: () => void
}

/** 滚动加载查询:页数据累加,下一页页码 = 上一页页码 + 1 */
export function useApiInfiniteQuery<T>({
  queryKey,
  query,
  pageSize,
  initialPage,
  isEmpty,
  hasNextPage,
  enabled = true,
}: UseApiInfiniteQueryOptions<T>): UseApiInfiniteQueryResult<T> {
  const size = normalizePageSize(pageSize)
  const initial = normalizePage(initialPage)

  const next = useCallback(
    (lastPage: T, pages: readonly T[]): boolean =>
      hasNextPage === undefined
        ? isEmpty === undefined || !isEmpty(lastPage)
        : hasNextPage(lastPage, pages),
    [hasNextPage, isEmpty],
  )

  const infinite = useInfiniteQuery<T, Error, InfiniteData<T, number>, readonly unknown[], number>({
    queryKey: withQueryParams(queryKey, { pageSize: size }),
    queryFn: ({ pageParam }) => query({ page: pageParam, pageSize: size }),
    initialPageParam: initial,
    getNextPageParam: (lastPage, allPages, lastPageParam) =>
      next(lastPage, allPages) ? lastPageParam + 1 : undefined,
    enabled,
  })

  const pages: readonly T[] = infinite.data?.pages ?? []

  const state = useMemo(
    () =>
      toRequestState<readonly T[]>(
        { isPending: infinite.isPending, isError: infinite.isError, error: infinite.error, data: pages },
        (all) => all.length === 0 || (isEmpty !== undefined && all.every((page) => isEmpty(page))),
      ),
    [infinite.isPending, infinite.isError, infinite.error, pages, isEmpty],
  )

  const loadMore = useCallback(() => {
    if (!infinite.hasNextPage || infinite.isFetchingNextPage) return
    void infinite.fetchNextPage()
  }, [infinite.hasNextPage, infinite.isFetchingNextPage, infinite.fetchNextPage])

  const retry = useCallback(() => {
    void infinite.refetch()
  }, [infinite.refetch])

  return {
    state,
    pages,
    loadMore,
    hasNextPage: infinite.hasNextPage,
    isFetchingNextPage: infinite.isFetchingNextPage,
    retry,
  }
}

export default useApiInfiniteQuery