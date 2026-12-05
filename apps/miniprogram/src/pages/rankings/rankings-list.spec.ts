/**
 * P-05 榜单条目跳转单测(任务 4.1;design D5:入口挂在数据载体上)。
 *
 * 覆盖两条:
 * 1. 商户条目点击走 `uni.navigateTo` 跳 P-04,query 带 `merchantId`(URL 由 `buildPageUrl` 生成);
 * 2. 人员 / 供应商主体没有一店一档页 → 条目不可点,点击不发起跳转、也不弹错
 *    (spec「不可进入的入口不可点」)。
 *
 * 本机不起 H5,用 jsdom + 真实组件装配等价点验;`uni` 用最小替身只为断言落点。
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import RankingsList from './RankingsList.vue'
import { openRankingItem } from './detail-nav'
import type { RedBlackItem } from './data'

const rankingItem = (overrides: Partial<RedBlackItem> = {}): RedBlackItem => ({
  subjectId: 'm_202601001',
  name: '张*饭馆',
  subjectType: 'MERCHANT',
  score: 92,
  listType: 'RED',
  reason: '放心供应商',
  ...overrides,
})

const mountList = (items: readonly RedBlackItem[]) =>
  mount(RankingsList, { props: { items, onSelect: openRankingItem } })

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('榜单条目跳一店一档(任务 4.1)', () => {
  it('点击商户条目走 navigateTo 跳 P-04,query 带 merchantId', async () => {
    const navigateTo = vi.fn()
    vi.stubGlobal('uni', { navigateTo })

    const wrapper = mountList([rankingItem()])
    await wrapper.get('.rankings__item').trigger('click')

    expect(navigateTo).toHaveBeenCalledTimes(1)
    expect(navigateTo).toHaveBeenCalledWith({
      url: '/pages/shop/detail?merchantId=m_202601001',
    })
    expect(wrapper.get('.rankings__item').attributes('data-clickable')).toBe('true')
  })

  it('人员 / 供应商条目不可点:点击不发起跳转', async () => {
    const navigateTo = vi.fn()
    vi.stubGlobal('uni', { navigateTo })

    const wrapper = mountList([
      rankingItem({ subjectId: 'per_20260801001', subjectType: 'PERSON' }),
      rankingItem({ subjectId: 'sup_202601001', subjectType: 'SUPPLIER', listType: 'BLACK' }),
    ])

    for (const row of wrapper.findAll('.rankings__item')) {
      expect(row.attributes('data-clickable')).toBe('false')
      await row.trigger('click')
    }

    expect(navigateTo).not.toHaveBeenCalled()
  })
})