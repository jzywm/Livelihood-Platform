import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent, h, ref } from 'vue'
import DataState from './DataState.vue'
// 高度同构只能断言在样式声明上：jsdom 没有布局引擎，测不出像素值
import dataStateSource from './DataState.vue?raw'
import demoPageSource from '../../pages/dev/states/index.vue?raw'

const FINAL_SLOT = '<view class="final-card">最终内容</view>'

/** 取出 SFC 的样式块；缺样式块直接失败，避免断言落在空字符串上假通过 */
const styleBlockOf = (source: string): string => {
  const matched = source.match(/<style[^>]*>([\s\S]*?)<\/style>/)
  if (matched?.[1] === undefined) throw new Error('SFC 缺少样式块')
  return matched[1]
}

/** 按选择器取一条规则的声明体（去掉注释）；找不到直接失败 */
const declarationsOf = (css: string, selector: string): string => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const matched = css.match(new RegExp(`(?:^|[\\s,}])${escaped}\\s*\\{([^}]*)\\}`))
  if (matched?.[1] === undefined) throw new Error(`样式块里找不到 ${selector}`)
  return matched[1].replace(/\/\*[\s\S]*?\*\//g, '')
}

/** 规则体引用到的共享高度变量（去重，保持出现顺序） */
const varsOf = (declarations: string): string[] => {
  const names = [...declarations.matchAll(/var\((--data-state-[\w-]+)/g)].map(
    (matched) => matched[1] ?? '',
  )
  return [...new Set(names)]
}

/** 只有这些属性会改变行高，骨架里一旦出现字面量就会让加载态与最终内容高度漂移 */
const HEIGHT_PROPS = new Set([
  'height',
  'min-height',
  'padding',
  'padding-top',
  'padding-bottom',
  'margin-top',
])

const heightDeclarationsOf = (declarations: string): string[] =>
  declarations
    .split(';')
    .map((item) => item.trim())
    .filter((item) => HEIGHT_PROPS.has(item.split(':')[0]?.trim() ?? ''))

/** 骨架行 ↔ 演示页最终卡片的对应行：两侧必须引用同一组变量才谈得上同构 */
const ROW_PAIRS = [
  { label: '卡片内边距', skeleton: '.data-state__skeleton-card', final: '.shop-card' },
  { label: '头像尺寸', skeleton: '.data-state__skeleton-avatar', final: '.shop-card__avatar' },
  { label: '标题行', skeleton: '.data-state__skeleton-line--title', final: '.shop-card__name' },
  { label: '元信息行', skeleton: '.data-state__skeleton-line--meta', final: '.shop-card__meta' },
  { label: '四宫格间距', skeleton: '.data-state__skeleton-grid', final: '.shop-card__grid' },
  { label: '四宫格格子', skeleton: '.data-state__skeleton-cell', final: '.shop-card__cell' },
  { label: '说明行区', skeleton: '.data-state__skeleton-desc', final: '.shop-card__desc' },
] as const

describe('四态容器 DataState', () => {
  it('加载态渲染与最终卡片同构的骨架，且不渲染默认插槽内容', () => {
    const wrapper = mount(DataState, {
      props: { state: 'loading' },
      slots: { default: FINAL_SLOT },
    })

    const skeleton = wrapper.find('.data-state__skeleton')
    expect(wrapper.find('.data-state').exists()).toBe(true)
    expect(skeleton.exists()).toBe(true)
    // 骨架与卡片同构：头部（头像 + 标题）+ 四宫格 + 文本行，不是居中转圈
    expect(wrapper.find('.data-state__skeleton-card').exists()).toBe(true)
    expect(wrapper.find('.data-state__skeleton-avatar').exists()).toBe(true)
    expect(wrapper.findAll('.data-state__skeleton-line').length).toBeGreaterThanOrEqual(2)
    expect(wrapper.findAll('.data-state__skeleton-cell')).toHaveLength(4)
    expect(wrapper.find('.data-state__spinner').exists()).toBe(false)
    // 加载中不得提前渲染最终内容
    expect(wrapper.find('.final-card').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('最终内容')
  })

  it('就绪态渲染默认插槽的最终内容', () => {
    const wrapper = mount(DataState, {
      props: { state: 'ready' },
      slots: { default: FINAL_SLOT },
    })

    expect(wrapper.find('.data-state__skeleton').exists()).toBe(false)
    expect(wrapper.find('.final-card').exists()).toBe(true)
    expect(wrapper.text()).toContain('最终内容')
  })

  it('空态渲染引导按钮，点击后触发回调', async () => {
    const onEmptyAction = vi.fn()
    const wrapper = mount(DataState, {
      props: {
        state: 'empty',
        emptyActionText: '清除筛选',
        onEmptyAction,
      },
    })

    const action = wrapper.find('.data-state__empty-action')
    expect(wrapper.find('.data-state__panel--empty').exists()).toBe(true)
    expect(action.exists()).toBe(true)
    expect(action.text()).toContain('清除筛选')
    expect(wrapper.text()).not.toBe('暂无数据')

    await action.trigger('click')
    expect(onEmptyAction).toHaveBeenCalledTimes(1)
  })

  it('空态标题与描述传参渲染，未传时回退通用文案（complete-miniprogram-consumer 7.3）', () => {
    const custom = mount(DataState, {
      props: {
        state: 'empty',
        emptyTitle: '暂无记录',
        emptyDesc: '本月没有流水',
        emptyActionText: '刷新看看',
      },
    })

    expect(custom.find('.data-state__panel--empty').exists()).toBe(true)
    expect(custom.find('.data-state__title').text()).toBe('暂无记录')
    expect(custom.find('.data-state__desc').text()).toBe('本月没有流水')
    // 引导动作仍由组件承担，页面不再自己造按钮
    expect(custom.find('.data-state__empty-action').text()).toContain('刷新看看')

    const fallback = mount(DataState, { props: { state: 'empty' } })
    expect(fallback.find('.data-state__title').text()).toBe('暂无内容')
    expect(fallback.find('.data-state__desc').text()).toBe('换个筛选条件或稍后再试')
  })

  it('错误态区分网络与服务文案，且重试按钮触发回调', async () => {
    const onRetry = vi.fn()
    const network = mount(DataState, {
      props: { state: 'error', errorKind: 'network', onRetry },
    })
    expect(network.find('.data-state__panel--error').exists()).toBe(true)
    expect(network.text()).toContain('网络连接失败')
    expect(network.text()).not.toContain('服务暂时不可用')

    const service = mount(DataState, {
      props: { state: 'error', errorKind: 'service', onRetry },
    })
    expect(service.text()).toContain('服务暂时不可用')
    expect(service.text()).not.toContain('网络连接失败')

    const retry = service.find('.data-state__retry')
    expect(retry.exists()).toBe(true)
    await retry.trigger('click')
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('重试后数据区重新进入加载态', async () => {
    const Host = defineComponent({
      setup() {
        const state = ref<'error' | 'loading'>('error')
        return () =>
          h(DataState, {
            state: state.value,
            onRetry: () => {
              state.value = 'loading'
            },
          })
      },
    })
    const wrapper = mount(Host)

    expect(wrapper.find('.data-state__retry').exists()).toBe(true)
    await wrapper.find('.data-state__retry').trigger('click')

    expect(wrapper.find('.data-state__skeleton').exists()).toBe(true)
    expect(wrapper.find('.data-state__retry').exists()).toBe(false)
  })

  it('无权限态渲染原因文案，不渲染最终内容也不提供跳转', () => {
    const wrapper = mount(DataState, {
      props: {
        state: 'forbidden',
        permissionReason: '未完成实名认证，暂不能查看该内容。',
      },
      slots: { default: FINAL_SLOT },
    })

    expect(wrapper.find('.data-state').exists()).toBe(true)
    expect(wrapper.find('.data-state__panel--forbidden').exists()).toBe(true)
    expect(wrapper.text()).toContain('暂无访问权限')
    expect(wrapper.text()).toContain('未完成实名认证，暂不能查看该内容。')
    // 不白屏：容器与原因文案都在；不静默跳转：不渲染最终内容、不提供跳转按钮
    expect(wrapper.find('.final-card').exists()).toBe(false)
    expect(wrapper.findAll('button')).toHaveLength(0)
  })

  it('无权限态未传原因时回退到默认说明', () => {
    const wrapper = mount(DataState, {
      props: { state: 'forbidden' },
    })

    expect(wrapper.text()).toContain('无权查看')
  })
})

/**
 * 空态标题/描述由调用方显式传入（fix-miniprogram-page-defects 任务 1.2，设计 D6）。
 * 组件只提供能力：传什么渲染什么，不按路由猜场景；未传时保持改造前的默认值。
 */
describe('空态文案由调用方显式传入（D6）', () => {
  it('传入自定义 emptyTitle 与 emptyDescription 时渲染调用方文案', () => {
    const wrapper = mount(DataState, {
      props: {
        state: 'empty',
        emptyTitle: '暂无红榜数据',
        emptyDescription: '去红黑榜看看近期公示的商户',
      },
    })

    expect(wrapper.find('.data-state__panel--empty').exists()).toBe(true)
    expect(wrapper.find('.data-state__title').text()).toBe('暂无红榜数据')
    expect(wrapper.find('.data-state__desc').text()).toBe('去红黑榜看看近期公示的商户')
    // 与筛选无关的场景不得混入通用筛选话术
    expect(wrapper.text()).not.toContain('换个筛选条件')
  })

  it('只传 emptyTitle 时描述取既有默认值', () => {
    const wrapper = mount(DataState, {
      props: { state: 'empty', emptyTitle: '暂无信用档案' },
    })

    expect(wrapper.find('.data-state__title').text()).toBe('暂无信用档案')
    expect(wrapper.find('.data-state__desc').text()).toBe('换个筛选条件或稍后再试')
  })

  it('只传 emptyDescription 时标题取既有默认值', () => {
    const wrapper = mount(DataState, {
      props: {
        state: 'empty',
        emptyDescription: '账户还没有信用档案，完成实名后可查看。',
      },
    })

    expect(wrapper.find('.data-state__title').text()).toBe('暂无内容')
    expect(wrapper.find('.data-state__desc').text()).toBe('账户还没有信用档案，完成实名后可查看。')
  })

  it('两个文案都不传时渲染既有默认值，面板结构与文案逐字不变', () => {
    const wrapper = mount(DataState, { props: { state: 'empty' } })

    expect(wrapper.find('.data-state__panel--empty').exists()).toBe(true)
    expect(wrapper.find('.data-state__icon--empty').text()).toBe('空')
    expect(wrapper.find('.data-state__title').text()).toBe('暂无内容')
    expect(wrapper.find('.data-state__desc').text()).toBe('换个筛选条件或稍后再试')
    expect(wrapper.find('.data-state__empty-action').text()).toBe('刷新看看')
    // 整块可见文本（图标/标题/描述/按钮）与改造前完全一致，不只是字段各自相等
    expect(wrapper.text().replace(/\s+/g, '')).toBe('空暂无内容换个筛选条件或稍后再试刷新看看')
  })

  it('emptyDescription 与兼容别名 emptyDesc 同时传入时以 emptyDescription 为准', () => {
    const wrapper = mount(DataState, {
      props: {
        state: 'empty',
        emptyTitle: '暂无记录',
        emptyDescription: '本月没有流水',
        emptyDesc: '旧别名文案',
      },
    })

    expect(wrapper.find('.data-state__desc').text()).toBe('本月没有流水')
    expect(wrapper.text()).not.toContain('旧别名文案')
  })

  it('仅传兼容别名 emptyDesc 时仍渲染该值（旧调用点行为不变）', () => {
    const wrapper = mount(DataState, {
      props: { state: 'empty', emptyDesc: '旧调用点描述' },
    })

    expect(wrapper.find('.data-state__title').text()).toBe('暂无内容')
    expect(wrapper.find('.data-state__desc').text()).toBe('旧调用点描述')
  })
})

describe('加载态与最终内容高度同构（骨架行结构 / 共享高度变量）', () => {
  it('骨架每一行都引用与最终卡片同一组高度变量，自身不写高度字面量', () => {
    const skeletonCss = styleBlockOf(dataStateSource)
    const finalCss = styleBlockOf(demoPageSource)

    for (const pair of ROW_PAIRS) {
      const skeletonDeclarations = declarationsOf(skeletonCss, pair.skeleton)
      const finalDeclarations = declarationsOf(finalCss, pair.final)
      const skeletonVars = varsOf(skeletonDeclarations)
      const finalVars = varsOf(finalDeclarations)

      expect(skeletonVars.length, `${pair.label}：骨架必须引用共享高度变量`).toBeGreaterThan(0)
      expect(new Set(skeletonVars), `${pair.label}：两侧必须引用同一组高度变量`).toEqual(
        new Set(finalVars),
      )
      for (const declaration of heightDeclarationsOf(skeletonDeclarations)) {
        expect(declaration, `${pair.label}：骨架不得写死高度`).toContain('var(--data-state-')
      }
    }
  })

  it('骨架用到的共享变量都在容器上定义，高度不会退化为 0', () => {
    const skeletonCss = styleBlockOf(dataStateSource)
    const containerDeclarations = declarationsOf(skeletonCss, '.data-state')
    const defined = new Set(
      [...containerDeclarations.matchAll(/(--data-state-[\w-]+)\s*:/g)].map(
        (matched) => matched[1] ?? '',
      ),
    )

    const used = new Set(
      ROW_PAIRS.flatMap((pair) => varsOf(declarationsOf(skeletonCss, pair.skeleton))),
    )
    expect(used.size).toBeGreaterThan(0)
    for (const name of used) {
      expect(defined.has(name), `容器未定义 ${name}`).toBe(true)
    }
  })

  it('骨架行数与最终内容的预留行数一致：四宫格 4 行、说明区按变量预留的行数渲染', () => {
    const containerDeclarations = declarationsOf(styleBlockOf(dataStateSource), '.data-state')
    const reservedDescLines = Number(
      containerDeclarations.match(/--data-state-desc-lines:\s*(\d+)/)?.[1] ?? Number.NaN,
    )
    expect(reservedDescLines).toBeGreaterThan(0)

    const wrapper = mount(DataState, { props: { state: 'loading' } })

    // 四宫格：格子数与最终卡片一致
    expect(wrapper.findAll('.data-state__skeleton-cell')).toHaveLength(4)
    // 说明行区：渲染行数 = 最终卡片 min-height 预留行数
    expect(wrapper.findAll('.data-state__skeleton-desc > .data-state__skeleton-line')).toHaveLength(
      reservedDescLines,
    )
    // 标题行 + 元信息行 + 说明行区，合计与最终卡片的文本行一一对应
    expect(wrapper.findAll('.data-state__skeleton-line')).toHaveLength(2 + reservedDescLines)
  })

  it('就绪态的最终卡片仍渲染在容器内，才能继承容器上的高度变量', () => {
    const wrapper = mount(DataState, {
      props: { state: 'ready' },
      slots: { default: FINAL_SLOT },
    })

    expect(wrapper.find('.data-state .final-card').exists()).toBe(true)
  })
})
