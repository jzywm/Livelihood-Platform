/**
 * P-03 页面状态机单测(任务 2.3 验收 2)。
 *
 * 覆盖:
 * - 信用分降序 = 服务端序:页面按接口返回顺序保存,不做前端重排,也不发排序参数;
 * - 分页:第 2 页请求携带 `page=2`;无更多数据时不再重复请求;
 * - 空结果 → `empty`;清除筛选后参数复位到默认并重新请求;
 * - 异常 → `describeRequestError` 的文案与网络 / 服务 / 无权限分流;
 * - 筛选切换时旧慢响应不覆盖新结果;旧的第 2 页响应也不追加、不改页码(design D4);
 * - 非法最低信用分就地提示且不发请求(BUG-005);加载更多失败保留列表、重试仍请求第 2 页(BUG-015)。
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

  // spec「旧筛选的下一页不污染新列表」:加载更多与重载共用同一个 requestSeq(design D4)。
  it('切换筛选后旧的第 2 页响应到达不追加、不改页码', async () => {
    const pending: Array<(page: MerchantsPage) => void> = []
    const fetchPage: MerchantsPageLoader = () =>
      new Promise<MerchantsPage>((resolve) => {
        pending.push(resolve)
      })
    const page = createShopsPage({ fetchPage })

    // 第 1 页(全部)就绪,20 条 / total 40 → 可加载更多
    const loading = page.load()
    pending[0]?.(pageOf(merchants('p1-', 20), 40, 1))
    await loading
    expect(page.status.value).toBe('ready')

    // 「全部」的第 2 页在途(不返回),用户切到新筛选并拿到新列表
    const staleMore = page.loadMore()
    const reload = page.applyFilters({ keyword: '面', category: '餐饮' })
    pending[2]?.(pageOf([merchant('new', 90)], 1))
    await reload

    // 放行旧的第 2 页:整份丢弃——不追加、不改页码、不写增量错误
    pending[1]?.(pageOf(merchants('stale-', 20, 60), 40, 2))
    await staleMore

    expect(page.items.value.map((item) => item.merchantId)).toEqual(['new'])
    expect(page.items.value).toHaveLength(1)
    expect(page.params.value.page).toBe(1)
    expect(page.params.value.keyword).toBe('面')
    expect(page.loadMoreError.value).toBe('')
    expect(page.status.value).toBe('ready')
  })
})

describe('巡页回归:已知页面缺陷（docs/qa/MP-缺陷台账.md）', () => {
  // BUG-015 (= 静态 S-04):loadMore 失败曾走 applyError,把整页置 error,已加载 20 条被错误面板替换;
  // 且「重试」退回第 1 页。修复后:只写增量错误、列表原样,重试仍请求第 2 页。
  it('BUG-015:加载更多失败保留已加载列表,重试仍请求第 2 页', async () => {
    let call = 0
    const queries: MerchantsQuery[] = []
    const page = createShopsPage({
      fetchPage: async (query) => {
        call += 1
        queries.push(query)
        if (call === 1) return pageOf(merchants('a', 20), 40)
        if (call === 2) throw new Error('网络连接失败')
        return pageOf(merchants('b', 20, 70), 40, 2)
      },
    })

    await page.load()
    expect(page.status.value).toBe('ready')

    await page.loadMore()

    // ② 整页状态不变、已加载的 20 条仍在、底部有增量错误
    expect(page.status.value).toBe('ready')
    expect(page.items.value).toHaveLength(20)
    expect(page.loadMoreError.value).toBe('请求失败，请稍后重试')
    expect(page.errorMessage.value).toBe('')

    // ③ 重试继续请求 page + 1(不是回第 1 页),成功后追加并清掉增量错误
    await page.retryLoadMore()

    expect(queries[2]).toEqual({ page: 2, pageSize: 20 })
    expect(page.items.value).toHaveLength(40)
    expect(page.params.value.page).toBe(2)
    expect(page.loadMoreError.value).toBe('')
    expect(page.status.value).toBe('ready')
  })

  // BUG-005 (= 静态 S-12):minScore 非法值曾被静默丢弃,列表照旧、输入框留着非法值、无任何提示。
  // 修复后:就地提示并阻止本次筛选——0 次请求、列表与页码原样。
  it('BUG-005:非法 minScore 就地提示且不发请求,列表保持原状', async () => {
    const queries: MerchantsQuery[] = []
    const page = createShopsPage({
      fetchPage: async (query) => {
        queries.push(query)
        return pageOf(merchants('a', 2), 2)
      },
    })
    await page.load()
    expect(queries).toHaveLength(1)
    const loaded = page.items.value.map((item) => item.merchantId)
    const paramsBefore = { ...page.params.value }

    // ① 非数字与越界都算非法:提示「请输入 0-100 的数字」,不发请求
    for (const raw of ['abc', '101', '-1']) {
      await page.applyFilters({ minScore: raw })

      expect(page.minScoreError.value).toBe('请输入 0-100 的数字')
      expect(queries).toHaveLength(1)
      expect(page.status.value).toBe('ready')
      expect(page.items.value.map((item) => item.merchantId)).toEqual(loaded)
      expect(page.params.value).toEqual(paramsBefore)
    }

    // 合法值照常筛选,提示随之清空
    await page.applyFilters({ minScore: '80' })
    expect(page.minScoreError.value).toBe('')
    expect(queries).toHaveLength(2)
    expect(queries[1]).toEqual({ page: 1, pageSize: 20, minScore: 80 })
  })
})
