/**
 * useApiPagedQuery 筛选参数单测(openspec/changes/add-shared-page-kit tasks 2.1 / 2.2、design.md D3)。
 *
 * 覆盖 spec「端点与查询键的绑定」:
 * - 筛选参数经 `withQueryParams` 并入查询键(排序、丢弃 `undefined`),同一端点不同筛选各自缓存;
 * - `query` 收到 `{ page, pageSize, ...params }`;`params` 缺省时查询键与入参与原来完全一致;
 * - 筛选变化时页码归 1,且**不会**先按旧页码发一次请求(用请求次数与请求页码区分);
 * - 参数内容不变的新对象不触发重置,手动翻页不受影响。
 *
 * 文件用 `.ts`(tasks 2.1 的写域指定):JSX 需要 `.tsx`,故这里统一用 `createElement` 组装探针。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Mock } from 'vitest'
import { createElement } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'
import { createQueryClient } from './client'
import { queryKeys } from './keys'
import { DEFAULT_PAGE_SIZE, pageQueryKey } from './pagination'
import type { PageParams } from './pagination'
import { useApiPagedQuery } from './useApiPagedQuery'

interface PagePayload {
  readonly page: number
  readonly rows: readonly { readonly id: string }[]
}

/** 筛选参数:类型取 `keys.ts` 的口径,测试不手写筛选字段类型 */
type FilterParams = Readonly<Record<string, unknown>>
type FetcherParams = PageParams & FilterParams
type PageFetcher = Mock<(params: FetcherParams) => Promise<PagePayload>>

/** 假取数函数:行 id 带上筛选值,便于区分「新筛选的数据」与「旧筛选的缓存」 */
const makeFetcher = (): PageFetcher =>
  vi.fn<(params: FetcherParams) => Promise<PagePayload>>(async (params) => ({
    page: params.page,
    rows: [{ id: `${String(params.keyword ?? 'all')}-p${params.page}` }],
  }))

interface ProbeProps {
  readonly fetcher: PageFetcher
  readonly params?: FilterParams
}

function Probe({ fetcher, params }: ProbeProps) {
  const result = useApiPagedQuery<PagePayload>({
    queryKey: queryKeys.cred.listMerchants,
    query: fetcher,
    params,
    isEmpty: (page) => page.rows.length === 0,
  })
  return createElement(
    'div',
    null,
    createElement('p', { 'data-testid': 'page' }, result.page),
    createElement('p', { 'data-testid': 'status' }, result.state.status),
    createElement(
      'p',
      { 'data-testid': 'row' },
      result.data?.rows.map((row) => row.id).join(',') ?? '',
    ),
    createElement('button', { type: 'button', onClick: result.nextPage }, '下一页'),
    createElement('button', { type: 'button', onClick: result.previousPage }, '上一页'),
  )
}

const scene = (client: QueryClient, props: ProbeProps) =>
  createElement(QueryClientProvider, { client }, createElement(Probe, props))

const renderProbe = (client: QueryClient, props: ProbeProps) => render(scene(client, props))

const waitForSuccess = () =>
  waitFor(() => expect(screen.getByTestId('status').textContent).toBe('success'))

const cacheKeys = (client: QueryClient): readonly (readonly unknown[])[] =>
  client.getQueryCache().getAll().map((query) => query.queryKey)

afterEach(() => {
  cleanup()
})

describe('useApiPagedQuery · 筛选参数(任务 2.1)', () => {
  it('筛选参数并入查询键(排序、丢弃 undefined)且原样传给 query;不同筛选各自缓存', async () => {
    const fetcher = makeFetcher()
    const client = createQueryClient({ retry: 0 })
    const view = renderProbe(client, {
      fetcher,
      params: { keyword: '餐', category: '餐饮', minScore: undefined },
    })

    await waitForSuccess()

    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(fetcher.mock.calls[0][0]).toEqual({
      page: 1,
      pageSize: DEFAULT_PAGE_SIZE,
      keyword: '餐',
      category: '餐饮',
    })
    // 键经 withQueryParams 生成:字段按名排序,undefined 被丢弃
    expect(cacheKeys(client)).toEqual([
      [
        'cred',
        'listMerchants',
        { category: '餐饮', keyword: '餐', page: 1, pageSize: DEFAULT_PAGE_SIZE },
      ],
    ])

    // 换一套筛选:同一端点得到另一个键,不复用上一套筛选的数据
    view.rerender(scene(client, { fetcher, params: { keyword: '面', category: '餐饮' } }))
    await waitFor(() => expect(screen.getByTestId('row').textContent).toBe('面-p1'))

    expect(fetcher).toHaveBeenCalledTimes(2)
    expect(fetcher.mock.calls[1][0]).toEqual({
      page: 1,
      pageSize: DEFAULT_PAGE_SIZE,
      keyword: '面',
      category: '餐饮',
    })
    expect(cacheKeys(client)).toEqual([
      [
        'cred',
        'listMerchants',
        { category: '餐饮', keyword: '餐', page: 1, pageSize: DEFAULT_PAGE_SIZE },
      ],
      [
        'cred',
        'listMerchants',
        { category: '餐饮', keyword: '面', page: 1, pageSize: DEFAULT_PAGE_SIZE },
      ],
    ])
  })

  it('params 缺省时查询键与 query 入参保持原样(现有调用零改动)', async () => {
    const fetcher = makeFetcher()
    const client = createQueryClient({ retry: 0 })

    renderProbe(client, { fetcher })
    await waitForSuccess()

    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(fetcher.mock.calls[0][0]).toEqual({ page: 1, pageSize: DEFAULT_PAGE_SIZE })
    // 没有多出任何筛选字段
    expect(Object.keys(fetcher.mock.calls[0][0])).toEqual(['page', 'pageSize'])
    expect(cacheKeys(client)).toEqual([
      pageQueryKey(queryKeys.cred.listMerchants, { page: 1, pageSize: DEFAULT_PAGE_SIZE }),
    ])
  })
})

describe('useApiPagedQuery · 筛选变化回到第一页(任务 2.2)', () => {
  it('第 3 页改筛选:页码归 1,只发一次第 1 页请求,不先发旧页码', async () => {
    const fetcher = makeFetcher()
    const client = createQueryClient({ retry: 0 })
    const view = renderProbe(client, { fetcher, params: { keyword: '旧' } })

    await waitForSuccess()
    expect(screen.getByTestId('row').textContent).toBe('旧-p1')

    fireEvent.click(screen.getByText('下一页'))
    await waitFor(() => expect(screen.getByTestId('row').textContent).toBe('旧-p2'))
    fireEvent.click(screen.getByText('下一页'))
    await waitFor(() => expect(screen.getByTestId('row').textContent).toBe('旧-p3'))
    expect(screen.getByTestId('page').textContent).toBe('3')
    expect(fetcher).toHaveBeenCalledTimes(3)

    // 在第 3 页改筛选
    view.rerender(scene(client, { fetcher, params: { keyword: '新' } }))

    await waitFor(() => expect(screen.getByTestId('page').textContent).toBe('1'))
    await waitFor(() => expect(screen.getByTestId('row').textContent).toBe('新-p1'))

    // 只多发一次请求,且就是第 1 页;不存在「第 3 页 + 新筛选」的过渡请求
    expect(fetcher).toHaveBeenCalledTimes(4)
    expect(fetcher.mock.calls[3][0]).toEqual({
      page: 1,
      pageSize: DEFAULT_PAGE_SIZE,
      keyword: '新',
    })
    expect(fetcher.mock.calls.filter(([params]) => params.keyword === '新')).toHaveLength(1)
    expect(
      fetcher.mock.calls.filter(([params]) => params.keyword === '新' && params.page !== 1),
    ).toHaveLength(0)

    // 清空筛选同样按「筛选变化」处理:回到第 1 页,只发一次
    view.rerender(scene(client, { fetcher }))
    await waitFor(() => expect(screen.getByTestId('page').textContent).toBe('1'))
    await waitFor(() => expect(screen.getByTestId('row').textContent).toBe('all-p1'))
    expect(fetcher).toHaveBeenCalledTimes(5)
    expect(fetcher.mock.calls[4][0]).toEqual({ page: 1, pageSize: DEFAULT_PAGE_SIZE })
  })

  it('参数内容相同的新对象不重置页码;筛选后手动翻页不受影响', async () => {
    const fetcher = makeFetcher()
    const client = createQueryClient({ retry: 0 })
    const view = renderProbe(client, { fetcher, params: { keyword: '旧' } })

    await waitForSuccess()
    fireEvent.click(screen.getByText('下一页'))
    await waitFor(() => expect(screen.getByTestId('row').textContent).toBe('旧-p2'))
    expect(fetcher).toHaveBeenCalledTimes(2)

    // 同内容、新对象:指纹不变,页码保持 2,不产生请求(也不会循环重置)
    view.rerender(scene(client, { fetcher, params: { keyword: '旧' } }))
    await waitFor(() => expect(screen.getByTestId('page').textContent).toBe('2'))
    expect(fetcher).toHaveBeenCalledTimes(2)

    // 改筛选:归 1 并取新筛选的数据
    view.rerender(scene(client, { fetcher, params: { keyword: '新' } }))
    await waitFor(() => expect(screen.getByTestId('row').textContent).toBe('新-p1'))
    expect(fetcher).toHaveBeenCalledTimes(3)

    // 重置之后手动翻页仍按新筛选取第 2 页
    fireEvent.click(screen.getByText('下一页'))
    await waitFor(() => expect(screen.getByTestId('row').textContent).toBe('新-p2'))
    expect(screen.getByTestId('page').textContent).toBe('2')
    expect(fetcher).toHaveBeenCalledTimes(4)
    expect(fetcher.mock.calls[3][0]).toEqual({
      page: 2,
      pageSize: DEFAULT_PAGE_SIZE,
      keyword: '新',
    })
  })
})