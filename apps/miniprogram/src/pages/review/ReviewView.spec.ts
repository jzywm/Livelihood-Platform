/**
 * P-14 评价页装配单测(任务 3.4;R9/R11:不起 H5、不连后端,点验在 jsdom 里等价覆盖)。
 *
 * 只断言渲染与事件接线:状态机由 `use-review.ts` 产出、请求由替身注入(R8)。
 * P-14 已转真接口:演示标注只在「本页确有 operation 走演示通道」时出现,开关打开也不渲染。
 */

import { describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { ApiError } from '@minsheng/api-client'
import type { RequestOptions } from '../../request'
import ReviewView from './ReviewView.vue'
import { createReviewController } from './use-review'
import type { ReviewRequest } from './use-review'
import type { OrderDetailResult, OrderStatus, ReviewResult } from './data'

interface RecordedRequest {
  readonly path: string
  readonly options: RequestOptions | undefined
}

type Handler = (path: string, options: RequestOptions | undefined) => Promise<unknown> | unknown

const ORDER_ID = 'O-20260901004'

const createRecorder = (handler: Handler) => {
  const calls: RecordedRequest[] = []
  const request: ReviewRequest = async <T>(path: string, options?: RequestOptions): Promise<T> => {
    calls.push({ path, options })
    return (await handler(path, options)) as T
  }
  return {
    calls,
    request,
    posts: () => calls.filter((call) => call.options?.method === 'POST'),
  }
}

const orderResult = (status: OrderStatus): OrderDetailResult => ({
  order: {
    orderId: ORDER_ID,
    itemId: 'item_20260901001',
    itemName: '小麦种子（50kg/袋）',
    qty: 5,
    totalAmount: 640,
    status,
    createdAt: '2026-09-06T14:00:00Z',
  },
})

/** 常用装配:按状态建控制器 + 挂页面 */
const mountPage = async (config: {
  status?: OrderStatus
  handler?: Handler
} = {}) => {
  const recorder = createRecorder(
    config.handler ??
      ((_path, options) =>
        options?.method === 'POST' ? { reviewId: 'trev_view_1' } : orderResult(config.status ?? 'COMPLETED')),
  )
  const controller = createReviewController({
    request: recorder.request,
  })
  await controller.load({ orderId: ORDER_ID })
  const wrapper = mount(ReviewView, { props: { controller } })
  return { recorder, controller, wrapper }
}

describe('P-14 非已收货直接进入被拒绝', () => {
  it.each(['PENDING_PAYMENT', 'SHIPPED'] as const)(
    '订单状态 %s：渲染拒绝态、无任何提交控件、可返回',
    async (status) => {
      const { recorder, wrapper } = await mountPage({ status })

      expect(wrapper.find('[data-state="forbidden"]').exists()).toBe(true)
      expect(wrapper.text()).toContain('仅已收货订单可评价')
      // 不得渲染提交表单(不是渲染后点击才报错)
      expect(wrapper.find('[data-field="review-form"]').exists()).toBe(false)
      expect(wrapper.find('[data-action="submit"]').exists()).toBe(false)
      expect(wrapper.find('textarea').exists()).toBe(false)
      expect(wrapper.find('[data-field="draft-error"]').exists()).toBe(false)

      // 拒绝态可返回
      const back = wrapper.find('[data-action="back"]')
      expect(back.exists()).toBe(true)
      await back.trigger('click')
      expect(wrapper.emitted('back')).toHaveLength(1)

      expect(recorder.posts()).toHaveLength(0)
    },
  )
})

describe('P-14 已收货可进入并提交', () => {
  it('渲染订单摘要 + 评分 + 内容表单，点击提交后提示成功并展示评价编号', async () => {
    const { recorder, controller, wrapper } = await mountPage({ status: 'COMPLETED' })

    expect(wrapper.find('[data-field="review-form"]').exists()).toBe(true)
    expect(wrapper.findAll('[data-rating]')).toHaveLength(5)
    expect(wrapper.find('[data-field="comment-input"]').exists()).toBe(true)
    expect(wrapper.find('[data-action="submit"]').attributes('disabled')).toBeUndefined()

    // 选 3 星
    await wrapper.find('[data-rating="3"]').trigger('click')
    expect(controller.rating).toBe(3)
    expect(wrapper.find('[data-rating="3"]').classes()).toContain('review__rating--active')

    // 输入内容
    await wrapper.find('[data-field="comment-input"]').setValue('到货快，包装完好')
    expect(controller.comment).toBe('到货快，包装完好')

    await wrapper.find('[data-action="submit"]').trigger('click')
    await flushPromises()

    expect(recorder.posts()).toHaveLength(1)
    expect(recorder.posts()[0]?.path).toBe(`/trade/orders/${ORDER_ID}/review`)
    expect(recorder.posts()[0]?.options?.body).toEqual({
      rating: 3,
      comment: '到货快，包装完好',
    })

    expect(wrapper.find('[data-field="submit-success"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('评价提交成功')
    expect(wrapper.find('[data-field="review-id"]').text()).toContain('trev_view_1')
    // 成功后表单收起,不渲染「已回显」类假数据
    expect(wrapper.find('[data-field="review-form"]').exists()).toBe(false)
  })

  it('空内容提交：就地提示，不发请求', async () => {
    const { recorder, wrapper } = await mountPage({ status: 'COMPLETED' })

    await wrapper.find('[data-action="submit"]').trigger('click')
    await flushPromises()

    expect(recorder.posts()).toHaveLength(0)
    expect(wrapper.find('[data-field="draft-error"]').text()).toBe('请填写评价内容')
  })

  it('超长内容提交：就地提示契约上限', async () => {
    const { recorder, wrapper } = await mountPage({ status: 'COMPLETED' })

    await wrapper.find('[data-field="comment-input"]').setValue('好'.repeat(1001))
    await wrapper.find('[data-action="submit"]').trigger('click')
    await flushPromises()

    expect(recorder.posts()).toHaveLength(0)
    expect(wrapper.find('[data-field="draft-error"]').text()).toBe('评价内容不能超过 1000 字')
  })

  it('提交在途时按钮即时置灰，重复点击只发一次', async () => {
    let release: (value: ReviewResult) => void = () => {}
    const pending = new Promise<ReviewResult>((resolve) => {
      release = resolve
    })
    const { recorder, wrapper } = await mountPage({
      status: 'COMPLETED',
      handler: (_path, options) =>
        options?.method === 'POST' ? pending : orderResult('COMPLETED'),
    })

    await wrapper.find('[data-field="comment-input"]').setValue('很好')
    const submit = wrapper.find('[data-action="submit"]')
    await submit.trigger('click')
    await submit.trigger('click')

    expect(recorder.posts()).toHaveLength(1)
    expect(wrapper.find('[data-action="submit"]').attributes('disabled')).toBeDefined()

    release({ reviewId: 'trev_view_pending' })
    await flushPromises()

    expect(recorder.posts()).toHaveLength(1)
    expect(wrapper.find('[data-field="submit-success"]').exists()).toBe(true)
  })
})

describe('P-14 提交失败文案（405 / 5xx 通道未就绪，其余 4xx 不误映射）', () => {
  /** 提交恒失败的装配:GET 正常,POST 抛指定错误 */
  const mountSubmitFailure = async (error: unknown) => {
    const mounted = await mountPage({
      status: 'COMPLETED',
      handler: (_path, options) => {
        if (options?.method === 'POST') throw error
        return orderResult('COMPLETED')
      },
    })
    await mounted.wrapper.find('[data-field="comment-input"]').setValue('到货快')
    await mounted.wrapper.find('[data-action="submit"]').trigger('click')
    await flushPromises()
    return mounted
  }

  it('提交返回 405：提示「评价通道暂不可用」，不显示「内部错误」', async () => {
    const { controller, wrapper } = await mountSubmitFailure(
      new ApiError('请求失败(HTTP 405)', { kind: 'http', status: 405 }),
    )

    const submitError = wrapper.find('[data-field="submit-error"]')
    expect(submitError.exists()).toBe(true)
    expect(submitError.text()).toBe('评价通道暂不可用，请稍后再试')
    expect(wrapper.text()).not.toContain('内部错误')
    expect(controller.submit.phase).toBe('failed')
    // 失败后留在原地可重试:表单仍在、按钮可点
    expect(wrapper.find('[data-field="review-form"]').exists()).toBe(true)
    expect(wrapper.find('[data-action="submit"]').attributes('disabled')).toBeUndefined()
  })

  it('提交返回服务端 5xx：同样映射为通道未就绪，即使服务端文案是「内部错误」', async () => {
    const { wrapper } = await mountSubmitFailure(
      new ApiError('内部错误', { kind: 'business', code: 5000, status: 503 }),
    )

    expect(wrapper.find('[data-field="submit-error"]').text()).toBe(
      '评价通道暂不可用，请稍后再试',
    )
    expect(wrapper.text()).not.toContain('内部错误')
  })

  it('提交返回非 405 的 4xx：仍按原口径提示，不被误映射成通道不可用', async () => {
    const { wrapper } = await mountSubmitFailure(
      new ApiError('参数错误：评价内容不合法', { kind: 'business', code: 1001, status: 400 }),
    )

    expect(wrapper.find('[data-field="submit-error"]').text()).toBe('参数错误：评价内容不合法')
    expect(wrapper.text()).not.toContain('评价通道暂不可用')
  })
})

describe('P-14 演示标注（演示通道已不覆盖本页）', () => {
  it('开关打开但 P-14 无演示路由:不渲染「演示数据」标注', async () => {
    vi.stubEnv('VITE_MP_DEMO_ENABLED', 'true')
    try {
      const recorder = createRecorder(() => orderResult('COMPLETED'))
      const controller = createReviewController({ request: recorder.request })
      await controller.load({ orderId: ORDER_ID })
      const wrapper = mount(ReviewView, { props: { controller } })

      // 判据是「本页 operation 是否仍走演示」,不是整端开关:标注不得出现
      expect(controller.isDemo).toBe(false)
      expect(wrapper.text()).not.toContain('演示数据')
      expect(wrapper.find('[data-demo="true"]').exists()).toBe(false)
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('开关打开时提交仍打到真实 path（不再命中演示通道）', async () => {
    vi.stubEnv('VITE_MP_DEMO_ENABLED', 'true')
    try {
      const recorder = createRecorder((_path, options) =>
        options?.method === 'POST'
          ? { reviewId: 'trev_view_real' }
          : orderResult('COMPLETED'),
      )
      const controller = createReviewController({ request: recorder.request })
      await controller.load({ orderId: ORDER_ID })
      controller.updateComment('到货快')
      await controller.submitReview()

      expect(recorder.posts()).toHaveLength(1)
      expect(recorder.posts()[0]?.path).toBe(`/trade/orders/${ORDER_ID}/review`)
      expect(recorder.posts()[0]?.options?.idempotencyKey).toMatch(/^trade\.review:/)
    } finally {
      vi.unstubAllEnvs()
    }
  })
})

describe('P-14 取数失败', () => {
  it('错误态展示 describeRequestError 文案并提供重试入口', async () => {
    const { wrapper } = await mountPage({
      handler: () => {
        throw new Error('boom')
      },
    })

    expect(wrapper.find('[data-state="error"]').exists()).toBe(true)
    expect(wrapper.find('[data-field="load-error"]').text()).toBe('请求失败，请稍后重试')
    expect(wrapper.find('[data-action="submit"]').exists()).toBe(false)
  })
})

describe('巡页回归:已知页面缺陷（docs/qa/MP-缺陷台账.md）', () => {
  // BUG-012:成功页曾把「需真实后端，本期未联调」内部话术写给用户；修复后由 fails 转正。
  // spec「成功页不暴露内部状态」:成功提示只说明评价已提交。
  it('BUG-012:提交成功页不出现「未联调」「需真实后端」内部话术', async () => {
    const { wrapper } = await mountPage({ status: 'COMPLETED' })
    await wrapper.find('[data-field="comment-input"]').setValue('到货快，包装完好')
    await wrapper.find('[data-action="submit"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-field="submit-success"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('评价提交成功')
    expect(wrapper.text()).not.toContain('未联调')
    expect(wrapper.text()).not.toContain('需真实后端')
    expect(wrapper.find('[data-field="submit-note"]').exists()).toBe(false)
  })
})
