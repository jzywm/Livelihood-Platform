import { QueryClient, useQuery } from '@tanstack/react-query'
import { useCallback, useMemo } from 'react'
import { ApiError, fromError, toEmpty, toLoading, toSuccess } from '@minsheng/api-client'
import type { RequestState } from '@minsheng/api-client'

/**
 * 服务端数据层(design.md D5:TanStack Query + api-client 的 RequestState)。
 *
 * 分工:
 * - `@minsheng/api-client` 负责「怎么发请求」与请求态类型(`RequestState`),页面不自拼请求态;
 * - 本文件负责「查询客户端」与「请求态映射」,四态展示交给 components/DataStateBoundary;
 * - 页面的取数函数必须经 api-client 的 `request()`,不出现 fetch(lint 规则 2)。
 */

export interface CreateQueryClientOptions {
  /** 自动重试次数,缺省 1:自动重试一次后即呈现错误态,再由用户手动重试 */
  retry?: number
  /** 数据新鲜期(毫秒),缺省 30s:监管类列表允许短时复用,不做窗口聚焦刷新 */
  staleTime?: number
}

/** 查询客户端工厂:测试各取独立实例,避免用例间共享缓存与重试计数 */
export function createQueryClient({ retry = 1, staleTime = 30_000 }: CreateQueryClientOptions = {}): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry,
        staleTime,
        gcTime: 5 * 60_000,
        refetchOnWindowFocus: false,
      },
    },
  })
}

/** 应用根唯一实例(App 的 QueryClientProvider 使用它) */
export const queryClient = createQueryClient()

/** useQuery 结果里本层需要的字段(收窄入参,便于纯函数单测) */
export interface QueryLike<T> {
  isPending: boolean
  isError: boolean
  error: Error | null
  data: T | undefined
}

/**
 * 非 ApiError 的异常(理论上不该出现)按网络错误兜底,仍给可展示的失败原因。
 * 查询与写操作共用同一套归一(写操作在 `useApiMutation` 里复用它,不另写一份)。
 */
export const toApiError = (error: Error | null): ApiError =>
  error instanceof ApiError
    ? error
    : new ApiError(error?.message ?? '请求失败', { kind: 'network', cause: error })

/**
 * 把查询结果映射成 api-client 的 `RequestState`:加载 / 空 / 错误 / 无权限 / 成功。
 * 无权限由 `fromError` 按业务码 2002 单独成态,不落进错误态(状态类型不在此另定义)。
 */
export function toRequestState<T>(
  query: QueryLike<T>,
  isEmpty: (data: T) => boolean = () => false,
): RequestState<T> {
  if (query.isPending) return toLoading<T>()
  if (query.isError) return fromError<T>(toApiError(query.error))
  const data = query.data as T
  return isEmpty(data) ? toEmpty<T>() : toSuccess<T>(data)
}

export interface UseRequestStateOptions<T> {
  /** 缓存键 */
  queryKey: readonly unknown[]
  /** 取数函数:生产路径为 api-client 的 request() 包装 */
  query: () => Promise<T>
  /** 成功后判定是否算「空」,如 `(rows) => rows.length === 0` */
  isEmpty?: (data: T) => boolean
}

export interface UseRequestStateResult<T> {
  state: RequestState<T>
  /** 错误态与空态的重新取数动作 */
  retry: () => void
}

/** 查询 + 请求态:数据区域只消费 `state` 与 `retry`,四态渲染交 DataStateBoundary */
export function useRequestState<T>({
  queryKey,
  query,
  isEmpty,
}: UseRequestStateOptions<T>): UseRequestStateResult<T> {
  const { isPending, isError, error, data, refetch } = useQuery({ queryKey, queryFn: query })
  const state = useMemo(
    () => toRequestState<T>({ isPending, isError, error, data }, isEmpty),
    [isPending, isError, error, data, isEmpty],
  )
  const retry = useCallback(() => {
    void refetch()
  }, [refetch])
  return { state, retry }
}
