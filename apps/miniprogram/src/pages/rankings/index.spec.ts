import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import RankingsPage from './index.vue'
import RankingsFilters from './RankingsFilters.vue'
import { RANKINGS_CONTRACT_QUERY_KEYS, RANKINGS_FILTER_PARAMS } from './params'

/**
 * `@dcloudio/uni-app` 的运行时在 vitest(jsdom + 纯 Vue)下调用 `vue.injectHook`
 * (Vue 3.5 已不导出该内部函数),页面生命周期在这里无法真实注册。
 * 本文件只验「渲染出的筛选控件」,因此把两个生命周期钩子替换成空实现;
 * 页面取数/状态机不依赖它们,行为由 `page-state.spec.ts` 覆盖。
 */
vi.mock('@dcloudio/uni-app', () => ({
  onLoad: () => undefined,
  onShow: () => undefined,
}))

/**
 * P-05 页面筛选控件点验的等价单测(R9/R11:本机未启动后端,不起 H5、不截图)。
 *
 * 口径 P-14:契约没有「本周 / 时间段」参数 → 页面不得出现这类入口;
 * 口径 P-19:契约没有排队人数 / 等待时长 / 降权分流字段 → 页面不得出现这类标签。
 * 这里断言的是**渲染出的控件集合**:组数 = 契约筛选参数个数、每组 `data-param` 都是契约参数,
 * 且任何筛选文案都不含契约外词。
 */

const OUT_OF_CONTRACT_WORDS = ['本周', '附近', '排队', '分流', '距离', '等待', '时间窗']

const mountPage = () => mount(RankingsPage)

describe('P-05 筛选控件与契约参数一一对应', () => {
  it('渲染三组筛选控件,data-param 恰为 listType / type / category', () => {
    const wrapper = mountPage()
    const groups = wrapper.findAll('.rankings-filters__group')

    expect(groups).toHaveLength(RANKINGS_FILTER_PARAMS.length)
    expect(groups.map((group) => group.attributes('data-param'))).toEqual([
      'listType',
      'type',
      'category',
    ])
    for (const group of groups) {
      expect(RANKINGS_CONTRACT_QUERY_KEYS).toContain(group.attributes('data-param'))
    }
  })

  it('红黑切换控件只有契约的两个取值', () => {
    const wrapper = mountPage()
    const chips = wrapper.findAll('.rankings-filters__group[data-param="listType"] button')

    expect(chips.map((chip) => chip.attributes('data-value'))).toEqual(['RED', 'BLACK'])
    expect(chips.map((chip) => chip.text())).toEqual(['红榜', '黑榜'])
  })

  it('主体类型控件只有契约的三个取值', () => {
    const wrapper = mountPage()
    const chips = wrapper.findAll('.rankings-filters__group[data-param="type"] button')

    expect(chips.map((chip) => chip.attributes('data-value'))).toEqual([
      'MERCHANT',
      'PERSON',
      'SUPPLIER',
    ])
    expect(chips.map((chip) => chip.text())).toEqual(['商户', '人员', '供应商'])
  })

  it('品类是一组自由文本输入(口径 P-21),不是枚举下拉', () => {
    const wrapper = mountPage()
    const inputs = wrapper.findAll('.rankings-filters__input')

    expect(inputs).toHaveLength(1)
    expect(wrapper.findAll('.rankings-filters__group[data-param="category"] input')).toHaveLength(1)
  })
})

describe('P-05 不存在契约外筛选入口', () => {
  it('筛选区文案不含「本周」「附近」「排队」「分流」等契约外词', () => {
    const wrapper = mountPage()
    const filtersText = wrapper.find('.rankings-filters').text()

    for (const word of OUT_OF_CONTRACT_WORDS) {
      expect(filtersText).not.toContain(word)
    }
  })

  it('整页文案同样不含契约外入口与字段', () => {
    const wrapper = mountPage()
    const pageText = wrapper.text()

    for (const word of ['本周', '附近', '排队', '分流']) {
      expect(pageText).not.toContain(word)
    }
  })

  it('筛选控件总数就是契约筛选参数个数,没有多余控件组', () => {
    const wrapper = mountPage()

    expect(wrapper.findAll('[data-param]')).toHaveLength(RANKINGS_FILTER_PARAMS.length)
  })
})

describe('P-05 筛选控件只向上发事件,不自行取数', () => {
  const mountFilters = () =>
    mount(RankingsFilters, { props: { listType: 'RED', subjectType: 'MERCHANT' } })

  it('点黑榜只发出 select-list-type=BLACK', async () => {
    const wrapper = mountFilters()
    const chips = wrapper.findAll('.rankings-filters__group[data-param="listType"] button')

    await chips[1]?.trigger('click')

    expect(wrapper.emitted('select-list-type')?.[0]).toEqual(['BLACK'])
  })

  it('点主体类型只发出契约枚举值', async () => {
    const wrapper = mountFilters()
    const chips = wrapper.findAll('.rankings-filters__group[data-param="type"] button')

    await chips[2]?.trigger('click')

    expect(wrapper.emitted('select-type')?.[0]).toEqual(['SUPPLIER'])
  })

  it('品类输入在确认时才提交一次(不在逐字输入时发请求)', async () => {
    const wrapper = mountFilters()
    const input = wrapper.find('input')

    await input.setValue(' 生鲜 ')
    expect(wrapper.emitted('change-category')).toBeUndefined()

    await input.trigger('confirm')
    expect(wrapper.emitted('change-category')?.[0]).toEqual([' 生鲜 '])
  })
})
