import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'

const mock = vi.hoisted(() => ({
  request: vi.fn(),
  guard: vi.fn(),
  reachBottom: { handler: undefined as (() => void) | undefined },
}))

vi.mock('../../request', () => ({
  request: mock.request,
  describeRequestError: (error: unknown) => ({
    kind: 'service',
    message: error instanceof Error ? error.message : '服务开小差了，请稍后重试',
  }),
}))
vi.mock('../_shell/use-page-guard', () => ({ usePageGuard: mock.guard }))
vi.mock('@dcloudio/uni-app', () => ({
  onReachBottom: (handler: () => void) => {
    mock.reachBottom.handler = handler
  },
}))

import ListPage from './list.vue'
import { itemDetailUrl } from './list-page'

const makeItem = (index: number) => ({
  itemId: `item_${index}`,
  name: `商品${index}`,
  category: '食材',
  price: '128.00',
  unit: '袋',
  supplierName: 'XX农资',
  creditScore: 92,
  traceComplete: false,
})

beforeEach(() => {
  mock.request.mockReset()
  mock.guard.mockReset()
  mock.reachBottom.handler = undefined
  vi.stubGlobal('uni', { navigateTo: vi.fn() })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('P-18 商品列表页组件', () => {
  it('首屏渲染卡片字段，固定显示「溯源暂不可用」，点击卡片带 itemId 跳详情', async () => {
    mock.request.mockResolvedValueOnce({ list: [makeItem(1)], total: 1, page: 1, pageSize: 10 })
    const wrapper = mount(ListPage)
    await flushPromises()
    expect(mock.guard).toHaveBeenCalled()
    expect(wrapper.get('[data-item-id="item_1"]').text()).toContain('商品1')
    expect(wrapper.get('[data-item-id="item_1"]').text()).toContain('¥128.00 / 袋')
    expect(wrapper.get('[data-item-id="item_1"]').text()).toContain('信用分 92')
    expect(wrapper.get('[data-item-id="item_1"]').text()).toContain('XX农资')
    expect(wrapper.get('[data-role="trace-note"]').text()).toBe('溯源暂不可用')
    expect(wrapper.text()).not.toContain('溯源完整')
    expect(wrapper.text()).not.toContain('可追溯')
    await wrapper.get('[data-item-id="item_1"]').trigger('click')
    expect(uni.navigateTo).toHaveBeenCalledWith({ url: itemDetailUrl('item_1') })
  })

  it('空列表显示「该品类暂无商品」', async () => {
    mock.request.mockResolvedValueOnce({ list: [], total: 0, page: 1, pageSize: 10 })
    const wrapper = mount(ListPage)
    await flushPromises()
    expect(wrapper.text()).toContain('该品类暂无商品')
  })

  it('触底追加去重；切品类重置到第 1 页', async () => {
    mock.request
      .mockResolvedValueOnce({ list: [makeItem(1)], total: 2, page: 1, pageSize: 10 })
      .mockResolvedValueOnce({ list: [makeItem(1), makeItem(2)], total: 2, page: 2, pageSize: 10 })
      .mockResolvedValueOnce({ list: [makeItem(3)], total: 1, page: 1, pageSize: 10 })
    const wrapper = mount(ListPage)
    await flushPromises()
    expect(wrapper.findAll('[data-item-id]')).toHaveLength(1)
    mock.reachBottom.handler?.()
    await flushPromises()
    expect(wrapper.findAll('[data-item-id]')).toHaveLength(2)
    expect(mock.request.mock.calls[1]?.[1]).toMatchObject({ query: { page: 2, pageSize: 10 } })
    await wrapper.get('[data-category="食材"]').trigger('click')
    await flushPromises()
    const lastCall = mock.request.mock.calls[2]
    expect(lastCall?.[1]).toMatchObject({ query: { page: 1, pageSize: 10, category: '食材' } })
    expect(wrapper.findAll('[data-item-id]')).toHaveLength(1)
    expect(wrapper.get('[data-item-id="item_3"]').text()).toContain('商品3')
  })
})
