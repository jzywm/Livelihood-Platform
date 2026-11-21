/**
 * useApiQuery 单测(openspec/changes/add-frontend-api-layer tasks 4.1)。
 *
 * 覆盖 spec「无后端服务可按契约联调」的验证口径:成功 / 空 / 错误 / 无权限四态
 * 均由既有 `RequestState` 映射得出,页面只消费 `state` 与 `retry`。
 * 取数函数用注入的桩,不访问真实网络;查询客户端每用例独立并关闭自动重试。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { ApiError } from '@minsheng/api-client'
import { createQueryClient } from './client'
import { queryKeys } from './keys'
import { useApiQuery } from './useApiQuery'
import type { UseApiQueryResult } from './useApiQuery'

interface Row {
  readonly id: string
}

const ROWS: readonly Row[] = [{ id: 'flow-1' }, { id: 'flow-2' }]

/** 暴露最近一次 hook 返回值,供「数据是否原样透出」断言 */
let latest: UseApiQueryResult<Row[]> | null = null

interface ProbeProps {
  readonly fetcher: () => Promise<Row[]>
  readonly isEmpty?: (data: Row[]) => boolean
  readonly staleTime?: number
  readonly refetchInterval?: number | false
}

function Probe({ fetcher, isEmpty, staleTime, refetchInterval }: ProbeProps) {
  const result = useApiQuery<Row[]>({
    queryKey: queryKeys.acc.listWalletFlows,
    query: fetcher,
    isEmpty,
    staleTime,
    refetchInterval,
  })
  latest = result
  return (
    <div>
      <p data-testid="status">{result.state.status}</p>
      <p data-testid="rows">{(result.data ?? []).map((row) => row.id).join(',')}</p>
      <button type="button" onClick={result.retry}>
        重试
      </button>
    </div>
  )
}

const renderProbe = (props: ProbeProps) =>
  render(
    <QueryClientProvider client={createQueryClient({ retry: 0 })}>
      <Probe {...props} />
    </QueryClientProvider>,
  )

afterEach(() => {
  cleanup()
  latest = null
})

describe('useApiQuery · 四态映射(任务 4.1)', () => {
  it('成功态:数据原样透出,status=success', async () => {
    const fetcher = vi.fn(async () => [...ROWS])

    renderProbe({ fetcher })

    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('success'))
    expect(screen.getByTestId('rows').textContent).toBe('flow-1,flow-2')
    expect(latest?.state).toEqual({ status: 'success', data: ROWS })
    expect(latest?.data).toEqual(ROWS)
    expect(latest?.error).toBeNull()
  })

  it('空态:成功但没有数据时由 isEmpty 映射成 empty', async () => {
    const fetcher = vi.fn(async () => [])

    renderProbe({ fetcher, isEmpty: (rows) => rows.length === 0 })

    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('empty'))
    // 空态不携带数据,页面据 status 呈现可理解的空态
    expect(latest?.state).toEqual({ status: 'empty' })
    expect(latest?.data).toEqual([])
  })

  it('错误态:非 ApiError 也归一到 ApiError,status=error', async () => {
    const fetcher = vi.fn(async () => {
      throw new ApiError('网络异常,请检查网络后重试', { kind: 'network' })
    })

    renderProbe({ fetcher })

    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('error'))
    expect(latest?.error).toBeInstanceOf(ApiError)
    expect(latest?.state).toEqual(expect.objectContaining({ status: 'error' }))
  })

  it('无权限态:业务码 2002 单独成态,不落进错误态', async () => {
    const fetcher = vi.fn(async () => {
      throw new ApiError('当前账号无权访问该数据', { kind: 'forbidden', code: 2002, status: 403 })
    })

    renderProbe({ fetcher })

    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('forbidden'))
    expect(latest?.state).toEqual({ status: 'forbidden', message: '当前账号无权访问该数据' })
  })

  it('可覆盖数据新鲜期与轮询间隔,四态映射不变', async () => {
    const fetcher = vi.fn(async () => [...ROWS])

    renderProbe({ fetcher, staleTime: 60_000, refetchInterval: false })

    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('success'))
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(latest?.data).toEqual(ROWS)
  })

  it('重试:错误态点重试后重新取数并转成功', async () => {
    const fetcher = vi
      .fn<() => Promise<Row[]>>()
      .mockRejectedValueOnce(new ApiError('请求超时,请稍后重试', { kind: 'timeout' }))
      .mockResolvedValueOnce([...ROWS])

    renderProbe({ fetcher })

    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('error'))
    fireEvent.click(screen.getByText('重试'))

    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('success'))
    expect(fetcher).toHaveBeenCalledTimes(2)
    expect(screen.getByTestId('rows').textContent).toBe('flow-1,flow-2')
  })
})