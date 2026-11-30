/**
 * P-03 页面状态机单测(任务 2.3 验收 2)。
 *
 * 覆盖:
 * - 信用分降序 = 服务端序:页面按接口返回顺序保存,不做前端重排,也不发排序参数;
 * - 分页:第 2 页请求携带 `page=2`;无更多数据时不再重复请求;
 * - 空结果 → `empty`;清除筛选后参数复位到默认并重新请求;
 * - 异常 → `describeRequestError` 的文案与网络 / 服务 / 无权限分流;
 * - 筛选切换时旧慢响应不覆盖新结果。
 */

import { describe, expect, it } from 'vitest'
import { ApiError } from '@minsheng/api-client'
import { createShopsPage } from './shops-page'
import { DEFAULT_SHOPS_QUERY_PARAMS } from './params'
import type { MerchantsQuery } from './params'
import type { MerchantListItem, MerchantsPage, MerchantsPageLoader } from './merchants'

const merchant = (id: string, creditScore: number): MerchantListItem => ({
  merchantId: id,
  name: `商户${id}`,
  category: '餐饮',
  creditScore,
  reviewRate: 0.95,
})

const merchants = (prefix: string, count: number, startScore = 95): MerchantListItem[] =>
  Array.from({ length: count }, (_, index) =>
    merchant(`${prefix}${index + 1}`, Math.max(0, startScore - index)),
  )

const pageOf = (
  list: MerchantListItem[],
  total: number,
  page = 1,
  pageSize = 20,
): MerchantsPage => ({ list, total, page, pageSize })

interface FakeLoader {
  readonly queries: MerchantsQuery[]
  readonly fetchPage: MerchantsPageLoader
}

/** 按调用顺序返回预设页;多出一次请求直接失败,便于断言「没有重复请求」 */
const createLoader = (pages: MerchantsPage[]): FakeLoader => {
  const queries: MerchantsQuery[] = []
  const fetchPage: MerchantsPageLoader = async (query) => {
    queries.push(query)
    const page = pages.shift()
    if (page === undefined) throw new Error(`没有为第 ${queries.length} 次请求准备返回值`)
    return page
  }
  return { queries, fetchPage }
}

describe('列表顺序(信用分降序只认服务端序)', () => {
  it('渲染顺序与接口返回顺序一致,前端不重排', async () => {
    // 故意乱序返回:若前端偷偷按 creditScore 排序,断言会失败
    const loader = createLoader([pageOf([merchant('c', 70), merchant('a', 95), merchant('b', 82)], 3)])
    const page = createShopsPage({ fetchPage: loader.fetchPage })

    await page.load()

    expect(page.items.value.map((item) => item.merchantId)).toEqual(['c', 'a', 'b'])
    expect(loader.queries[0]).toEqual({ page: 1, pageSize: 20 })
    expect(loader.queries[0]).not.toHaveProperty('sort')
  })
})

describe('分页', () => {
  it('第 2 页请求携带正确的 page,结果追加在后面', async () => {
    const loader = createLoader([
      pageOf(merchants('p1-', 20), 45, 1),
      pageOf(merchants('p2-', 20, 70), 45, 2),
    ])
    const page = createShopsPage({ fetchPage: loader.fetchPage })

    await page.load()
    expect(page.hasMore.value).toBe(true)

    await page.loadMore()

    expect(loader.queries[1]).toEqual({ page: 2, pageSize: 20 })
    expect(page.params.value.page).toBe(2)
    expect(page.items.value).toHaveLength(40)
    expect(page.hasMore.value).toBe(true) // 2 * 20 < 45
  })

  it('无更多数据时不重复请求', async () => {
    const loader = createLoader([pageOf(merchants('only-', 3), 3)])
    const page = createShopsPage({ fetchPage: loader.fetchPage })

    await page.load()
    expect(page.hasMore.value).toBe(false)

    await page.loadMore()
    await page.loadMore()

    expect(loader.queries).toHaveLength(1)
  })

  it('下一页返回空列表时收敛「还有更多」,不再空转', async () => {
    const loader = createLoader([pageOf(merchants('p1-', 20), 60, 1), pageOf([], 60, 2)])
    const page = createShopsPage({ fetchPage: loader.fetchPage })

    await page.load()
    await page.loadMore()

    expect(page.items.value).toHaveLength(20)
    expect(page.params.value.page).toBe(1)
    expect(page.hasMore.value).toBe(false)
  })
})

describe('空结果可清除筛选', () => {
  it('接口返回空列表 → empty;清除筛选复位默认参数并重新请求', async () => {
    const loader = createLoader([pageOf([], 0), pageOf([], 0)])
    const page = createShopsPage({ fetchPage: loader.fetchPage })

    await page.applyFilters({ keyword: ' 张 ', category: '餐饮', minScore: '80' })

    expect(loader.queries[0]).toEqual({
      page: 1,
      pageSize: 20,
      keyword: '张',
      category: '餐饮',
      minScore: 80,
    })
    expect(page.status.value).toBe('empty')
    expect(page.hasMore.value).toBe(false)

    await page.clearFilters()

    expect(loader.queries[1]).toEqual({ page: 1, pageSize: 20 })
    expect(page.params.value).toEqual(DEFAULT_SHOPS_QUERY_PARAMS)
    expect(page.status.value).toBe('empty')
  })
})

describe('筛选归一接入页面状态机', () => {
  it('空白筛选不会把空值发给服务端', async () => {
    const loader = createLoader([pageOf([], 0)])
    const page = createShopsPage({ fetchPage: loader.fetchPage })

    await page.applyFilters({ keyword: '   ', category: '', minScore: '   ' })

    expect(loader.queries[0]).toEqual({ page: 1, pageSize: 20 })
  })

  it('筛选变化时页码归 1', async () => {
    const loader = createLoader([
      pageOf(merchants('p1-', 20), 45, 1),
      pageOf(merchants('p2-', 20, 70), 45, 2),
      pageOf(merchants('p3-', 5, 60), 5, 1),
    ])
    const page = createShopsPage({ fetchPage: loader.fetchPage })

    await page.load()
    await page.loadMore()
    expect(page.params.value.page).toBe(2)

    await page.applyFilters({ keyword: '面' })

    expect(loader.queries[2]).toEqual({ page: 1, pageSize: 20, keyword: '面' })
    expect(page.params.value.page).toBe(1)
  })
})

describe('错误态', () => {
  it('网络错误:文案取 describeRequestError,errorKind 为 network', async () => {
    const fetchPage: MerchantsPageLoader = async () => {
      throw new ApiError('网络异常,请检查网络后重试', { kind: 'network' })
    }
    const page = createShopsPage({ fetchPage })

    await page.load()

    expect(page.status.value).toBe('error')
    expect(page.errorKind.value).toBe('network')
    expect(page.errorMessage.value).toBe('网络异常,请检查网络后重试')
  })

  it('403 无权限:落 forbidden 态并带原因', async () => {
    const fetchPage: MerchantsPageLoader = async () => {
      throw new ApiError('没有权限查看该内容', { kind: 'forbidden', code: 2002, status: 403 })
    }
    const page = createShopsPage({ fetchPage })

    await page.load()

    expect(page.status.value).toBe('forbidden')
    expect(page.permissionReason.value).toBe('没有权限查看该内容')
  })

  it('非 ApiError 的意外异常也给出可读文案(service)', async () => {
    const fetchPage: MerchantsPageLoader = async () => {
      throw new Error('boom')
    }
    const page = createShopsPage({ fetchPage })

    await page.load()

    expect(page.status.value).toBe('error')
    expect(page.errorKind.value).toBe('service')
    expect(page.errorMessage.value).toBe('请求失败，请稍后重试')
  })
})

describe('并发', () => {
  it('筛选切换后旧请求的慢响应不会覆盖新结果', async () => {
    const pending: Array<(page: MerchantsPage) => void> = []
    const fetchPage: MerchantsPageLoader = () =>
      new Promise<MerchantsPage>((resolve) => {
        pending.push(resolve)
      })
    const page = createShopsPage({ fetchPage })

    const first = page.applyFilters({ keyword: '旧' })
    const second = page.applyFilters({ keyword: '新' })

    pending[1]?.(pageOf([merchant('new', 90)], 1))
    await second
    pending[0]?.(pageOf([merchant('old', 90)], 1))
    await first

    expect(page.items.value.map((item) => item.merchantId)).toEqual(['new'])
    expect(page.params.value.keyword).toBe('新')
  })
})
