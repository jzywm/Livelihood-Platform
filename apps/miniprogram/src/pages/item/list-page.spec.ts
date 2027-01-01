import { describe, expect, it } from 'vitest'
import { createItemListPage } from './list-page'
import type { RecommendedItem, RecommendedPage, RecommendedQuery } from './list-page'

const item = (id: string, overrides: Partial<RecommendedItem> = {}): RecommendedItem => ({
  itemId: id,
  name: `商品${id}`,
  category: '农资',
  price: '128.00',
  unit: '袋',
  supplierName: 'XX农资',
  creditScore: 92,
  traceComplete: false,
  ...overrides,
})

const page = (list: RecommendedItem[], total: number, current = 1): RecommendedPage => ({
  list,
  total,
  page: current,
  pageSize: 10,
})

const loaderOf = (pages: RecommendedPage[]) => {
  const queries: RecommendedQuery[] = []
  return {
    queries,
    fetchPage: async (query: RecommendedQuery): Promise<RecommendedPage> => {
      queries.push(query)
      const next = pages.shift()
      if (next === undefined) throw new Error('unexpected request')
      return next
    },
  }
}

describe('商品列表页状态机', () => {
  it('首屏请求 page=1&pageSize=10,十条全部渲染并保留字符串起售价', async () => {
    const list = Array.from({ length: 10 }, (_, index) => item(`i${index + 1}`))
    const loader = loaderOf([page(list, 20)])
    const model = createItemListPage({ fetchPage: loader.fetchPage })
    await model.load()
    expect(loader.queries[0]).toEqual({ page: 1, pageSize: 10 })
    expect(model.items.value).toHaveLength(10)
    expect(model.items.value[0]?.price).toBe('128.00')
    expect(model.status.value).toBe('ready')
    expect(model.hasMore.value).toBe(true)
  })

  it('触底请求 page=2 并追加,同一 itemId 不重复', async () => {
    const first = [item('a'), item('b')]
    const second = [item('b'), item('c')]
    const loader = loaderOf([page(first, 3), page(second, 3, 2)])
    const model = createItemListPage({ fetchPage: loader.fetchPage })
    await model.load()
    await model.loadMore()
    expect(loader.queries[1]).toEqual({ page: 2, pageSize: 10 })
    expect(model.items.value.map((entry) => entry.itemId)).toEqual(['a', 'b', 'c'])
    expect(model.page.value).toBe(2)
  })

  it('切品类到食材时重置页码并替换列表', async () => {
    const loader = loaderOf([
      page([item('a')], 2),
      page([item('a'), item('b')], 2, 2),
      page([item('c', { category: '食材' })], 1),
    ])
    const model = createItemListPage({ fetchPage: loader.fetchPage })
    await model.load()
    await model.loadMore()
    await model.setCategory('食材')
    expect(loader.queries[2]).toEqual({ page: 1, pageSize: 10, category: '食材' })
    expect(model.items.value.map((entry) => entry.itemId)).toEqual(['c'])
    expect(model.page.value).toBe(1)
  })

  it('traceComplete=false 时模型保留该值,页面固定显示溯源暂不可用', async () => {
    const loader = loaderOf([page([item('a', { traceComplete: false })], 1)])
    const model = createItemListPage({ fetchPage: loader.fetchPage })
    await model.load()
    expect(model.items.value[0]?.traceComplete).toBe(false)
  })

  it('空列表进入 empty 态', async () => {
    const loader = loaderOf([page([], 0)])
    const model = createItemListPage({ fetchPage: loader.fetchPage })
    await model.load()
    expect(model.status.value).toBe('empty')
    expect(model.items.value).toEqual([])
  })
})
