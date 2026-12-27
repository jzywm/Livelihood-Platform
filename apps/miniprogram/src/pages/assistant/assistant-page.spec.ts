/**
 * P-07 助手独立页单测（任务 2.7 / 3.1 / 3.2；R9/R11：本机未起后端，页面级行为用等价单测覆盖）。
 *
 * 覆盖验收要求的渲染行为：
 * - 「正在输入」：请求未返回时渲染，返回后消失；
 * - 「整段返回」：只发 1 次对话请求（显式 `stream=false`），应答一次性渲染全文，不做流式分片；
 * - 快捷操作卡（任务 3.1）：进入页面拉一次 `GET /assist/quick-actions`，按角色渲染，失败只降级该区；
 * - 对话内推荐（任务 3.2 / 契约 v1.3.0）：优先直接渲染服务端 `ChatReply.recommendations`
 *   的候选与理由（不再请求 AS-4，空数组显示如实空态）；仅当应答未携带该键时，才保留
 *   「动作帧为 RECOMMEND 且带上下文 → POST /assist/recommend」的兼容回退；回退失败不影响对话。
 *
 * 请求层整体替身按 **path 分发**（`request` 是唯一出口）：进入页面必拉一次快捷卡，
 * 因此不能再用「全局一次性队列」——那样每个用例的第一发会被快捷卡吃掉。
 * 断言一律以「打到哪个 path、用什么方法、带什么体」为准，不只断言页面出现了卡片。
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

/** 契约路径（`services/assist/docs/openapi.yaml` 的 4 个 operation） */
const CHAT_PATH = '/assist/chat'
const NAVIGATE_PATH = '/assist/navigate'
const QUICK_ACTIONS_PATH = '/assist/quick-actions'
const RECOMMEND_PATH = '/assist/recommend'

/**
 * 一条待发的应答：`Error` 表示 reject，其余按 resolve（支持 deferred promise）。
 * 同一 path 多次调用按入队顺序**逐个消费**；队列空时按「用例漏写」处理（快捷卡除外，缺省空列表）。
 * 需要第二次应答的用例（重试、继续对话）显式再入队一次，避免「重复使用最后一条」掩盖漏写。
 */
type Outcome = unknown

const queues = new Map<string, Outcome[]>()

const queueOutcome = (path: string, ...outcomes: readonly Outcome[]): void => {
  const queue = queues.get(path)
  if (queue === undefined) {
    queues.set(path, [...outcomes])
    return
  }
  queue.push(...outcomes)
}

const clearQueues = (): void => {
  queues.clear()
}

const settle = (outcome: Outcome): Promise<unknown> =>
  outcome instanceof Error ? Promise.reject(outcome) : Promise.resolve(outcome)

/** 按 path 分发的请求替身；未声明的 path 一律判为用例漏写，而不是静默成功 */
const dispatch = (path: string): Promise<unknown> => {
  const queue = queues.get(path)
  if (queue === undefined || queue.length === 0) {
    // 进入助手页必拉一次快捷卡：缺省给空列表，避免每个用例都显式声明
    if (path === QUICK_ACTIONS_PATH) return Promise.resolve({ actions: [] })
    return Promise.reject(new Error(`用例未声明的请求：${path}`))
  }
  const [outcome] = queue.splice(0, 1)
  return settle(outcome)
}

/** 打到某 path 的全部调用 */
const callsTo = (path: string): readonly unknown[][] =>
  (mocks.request.mock.calls as unknown[][]).filter((call) => call[0] === path)

/** 某 path 第 n 次调用的参数（缺省取第一次） */
const optionsOf = (path: string, index = 0): Record<string, unknown> => {
  const call = callsTo(path)[index]
  if (call === undefined) throw new Error(`未发出 ${path} 请求`)
  return (call[1] ?? {}) as Record<string, unknown>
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
  clearQueues()
  mocks.request.mockReset()
  mocks.request.mockImplementation((path: string) => dispatch(path))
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
  readonly switchTab: ReturnType<typeof vi.fn<(options: { url: string }) => void>>
  readonly showModal: ReturnType<typeof vi.fn<(options: ModalOptions) => void>>
} => {
  const navigateTo = vi.fn<(options: { url: string }) => void>()
  const switchTab = vi.fn<(options: { url: string }) => void>()
  const showModal = vi.fn<(options: ModalOptions) => void>()
  vi.stubGlobal('uni', { navigateTo, switchTab, showModal })
  return { navigateTo, switchTab, showModal }
}

describe('首字之前的等待态', () => {
  it('「正在输入」：请求未返回时渲染，返回后消失', async () => {
    const pendingReply = deferred<ChatReplyPayload>()
    queueOutcome(CHAT_PATH, pendingReply.promise)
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
    queueOutcome(CHAT_PATH, pendingReply.promise)
    const wrapper = mountPage()

    await sendMessage(wrapper, '我的订单在哪看')

    expect(callsTo(CHAT_PATH)).toHaveLength(1)
    expect(optionsOf(CHAT_PATH).method).toBe('POST')
    expect(optionsOf(CHAT_PATH).body).toEqual({ message: '我的订单在哪看', stream: false })
    // 未返回前不提前上屏任何助手文本
    expect(wrapper.findAll('.assistant__message--assistant')).toHaveLength(0)

    pendingReply.resolve(replyOf({ reply: fullReply, intent: 'order_list' }))
    await flushPromises()

    const assistantMessages = wrapper.findAll('.assistant__message--assistant')
    expect(assistantMessages).toHaveLength(1)
    expect(assistantMessages[0]?.find('.assistant__text').text()).toBe(fullReply)
    expect(wrapper.text()).toContain('平台助手生成，请以页面信息为准')
    // 整段返回:全程仍只有 1 次对话请求
    expect(callsTo(CHAT_PATH)).toHaveLength(1)
    wrapper.unmount()
  })
})

describe('对话失败的页面装配', () => {
  it('错误文案走 describeRequestError，并用 DataState 呈现错误态', async () => {
    queueOutcome(CHAT_PATH, new Error('boom'))
    const wrapper = mountPage()

    await sendMessage(wrapper, '怎么投诉')
    await flushPromises()

    expect(mocks.describeRequestError).toHaveBeenCalledTimes(1)
    expect(wrapper.find('.data-state').attributes('data-state')).toBe('error')
    expect(wrapper.text()).toContain('网络连接失败')
    wrapper.unmount()
  })

  it('错误后重试复用同一条用户问题，不重复追加气泡', async () => {
    queueOutcome(CHAT_PATH, new Error('boom'), replyOf({ reply: '可以按三步提交投诉。' }))
    const wrapper = mountPage()

    await sendMessage(wrapper, '怎么投诉')
    await flushPromises()
    expect(wrapper.findAll('.assistant__message--user')).toHaveLength(1)

    await wrapper.find('.data-state__retry').trigger('click')
    await flushPromises()

    expect(callsTo(CHAT_PATH)).toHaveLength(2)
    expect(optionsOf(CHAT_PATH, 1).body).toMatchObject({
      message: '怎么投诉',
      stream: false,
    })
    expect(wrapper.findAll('.assistant__message--user')).toHaveLength(1)
    expect(wrapper.find('.data-state').exists()).toBe(false)
    expect(wrapper.text()).toContain('可以按三步提交投诉。')
    wrapper.unmount()
  })

  it('对话 2002 → DataState 无权限态说明原因，不白屏', async () => {
    queueOutcome(
      CHAT_PATH,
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
    queueOutcome(
      CHAT_PATH,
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
    queueOutcome(
      CHAT_PATH,
      replyOf({
        reply: '已为您找到「我要投诉」。',
        intent: 'complaint',
        actions: [{ type: 'NAVIGATE', title: '我要投诉' }],
      }),
    )
    queueOutcome(
      NAVIGATE_PATH,
      new ApiError('未找到可跳转的页面', { kind: 'business', code: 3006, status: 404 }),
    )
    const wrapper = mountPage()

    await sendMessage(wrapper, '怎么投诉')
    await flushPromises()
    await wrapper.find('.assistant__action').trigger('click')
    await flushPromises()

    expect(callsTo(NAVIGATE_PATH)).toHaveLength(1)
    expect(navigateTo).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('没找到可跳转的页面')
    wrapper.unmount()
  })

  it('越权不跳转：/assist/navigate 返回 2002 → 提示无权限且不调 uni.navigateTo', async () => {
    const { navigateTo } = stubUni()
    queueOutcome(
      CHAT_PATH,
      replyOf({
        reply: '已为您找到「我的订单」。',
        intent: 'order_list',
        actions: [{ type: 'NAVIGATE', title: '我的订单' }],
      }),
    )
    queueOutcome(
      NAVIGATE_PATH,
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
    queueOutcome(
      CHAT_PATH,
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

    expect(callsTo(NAVIGATE_PATH)).toHaveLength(0)
    expect(showModal).not.toHaveBeenCalled()
    expect(navigateTo).toHaveBeenCalledWith({ url: '/pages/shop/detail?merchantId=m_1001' })
    wrapper.unmount()
  })

  it('动作帧 route 为 /wallet 时解析为 tab 页 /pages/mine/index 并走 uni.switchTab，不走 navigateTo', async () => {
    const { navigateTo, switchTab } = stubUni()
    queueOutcome(
      CHAT_PATH,
      replyOf({
        reply: '已为您找到「我的钱包」。',
        intent: 'wallet',
        actions: [{ type: 'NAVIGATE', title: '我的钱包', route: '/wallet' }],
      }),
    )
    const wrapper = mountPage()

    await sendMessage(wrapper, '打开我的钱包')
    await flushPromises()
    await wrapper.find('.assistant__action').trigger('click')
    await flushPromises()

    expect(switchTab).toHaveBeenCalledTimes(1)
    expect(switchTab).toHaveBeenCalledWith({ url: '/pages/mine/index' })
    expect(navigateTo).not.toHaveBeenCalled()
    wrapper.unmount()
  })
})

describe('快捷操作卡(任务 3.1;design.md D6:进入页面拉一次 AS-7)', () => {
  it('快捷卡按角色渲染：进页面拉一次 GET /assist/quick-actions，只渲染该角色下发的卡片', async () => {
    // 消费角色:服务端按登录角色下发「帮我找附近的店」「怎么投诉」
    queueOutcome(QUICK_ACTIONS_PATH, {
      actions: [
        { key: 'nearby_store', label: '帮我找附近的店', intent: 'nearby_store', icon: 'store' },
        { key: 'complaint', label: '怎么投诉', intent: 'complaint', icon: 'complain' },
      ],
    })
    const consumer = mountPage()
    await flushPromises()

    // 进入页面只拉一次,方法为 GET、不带角色参数(角色由登录态判定)
    expect(callsTo(QUICK_ACTIONS_PATH)).toHaveLength(1)
    expect(optionsOf(QUICK_ACTIONS_PATH).method).toBe('GET')
    expect(optionsOf(QUICK_ACTIONS_PATH).query).toBeUndefined()
    expect(consumer.find('.assistant__quick').attributes('data-state')).toBe('ready')
    expect(consumer.findAll('.assistant__quick-action').map((node) => node.text())).toEqual([
      '帮我找附近的店',
      '怎么投诉',
    ])
    // 经营角色专属卡没有下发,页面也不自己补
    expect(consumer.text()).not.toContain('上传证照')
    consumer.unmount()

    // 经营角色:服务端下发另一组,页面只渲染这一组
    clearQueues()
    mocks.request.mockClear()
    queueOutcome(QUICK_ACTIONS_PATH, {
      actions: [{ key: 'license_upload', label: '上传证照', intent: 'license_upload' }],
    })
    const merchant = mountPage()
    await flushPromises()

    expect(callsTo(QUICK_ACTIONS_PATH)).toHaveLength(1)
    expect(merchant.findAll('.assistant__quick-action').map((node) => node.text())).toEqual([
      '上传证照',
    ])
    const merchantCards = merchant.findAll('.assistant__quick-action')
    expect(merchantCards).toHaveLength(1)
    // 消费角色的卡片不会跨角色残留
    expect(merchant.find('.assistant__quick').text()).not.toContain('帮我找附近的店')
    merchant.unmount()
  })

  it('快捷卡失败时对话区仍可发消息：只该区降级为可重试错误态', async () => {
    queueOutcome(QUICK_ACTIONS_PATH, new Error('quick-actions down'))
    queueOutcome(CHAT_PATH, replyOf({ reply: '可以按三步提交投诉。', intent: 'complaint' }))
    const wrapper = mountPage()
    await flushPromises()

    // 快捷区:错误态 + 文案,且没有渲染任何卡片
    expect(wrapper.find('.assistant__quick').attributes('data-state')).toBe('error')
    expect(wrapper.find('.assistant__quick-error').text()).toContain('网络异常，请检查网络后重试')
    expect(wrapper.findAll('.assistant__quick-action')).toHaveLength(0)

    // 对话区照常:POST /assist/chat 打到契约路径,应答上屏
    await sendMessage(wrapper, '怎么投诉')
    await flushPromises()

    expect(callsTo(CHAT_PATH)).toHaveLength(1)
    expect(optionsOf(CHAT_PATH).method).toBe('POST')
    expect(wrapper.text()).toContain('可以按三步提交投诉。')

    // 失败区可重试:只重发快捷卡请求,不重发对话
    queueOutcome(QUICK_ACTIONS_PATH, {
      actions: [{ key: 'complaint', label: '怎么投诉', intent: 'complaint' }],
    })
    await wrapper.find('.assistant__quick-retry').trigger('click')
    await flushPromises()

    expect(callsTo(QUICK_ACTIONS_PATH)).toHaveLength(2)
    expect(callsTo(CHAT_PATH)).toHaveLength(1)
    expect(wrapper.find('.assistant__quick').attributes('data-state')).toBe('ready')
    expect(wrapper.find('.assistant__quick-action').text()).toBe('怎么投诉')
    expect(wrapper.text()).toContain('可以按三步提交投诉。')
    wrapper.unmount()
  })
})

describe('对话内推荐(任务 3.2;design.md D6)', () => {
  it('直接渲染 ChatReply.recommendations：5 条候选与每条理由原样上屏，不再 POST /assist/recommend', async () => {
    // 与 2026-12-20 W138 走查中 POST /assist/chat 真实响应同形（f0ood 5 条候选 + title-only RECOMMEND 帧）
    const recommendations = [
      {
        itemId: 'item_food_soy_010',
        name: '酿造生抽 1.8L',
        category: '食材',
        price: 26.9,
        creditScore: 84,
        traceComplete: true,
        reviewRate: 0.91,
        reasons: [
          '品类：食材',
          '供应商信用分 84，满足放心候选阈值（≥80）',
          '溯源完整，可扫码验真',
          '价格为同类最低（26.9 元）',
          '好评率 91%',
        ],
        reasonTraceIds: ['rt-8f348905d63b32f3', 'rt-6f2f0650714d5a68'],
      },
      {
        itemId: 'item_food_noodle_009',
        name: '原味挂面 5kg',
        category: '食材',
        price: 32,
        creditScore: 87,
        traceComplete: true,
        reviewRate: 0.89,
        reasons: ['品类：食材', '供应商信用分 87，满足放心候选阈值（≥80）', '好评率 89%'],
      },
      {
        itemId: 'item_food_egg_008',
        name: '恒温鲜鸡蛋 30 枚',
        category: '食材',
        price: 35.8,
        creditScore: 91,
        traceComplete: true,
        reviewRate: 0.93,
        reasons: ['品类：食材', '供应商信用分 91，满足放心候选阈值（≥80）'],
      },
      {
        itemId: 'item_food_beans_014',
        name: '干黄豆 2.5kg',
        category: '食材',
        price: 38,
        creditScore: 83,
        traceComplete: true,
        reviewRate: 0.87,
        reasons: ['品类：食材', '好评率 87%'],
      },
      {
        itemId: 'item_food_mushroom_011',
        name: '干香菇 500g',
        category: '食材',
        price: 42.5,
        creditScore: 90,
        traceComplete: true,
        reviewRate: 0.95,
        reasons: ['品类：食材', '好评率 95%'],
      },
    ]
    queueOutcome(
      CHAT_PATH,
      replyOf({
        reply: '品类：食材；供应商信用分 84，满足放心候选阈值（≥80）',
        intent: 'recommend',
        actions: [
          {
            type: 'RECOMMEND',
            title: '为您找到符合条件的推荐，可在页面查看详情',
            // 即使动作帧仍带旧的推荐上下文，也以服务端 recommendations 为准，不再请求 AS-4
            params: { category: '食材', keyword: '大米' },
          },
        ],
        recommendations,
      }),
    )
    const wrapper = mountPage()

    await sendMessage(wrapper, '推荐大米，预算50元以内')
    await flushPromises()

    // 对话只打一次 /assist/chat；推荐候选直接随应答下发，不再发 AS-4
    expect(callsTo(CHAT_PATH)).toHaveLength(1)
    expect(callsTo(RECOMMEND_PATH)).toHaveLength(0)

    const region = wrapper.find('.assistant__recommend')
    expect(region.attributes('data-state')).toBe('ready')
    expect(region.attributes('data-source')).toBe('chat-reply')
    // 候选条数与顺序保持服务端结果，不截断、不重排
    const cards = wrapper.findAll('.assistant__recommend-card')
    expect(cards).toHaveLength(5)
    expect(cards.map((card) => card.find('.assistant__recommend-name').text())).toEqual([
      '酿造生抽 1.8L',
      '原味挂面 5kg',
      '恒温鲜鸡蛋 30 枚',
      '干黄豆 2.5kg',
      '干香菇 500g',
    ])
    // 每条推荐的每条理由都逐条可见（原样展示）
    expect(cards[0]?.findAll('.assistant__recommend-reason').map((node) => node.text())).toEqual(
      recommendations[0]!.reasons,
    )
    expect(cards[1]?.findAll('.assistant__recommend-reason').map((node) => node.text())).toEqual(
      recommendations[1]!.reasons,
    )
    expect(wrapper.text()).toContain('好评率 95%')
    // 动作帧仍作入口展示（title-only 文本）
    expect(wrapper.text()).toContain('为您找到符合条件的推荐，可在页面查看详情')
    wrapper.unmount()
  })

  it('ChatReply.recommendations 为空数组：不请求 AS-4，渲染如实空态提示', async () => {
    queueOutcome(
      CHAT_PATH,
      replyOf({
        reply: '当前条件下没有符合条件的商品，请调整品类或预算。',
        intent: 'recommend',
        actions: [{ type: 'RECOMMEND', title: '为您找到符合条件的推荐，可在页面查看详情' }],
        recommendations: [],
      }),
    )
    const wrapper = mountPage()

    await sendMessage(wrapper, '推荐个不存在的品类')
    await flushPromises()

    expect(callsTo(RECOMMEND_PATH)).toHaveLength(0)
    expect(wrapper.find('.assistant__recommend').attributes('data-state')).toBe('ready')
    expect(wrapper.find('.assistant__recommend').attributes('data-source')).toBe('chat-reply')
    expect(wrapper.findAll('.assistant__recommend-card')).toHaveLength(0)
    expect(wrapper.find('.assistant__recommend-notice').text()).toBe('当前没有符合条件的推荐')
    wrapper.unmount()
  })

  it('推荐卡展示理由：RECOMMEND 帧带上下文时 POST /assist/recommend，理由原样上屏', async () => {
    queueOutcome(
      CHAT_PATH,
      replyOf({
        reply: '按信用与溯源为你挑了两款大米。',
        intent: 'recommend',
        actions: [
          {
            type: 'RECOMMEND',
            title: '为您找到符合条件的推荐，可在页面查看详情',
            params: { category: '食材', keyword: '大米' },
          },
        ],
      }),
    )
    queueOutcome(RECOMMEND_PATH, {
      candidates: [
        {
          itemId: 'item_1',
          name: '五常大米 5kg',
          price: 59.9,
          creditScore: 92,
          traceComplete: true,
          reasons: ['供应商信用分 92', '溯源链完整', '好评率 96%'],
        },
        {
          itemId: 'item_2',
          name: '盘锦大米 5kg',
          price: 49.9,
          creditScore: 88,
          traceComplete: true,
          reasons: ['价格低于同类 12%', '好评率 94%'],
        },
      ],
      insufficient: false,
    })
    const wrapper = mountPage()

    await sendMessage(wrapper, '推荐点大米')
    await flushPromises()

    // 请求打到契约 operation,方法 POST,体就是动作帧带的上下文
    expect(callsTo(RECOMMEND_PATH)).toHaveLength(1)
    expect(optionsOf(RECOMMEND_PATH).method).toBe('POST')
    expect(optionsOf(RECOMMEND_PATH).body).toEqual({ category: '食材', keyword: '大米' })

    const cards = wrapper.findAll('.assistant__recommend-card')
    expect(cards).toHaveLength(2)
    expect(cards[0]?.find('.assistant__recommend-name').text()).toBe('五常大米 5kg')
    // 透明理由:每条候选都把自己的理由逐条展示出来
    expect(cards[0]?.findAll('.assistant__recommend-reason').map((node) => node.text())).toEqual([
      '供应商信用分 92',
      '溯源链完整',
      '好评率 96%',
    ])
    expect(cards[1]?.findAll('.assistant__recommend-reason').map((node) => node.text())).toEqual([
      '价格低于同类 12%',
      '好评率 94%',
    ])
    // 非竞价排序:端侧保持服务端规则排序,不按价格重排(49.9 的仍在第二位)
    expect(cards.map((card) => card.find('.assistant__recommend-name').text())).toEqual([
      '五常大米 5kg',
      '盘锦大米 5kg',
    ])
    wrapper.unmount()
  })

  it('无上下文不发请求：RECOMMEND 帧没有上下文时不额外调 /assist/recommend', async () => {
    queueOutcome(
      CHAT_PATH,
      replyOf({
        reply: '为您找到符合条件的推荐，可在页面查看详情',
        intent: 'recommend',
        // 服务端当前 title-only 下发(assist.service.chat.build_actions):没有推荐上下文
        actions: [{ type: 'RECOMMEND', title: '为您找到符合条件的推荐，可在页面查看详情' }],
      }),
    )
    const wrapper = mountPage()

    await sendMessage(wrapper, '推荐点大米')
    await flushPromises()

    expect(callsTo(CHAT_PATH)).toHaveLength(1)
    expect(callsTo(RECOMMEND_PATH)).toHaveLength(0)
    expect(wrapper.text()).toContain('为您找到符合条件的推荐')
    expect(wrapper.find('.assistant__recommend').exists()).toBe(false)
    wrapper.unmount()
  })

  it('推荐失败不影响对话：推荐区可重试，对话照常收发', async () => {
    queueOutcome(
      CHAT_PATH,
      replyOf({
        reply: '按信用与溯源为你挑了两款大米。',
        intent: 'recommend',
        actions: [
          {
            type: 'RECOMMEND',
            title: '为您找到符合条件的推荐，可在页面查看详情',
            params: { category: '食材' },
          },
        ],
      }),
    )
    queueOutcome(RECOMMEND_PATH, new Error('recommend down'))
    const wrapper = mountPage()

    await sendMessage(wrapper, '推荐点大米')
    await flushPromises()

    // 推荐区:可重试的错误态
    expect(callsTo(RECOMMEND_PATH)).toHaveLength(1)
    expect(wrapper.find('.assistant__recommend').attributes('data-state')).toBe('error')
    expect(wrapper.find('.assistant__recommend-error').text()).toContain(
      '网络异常，请检查网络后重试',
    )
    // 对话应答没有被推荐失败改写
    expect(wrapper.text()).toContain('按信用与溯源为你挑了两款大米。')

    // 对话继续可用:再发一条仍能上屏
    queueOutcome(CHAT_PATH, replyOf({ reply: '投诉可以分三步提交。', intent: 'complaint' }))
    await sendMessage(wrapper, '怎么投诉')
    await flushPromises()

    expect(callsTo(CHAT_PATH)).toHaveLength(2)
    expect(wrapper.text()).toContain('投诉可以分三步提交。')

    // 重试只重发 AS-4:成功后渲染推荐卡
    queueOutcome(RECOMMEND_PATH, {
      candidates: [
        {
          itemId: 'item_1',
          name: '五常大米 5kg',
          price: 59.9,
          creditScore: 92,
          traceComplete: true,
          reasons: ['供应商信用分 92'],
        },
      ],
      insufficient: false,
    })
    await wrapper.find('.assistant__recommend-retry').trigger('click')
    await flushPromises()

    expect(callsTo(RECOMMEND_PATH)).toHaveLength(2)
    expect(callsTo(CHAT_PATH)).toHaveLength(2)
    expect(wrapper.find('.assistant__recommend').attributes('data-state')).toBe('ready')
    expect(wrapper.find('.assistant__recommend-card').text()).toContain('五常大米 5kg')
    wrapper.unmount()
  })
})
