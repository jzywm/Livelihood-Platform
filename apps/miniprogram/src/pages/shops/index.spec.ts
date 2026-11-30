/**
 * P-03 页面装配单测(任务 2.3;R8:`.vue` 只装配,逻辑已在 shops-page.ts / params.ts 覆盖)。
 *
 * 这里验证装配层真的把「输入框草稿 → 参数归一 → 请求」与「空态清除筛选 → 复位」接上了:
 * - 点「筛选」后按契约参数请求(空白/越界值不发送);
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

  it('输入筛选后点「筛选」:文本去空白、越界信用分不发送', async () => {
    const wrapper = mountPage()
    await flushPromises()

    const inputs = inputsOf(wrapper)
    await inputs[0]?.setValue('  面馆  ')
    await inputs[1]?.setValue('餐饮')
    await inputs[2]?.setValue('150')

    await wrapper.get('.shops-page__apply').trigger('click')
    await flushPromises()

    expect(fetchPageMock).toHaveBeenLastCalledWith({
      page: 1,
      pageSize: 20,
      keyword: '面馆',
      category: '餐饮',
    })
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
