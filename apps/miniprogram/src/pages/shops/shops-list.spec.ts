/**
 * P-03 列表装配单测(任务 2.3 验收「空结果页存在清除筛选入口」的单测等价覆盖,R9 / R11)。
 *
 * 本机未启动后端、不起 H5,故「点验空结果页」= 用真实 `DataState` + 真实页面状态机装配:
 * - 空列表 → `data-state="empty"` 且渲染「清除筛选」按钮;
 * - 点击按钮 → 参数复位到默认并重新请求;
 * - 就绪态渲染顺序与接口返回顺序一致(前端不重排);
 * - 有更多数据时才出现「加载更多」,点击触发下一页。
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import ShopsList from './ShopsList.vue'
import { createShopsPage } from './shops-page'
import { openMerchantDetail } from './detail-nav'
import { PAGE_PATHS, isRegisteredRoute } from '../../router'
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

const pageOf = (list: MerchantListItem[], total: number): MerchantsPage => ({
  list,
  total,
  page: 1,
  pageSize: 20,
})

describe('列表渲染', () => {
  it('信用分降序按接口返回顺序渲染,前端不重排', () => {
    const items = [merchant('c', 70), merchant('a', 95), merchant('b', 82)]
    const wrapper = mount(ShopsList, { props: { state: 'ready', items } })

    expect(wrapper.findAll('.shop-card__name').map((node) => node.text())).toEqual([
      '商户c',
      '商户a',
      '商户b',
    ])
    expect(wrapper.get('.shop-card__score').text()).toContain('信用分 70')
  })

  it('有更多数据时渲染「加载更多」,点击触发下一页', async () => {
    const onLoadMore = vi.fn()
    const wrapper = mount(ShopsList, {
      props: { state: 'ready', items: [merchant('a', 95)], hasMore: true, onLoadMore },
    })

    const more = wrapper.get('.shops-list__more')
    await more.trigger('click')

    expect(onLoadMore).toHaveBeenCalledTimes(1)
  })

  it('无更多数据时不渲染「加载更多」', () => {
    const wrapper = mount(ShopsList, {
      props: { state: 'ready', items: [merchant('a', 95)], hasMore: false },
    })

    expect(wrapper.find('.shops-list__more').exists()).toBe(false)
  })

  // spec「加载更多失败保留列表」:增量错误只占底部一行,卡片与整页状态都不受影响。
  it('有增量错误时保留已渲染卡片,底部提示并可点重试', async () => {
    const onRetryLoadMore = vi.fn()
    const onLoadMore = vi.fn()
    const wrapper = mount(ShopsList, {
      props: {
        state: 'ready',
        items: [merchant('a', 95), merchant('b', 90)],
        hasMore: true,
        loadMoreError: '请求失败，请稍后重试',
        onLoadMore,
        onRetryLoadMore,
      },
    })

    expect(wrapper.findAll('.shop-card')).toHaveLength(2)
    expect(wrapper.get('.shops-list__more-error-text').text()).toContain('请求失败')
    // 出错时不再显示「加载更多」,只给重试,避免用户分不清两个入口
    expect(wrapper.find('.shops-list__more').exists()).toBe(false)

    await wrapper.get('.shops-list__more-retry').trigger('click')

    expect(onRetryLoadMore).toHaveBeenCalledTimes(1)
    expect(onLoadMore).not.toHaveBeenCalled()
  })
})

describe('条目跳转一店一档(任务 4.1;design D5)', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('点击列表项走 navigateTo 跳 P-04,query 带 merchantId', async () => {
    const navigateTo = vi.fn()
    vi.stubGlobal('uni', { navigateTo })
    const wrapper = mount(ShopsList, {
      props: {
        state: 'ready',
        items: [merchant('mer_202601001', 95)],
        onSelect: openMerchantDetail,
      },
    })

    await wrapper.get('.shop-card').trigger('click')

    expect(navigateTo).toHaveBeenCalledTimes(1)
    expect(navigateTo).toHaveBeenCalledWith({
      url: '/pages/shop/detail?merchantId=mer_202601001',
    })
    expect(isRegisteredRoute('/pages/shop/detail?merchantId=mer_202601001')).toBe(true)
    expect(PAGE_PATHS.shopDetail).toBe('/pages/shop/detail')
  })
})

describe('空结果页可脱困(R9 / R11 等价点验)', () => {
  it('空列表 → DataState 呈 empty,展示「没有符合条件的店」与「清除筛选」;点击后参数复位并重新请求', async () => {
    const queries: MerchantsQuery[] = []
    const fetchPage: MerchantsPageLoader = async (query) => {
      queries.push(query)
      return pageOf([], 0)
    }
    const page = createShopsPage({ fetchPage })

    await page.applyFilters({ keyword: '张', category: '餐饮', minScore: '90' })
    const wrapper = mount(ShopsList, {
      props: {
        state: page.status.value,
        items: page.items.value,
        onEmptyAction: page.clearFilters,
      },
    })

    expect(wrapper.get('.data-state').attributes('data-state')).toBe('empty')
    expect(wrapper.text()).toContain('没有符合条件的店')

    const action = wrapper.get('.data-state__empty-action')
    expect(action.text()).toContain('清除筛选')

    await action.trigger('click')
    await flushPromises()

    expect(queries).toHaveLength(2)
    expect(queries[1]).toEqual({ page: 1, pageSize: 20 })
    expect(page.params.value).toEqual(DEFAULT_SHOPS_QUERY_PARAMS)
  })
})

describe('错误态', () => {
  it('错误文案由页面传入(来自 describeRequestError),重试按钮触发重试', async () => {
    const onRetry = vi.fn()
    const wrapper = mount(ShopsList, {
      props: {
        state: 'error',
        items: [],
        errorKind: 'network',
        errorMessage: '网络异常,请检查网络后重试',
        onRetry,
      },
    })

    expect(wrapper.get('.data-state').attributes('data-state')).toBe('error')
    expect(wrapper.text()).toContain('网络异常,请检查网络后重试')

    await wrapper.get('.data-state__retry').trigger('click')
    expect(onRetry).toHaveBeenCalledTimes(1)
  })
})
