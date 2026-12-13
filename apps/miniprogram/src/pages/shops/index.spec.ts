/**
 * P-03 页面装配单测(任务 2.3;R8:`.vue` 只装配,逻辑已在 shops-page.ts / params.ts 覆盖)。
 *
 * 这里验证装配层真的把「输入框草稿 → 参数归一 → 请求」与「空态清除筛选 → 复位」接上了:
 * - 点「筛选」后按契约参数请求(空白值不发送);
 * - 非法最低信用分就地提示、不发请求、列表原状(BUG-005);
 * - 加载更多的增量错误渲染在列表底部、重试仍请求第 2 页(BUG-015);
 * - 空结果页的「清除筛选」同时复位请求参数与输入框草稿。
 *
 * 守卫与取数都替换为替身:本组不起 H5、不连后端(R9 / R11),等价点验在 jsdom 里完成。
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import type { MerchantListItem, MerchantsPage } from './merchants'

const { fetchPageMock } = vi.hoisted(() => ({ fetchPageMock: vi.fn() }))

vi.mock('./merchants', () => ({ fetchMerchantsPage: fetchPageMock }))
vi.mock('../_shell/use-page-guard', () => ({ usePageGuard: vi.fn() }))
vi.mock('../../router', () => ({ PAGE_PATHS: { shops: '/pages/shops/index' } }))

import ShopsPage from './index.vue'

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

const merchants = (prefix: string, count: number): MerchantListItem[] =>
  Array.from({ length: count }, (_, index) => merchant(`${prefix}${index + 1}`, 95 - index))

const mountPage = () => mount(ShopsPage)

const inputsOf = (wrapper: ReturnType<typeof mountPage>) => wrapper.findAll('input')

beforeEach(() => {
  fetchPageMock.mockReset()
  fetchPageMock.mockResolvedValue(pageOf([merchant('a', 95)], 1))
})

describe('P-03 页面装配', () => {
  it('首屏按默认参数请求(第 1 页 + 契约默认页大小)', async () => {
    mountPage()
    await flushPromises()

    expect(fetchPageMock).toHaveBeenCalledTimes(1)
    expect(fetchPageMock).toHaveBeenCalledWith({ page: 1, pageSize: 20 })
  })

  it('输入筛选后点「筛选」:文本去空白并按契约参数请求', async () => {
    const wrapper = mountPage()
    await flushPromises()

    const inputs = inputsOf(wrapper)
    await inputs[0]?.setValue('  面馆  ')
    await inputs[1]?.setValue('餐饮')

    await wrapper.get('.shops-page__apply').trigger('click')
    await flushPromises()

    expect(fetchPageMock).toHaveBeenLastCalledWith({
      page: 1,
      pageSize: 20,
      keyword: '面馆',
      category: '餐饮',
    })
  })

  // spec「非法信用分就地提示」/ BUG-005:非法值必须就地提示并阻止本次筛选,
  // 不得静默丢弃后照常请求,列表也不得被清空。
  it('最低信用分非法时就地提示、不发请求,列表保持原状', async () => {
    const wrapper = mountPage()
    await flushPromises()

    expect(fetchPageMock).toHaveBeenCalledTimes(1)
    expect(wrapper.findAll('.shop-card')).toHaveLength(1)

    await inputsOf(wrapper)[2]?.setValue('101')
    await wrapper.get('.shops-page__apply').trigger('click')
    await flushPromises()

    expect(fetchPageMock).toHaveBeenCalledTimes(1)
    expect(wrapper.get('[data-role="min-score-error"]').text()).toContain('请输入 0-100 的数字')
    expect(wrapper.findAll('.shop-card')).toHaveLength(1)
    expect(wrapper.get('.data-state').attributes('data-state')).toBe('ready')

    // 改成合法值后提示消失,筛选照常发出
    await inputsOf(wrapper)[2]?.setValue('80')
    await wrapper.get('.shops-page__apply').trigger('click')
    await flushPromises()

    expect(fetchPageMock).toHaveBeenLastCalledWith({ page: 1, pageSize: 20, minScore: 80 })
    expect(wrapper.find('[data-role="min-score-error"]').exists()).toBe(false)
  })

  // spec「加载更多失败保留列表」/ BUG-015:翻页失败只写增量错误,整页仍 ready,
  // 已加载的 20 条仍在,重试请求的仍是第 2 页。
  it('加载更多失败:保留已加载列表、底部就地提示,重试请求第 2 页', async () => {
    fetchPageMock
      .mockReset()
      .mockResolvedValueOnce(pageOf(merchants('p1-', 20), 40))
      .mockRejectedValueOnce(new Error('网络连接失败'))
      .mockResolvedValueOnce({ ...pageOf(merchants('p2-', 20), 40), page: 2 })

    const wrapper = mountPage()
    await flushPromises()

    expect(wrapper.findAll('.shop-card')).toHaveLength(20)
    await wrapper.get('.shops-list__more').trigger('click')
    await flushPromises()

    expect(wrapper.get('.data-state').attributes('data-state')).toBe('ready')
    expect(wrapper.findAll('.shop-card')).toHaveLength(20)
    expect(wrapper.get('.shops-list__more-error-text').text()).toContain('请求失败')

    await wrapper.get('.shops-list__more-retry').trigger('click')
    await flushPromises()

    expect(fetchPageMock).toHaveBeenCalledTimes(3)
    expect(fetchPageMock).toHaveBeenLastCalledWith({ page: 2, pageSize: 20 })
    expect(wrapper.findAll('.shop-card')).toHaveLength(40)
    expect(wrapper.find('.shops-list__more-error').exists()).toBe(false)
  })

  it('空结果页点「清除筛选」:参数复位且输入框草稿清空', async () => {
    fetchPageMock.mockResolvedValue(pageOf([], 0))
    const wrapper = mountPage()
    await flushPromises()

    const inputs = inputsOf(wrapper)
    await inputs[0]?.setValue('张')
    await inputs[1]?.setValue('餐饮')
    await inputs[2]?.setValue('90')
    await wrapper.get('.shops-page__apply').trigger('click')
    await flushPromises()

    expect(fetchPageMock).toHaveBeenLastCalledWith({
      page: 1,
      pageSize: 20,
      keyword: '张',
      category: '餐饮',
      minScore: 90,
    })
    expect(wrapper.get('.data-state').attributes('data-state')).toBe('empty')
    expect(wrapper.text()).toContain('没有符合条件的店')

    await wrapper.get('.data-state__empty-action').trigger('click')
    await flushPromises()

    expect(fetchPageMock).toHaveBeenLastCalledWith({ page: 1, pageSize: 20 })
    for (const input of inputsOf(wrapper)) {
      expect((input.element as HTMLInputElement).value).toBe('')
    }
  })
})
