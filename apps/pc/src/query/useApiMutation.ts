/**
 * 写操作薄封装(openspec/changes/add-frontend-api-layer tasks 4.2、design.md D5)。
 *
 * spec「端点与查询键的绑定」:写操作 MUST 能声明其影响的查询键并在成功后失效,
 * MUST NOT 要求用户手动刷新页面。本封装因此只有一条硬约定:
 *
 * - `invalidates` 声明受影响的查询键(**必填**);成功后按声明的键根逐一失效,
 *   TanStack Query 会对仍被页面观察的查询立即重取;
 * - 未声明的键一律不动——写操作不会「顺手」把整个缓存清干净。
 *
 * 失效用键根做前缀匹配:声明 `queryKeys.acc.listWalletFlows` 即覆盖该端点的全部
 * 分页 / 筛选参数组合(见 `keys.ts` 的 `withQueryParams`)。
 *
 * 幂等键由意图层给出(`hooks/useIntentKey`),经 `mutationFn` 内部传给端点函数
 * (如 `trade.createOrders(body, { idempotencyKey })`);本封装不生成也不替换键——
 * 每次重试换新键会把资金类写成第二笔。
 */
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useCallback, useMemo } from 'react'
import { fromError, toLoading, toSuccess } from '@minsheng/api-client'
import type { ApiError, RequestState } from '@minsheng/api-client'
import { toApiError } from './client'
import type { QueryKeyRoot } from './keys'

/**
 * 受影响的查询键声明:静态数组,或按本次结果动态给出(如新建后要同时失效「我的」与「审核」)。
 */
export type QueryKeyDeclaration<TData, TVariables> =
  | readonly QueryKeyRoot[]
  | ((data: TData, variables: TVariables) => readonly QueryKeyRoot[])

export interface UseApiMutationOptions<TData, TVariables> {
  /** 写请求:内部为端点函数(如 `(body) => trade.createOrders(body, { idempotencyKey })`) */
  readonly mutationFn: (variables: TVariables) => Promise<TData>
  /** 本写操作影响的查询键:成功后失效并触发重取;未列出的键不受影响 */
  readonly invalidates: QueryKeyDeclaration<TData, TVariables>
  /** 成功回调(页面跳转 / 提示);在失效重取启动之后调用 */
  readonly onSuccess?: (data: TData, variables: TVariables) => void
  /** 失败回调;错误已归一成 api-client 的 `ApiError` */
  readonly onError?: (error: ApiError, variables: TVariables) => void
}

export interface UseApiMutationResult<TData, TVariables> {
  /** 未提交为 null;提交后按 `RequestState` 映射(写操作没有「空」态) */
  readonly state: RequestState<TData> | null
  /** 最近一次成功的返回值 */
  readonly data: TData | undefined
  /** 最近一次失败原因(已归一为 ApiError) */
  readonly error: ApiError | null
  /** 提交中 */
  readonly isPending: boolean
  /** 触发一次写操作(不等待结果) */
  readonly mutate: (variables: TVariables) => void
  /** 触发一次写操作(等待结果;成功时失效已完成) */
  readonly mutateAsync: (variables: TVariables) => Promise<TData>
  /** 把 state 复位为未提交 */
  readonly reset: () => void
}

/**
 * 写操作 + 查询键失效。成功即按声明失效并重取;失败不动缓存(失败不能冒充「没发生」)。
 */
export function useApiMutation<TData, TVariables>({
  mutationFn,
  invalidates,
  onSuccess,
  onError,
}: UseApiMutationOptions<TData, TVariables>): UseApiMutationResult<TData, TVariables> {
  const queryClient = useQueryClient()

  const declare = useCallback(
    (data: TData, variables: TVariables): readonly QueryKeyRoot[] =>
      typeof invalidates === 'function' ? invalidates(data, variables) : invalidates,
    [invalidates],
  )

  const mutation = useMutation<TData, Error, TVariables>({
    mutationFn,
    onSuccess: async (data, variables) => {
      // 失效在 onSuccess 内完成:await 保证 mutateAsync 返回时重取已排上,页面无需轮询
      await Promise.all(
        declare(data, variables).map((root) => queryClient.invalidateQueries({ queryKey: root })),
      )
      onSuccess?.(data, variables)
    },
    onError: (error, variables) => {
      onError?.(toApiError(error), variables)
    },
  })

  const state = useMemo<RequestState<TData> | null>(() => {
    if (mutation.status === 'idle') return null
    if (mutation.status === 'pending') return toLoading<TData>()
    if (mutation.status === 'error') return fromError<TData>(toApiError(mutation.error))
    return toSuccess<TData>(mutation.data as TData)
  }, [mutation.status, mutation.error, mutation.data])

  return {
    state,
    data: mutation.data,
    error: mutation.error === null ? null : toApiError(mutation.error),
    isPending: mutation.isPending,
    mutate: mutation.mutate,
    mutateAsync: mutation.mutateAsync,
    reset: mutation.reset,
  }
}

export default useApiMutation