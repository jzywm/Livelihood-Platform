import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import SeckillBody from './seckill-body.vue'
import type { SeckillModel } from './use-seckill'
import { makeActivity } from './test-fixtures'
import { toSeckillCardView, toSeckillDetailView } from './view'
import { EMPTY_RECEIVER_ERRORS, emptyReceiver } from '../order/receiver'
// jsdom 没有布局引擎,安全区高度只能断言在样式声明上;真机 / 开发者工具 iPhone 机型的肉眼验收见任务 5.3
import seckillBodySource from './seckill-body.vue?raw'

/**
 * P-11 渲染层单测(任务 3.1 / 2.3;R13 演示标注判据 + 售罄置灰)。
 *
 * 覆盖验收口径:
 * - 标注只在「本页确有 operation 走演示通道」时渲染:P-11 已整组转真接口,`isDemo` 恒 false,
 *   加载中 / 错误态 / 就绪态都不出现「演示数据」;判据为 true 时视图如实渲染(不自行决定、也不被状态隐藏);
 * - 售罄态按钮 `disabled`,点击不派发 `purchase`(不是点击后弹错);
 * - 倒计时文字直接取模型(模型的值来自服务端时间基准,见 `countdown.spec.ts` / `use-seckill.spec.ts`)。
 */

const COUNTDOWN = {
  phase: 'ongoing' as const,
  remainingMs: 600_000,
  text: '距结束 00:10:00',
  urgent: false,
}

const baseModel = (overrides: Partial<SeckillModel> = {}): SeckillModel => ({
  actId: 'act_1',
  isDemo: false,
  integration: 'NOT_INTEGRATED',
  listState: 'ready',
  listErrorKind: 'service',
  listErrorMessage: '',
  cards: [toSeckillCardView(makeActivity())],
  detailState: 'ready',
  detailErrorKind: 'service',
  detailErrorMessage: '',
  detail: toSeckillDetailView(makeActivity(), 1),
  countdown: COUNTDOWN,
  closed: false,
  closedReason: '',
  canBuy: true,
  purchasing: false,
  purchaseStep: 'idle',
  purchaseStepText: '',
  receiver: { ...emptyReceiver(), errors: EMPTY_RECEIVER_ERRORS, valid: false },
  receiverRequired: false,
  receiverPrompt: '',
  purchaseError: '',
  purchaseOrderId: null,
  purchaseButtonText: '立即抢购',
  ...overrides,
})

describe('演示标注按「本页是否有演示 operation」渲染', () => {
  it('P-11 已转真接口:模型 isDemo=false 时,加载 / 错误 / 就绪三态都不渲染标注', () => {
    const states: Partial<SeckillModel>[] = [
      { listState: 'loading', detailState: 'loading' },
      {
        listState: 'error',
        detailState: 'error',
        listErrorMessage: '网络连接失败',
        detailErrorMessage: '服务暂时不可用',
      },
      { listState: 'empty', detailState: 'empty' },
      {},
    ]

    for (const patch of states) {
      const wrapper = mount(SeckillBody, { props: { model: baseModel({ isDemo: false, ...patch }) } })
      expect(wrapper.find('[data-demo="true"]').exists()).toBe(false)
      expect(wrapper.text()).not.toContain('演示数据')
    }
  })

  it('判据为 true 时标注出现,且不被页面状态隐藏(视图只如实反映判据)', () => {
    const states: Partial<SeckillModel>[] = [
      { listState: 'loading', detailState: 'loading' },
      { listState: 'error', detailState: 'error' },
      {},
    ]

    for (const patch of states) {
      const wrapper = mount(SeckillBody, { props: { model: baseModel({ isDemo: true, ...patch }) } })
      expect(wrapper.find('[data-field="demo-badge-row"]').exists()).toBe(true)
      expect(wrapper.find('[data-demo="true"]').exists()).toBe(true)
      expect(wrapper.text()).toContain('演示数据')
    }
  })

  it('说明块仍是「未联调」:integration 固定 NOT_INTEGRATED', () => {
    const wrapper = mount(SeckillBody, { props: { model: baseModel() } })
    expect(wrapper.props().model.integration).toBe('NOT_INTEGRATED')
  })
})

describe('售罄即时置灰', () => {
  it('售罄态:按钮 disabled,点击不派发抢购', async () => {
    const wrapper = mount(SeckillBody, {
      props: {
        model: baseModel({
          closed: true,
          closedReason: '已售罄',
          canBuy: false,
          purchaseButtonText: '不可抢购',
        }),
      },
    })

    const button = wrapper.get('[data-action="purchase"]')
    expect(button.attributes('disabled')).toBeDefined()
    expect(wrapper.get('[data-field="closed-reason"]').text()).toBe('已售罄')

    await button.trigger('click')
    expect(wrapper.emitted('purchase')).toBeUndefined()
  })

  it('可抢时点击派发一次 purchase', async () => {
    const wrapper = mount(SeckillBody, { props: { model: baseModel() } })

    const button = wrapper.get('[data-action="purchase"]')
    expect(button.attributes('disabled')).toBeUndefined()
    await button.trigger('click')

    expect(wrapper.emitted('purchase')).toHaveLength(1)
  })
})

describe('收货信息复用 P-12 录入组件(任务 5.8)', () => {
  it('页面始终渲染三项录入组件;待补录态展示提示', () => {
    const normal = mount(SeckillBody, { props: { model: baseModel() } })
    expect(normal.find('[data-section="receiver"]').exists()).toBe(true)
    for (const field of ['receiver-name', 'receiver-phone', 'receiver-address']) {
      expect(normal.find(`[data-field="${field}"]`).exists()).toBe(true)
    }
    // 未尝试建单 / 未缺项:不展示待补录提示,也不预先铺错误文案
    expect(normal.find('[data-field="receiver-prompt"]').exists()).toBe(false)
    expect(normal.find('[data-error="receiver-name"]').exists()).toBe(false)

    const pending = mount(SeckillBody, {
      props: {
        model: baseModel({ receiverRequired: true, receiverPrompt: '收货信息未填写' }),
      },
    })
    expect(pending.get('[data-field="receiver-prompt"]').text()).toBe('收货信息未填写')
  })

  it('录入事件原样转成 receiver-input(校验口径只在 ../order/receiver)', async () => {
    const wrapper = mount(SeckillBody, { props: { model: baseModel() } })

    await wrapper.get('[data-field="receiver-name"]').setValue('张三')
    await wrapper.get('[data-field="receiver-phone"]').setValue('13800138000')

    expect(wrapper.emitted('receiver-input')).toEqual([
      ['receiverName', '张三'],
      ['receiverPhone', '13800138000'],
    ])
  })
})

describe('倒计时与活动信息渲染', () => {
  it('倒计时文字与阶段直接取模型(服务端基准),已抢比例与限购来自服务端字段', () => {
    const wrapper = mount(SeckillBody, { props: { model: baseModel() } })

    const countdown = wrapper.get('[data-field="countdown"]')
    expect(countdown.text()).toBe('距结束 00:10:00')
    expect(countdown.attributes('data-phase')).toBe('ongoing')

    expect(wrapper.get('[data-field="sold-ratio"]').text()).toBe('已抢 63%')
    expect(wrapper.get('[data-field="seckill-price"]').text()).toBe('¥99.00')
    expect(wrapper.get('[data-field="detail-stock"]').text()).toContain('剩 37 件')
    expect(wrapper.text()).toContain('每人限购 2 件')
  })

  it('建单失败:展示失败文案,按钮恢复可点(重试只重建单)', () => {
    const wrapper = mount(SeckillBody, {
      props: {
        model: baseModel({ purchaseError: '建单失败', canBuy: true }),
      },
    })

    expect(wrapper.get('[data-field="purchase-error"]').text()).toBe('建单失败')
    expect(wrapper.get('[data-action="purchase"]').attributes('disabled')).toBeUndefined()
  })
})

/** 取出 SFC 的样式块;缺样式块直接失败,避免断言落在空字符串上假通过 */
const styleBlockOf = (source: string): string => {
  const matched = source.match(/<style[^>]*>([\s\S]*?)<\/style>/)
  if (matched?.[1] === undefined) throw new Error('SFC 缺少样式块')
  return matched[1]
}

/** 按选择器取一条规则的声明体(去注释);找不到直接失败,不静默返回空串 */
const declarationsOf = (css: string, selector: string): string => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const matched = css.match(new RegExp(`(?:^|[\\s,}])${escaped}\\s*\\{([^}]*)\\}`))
  if (matched?.[1] === undefined) throw new Error(`样式块里找不到 ${selector}`)
  return matched[1].replace(/\/\*[\s\S]*?\*\//g, '')
}

const SAFE_AREA_BOTTOM = 'env(safe-area-inset-bottom)'
const PURCHASE_BAR = '.seckill-purchase'
const PAGE = '.seckill-page'

/**
 * BUG-018 / S-14:底部固定抢购条必须避让安全区(iPhone 全面屏 home indicator),
 * 滚动容器的底部预留也要同步叠加,否则条变高后会压住最后一条内容。
 *
 * jsdom 无布局:`env()` 只会算成 0,测不出按钮是否被压住,因此本组只钉样式契约——
 * ① 抢购条与滚动容器都声明了 `env(safe-area-inset-bottom)`;② 它们各自落在自己的规则体内,
 * 且全文件只有这两处;③ 做法是 `padding-bottom` 的 calc 叠加,不是整体位移。
 */
describe('BUG-018:底部固定抢购条避让安全区(静态断言)', () => {
  const styleBlock = styleBlockOf(seckillBodySource)
  const purchaseBar = declarationsOf(styleBlock, PURCHASE_BAR)
  const page = declarationsOf(styleBlock, PAGE)

  it('抢购条样式含 env(safe-area-inset-bottom)', () => {
    expect(styleBlock).toContain(SAFE_AREA_BOTTOM)
    expect(purchaseBar).toContain(SAFE_AREA_BOTTOM)
  })

  it('避让做成 padding-bottom 的 calc 叠加,保留原 28rpx 节奏,不整体位移', () => {
    // 原 shorthand 仍在(上/右/下内边距的视觉节奏不变),只是底部再叠一层安全区
    expect(purchaseBar).toMatch(/padding:\s*20rpx\s+32rpx\s+28rpx\s*;/)
    expect(purchaseBar).toMatch(
      /padding-bottom:\s*calc\(\s*28rpx\s*\+\s*env\(safe-area-inset-bottom\)\s*\)\s*;/,
    )
    // 裁决:不得改成 `bottom: env(...)` / `transform` 这类整体位移
    expect(purchaseBar).toMatch(/bottom:\s*0\s*;/)
    // 只在独立属性的起始位置匹配:`padding-bottom:` 不是 `bottom:`
    expect(purchaseBar).not.toMatch(/(?:^|[;\s])bottom:\s*[^;]*env\(/)
    expect(purchaseBar).not.toMatch(/transform:\s*[^;]*env\(/)
  })

  it('滚动容器底部预留同步叠加安全区,基数 220rpx 保留', () => {
    // 抢购条自己变高了,滚动容器的预留必须跟着长,否则最后一条内容被压住
    expect(page).toContain(SAFE_AREA_BOTTOM)
    expect(page).toMatch(
      /padding-bottom:\s*calc\(\s*220rpx\s*\+\s*env\(safe-area-inset-bottom\)\s*\)\s*;/,
    )
    // 不能退回裸数值:那正是本条缺陷的形态
    expect(page).not.toMatch(/padding-bottom:\s*220rpx\s*;/)
    // 布局方向不变,只叠底部安全区
    expect(page).toMatch(/flex-direction:\s*column\s*;/)
  })

  it('安全区声明只出现在抢购条与滚动容器两处,不污染其他区域', () => {
    const css = styleBlock.replace(/\/\*[\s\S]*?\*\//g, '')
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((matched) => ({
      selector: (matched[1] ?? '').trim(),
      body: matched[2] ?? '',
    }))
    const withSafeArea = rules.filter((rule) => rule.body.includes(SAFE_AREA_BOTTOM))
    expect(withSafeArea.map((rule) => rule.selector).sort()).toEqual([PAGE, PURCHASE_BAR].sort())
  })

  it('该选择器就是底部抢购条本身:类名挂在 data-field="purchase-bar" 的固定条上', () => {
    const wrapper = mount(SeckillBody, { props: { model: baseModel() } })
    const bar = wrapper.get('[data-field="purchase-bar"]')
    expect(bar.classes()).toContain('seckill-purchase')
    // 按钮在条内:安全区内边距抬升的正是按钮所在容器
    expect(bar.find('[data-action="purchase"]').exists()).toBe(true)
  })
})
