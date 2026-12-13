/**
 * P-05 筛选控件巡页回归钉（docs/qa/MP-缺陷台账.md BUG-003 / BUG-004）。
 *
 * 运行时实测（2026-12-07）：
 * - BUG-003：品类输入后按回车，会同时触发 `@confirm` 与 `@blur` 两条提交路径，
 *   同一毫秒发出两条完全相同的 /cred/redblack 请求。本用例在组件层复现该双触发，
 *   修复后由 `it.fails` 转正为 `it`。
 * - BUG-004：品类输入 60 字（契约 `maxLength: 50`）不拦，原样作为筛选条件发出，
 *   列表为空且无任何提示。本用例断言 `maxlength`、就地提示与「超长不提交」。
 */
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import RankingsFilters from './RankingsFilters.vue'

const mountFilters = (category?: string) =>
  mount(RankingsFilters, {
    props: { listType: 'RED', subjectType: 'MERCHANT', category },
  })

describe('巡页回归:已知页面缺陷（docs/qa/MP-缺陷台账.md）', () => {
  // BUG-003:回车确认后输入框失焦,commitCategory 被调两次;修复后只发一次。
  it('BUG-003:回车确认后失焦不得再发一次品类变更', async () => {
    const wrapper = mountFilters()
    const input = wrapper.find('input')

    await input.setValue('餐饮')
    await input.trigger('confirm')
    await input.trigger('blur')

    expect(wrapper.emitted('change-category') ?? []).toHaveLength(1)
    expect(wrapper.emitted('change-category')?.[0]).toEqual(['餐饮'])
  })

  it('BUG-003:同值连续确认两次也只发一次', async () => {
    const wrapper = mountFilters()
    const input = wrapper.find('input')

    await input.setValue('餐饮')
    await input.trigger('confirm')
    await input.trigger('confirm')
    await input.trigger('blur')

    expect(wrapper.emitted('change-category') ?? []).toHaveLength(1)
  })

  it('BUG-003:改变品类值后仍能正常发一条(不是时间窗去抖)', async () => {
    const wrapper = mountFilters('餐饮')
    const input = wrapper.find('input')

    await input.setValue('生鲜')
    await input.trigger('confirm')
    await input.trigger('blur')

    expect(wrapper.emitted('change-category') ?? []).toHaveLength(1)
    expect(wrapper.emitted('change-category')?.[0]).toEqual(['生鲜'])
  })

  it('BUG-004:品类输入框的 maxlength 等于契约值 50', () => {
    const wrapper = mountFilters()

    expect(wrapper.find('input').attributes('maxlength')).toBe('50')
  })

  it('BUG-004:超过 50 字时就地提示,且不提交超长值', async () => {
    const wrapper = mountFilters()
    const input = wrapper.find('input')

    await input.setValue('餐'.repeat(60))
    expect(wrapper.find('.rankings-filters__hint').text()).toContain('50')

    await input.trigger('confirm')
    await input.trigger('blur')

    // 不提交 → 页面不会按超长值发请求,列表保持原状(不会被过滤成「没有数据」)
    expect(wrapper.emitted('change-category')).toBeUndefined()
    expect(wrapper.find('.rankings-filters__hint').text()).toContain('50')
  })

  it('BUG-004:缩回 50 字以内后提示消失并可正常提交', async () => {
    const wrapper = mountFilters()
    const input = wrapper.find('input')

    await input.setValue('餐'.repeat(60))
    expect(wrapper.find('.rankings-filters__hint').exists()).toBe(true)

    const withinLimit = '餐'.repeat(50)
    await input.setValue(withinLimit)
    expect(wrapper.find('.rankings-filters__hint').exists()).toBe(false)

    await input.trigger('confirm')
    expect(wrapper.emitted('change-category')?.[0]).toEqual([withinLimit])
  })
})