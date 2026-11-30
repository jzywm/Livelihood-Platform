import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import SeckillBody from './seckill-body.vue'
import type { SeckillModel } from './use-seckill'
import { makeActivity } from './test-fixtures'
import { toSeckillCardView, toSeckillDetailView } from './view'

/**
 * P-11 渲染层单测(任务 3.1;R13 演示数据标注 + 售罄置灰)。
 *
 * 覆盖验收口径:
 * - 「演示数据」标注在演示数据块里**无条件**渲染:加载中 / 错误态 / 就绪态都在,
 *   且不随演示通道开关消失(不可移除);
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
  isDemo: true,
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
  purchaseError: '',
  purchaseOrderId: null,
  purchaseButtonText: '立即抢购',
  ...overrides,
})

describe('演示数据标注(R13:不可移除)', () => {
  it('加载中 / 错误态 / 就绪态都渲染「演示数据」,不被页面状态隐藏', () => {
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
      const wrapper = mount(SeckillBody, { props: { model: baseModel(patch) } })
      expect(wrapper.find('[data-field="demo-badge-row"]').exists()).toBe(true)
      expect(wrapper.find('[data-demo="true"]').exists()).toBe(true)
      expect(wrapper.text()).toContain('演示数据')
    }
  })

  it('标注属于数据块本身:演示开关关闭(走真实传输)时标注仍在,不被摘掉', () => {
    const wrapper = mount(SeckillBody, { props: { model: baseModel({ isDemo: false }) } })
    expect(wrapper.text()).toContain('演示数据')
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
