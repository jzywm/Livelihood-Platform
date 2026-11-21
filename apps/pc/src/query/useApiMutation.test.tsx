/**
 * useApiMutation 单测(openspec/changes/add-frontend-api-layer tasks 4.2)。
 *
 * 覆盖 spec「端点与查询键的绑定」:写操作声明受影响的查询键并在成功后失效。
 * 用例断言:
 * - 写成功后**声明过的**查询键被失效并触发重取(仍在页面观察中);
 * - 未声明的查询键调用次数不变(写操作不顺手清空整个缓存);
 * - 声明可用函数形式按本次结果 / 入参动态给出;
 * - 写失败不失效(失败不能冒充「没发生」),错误归一成 ApiError。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Mock } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { ApiError } from '@minsheng/api-client'
import { createQueryClient } from './client'
import { queryKeys } from './keys'
import { useApiQuery } from './useApiQuery'
import { useApiMutation } from './useApiMutation'
import type { QueryKeyDeclaration, UseApiMutationResult } from './useApiMutation'

interface Summary {
  readonly total: number
}

interface WriteResult {
  readonly ok: boolean
}

interface WriteVariables {
  readonly id: string
}

type FlowsFetcher = Mock<() => Promise<string[]>>
type SummaryFetcher = Mock<() => Promise<Summary>>
type WriteFetcher = Mock<(variables: WriteVariables) => Promise<WriteResult>>
type DeclaredKeys = Mock<
  (data: WriteResult, variables: WriteVariables) => readonly (readonly [string, string])[]
>

let latest: UseApiMutationResult<WriteResult, WriteVariables> | null = null

function FlowsRegion({ fetchFlows }: { fetchFlows: FlowsFetcher }) {
  const result = useApiQuery<string[]>({
    queryKey: queryKeys.acc.listWalletFlows,
    query: fetchFlows,
  })
  return <p data-testid="flows">{result.state.status}</p>
}

function SummaryRegion({ fetchSummary }: { fetchSummary: SummaryFetcher }) {
  const result = useApiQuery<Summary>({
    queryKey: queryKeys.acc.listWalletSummary,
    query: fetchSummary,
  })
  return <p data-testid="summary">{result.state.status}</p>
}

interface WriteRegionProps {
  readonly mutationFn: WriteFetcher
  readonly invalidates: QueryKeyDeclaration<WriteResult, WriteVariables>
}

function WriteRegion({ mutationFn, invalidates }: WriteRegionProps) {
  const result = useApiMutation<WriteResult, WriteVariables>({ mutationFn, invalidates })
  latest = result
  return (
    <div>
      <p data-testid="mutation-state">{result.state?.status ?? 'idle'}</p>
      <p data-testid="mutation-data">{result.data === undefined ? '' : String(result.data.ok)}</p>
      <button type="button" onClick={() => result.mutate({ id: 'flow-1' })}>
        提交
      </button>
      <button type="button" onClick={result.reset}>
        复位
      </button>
    </div>
  )
}

interface Scene {
  readonly fetchFlows: FlowsFetcher
  readonly fetchSummary: SummaryFetcher
}

/** 一条列表 + 一条汇总都在页面上观察中;写操作只声明其中一条 */
const renderScene = (props: WriteRegionProps): Scene => {
  const fetchFlows = vi.fn<() => Promise<string[]>>(async () => ['flow-1'])
  const fetchSummary = vi.fn<() => Promise<Summary>>(async () => ({ total: 0 }))
  render(
    <QueryClientProvider client={createQueryClient({ retry: 0 })}>
      <FlowsRegion fetchFlows={fetchFlows} />
      <SummaryRegion fetchSummary={fetchSummary} />
      <WriteRegion {...props} />
    </QueryClientProvider>,
  )
  return { fetchFlows, fetchSummary }
}

afterEach(() => {
  cleanup()
  latest = null
})

describe('useApiMutation · 写后失效声明(任务 4.2)', () => {
  it('写成功后声明过的键被失效并重取,未声明的键不受影响', async () => {
    const scene = renderScene({
      mutationFn: vi.fn<(variables: WriteVariables) => Promise<WriteResult>>(async () => ({
        ok: true,
      })),
      invalidates: [queryKeys.acc.listWalletFlows],
    })

    await waitFor(() => expect(scene.fetchFlows).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(scene.fetchSummary).toHaveBeenCalledTimes(1))

    fireEvent.click(screen.getByText('提交'))

    await waitFor(() => expect(screen.getByTestId('mutation-state').textContent).toBe('success'))
    // 声明过的列表键:失效 + 仍在观察 → 立即重取
    await waitFor(() => expect(scene.fetchFlows).toHaveBeenCalledTimes(2))
    // 未声明的汇总键:一次都没有被触发
    expect(scene.fetchSummary).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('mutation-data').textContent).toBe('true')
  })

  it('声明可用函数形式按结果与入参动态给出,并同时失效多个键', async () => {
    const declared: DeclaredKeys = vi.fn(
      () => [queryKeys.acc.listWalletFlows, queryKeys.acc.listWalletSummary] as const,
    )
    const scene = renderScene({
      mutationFn: vi.fn<(variables: WriteVariables) => Promise<WriteResult>>(async () => ({
        ok: true,
      })),
      invalidates: declared,
    })

    await waitFor(() => expect(scene.fetchFlows).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(scene.fetchSummary).toHaveBeenCalledTimes(1))

    fireEvent.click(screen.getByText('提交'))

    await waitFor(() => expect(declared).toHaveBeenCalledWith({ ok: true }, { id: 'flow-1' }))
    await waitFor(() => expect(scene.fetchFlows).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(scene.fetchSummary).toHaveBeenCalledTimes(2))
  })

  it('写失败不失效:错误归一成 ApiError,查询调用次数不变,复位回 idle', async () => {
    const scene = renderScene({
      mutationFn: vi.fn<(variables: WriteVariables) => Promise<WriteResult>>(async () => {
        throw new ApiError('余额不足,提交未完成', { kind: 'business', code: 1001 })
      }),
      invalidates: [queryKeys.acc.listWalletFlows],
    })

    await waitFor(() => expect(scene.fetchFlows).toHaveBeenCalledTimes(1))

    fireEvent.click(screen.getByText('提交'))

    await waitFor(() => expect(screen.getByTestId('mutation-state').textContent).toBe('error'))
    expect(latest?.error).toMatchObject({ kind: 'business', code: 1001 })
    expect(latest?.state).toEqual(
      expect.objectContaining({ status: 'error', error: expect.any(ApiError) }),
    )
    expect(scene.fetchFlows).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByText('复位'))
    await waitFor(() => expect(screen.getByTestId('mutation-state').textContent).toBe('idle'))
    expect(latest?.state).toBeNull()
  })
})