import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import SeckillBody from './seckill-body.vue'
import type { SeckillModel } from './use-seckill'
import { makeActivity } from './test-fixtures'
import { toSeckillCardView, toSeckillDetailView } from './view'
import { EMPTY_RECEIVER_ERRORS, emptyReceiver } from '../order/receiver'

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
