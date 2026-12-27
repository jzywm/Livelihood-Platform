/**
 * 助手浮窗组件测试(openspec/changes/add-assistant-dock · G4 的 2.1 / 2.3 / 3.2~3.4 / 5.3 / 5.5)。
 *
 * 网络口径(design.md D8):
 * - `streamAssistChat` 用**真实实现**,只把 `globalThis.fetch` 换成可控桩,响应体是手工
 *   `ReadableStream` 的 SSE——因此「逐段渲染 / 断流回退」验的是真实帧解析,而不是替身;
 * - JSON 端点(`chat` / `removeSession`)整体替换:回退只做一次、清会话的调用次数需要可断言。
 *
 * 一条测试对应 spec 的一个 Scenario,用例名里写明对应关系,便于逐条核对。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { ApiError } from '@minsheng/api-client'
import { Role } from '@minsheng/shared'
import { usePermissionStore } from '../../stores/permissionStore'
import { AssistantDock } from './AssistantDock'
import { ASSIST_SESSION_STORAGE_KEY, ASSIST_SESSION_TTL_MS } from './useAssistSession'

vi.mock('@minsheng/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@minsheng/api-client')>()
  return {
    ...actual,
    assist: {
      ...actual.assist,
      chat: vi.fn(),
      removeSession: vi.fn(),
      listQuickActions: vi.fn(),
      operate: vi.fn(),
      createFeedback: vi.fn(),
      recommend: vi.fn(),
    },
  }
})

// 必须放在 vi.mock 之后
import { assist } from '@minsheng/api-client'
import { quickActionsFor, recommendResultFor } from '../../mocks/fixtures/assist'

const chat = vi.mocked(assist.chat)
const removeSession = vi.mocked(assist.removeSession)
const listQuickActions = vi.mocked(assist.listQuickActions)
const operate = vi.mocked(assist.operate)
const createFeedback = vi.mocked(assist.createFeedback)
const recommend = vi.mocked(assist.recommend)

const encoder = new TextEncoder()

interface FetchCall {
  url: string
  init: RequestInit
}

let calls: FetchCall[] = []

type ResponseHandler = (call: FetchCall) => Response | Promise<Response>

function stubFetch(handler: ResponseHandler): void {
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const call: FetchCall = { url: String(input), init: init ?? {} }
    calls.push(call)
    return handler(call)
  })
}

/** SSE 帧文本 */
const sseToken = (text: string): string => `event: token\ndata: ${JSON.stringify({ text })}\n\n`
const sseAction = (action: unknown): string => `event: action\ndata: ${JSON.stringify(action)}\n\n`
const sseDone = (reply: unknown): string => `event: done\ndata: ${JSON.stringify(reply)}\n\n`

const DONE_REPLY = {
  messageId: 'msg_1',
  sessionId: 'sess_1',
  reply: '已为您找到「我要投诉」,点击直达。',
  disclaimer: '平台助手生成,请以页面信息为准',
}

const FALLBACK_REPLY = {
  messageId: 'msg_2',
  sessionId: 'sess_2',
  reply: '已为您找到「我要投诉」(非流式回退)。',
  disclaimer: '平台助手生成,请以页面信息为准',
}

/** 一次性把整段 SSE 文本作为响应体关闭(用于「直接完成」的用例) */
function closedSseResponse(text: string): Response {
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(text))
        controller.close()
      },
    }),
    { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
  )
}

interface ControllableStream {
  response: Response
  push(text: string): void
  close(): void
}

/** 可控 SSE 流:用例自己决定何时到达下一段、何时断流 */
function controllableSse(): ControllableStream {
  let controller: ReadableStreamDefaultController<Uint8Array> | null = null
  const stream = new ReadableStream<Uint8Array>({
    start(inner) {
      controller = inner
    },
  })
  return {
    response: new Response(stream, {
      status: 200,
      headers: { 'Content-Type': 'text/event-stream' },
    }),
    push: (text) => controller?.enqueue(encoder.encode(text)),
    close: () => controller?.close(),
  }
}

/** 非 2xx 的 JSON 响应:令流式先失败,走 JSON 回退 */
function jsonErrorResponse(code: number, status = 500): Response {
  return new Response(JSON.stringify({ code, message: '内部依赖失败', data: null }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function LocationProbe() {
  const location = useLocation()
  return <p data-testid="location">{location.pathname}</p>
}

function renderDock(initialPath = '/') {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <AssistantDock />
      <LocationProbe />
    </MemoryRouter>,
  )
}

function openDock(): void {
  fireEvent.click(screen.getByTestId('assistant-entry'))
}

function typeAndSend(text: string): void {
  fireEvent.change(screen.getByTestId('assistant-input'), { target: { value: text } })
  fireEvent.click(screen.getByTestId('assistant-send'))
}

/** 推入一段 SSE 文本并等它落到界面(流式读取是异步的) */
async function push(stream: ControllableStream, text: string): Promise<void> {
  await act(async () => {
    stream.push(text)
    await new Promise((resolve) => {
      setTimeout(resolve, 0)
    })
  })
}

function sseBodyOf(call: FetchCall | undefined): { message?: string; sessionId?: string; stream?: boolean } {
  if (call === undefined) return {}
  return JSON.parse(String(call.init.body)) as { message?: string; sessionId?: string; stream?: boolean }
}

beforeEach(() => {
  calls = []
  window.sessionStorage.clear()
  chat.mockReset()
  removeSession.mockReset()
  removeSession.mockResolvedValue({ status: 'DELETED' } as never)
  // 快捷卡 / 代做 / 反馈都必须替换:它们走真实 request() 会与 stubFetch 的 SSE 响应互相干扰
  listQuickActions.mockReset()
  listQuickActions.mockResolvedValue({ actions: [] } as never)
  operate.mockReset()
  createFeedback.mockReset()
  createFeedback.mockResolvedValue({ status: 'RECEIVED' } as never)
  // RECOMMEND 动作卡的推荐请求(任务 8.4):默认给确定性演示应答,避免测试内悬空 reject
  recommend.mockReset()
  recommend.mockResolvedValue(recommendResultFor({ trustedOnly: false }))
  usePermissionStore.setState({ roles: [Role.CONSUMER], primaryRole: Role.CONSUMER, role: Role.CONSUMER })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  window.sessionStorage.clear()
  usePermissionStore.setState({ roles: [], primaryRole: null, role: null })
})

describe('AssistantDock · 入口、展开与键盘(spec「已登录用户在任意页面可唤起」「键盘关闭浮窗」)', () => {
  it('入口按钮可读、默认 aria-expanded=false,点击后出现 complementary 面板与标题', () => {
    renderDock()

    const entry = screen.getByTestId('assistant-entry')
    expect(entry.getAttribute('aria-label')).toBe('打开民生小助手')
    expect(entry.getAttribute('aria-expanded')).toBe('false')
    // 未展开时不渲染面板与浮窗地标
    expect(screen.queryByRole('complementary')).toBeNull()

    openDock()

    const panel = screen.getByRole('complementary', { name: '民生小助手对话面板' })
    expect(panel.dataset.layout).toBe('side')
    expect(panel.getAttribute('role')).toBe('complementary')
    expect(screen.getByTestId('assistant-title').textContent).toBe('民生小助手')
    expect(screen.getByTestId('assistant-entry').getAttribute('aria-expanded')).toBe('true')
    // 展开后焦点在输入框
    expect(document.activeElement).toBe(screen.getByTestId('assistant-input'))
  })

  it('面板内按 Escape:关闭浮窗并把焦点还给入口按钮', async () => {
    renderDock()
    openDock()
    const panel = screen.getByTestId('assistant-panel')

    fireEvent.keyDown(panel, { key: 'Escape' })

    await waitFor(() => expect(screen.queryByTestId('assistant-panel')).toBeNull())
    expect(document.activeElement).toBe(screen.getByTestId('assistant-entry'))
  })

  it('关闭按钮同样收起浮窗并归还焦点', async () => {
    renderDock()
    openDock()

    fireEvent.click(screen.getByTestId('assistant-close'))

    await waitFor(() => expect(screen.queryByTestId('assistant-panel')).toBeNull())
    expect(document.activeElement).toBe(screen.getByTestId('assistant-entry'))
  })
})

describe('AssistantDock · 欢迎语、空态与快捷卡接线(tasks 2.3 / 5.1)', () => {
  it('首次展开显示欢迎语与空态;打开浮窗时按当前角色拉取一次快捷卡', async () => {
    listQuickActions.mockResolvedValue({
      actions: quickActionsFor([Role.CONSUMER]),
    } as never)

    renderDock()
    openDock()

    expect(screen.getByTestId('assistant-empty-state').textContent).toContain('我是民生小助手')
    expect(screen.getByTestId('assistant-empty-hint').textContent).toContain('还没有对话')
    // 占位槽已替换为真实组件:展开即请求,当前角色(消费端)的卡片可见
    await screen.findByTestId('assistant-quick-action-nearby_store')
    expect(listQuickActions).toHaveBeenCalledTimes(1)
    // 本轮没有动作卡时不渲染空列表
    expect(screen.queryByTestId('assistant-action-cards')).toBeNull()
  })

  it('角色变化后重取快捷卡并更新卡片(ms 5.1)', async () => {
    listQuickActions
      .mockResolvedValueOnce({ actions: quickActionsFor([Role.CONSUMER]) } as never)
      .mockResolvedValueOnce({ actions: quickActionsFor([Role.MERCHANT]) } as never)

    renderDock()
    openDock()
    await screen.findByTestId('assistant-quick-action-nearby_store')

    await act(async () => {
      usePermissionStore.setState({
        roles: [Role.MERCHANT],
        primaryRole: Role.MERCHANT,
        role: Role.MERCHANT,
      })
      await Promise.resolve()
    })

    await screen.findByTestId('assistant-quick-action-merchant_onboard')
    expect(listQuickActions).toHaveBeenCalledTimes(2)
    expect(screen.queryByTestId('assistant-quick-action-nearby_store')).toBeNull()
  })

  it('桌面固定右侧 380px;窄屏全宽抽屉(data-layout 两态)', () => {
    const original = window.matchMedia
    try {
      window.matchMedia = ((query: string) => ({
        matches: query === '(max-width: 767px)',
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      })) as typeof window.matchMedia

      renderDock()
      openDock()

      const panel = screen.getByTestId('assistant-panel')
      expect(panel.dataset.layout).toBe('full')
      expect(panel.style.width).toBe('100vw')
    } finally {
      window.matchMedia = original
    }
  })

  it('桌面宽度取 380px(design.md D1 的唯一数值)', () => {
    renderDock()
    openDock()

    const panel = screen.getByTestId('assistant-panel')
    expect(panel.dataset.layout).toBe('side')
    expect(panel.style.width).toBe('380px')
  })
})

describe('AssistantDock · 流式逐段渲染与最终校正(tasks 3.2)', () => {
  it('token 分段到达即渲染,aria-live 只覆盖流式消息;done 用完整 reply 校正', async () => {
    const stream = controllableSse()
    stubFetch(() => stream.response)
    const { container } = renderDock()
    openDock()
    typeAndSend('怎么投诉')

    await push(stream, sseToken('已为您'))
    expect(screen.getByTestId('assistant-answer').textContent).toBe('已为您')
    // 流式消息容器是活动区域(spec「流式回复可被播报」)
    const live = container.querySelector('[aria-live="polite"]')
    expect(live?.textContent).toBe('已为您')

    await push(stream, sseToken('找到投诉入口'))

    await push(stream, sseAction({ type: 'CLARIFY', title: '想投诉哪家店?' }))
    await push(
      stream,
      sseDone({
        messageId: 'msg_stream',
        sessionId: 'sess_stream',
        reply: '已为您找到「我要投诉」,点击直达。',
        disclaimer: '平台助手生成,请以页面信息为准',
      }),
    )

    await waitFor(() =>
      expect(screen.getByTestId('assistant-answer').textContent).toBe('已为您找到「我要投诉」,点击直达。'),
    )
    // 请求口径:stream=true、带用户输入(3.2)
    expect(sseBodyOf(calls[0])).toMatchObject({ message: '怎么投诉', stream: true })
    // action 帧被收进动作卡列表并渲染成卡片(4.1:SSE 与 JSON 同一出口)
    expect(screen.getByTestId('assistant-action-card').dataset.actionType).toBe('CLARIFY')
    // 完成后不再有活动区域(不重复播报历史)
    expect(container.querySelector('[aria-live]')).toBeNull()
  })
})

describe('AssistantDock · 断流回退(tasks 3.3)', () => {
  it('断流后自动回退一次 JSON 请求,成功则补全同一条消息', async () => {
    const stream = controllableSse()
    stubFetch(() => stream.response)
    chat.mockResolvedValue(FALLBACK_REPLY)

    renderDock()
    openDock()
    typeAndSend('怎么投诉')

    await push(stream, sseToken('半截'))
    await act(async () => {
      stream.close()
    })

    await waitFor(() => expect(screen.getByTestId('assistant-answer').textContent).toBe(FALLBACK_REPLY.reply))
    expect(chat).toHaveBeenCalledTimes(1)
    expect(chat.mock.calls[0]?.[0]).toMatchObject({ message: '怎么投诉', stream: false })
    expect(screen.queryByTestId('assistant-error')).toBeNull()
    // 同一条消息:只多了一条用户消息 + 一条助手消息
    expect(screen.getAllByTestId('assistant-answer')).toHaveLength(1)
  })

  it('回退也失败则进入错误态(不暴露原始 code / 堆栈)', async () => {
    stubFetch(() => jsonErrorResponse(5000))
    chat.mockRejectedValue(new ApiError('内部依赖失败 at assist.internal', { kind: 'business', code: 5000 }))

    renderDock()
    openDock()
    typeAndSend('怎么投诉')

    const banner = await screen.findByTestId('assistant-error')
    expect(banner.dataset.errorKind).toBe('network')
    expect(banner.textContent).toContain('网络')
    expect(banner.textContent).not.toContain('5000')
    expect(banner.textContent).not.toContain('assist.internal')
    expect(chat).toHaveBeenCalledTimes(1)
  })
})

describe('AssistantDock · 纯文本与可访问性(tasks 3.4)', () => {
  it('<script> 与 **bold** 按文本呈现,不解析 HTML/Markdown', async () => {
    const payload = '<script>window.__pwned = true</script> **加粗** https://example.com'
    stubFetch(() =>
      closedSseResponse(
        sseDone({
          messageId: 'msg_text',
          sessionId: 'sess_text',
          reply: payload,
          disclaimer: '平台助手生成,请以页面信息为准',
        }),
      ),
    )

    const { container } = renderDock()
    openDock()
    typeAndSend('随便问问')

    await waitFor(() =>
      expect(screen.getByTestId('assistant-answer').textContent).toBe(payload),
    )
    expect(container.querySelector('script')).toBeNull()
    expect(container.querySelector('strong')).toBeNull()
    expect(container.querySelector('a')).toBeNull()
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('发送中禁止重复提交,停止按钮触发 abort 且不产生错误气泡', async () => {
    const stream = controllableSse()
    stubFetch(() => stream.response)
    renderDock()
    openDock()
    typeAndSend('怎么投诉')

    await push(stream, sseToken('正在回答'))

    const sendButton = screen.getByTestId('assistant-send') as HTMLButtonElement
    expect(sendButton.disabled).toBe(true)
    expect(calls).toHaveLength(1)

    const stopButton = screen.getByTestId('assistant-stop')
    fireEvent.click(stopButton)

    const signal = calls[0]?.init.signal
    expect(signal?.aborted).toBe(true)

    await waitFor(() => expect(screen.queryByTestId('assistant-stop')).toBeNull())
    expect(screen.queryByTestId('assistant-error')).toBeNull()
    // 停止后再输入即可再次提交(在途标记已复位)
    fireEvent.change(screen.getByTestId('assistant-input'), { target: { value: '再问一次' } })
    expect((screen.getByTestId('assistant-send') as HTMLButtonElement).disabled).toBe(false)
    // 停止不触发 JSON 回退
    expect(chat).not.toHaveBeenCalled()
  })
})

describe('AssistantDock · 错误映射五类(tasks 5.5 / design.md D7)', () => {
  interface ErrorCase {
    name: string
    /** 流式通道失败方式:非 2xx 让 `streamAssistChat` 抛错 */
    install: () => void
    error: ApiError
    expectedKind: string
    expectedText: string
    retryButton: boolean
    redirectTo?: string
  }

  const cases: ErrorCase[] = [
    {
      name: '2001 → 跳登录页',
      install: () => stubFetch(() => jsonErrorResponse(401, 401)),
      error: new ApiError('登录已过期', { kind: 'unauthenticated', code: 2001, status: 401 }),
      expectedKind: 'unauthenticated',
      expectedText: '登录',
      retryButton: false,
      redirectTo: '/auth/login',
    },
    {
      name: '2004 → 限流提示',
      install: () => stubFetch(() => jsonErrorResponse(2004, 429)),
      error: new ApiError('请求过于频繁', { kind: 'rate-limited', code: 2004, status: 429 }),
      expectedKind: 'rate-limit',
      expectedText: '频繁',
      retryButton: false,
    },
    {
      name: '4003 → FAQ 建议 + G-01 人工入口',
      install: () => stubFetch(() => jsonErrorResponse(4003, 502)),
      error: new ApiError('大模型不可用', { kind: 'business', code: 4003, status: 502 }),
      expectedKind: 'ai-unavailable',
      expectedText: '常见问题',
      retryButton: true,
    },
    {
      name: '5000 → 重试',
      install: () => stubFetch(() => jsonErrorResponse(5000)),
      error: new ApiError('业务处理失败', { kind: 'business', code: 5000 }),
      expectedKind: 'network',
      expectedText: '网络',
      retryButton: true,
    },
    {
      name: '网络断流 → 重试',
      install: () =>
        stubFetch(() => {
          throw new TypeError('Failed to fetch')
        }),
      error: new ApiError('网络异常', { kind: 'network' }),
      expectedKind: 'network',
      expectedText: '网络',
      retryButton: true,
    },
  ]

  it.each(cases)('$name', async (testCase) => {
    testCase.install()
    chat.mockRejectedValue(testCase.error)

    renderDock()
    openDock()
    typeAndSend('怎么投诉')

    const banner = await screen.findByTestId('assistant-error')
    expect(banner.dataset.errorKind).toBe(testCase.expectedKind)
    expect(banner.textContent).toContain(testCase.expectedText)
    // D7 红线:不出现原始 code / 堆栈 / 上游地址
    expect(banner.textContent).not.toContain('2001')
    expect(banner.textContent).not.toContain('2004')
    expect(banner.textContent).not.toContain('4003')
    expect(banner.textContent).not.toContain('5000')
    expect(banner.textContent).not.toMatch(/ApiError|at .+\.ts/)

    const retryButton = screen.queryByRole('button', { name: '重试' })
    expect(retryButton !== null, '重试按钮').toBe(testCase.retryButton)

    if (testCase.expectedKind === 'ai-unavailable') {
      expect(screen.getByTestId('assistant-human-entry').textContent).toBe('G-01 热线/工单')
    }

    if (testCase.redirectTo !== undefined) {
      await waitFor(() => expect(screen.getByTestId('location').textContent).toBe(testCase.redirectTo))
    }
  })
})

describe('AssistantDock · 快捷卡点击(tasks 5.2、spec「点击快捷卡发起对话或执行」)', () => {
  it('对话型快捷卡:operate 报 3006 时回退为按卡片文案发消息,结果进入同一消息流', async () => {
    listQuickActions.mockResolvedValue({ actions: quickActionsFor([Role.CONSUMER]) } as never)
    operate.mockRejectedValue(new ApiError('未找到可代做的操作', { kind: 'business', code: 3006 }))
    stubFetch(() =>
      closedSseResponse(
        sseDone({
          messageId: 'msg_quick_chat',
          sessionId: 'sess_quick',
          reply: '您的信用分是 92 分。',
          disclaimer: '平台助手生成,请以页面信息为准',
        }),
      ),
    )

    renderDock()
    openDock()
    fireEvent.click(await screen.findByTestId('assistant-quick-action-credit_quick'))

    await waitFor(() =>
      expect(screen.getByTestId('assistant-answer').textContent).toBe('您的信用分是 92 分。'),
    )
    // 先试代做,失败后回退到对话(不自造 intent 白名单)
    expect(operate).toHaveBeenCalledWith({ intent: 'credit_check' })
    expect(calls).toHaveLength(1)
    expect(sseBodyOf(calls[0])).toMatchObject({ message: '看看我的信用分', stream: true })
  })

  it('代做型快捷卡:operate 成功时本地交换入流,并带一张可跳转的 OPERATE 动作卡', async () => {
    usePermissionStore.setState({
      roles: [Role.MERCHANT],
      primaryRole: Role.MERCHANT,
      role: Role.MERCHANT,
    })
    listQuickActions.mockResolvedValue({ actions: quickActionsFor([Role.MERCHANT]) } as never)
    operate.mockResolvedValue({
      autoExecute: true,
      route: '/manage/products',
      highlight: '#btn-new-product',
      steps: [],
      disclaimer: '平台助手生成,请以页面信息为准',
    } as never)

    renderDock()
    openDock()
    fireEvent.click(await screen.findByTestId('assistant-quick-action-merchant_onboard'))

    await waitFor(() =>
      expect(screen.getByTestId('assistant-action-card').dataset.actionType).toBe('OPERATE'),
    )
    expect(operate).toHaveBeenCalledWith({ intent: 'merchant_onboard_how' })
    // 用户点击与代做结果都进入同一条消息流,且不经过 chat 请求
    expect(screen.getByTestId('assistant-question').textContent).toBe('怎么入驻建档')
    expect(screen.getByTestId('assistant-answer').textContent).toBe('已为您准备「怎么入驻建档」')
    expect(screen.getByTestId('assistant-action-navigate').textContent).toContain('商品上架管理')
    expect(calls).toHaveLength(0)
  })
})

describe('AssistantDock · 回答反馈(tasks 5.4、spec「回答反馈」)', () => {
  it('提交成功后该条消息显示已反馈,载荷用该条回答的 messageId', async () => {
    stubFetch(() =>
      closedSseResponse(
        sseDone({
          messageId: 'msg_feedback_target',
          sessionId: 'sess_feedback',
          reply: '投诉可直接在平台发起。',
          disclaimer: '平台助手生成,请以页面信息为准',
        }),
      ),
    )

    renderDock()
    openDock()
    typeAndSend('怎么投诉')
    await screen.findByTestId('assistant-answer')

    fireEvent.click(screen.getByTestId('assistant-feedback-useful'))

    await waitFor(() =>
      expect(screen.getByTestId('assistant-feedback-done').textContent).toContain('已反馈'),
    )
    expect(createFeedback).toHaveBeenCalledTimes(1)
    expect(createFeedback).toHaveBeenCalledWith({ messageId: 'msg_feedback_target', useful: true })
  })

  it('反馈失败时保留可重试操作,重试成功后转为已反馈', async () => {
    stubFetch(() =>
      closedSseResponse(
        sseDone({
          messageId: 'msg_feedback_retry',
          sessionId: 'sess_feedback_retry',
          reply: '投诉可直接在平台发起。',
          disclaimer: '平台助手生成,请以页面信息为准',
        }),
      ),
    )
    createFeedback
      .mockRejectedValueOnce(new Error('feedback 不可用'))
      .mockResolvedValueOnce({ status: 'RECEIVED' } as never)

    renderDock()
    openDock()
    typeAndSend('怎么投诉')
    await screen.findByTestId('assistant-answer')

    fireEvent.click(screen.getByTestId('assistant-feedback-useful'))
    await screen.findByTestId('assistant-feedback-error')
    expect(screen.queryByTestId('assistant-feedback-done')).toBeNull()

    fireEvent.click(screen.getByTestId('assistant-feedback-useful'))
    await waitFor(() =>
      expect(screen.getByTestId('assistant-feedback-done').textContent).toContain('已反馈'),
    )
    expect(createFeedback).toHaveBeenCalledTimes(2)
  })
})

describe('AssistantDock · 会话连续性(spec「会话连续性与清理」/ tasks 5.3)', () => {
  const NOW = new Date('2026-01-01T00:00:00.000Z')

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.setSystemTime(NOW)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  function seedSession(id: string, ageMs: number): void {
    window.sessionStorage.setItem(
      ASSIST_SESSION_STORAGE_KEY,
      JSON.stringify({ id, at: NOW.getTime() - ageMs }),
    )
  }

  it('30 分钟内刷新:复用同一 sessionId 发起请求', async () => {
    seedSession('sess_prev', 10 * 60 * 1000)
    stubFetch(() => closedSseResponse(sseDone({ ...DONE_REPLY, sessionId: 'sess_prev' })))

    renderDock()
    openDock()
    typeAndSend('继续上一个话题')

    await waitFor(() => expect(calls).toHaveLength(1))
    expect(sseBodyOf(calls[0])).toMatchObject({ sessionId: 'sess_prev' })
  })

  it('超过 30 分钟:不复用,并在挂载时删除过期载荷', async () => {
    seedSession('sess_prev', ASSIST_SESSION_TTL_MS + 60 * 1000)
    stubFetch(() => closedSseResponse(sseDone(DONE_REPLY)))

    renderDock()
    expect(window.sessionStorage.getItem(ASSIST_SESSION_STORAGE_KEY)).toBeNull()

    openDock()
    typeAndSend('新会话的问题')

    await waitFor(() => expect(calls).toHaveLength(1))
    expect(sseBodyOf(calls[0]).sessionId).toBeUndefined()
  })

  it('清空会话:消息清空、删除本地标识并调 removeSession', async () => {
    stubFetch(() => closedSseResponse(sseDone(DONE_REPLY)))
    renderDock()
    openDock()
    typeAndSend('怎么投诉')

    await waitFor(() => expect(screen.getByTestId('assistant-answer')).toBeTruthy())
    expect(window.sessionStorage.getItem(ASSIST_SESSION_STORAGE_KEY)).not.toBeNull()

    fireEvent.click(screen.getByTestId('assistant-clear'))

    await waitFor(() => expect(screen.getByTestId('assistant-empty-state')).toBeTruthy())
    expect(window.sessionStorage.getItem(ASSIST_SESSION_STORAGE_KEY)).toBeNull()
    expect(removeSession).toHaveBeenCalledTimes(1)
  })

  it('登出(角色集合清空):删除本地标识并调 removeSession', async () => {
    seedSession('sess_prev', 60 * 1000)
    renderDock()

    await act(async () => {
      usePermissionStore.setState({ roles: [], primaryRole: null, role: null })
      await Promise.resolve()
    })

    await waitFor(() => expect(removeSession).toHaveBeenCalled())
    expect(window.sessionStorage.getItem(ASSIST_SESSION_STORAGE_KEY)).toBeNull()
  })
})
