/**
 * 分页助手与分页查询单测(openspec/changes/add-frontend-api-layer tasks 4.3)。
 *
 * 覆盖 spec「端点与查询键的绑定」的翻页口径:
 * - `page` / `pageSize` 是统一分页约定,页码从 1 开始、上限 100;
 * - 第 2 页请求必须携带 `page=2`;
 * - 同一页重复渲染、回到已加载过的页都不产生第二次请求(假取数函数统计调用次数,不碰网络);
 * - 滚动加载按上一页页码 +1 取下一页,页数据累加。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Mock } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { createQueryClient } from './client'
import { queryKeys } from './keys'
import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  normalizePage,
  normalizePageSize,
  pageQueryKey,
} from './pagination'
import type { PageParams } from './pagination'
import { useApiPagedQuery } from './useApiPagedQuery'
import type { UseApiPagedQueryResult } from './useApiPagedQuery'
import { useApiInfiniteQuery } from './useApiInfiniteQuery'
import type { UseApiInfiniteQueryResult } from './useApiInfiniteQuery'

interface PagePayload {
  readonly page: number
  readonly rows: readonly { readonly id: string }[]
}

type PageFetcher = Mock<(params: PageParams) => Promise<PagePayload>>

/** 假取数函数:按请求页码回一页数据,并把每次入参留在 mock.calls 里供断言 */
const makeFetcher = (): PageFetcher =>
  vi.fn<(params: PageParams) => Promise<PagePayload>>(async (params) => ({
    page: params.page,
    rows: [{ id: `p${params.page}` }],
  }))

let pagedLatest: UseApiPagedQueryResult<PagePayload> | null = null
let infiniteLatest: UseApiInfiniteQueryResult<PagePayload> | null = null

function PagedProbe({ fetcher }: { fetcher: PageFetcher }) {
  const result = useApiPagedQuery<PagePayload>({
    queryKey: queryKeys.acc.listWalletFlows,
    query: fetcher,
    isEmpty: (page) => page.rows.length === 0,
  })
  pagedLatest = result
  return (
    <div>
      <p data-testid="page">{result.page}</p>
      <p data-testid="status">{result.state.status}</p>
      <p data-testid="row">{result.data?.rows.map((row) => row.id).join(',') ?? ''}</p>
      <button type="button" onClick={result.nextPage}>
        下一页
      </button>
      <button type="button" onClick={result.previousPage}>
        上一页
      </button>
      <button type="button" onClick={() => result.setPage(1)}>
        跳到第 1 页
      </button>
      <button type="button" onClick={result.retry}>
        重试
      </button>
    </div>
  )
}

interface InfiniteProbeProps {
  readonly fetcher: PageFetcher
  readonly isEmpty?: (data: PagePayload) => boolean
  readonly hasNextPage?: (lastPage: PagePayload, pages: readonly PagePayload[]) => boolean
}

function InfiniteProbe({ fetcher, isEmpty, hasNextPage }: InfiniteProbeProps) {
  const result = useApiInfiniteQuery<PagePayload>({
    queryKey: queryKeys.delivery.listOrders,
    query: fetcher,
    isEmpty,
    hasNextPage,
  })
  infiniteLatest = result
  return (
    <div>
      <p data-testid="loaded-pages">{result.pages.map((page) => page.page).join(',')}</p>
      <p data-testid="status">{result.state.status}</p>
      <button type="button" onClick={result.loadMore}>
        加载更多
      </button>
      <button type="button" onClick={result.retry}>
        重新加载
      </button>
    </div>
  )
}

afterEach(() => {
  cleanup()
  pagedLatest = null
  infiniteLatest = null
})

describe('pagination · 统一 page / pageSize 约定(任务 4.3)', () => {
  it('页码归一:非整数 / 小于 1 / 非有限值回到第 1 页', () => {
    expect(normalizePage(undefined)).toBe(1)
    expect(normalizePage(0)).toBe(1)
    expect(normalizePage(-3)).toBe(1)
    expect(normalizePage(Number.NaN)).toBe(1)
    expect(normalizePage(2.7)).toBe(2)
  })

  it('每页条数归一:缺省 20,限定在 [1, 100]', () => {
    expect(DEFAULT_PAGE_SIZE).toBe(20)
    expect(normalizePageSize(undefined)).toBe(DEFAULT_PAGE_SIZE)
    expect(normalizePageSize(0)).toBe(DEFAULT_PAGE_SIZE)
    expect(normalizePageSize(30)).toBe(30)
    expect(normalizePageSize(500)).toBe(MAX_PAGE_SIZE)
  })

  it('pageQueryKey 把 page / pageSize 并进键,键根不变', () => {
    const key = pageQueryKey(queryKeys.acc.listWalletFlows, { page: 2, pageSize: 20 })
    expect(key).toEqual(['acc', 'listWalletFlows', { page: 2, pageSize: 20 }])
    expect(queryKeys.acc.listWalletFlows).toEqual(['acc', 'listWalletFlows'])
  })
})

describe('useApiPagedQuery · 翻页(任务 4.3)', () => {
  it('第 2 页请求携带 page=2;重复渲染同一页不产生第二次请求;回到已加载页不重取', async () => {
    const fetcher = makeFetcher()
    const client = createQueryClient({ retry: 0 })
    const view = render(
      <QueryClientProvider client={client}>
        <PagedProbe fetcher={fetcher} />
      </QueryClientProvider>,
    )

    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('success'))
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(fetcher.mock.calls[0][0]).toEqual({ page: 1, pageSize: DEFAULT_PAGE_SIZE })
    expect(screen.getByTestId('row').textContent).toBe('p1')
    expect(pagedLatest?.hasPreviousPage).toBe(false)

    fireEvent.click(screen.getByText('下一页'))

    await waitFor(() => expect(screen.getByTestId('page').textContent).toBe('2'))
    await waitFor(() => expect(screen.getByTestId('row').textContent).toBe('p2'))
    expect(fetcher).toHaveBeenCalledTimes(2)
    // 第 2 页的请求参数:page 正确随页变化
    expect(fetcher.mock.calls[1][0]).toEqual({ page: 2, pageSize: DEFAULT_PAGE_SIZE })
    expect(pagedLatest?.hasPreviousPage).toBe(true)

    // 重复渲染同一页(同一查询键):命中缓存,不再请求
    view.rerender(
      <QueryClientProvider client={client}>
        <PagedProbe fetcher={fetcher} />
      </QueryClientProvider>,
    )
    await waitFor(() => expect(screen.getByTestId('page').textContent).toBe('2'))
    expect(fetcher).toHaveBeenCalledTimes(2)

    // 回到已加载过的第 1 页:在新鲜期内直接复用缓存
    fireEvent.click(screen.getByText('上一页'))
    await waitFor(() => expect(screen.getByTestId('page').textContent).toBe('1'))
    await waitFor(() => expect(screen.getByTestId('row').textContent).toBe('p1'))
    expect(fetcher).toHaveBeenCalledTimes(2)

    // 直接指定页码同样按页缓存:第 2 页已在缓存里,不再请求
    fireEvent.click(screen.getByText('下一页'))
    await waitFor(() => expect(screen.getByTestId('page').textContent).toBe('2'))
    fireEvent.click(screen.getByText('跳到第 1 页'))
    await waitFor(() => expect(screen.getByTestId('page').textContent).toBe('1'))
    await waitFor(() => expect(screen.getByTestId('row').textContent).toBe('p1'))
    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  it('空页映射成 empty 态(不把「没有更多」当成错误),重试仍按当前页取数', async () => {
    const fetcher = vi.fn<(params: PageParams) => Promise<PagePayload>>(async (params) =>
      params.page === 1 ? { page: 1, rows: [{ id: 'p1' }] } : { page: params.page, rows: [] },
    )

    render(
      <QueryClientProvider client={createQueryClient({ retry: 0 })}>
        <PagedProbe fetcher={fetcher} />
      </QueryClientProvider>,
    )

    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('success'))
    fireEvent.click(screen.getByText('下一页'))

    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('empty'))
    expect(fetcher.mock.calls[1][0]).toEqual({ page: 2, pageSize: DEFAULT_PAGE_SIZE })

    fireEvent.click(screen.getByText('重试'))
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(3))
    expect(fetcher.mock.calls[2][0]).toEqual({ page: 2, pageSize: DEFAULT_PAGE_SIZE })
  })
})

describe('useApiInfiniteQuery · 滚动加载(任务 4.3)', () => {
  it('加载下一页携带 page=2 且页数据累加;重复渲染不重复请求', async () => {
    const fetcher = makeFetcher()
    const client = createQueryClient({ retry: 0 })
    const view = render(
      <QueryClientProvider client={client}>
        <InfiniteProbe
          fetcher={fetcher}
          isEmpty={(page) => page.rows.length === 0}
          hasNextPage={() => true}
        />
      </QueryClientProvider>,
    )

    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('success'))
    await waitFor(() => expect(screen.getByTestId('loaded-pages').textContent).toBe('1'))
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(fetcher.mock.calls[0][0]).toEqual({ page: 1, pageSize: DEFAULT_PAGE_SIZE })

    fireEvent.click(screen.getByText('加载更多'))

    await waitFor(() => expect(screen.getByTestId('loaded-pages').textContent).toBe('1,2'))
    expect(fetcher).toHaveBeenCalledTimes(2)
    expect(fetcher.mock.calls[1][0]).toEqual({ page: 2, pageSize: DEFAULT_PAGE_SIZE })
    expect(infiniteLatest?.pages.map((page) => page.page)).toEqual([1, 2])

    view.rerender(
      <QueryClientProvider client={client}>
        <InfiniteProbe
          fetcher={fetcher}
          isEmpty={(page) => page.rows.length === 0}
          hasNextPage={() => true}
        />
      </QueryClientProvider>,
    )
    await waitFor(() => expect(screen.getByTestId('loaded-pages').textContent).toBe('1,2'))
    expect(fetcher).toHaveBeenCalledTimes(2)

    // 重新加载:两页都重取一遍,页序不变
    fireEvent.click(screen.getByText('重新加载'))
    await waitFor(() => expect(fetcher.mock.calls.length).toBeGreaterThan(2))
    expect(screen.getByTestId('loaded-pages').textContent).toBe('1,2')
  })

  it('上一页为空时停页:hasNextPage 变 false,再点加载更多不产生请求', async () => {
    const fetcher = vi.fn<(params: PageParams) => Promise<PagePayload>>(async (params) =>
      params.page === 1 ? { page: 1, rows: [{ id: 'p1' }] } : { page: params.page, rows: [] },
    )

    render(
      <QueryClientProvider client={createQueryClient({ retry: 0 })}>
        <InfiniteProbe fetcher={fetcher} isEmpty={(page) => page.rows.length === 0} />
      </QueryClientProvider>,
    )

    await waitFor(() => expect(screen.getByTestId('loaded-pages').textContent).toBe('1'))
    fireEvent.click(screen.getByText('加载更多'))
    await waitFor(() => expect(screen.getByTestId('loaded-pages').textContent).toBe('1,2'))
    await waitFor(() => expect(infiniteLatest?.hasNextPage).toBe(false))

    fireEvent.click(screen.getByText('加载更多'))
    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  it('未给 isEmpty / hasNextPage 时缺省继续加载,状态仍走 RequestState', async () => {
    const fetcher = makeFetcher()

    render(
      <QueryClientProvider client={createQueryClient({ retry: 0 })}>
        <InfiniteProbe fetcher={fetcher} />
      </QueryClientProvider>,
    )

    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('success'))
    fireEvent.click(screen.getByText('加载更多'))

    await waitFor(() => expect(screen.getByTestId('loaded-pages').textContent).toBe('1,2'))
    expect(fetcher.mock.calls[1][0]).toEqual({ page: 2, pageSize: DEFAULT_PAGE_SIZE })
  })
})