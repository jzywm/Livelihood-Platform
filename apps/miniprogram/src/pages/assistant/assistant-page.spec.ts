/**
 * P-07 助手独立页单测(任务 2.7;R9/R11:本机未起后端,页面级行为用等价单测覆盖)。
 *
 * 覆盖验收要求的两条渲染行为:
 * - 「正在输入」:请求未返回时渲染,返回后消失;
 * - 「整段返回」:只发 1 次请求(显式 `stream=false`),应答一次性渲染全文,不做流式分片。
 *
 * 另外锁定「对话失败走 `describeRequestError` + DataState 错误态」的装配。
 * 跳转三分支在 `action-frame.spec.ts` 里以注入替身覆盖,不依赖本文件的网络 mock。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { ApiError } from '@minsheng/api-client'
import type { ChatReplyPayload } from './assistant-chat'

const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  describeRequestError: vi.fn(),
}))

// 请求层整体替身:页面只允许经 `../../request`,这里正好拦住出口;
// `configureSessionHooks` 是路由守卫 → session 模块在导入期取的名字,必须一并提供。
vi.mock('../../request', () => ({
  request: mocks.request,
  describeRequestError: mocks.describeRequestError,
  configureSessionHooks: vi.fn(),
}))

// 守卫需要小程序运行时;本单测只验证页面装配,守卫行为由 router 组单测负责。
vi.mock('../_shell/use-page-guard', () => ({
  usePageGuard: () => undefined,
}))

import AssistantPage from './index.vue'

interface Deferred<T> {
  readonly promise: Promise<T>
  readonly resolve: (value: T) => void
  readonly reject: (reason?: unknown) => void
}

const deferred = <T>(): Deferred<T> => {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, resolve, reject }
}

/** 契约 `ChatReply` 的最小应答;用例按需覆盖 */
const replyOf = (overrides: Partial<ChatReplyPayload> = {}): ChatReplyPayload => ({
  messageId: 'msg_1',
  sessionId: 'sess_1',
  reply: '已为您找到「我要投诉」，可以按以下三步提交。',
  intent: 'complaint',
  actions: [],
  disclaimer: '平台助手生成，请以页面信息为准',
  ...overrides,
})

/** 挂载真实页面;未知小程序标签的告警不需要出现在测试输出里 */
const mountPage = () =>
  mount(AssistantPage, {
    global: {
      config: { warnHandler: () => undefined },
    },
  })

const sendMessage = async (wrapper: ReturnType<typeof mountPage>, text: string): Promise<void> => {
  await wrapper.find('.assistant__input').setValue(text)
  await wrapper.find('.assistant__send').trigger('click')
}

beforeEach(() => {
  mocks.request.mockReset()
  mocks.describeRequestError.mockReset()
  mocks.describeRequestError.mockReturnValue({
    kind: 'network',
    message: '网络异常，请检查网络后重试',
    action: '重试',
  })
})

afterEach(() => {
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

/** 二次确认弹窗参数的最小形态(只取页面用到的 success 回调) */
interface ModalOptions {
  readonly success?: (result: { confirm: boolean }) => void
}

/** 用假 `uni` 承接页面装配出的跳转 / 确认副作用 */
const stubUni = (): {
  readonly navigateTo: ReturnType<typeof vi.fn<(options: { url: string }) => void>>
  readonly showModal: ReturnType<typeof vi.fn<(options: ModalOptions) => void>>
} => {
  const navigateTo = vi.fn<(options: { url: string }) => void>()
  const showModal = vi.fn<(options: ModalOptions) => void>()
  vi.stubGlobal('uni', { navigateTo, showModal })
  return { navigateTo, showModal }
}

describe('首字之前的等待态', () => {
  it('「正在输入」：请求未返回时渲染，返回后消失', async () => {
    const pendingReply = deferred<ChatReplyPayload>()
    mocks.request.mockReturnValueOnce(pendingReply.promise)
    const wrapper = mountPage()

    await sendMessage(wrapper, '怎么投诉一家店？')

    expect(wrapper.text()).toContain('正在输入')
    expect(wrapper.find('.assistant__welcome').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('已为您找到')

    pendingReply.resolve(replyOf())
    await flushPromises()

    expect(wrapper.text()).not.toContain('正在输入')
    expect(wrapper.text()).toContain('已为您找到「我要投诉」')
    wrapper.unmount()
  })
})

describe('整段返回(design.md D5)', () => {
  it('只发 1 次请求且 stream=false，应答一次性渲染全文，不做流式分片', async () => {
    const fullReply = '已为您找到「我的订单」，订单列表可以按状态筛选。'
    const pendingReply = deferred<ChatReplyPayload>()
    mocks.request.mockReturnValueOnce(pendingReply.promise)
    const wrapper = mountPage()

    await sendMessage(wrapper, '我的订单在哪看')

    expect(mocks.request).toHaveBeenCalledTimes(1)
    const [path, options] = mocks.request.mock.calls[0] as [
      string,
      { method?: string; body?: Record<string, unknown> },
    ]
    expect(path).toBe('/assist/chat')
    expect(options.method).toBe('POST')
    expect(options.body).toEqual({ message: '我的订单在哪看', stream: false })
    // 未返回前不提前上屏任何助手文本
    expect(wrapper.findAll('.assistant__message--assistant')).toHaveLength(0)

    pendingReply.resolve(replyOf({ reply: fullReply, intent: 'order_list' }))
    await flushPromises()

    const assistantMessages = wrapper.findAll('.assistant__message--assistant')
    expect(assistantMessages).toHaveLength(1)
    expect(assistantMessages[0]?.find('.assistant__text').text()).toBe(fullReply)
    expect(wrapper.text()).toContain('平台助手生成，请以页面信息为准')
    // 整段返回:全程仍只有 1 次请求
    expect(mocks.request).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })
})

describe('对话失败的页面装配', () => {
  it('错误文案走 describeRequestError，并用 DataState 呈现错误态', async () => {
    mocks.request.mockRejectedValueOnce(new Error('boom'))
    const wrapper = mountPage()

    await sendMessage(wrapper, '怎么投诉')
    await flushPromises()

    expect(mocks.describeRequestError).toHaveBeenCalledTimes(1)
    expect(wrapper.find('.data-state').attributes('data-state')).toBe('error')
    expect(wrapper.text()).toContain('网络连接失败')
    wrapper.unmount()
  })

  it('错误后重试复用同一条用户问题，不重复追加气泡', async () => {
    mocks.request.mockRejectedValueOnce(new Error('boom'))
    mocks.request.mockResolvedValueOnce(replyOf({ reply: '可以按三步提交投诉。' }))
    const wrapper = mountPage()

    await sendMessage(wrapper, '怎么投诉')
    await flushPromises()
    expect(wrapper.findAll('.assistant__message--user')).toHaveLength(1)

    await wrapper.find('.data-state__retry').trigger('click')
    await flushPromises()

    expect(mocks.request).toHaveBeenCalledTimes(2)
    expect(mocks.request.mock.calls[1]?.[1]).toMatchObject({
      body: { message: '怎么投诉', stream: false },
    })
    expect(wrapper.findAll('.assistant__message--user')).toHaveLength(1)
    expect(wrapper.find('.data-state').exists()).toBe(false)
    expect(wrapper.text()).toContain('可以按三步提交投诉。')
    wrapper.unmount()
  })

  it('对话 2002 → DataState 无权限态说明原因，不白屏', async () => {
    mocks.request.mockRejectedValueOnce(
      new ApiError('无权使用助手', { kind: 'forbidden', code: 2002, status: 403 }),
    )
    mocks.describeRequestError.mockReturnValueOnce({
      kind: 'forbidden',
      message: '无权使用助手',
      action: null,
    })
    const wrapper = mountPage()

    await sendMessage(wrapper, '怎么投诉')
    await flushPromises()

    expect(wrapper.find('.data-state').attributes('data-state')).toBe('forbidden')
    expect(wrapper.text()).toContain('无权使用助手')
    wrapper.unmount()
  })
})

describe('动作帧驱动的跳转闭环(R9:点验分支用等价单测覆盖)', () => {
  it('需确认先确认：动作帧要求确认时，确认前不跳、确认后调一次 uni.navigateTo', async () => {
    const { navigateTo, showModal } = stubUni()
    showModal.mockImplementation(
      (options: { success?: (result: { confirm: boolean }) => void }) => {
        options.success?.({ confirm: false })
      },
    )
    mocks.request.mockResolvedValueOnce(
      replyOf({
        reply: '已为您找到「我的订单」。',
        intent: 'order_list',
        actions: [
          { type: 'NAVIGATE', title: '我的订单', route: '/pages/order/list', needConfirm: true },
        ],
      }),
    )
    const wrapper = mountPage()

    await sendMessage(wrapper, '我的订单在哪看')
    await flushPromises()
    await wrapper.find('.assistant__action').trigger('click')
    await flushPromises()

    expect(showModal).toHaveBeenCalledTimes(1)
    expect(navigateTo).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('已取消跳转')

    showModal.mockImplementation(
      (options: { success?: (result: { confirm: boolean }) => void }) => {
        options.success?.({ confirm: true })
      },
    )
    await wrapper.find('.assistant__action').trigger('click')
    await flushPromises()

    expect(navigateTo).toHaveBeenCalledTimes(1)
    expect(navigateTo).toHaveBeenCalledWith({ url: '/pages/order/list' })
    wrapper.unmount()
  })

  it('未映射不猜路径：/assist/navigate 返回 3006 → 提示「没找到可跳转的页面」且不调 uni.navigateTo', async () => {
    const { navigateTo } = stubUni()
    mocks.request
      .mockResolvedValueOnce(
        replyOf({
          reply: '已为您找到「我要投诉」。',
          intent: 'complaint',
          actions: [{ type: 'NAVIGATE', title: '我要投诉' }],
        }),
      )
      .mockRejectedValueOnce(
        new ApiError('未找到可跳转的页面', { kind: 'business', code: 3006, status: 404 }),
      )
    const wrapper = mountPage()

    await sendMessage(wrapper, '怎么投诉')
    await flushPromises()
    await wrapper.find('.assistant__action').trigger('click')
    await flushPromises()

    expect(mocks.request).toHaveBeenCalledTimes(2)
    expect(mocks.request.mock.calls[1]?.[0]).toBe('/assist/navigate')
    expect(navigateTo).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('没找到可跳转的页面')
    wrapper.unmount()
  })

  it('越权不跳转：/assist/navigate 返回 2002 → 提示无权限且不调 uni.navigateTo', async () => {
    const { navigateTo } = stubUni()
    mocks.request
      .mockResolvedValueOnce(
        replyOf({
          reply: '已为您找到「我的订单」。',
          intent: 'order_list',
          actions: [{ type: 'NAVIGATE', title: '我的订单' }],
        }),
      )
      .mockRejectedValueOnce(
        new ApiError('无权访问该页面', { kind: 'forbidden', code: 2002, status: 403 }),
      )
    const wrapper = mountPage()

    await sendMessage(wrapper, '我的订单在哪看')
    await flushPromises()
    await wrapper.find('.assistant__action').trigger('click')
    await flushPromises()

    expect(navigateTo).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('无权限')
    wrapper.unmount()
  })

  it('动作帧自带 route 时直接跳转，不再额外请求 /assist/navigate', async () => {
    const { navigateTo, showModal } = stubUni()
    mocks.request.mockResolvedValueOnce(
      replyOf({
        reply: '已为您找到「一店一档」。',
        intent: 'merchant_detail',
        actions: [
          { type: 'NAVIGATE', title: '一店一档', route: '/pages/shop/detail?merchantId=m_1001' },
        ],
      }),
    )
    const wrapper = mountPage()

    await sendMessage(wrapper, '这家店怎么样')
    await flushPromises()
    await wrapper.find('.assistant__action').trigger('click')
    await flushPromises()

    expect(mocks.request).toHaveBeenCalledTimes(1)
    expect(showModal).not.toHaveBeenCalled()
    expect(navigateTo).toHaveBeenCalledWith({ url: '/pages/shop/detail?merchantId=m_1001' })
    wrapper.unmount()
  })
})
