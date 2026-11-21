/**
 * 查询薄封装(openspec/changes/add-frontend-api-layer tasks 4.1、design.md D5)。
 *
 * 一条查询 = 一个稳定的查询键 + 一个经 `@minsheng/api-client` 的 `request()` 包装的取数函数。
 * 本封装只做三件事:
 * - 把 TanStack Query 的结果经 `toRequestState` 映射成 api-client 的 `RequestState`
 *   (loading / empty / error / forbidden / success,**不另造请求态**);
 * - 把 `retry` 收敛成一个可交给 `DataStateBoundary` 的动作;
 * - 把查询键的拼装责任留在 `keys.ts`,页面不自造键。
 *
 * 不在这里做:取数实现(端点函数)、业务码判读(信封在 `request()` 内解开)、四态渲染
 * (components/DataStateBoundary)。页面无需改动任何既有取数代码即可通过 typecheck。
 */
import { useQuery } from '@tanstack/react-query'
import { useCallback, useMemo } from 'react'
import { toRequestState } from './client'
import type { RequestState } from '@minsheng/api-client'

export interface UseApiQueryOptions<T> {
  /** 查询键:`keys.ts` 的键根,或 `withQueryParams(键根, 参数)` 的结果 */
  readonly queryKey: readonly unknown[]
  /** 取数函数:生产路径为端点函数(内部经 `request()`) */
  readonly query: () => Promise<T>
  /** 成功后判定是否算「空」,如 `(page) => page.rows.length === 0` */
  readonly isEmpty?: (data: T) => boolean
  /** false 时不发请求(如必填参数未就绪);四态仍按加载态呈现 */
  readonly enabled?: boolean
  /** 覆盖客户端缺省的数据新鲜期(毫秒) */
  readonly staleTime?: number
  /** 轮询间隔(毫秒),用于实名状态这类需要轮询的端点 */
  readonly refetchInterval?: number | false
}

export interface UseApiQueryResult<T> {
  /** 交给 DataStateBoundary 的四态 */
  readonly state: RequestState<T>
  /** 成功态数据;其余态为 undefined(便于页面做局部判断) */
  readonly data: T | undefined
  /** 最近一次失败原因(成功 / 加载中为 null) */
  readonly error: Error | null
  /** 错误态与空态的重新取数动作 */
  readonly retry: () => void
}

/**
 * 查询 + 四态。查询键变化(翻页 / 改筛选)即换一份缓存;同一键在新鲜期内重复渲染不重复请求。
 */
export function useApiQuery<T>({
  queryKey,
  query,
  isEmpty,
  enabled = true,
  staleTime,
  refetchInterval,
}: UseApiQueryOptions<T>): UseApiQueryResult<T> {
  const { isPending, isError, error, data, refetch } = useQuery<T>({
    queryKey,
    queryFn: query,
    enabled,
    ...(staleTime === undefined ? {} : { staleTime }),
    ...(refetchInterval === undefined ? {} : { refetchInterval }),
  })

  const state = useMemo(
    () => toRequestState<T>({ isPending, isError, error, data }, isEmpty),
    [isPending, isError, error, data, isEmpty],
  )

  const retry = useCallback(() => {
    void refetch()
  }, [refetch])

  return { state, data, error, retry }
}

export default useApiQuery