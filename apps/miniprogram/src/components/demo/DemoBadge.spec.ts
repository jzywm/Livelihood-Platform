import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import DemoBadge from './DemoBadge.vue'

describe('「演示数据」标注组件', () => {
  it('默认渲染出「演示数据」文案(spec Scenario「演示数据在界面上可辨识」)', () => {
    const wrapper = mount(DemoBadge)

    expect(wrapper.find('.demo-badge').exists()).toBe(true)
    expect(wrapper.text()).toContain('演示数据')
    // 供页面/点验脚本定位:data-demo 是稳定钩子,不随文案变化
    expect(wrapper.attributes('data-demo')).toBe('true')
  })

  it('文案可通过 props 配置,但标注仍保留「演示数据」四个字', () => {
    const wrapper = mount(DemoBadge, { props: { text: '演示数据 · 抢购' } })

    expect(wrapper.find('.demo-badge__text').text()).toBe('演示数据 · 抢购')
    expect(wrapper.text()).toContain('演示数据')
  })
})
