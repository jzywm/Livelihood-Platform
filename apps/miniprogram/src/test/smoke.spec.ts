import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent, h } from 'vue'

/**
 * 工程地基冒烟用例:证明 apps/miniprogram/vitest.config.ts 的
 * @vitejs/plugin-vue + jsdom 配置可正常挂载 Vue 组件并断言渲染结果。
 * 用内联 defineComponent 的 render 函数,不依赖运行时模板编译。
 */
describe('小程序测试地基', () => {
  it('挂载内联 Vue 组件并按预期渲染文本', () => {
    const Smoke = defineComponent({
      name: 'Smoke',
      render: () => h('p', { class: 'smoke-text' }, 'miniprogram smoke'),
    })

    const wrapper = mount(Smoke)

    expect(wrapper.find('.smoke-text').exists()).toBe(true)
    expect(wrapper.text()).toBe('miniprogram smoke')
  })
})
