/**
 * P-05 品类提交的页面层回归（docs/qa/MP-缺陷台账.md BUG-003 / BUG-004）。
 *
 * 组件层另有 `RankingsFilters.spec.ts` 断言「事件只发一次」;本文件把页面装起来,
 * 走真实的 `index.vue → controller → fetchPage` 链路,断言**最终下发的请求条数与参数**:
 * - 回车确认后紧跟着失焦,只发 1 条品类变更请求(BUG-003);
 * - 改变品类值时仍正常发 1 条(去重按值比对,不是时间窗去抖);
 * - 品类 60 字时不发请求,并在页面上就地提示(BUG-004)。
 *
 * `@dcloudio/uni-app` 的生命周期在 vitest(jsdom) 下无法注册,按 `index.spec.ts` 的同一
 * 做法替换为空实现;取数用 `vi.mock('./data')` 替身记录每次请求。
 */
import { describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'

vi.mock('@dcloudio/uni-app', () => ({
  onLoad: () => undefined,
  onShow: () => undefined,
}))

interface RecordedQuery {
  readonly page: number
  readonly pageSize: number
  readonly type: string
  readonly listType: string
  readonly category?: string
}

const state = vi.hoisted(() => ({ calls: [] as RecordedQuery[] }))

vi.mock('./data', () => ({
  fetchRedBlackPage: async (query: RecordedQuery) => {
    state.calls.push(query)
    return { list: [], total: 0, page: query.page, pageSize: query.pageSize }
  },
}))

import RankingsPage from './index.vue'

const mountPage = () => mount(RankingsPage)

describe('P-05 品类提交在页面层只发一条请求(BUG-003 / BUG-004)', () => {
  it('回车确认后紧接着失焦,只发 1 条品类变更请求', async () => {
    state.calls.length = 0
    const wrapper = mountPage()
    const input = wrapper.find('.rankings-filters__input')

    await input.setValue('餐饮')
    await input.trigger('confirm')
    await input.trigger('blur')
    await flushPromises()

    expect(state.calls).toHaveLength(1)
    expect(state.calls[0]).toMatchObject({ page: 1, category: '餐饮' })
  })

  it('改变品类值时仍能正常发 1 条', async () => {
    state.calls.length = 0
    const wrapper = mountPage()
    const input = wrapper.find('.rankings-filters__input')

    await input.setValue('生鲜')
    await input.trigger('confirm')
    await flushPromises()

    expect(state.calls).toHaveLength(1)
    expect(state.calls[0]).toMatchObject({ page: 1, category: '生鲜' })
  })

  it('品类输入 60 字时不发请求,并在页面上就地提示', async () => {
    state.calls.length = 0
    const wrapper = mountPage()
    const input = wrapper.find('.rankings-filters__input')

    await input.setValue('餐'.repeat(60))
    await input.trigger('confirm')
    await input.trigger('blur')
    await flushPromises()

    expect(state.calls).toHaveLength(0)
    expect(wrapper.find('.rankings-filters__hint').text()).toContain('50')
  })
})