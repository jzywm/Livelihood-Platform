/**
 * 对话编排 hook 单测(openspec/changes/add-assistant-dock tasks 3.1~3.3、5.3)。
 *
 * 这里只替换 `assist` 命名空间下的三个端点函数(`streamAssistChat` / `chat` / `removeSession`),
 * `ApiError` 等其余导出保持真实实现——断言的是 hook 的编排(逐段追加、一次回退、取消、
 * 会话写入与清空),而不是传输层。真实 `streamAssistChat` + 可控 `ReadableStream` 的
 * 端到端组件用例在 `AssistantDock.test.tsx`(3.2 的验收口径)。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { ApiError } from '@minsheng/api-client'
import type { ApiErrorKind } from '@minsheng/api-client'
import { useAssistChat } from './useAssistChat'
import { ASSIST_SESSION_STORAGE_KEY } from './useAssistSession'

vi.mock('@minsheng/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@minsheng/api-client')>()
  return {
    ...actual,
    assist: {
      ...actual.assist,
      streamAssistChat: vi.fn(),
      chat: vi.fn(),
      removeSession: vi.fn(),
    },
  }
})

// 必须放在 vi.mock 之后:拿到的是被替换后的 mock 函数
import { assist } from '@minsheng/api-client'

const streamAssistChat = vi.mocked(assist.streamAssistChat)
const chat = vi.mocked(assist.chat)
const removeSession = vi.mocked(assist.removeSession)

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

function withCode(code: number, kind: ApiErrorKind): ApiError {
  return new ApiError('内部依赖失败', { kind, code, status: 200 })
}

beforeEach(() => {
  window.sessionStorage.clear()
  streamAssistChat.mockReset()
  chat.mockReset()
  removeSession.mockReset()
  removeSession.mockResolvedValue({ status: 'DELETED' } as never)
})

afterEach(() => {
  window.sessionStorage.clear()
  vi.useRealTimers()
})

describe('useAssistChat · 发送与流式追加', () => {
  it('空输入不发请求', async () => {
    const { result } = renderHook(() => useAssistChat())

    await act(async () => {
      await result.current.send('   ')
    })

    expect(streamAssistChat).not.toHaveBeenCalled()
    expect(result.current.messages).toHaveLength(0)
  })

  it('token 逐段追加,action 收集,done 用完整 reply 校正并回到 idle', async () => {
    streamAssistChat.mockImplementation(async (_body, options) => {
      options?.onEvent?.({ type: 'token', text: '已为您找到' })
      options?.onEvent?.({ type: 'token', text: '「我要投诉」' })
      options?.onEvent?.({ type: 'action', action: { type: 'NAVIGATE', title: '去投诉', route: '/complain/create' } })
      return DONE_REPLY
    })

    const { result } = renderHook(() => useAssistChat())
    await act(async () => {
      await result.current.send('怎么投诉')
    })

    expect(result.current.status).toBe('idle')
    expect(result.current.messages).toHaveLength(2)
    expect(result.current.messages[0]).toMatchObject({ role: 'user', text: '怎么投诉' })
    expect(result.current.messages[1]?.text).toBe(DONE_REPLY.reply)
    expect(result.current.messages[1]?.messageId).toBe('msg_1')
    // done 没有 actions 时保留流式期间收集的分帧
    expect(result.current.actions).toEqual([{ type: 'NAVIGATE', title: '去投诉', route: '/complain/create' }])
  })

  it('done 后把 sessionId 写入 sessionStorage(带时间戳)', async () => {
    streamAssistChat.mockResolvedValue(DONE_REPLY)

    const { result } = renderHook(() => useAssistChat())
    await act(async () => {
      await result.current.send('怎么投诉')
    })

    expect(result.current.sessionId).toBe('sess_1')
    const stored = JSON.parse(window.sessionStorage.getItem(ASSIST_SESSION_STORAGE_KEY) ?? 'null')
    expect(stored).toMatchObject({ id: 'sess_1' })
    expect(typeof stored.at).toBe('number')
  })

  it('已存在的会话号随请求下发(刷新后续接同一会话)', async () => {
    window.sessionStorage.setItem(
      ASSIST_SESSION_STORAGE_KEY,
      JSON.stringify({ id: 'sess_hydrated', at: Date.now() }),
    )
    streamAssistChat.mockResolvedValue({ ...DONE_REPLY, sessionId: 'sess_hydrated' })

    const { result } = renderHook(() => useAssistChat())
    await act(async () => {
      await result.current.send('继续上一个话题')
    })

    expect(streamAssistChat.mock.calls[0]?.[0]).toMatchObject({
      message: '继续上一个话题',
      sessionId: 'sess_hydrated',
      stream: true,
    })
  })
})

describe('useAssistChat · 断流回退(只回退一次)', () => {
  it('流失败后回退一次非流式请求,成功则补全同一条消息', async () => {
    streamAssistChat.mockImplementation(async (_body, options) => {
      options?.onEvent?.({ type: 'token', text: '半截' })
      throw new ApiError('SSE 流在 done 帧前结束', { kind: 'network' })
    })
    chat.mockResolvedValue(FALLBACK_REPLY)

    const { result } = renderHook(() => useAssistChat())
    await act(async () => {
      await result.current.send('怎么投诉')
    })

    expect(chat).toHaveBeenCalledTimes(1)
    expect(chat.mock.calls[0]?.[0]).toMatchObject({ message: '怎么投诉', stream: false })
    expect(result.current.status).toBe('idle')
    expect(result.current.error).toBeNull()
    expect(result.current.messages).toHaveLength(2)
    expect(result.current.messages[1]?.text).toBe(FALLBACK_REPLY.reply)
    expect(result.current.messages[1]?.messageId).toBe('msg_2')
  })

  it('回退也失败才进入错误态,且只回退一次', async () => {
    streamAssistChat.mockRejectedValue(new ApiError('SSE 断流', { kind: 'network' }))
    chat.mockRejectedValue(withCode(5000, 'business'))

    const { result } = renderHook(() => useAssistChat())
    await act(async () => {
      await result.current.send('怎么投诉')
    })

    expect(chat).toHaveBeenCalledTimes(1)
    expect(result.current.status).toBe('error')
    expect(result.current.error?.kind).toBe('network')
    expect(result.current.error?.message).not.toContain('5000')
  })
})

describe('useAssistChat · 停止', () => {
  it('停止调用 abort,不产生错误气泡,状态回 idle', async () => {
    let aborted = false
    streamAssistChat.mockImplementation(
      (_body, options) =>
        new Promise((_resolve, reject) => {
          options?.signal?.addEventListener('abort', () => {
            aborted = true
            reject(new ApiError('请求已取消', { kind: 'network' }))
          })
        }),
    )

    const { result } = renderHook(() => useAssistChat())
    act(() => {
      void result.current.send('怎么投诉')
    })
    await waitFor(() => expect(result.current.status).toBe('sending'))

    act(() => {
      result.current.stop()
    })

    expect(aborted).toBe(true)
    expect(result.current.status).toBe('idle')
    expect(result.current.error).toBeNull()
    // 取消不触发回退
    expect(chat).not.toHaveBeenCalled()
  })
})

describe('useAssistChat · 重试', () => {
  it('失败后重试复用上一次输入与同一条助手消息', async () => {
    streamAssistChat.mockRejectedValue(new ApiError('SSE 断流', { kind: 'network' }))
    chat.mockRejectedValue(withCode(5000, 'business'))

    const { result } = renderHook(() => useAssistChat())
    await act(async () => {
      await result.current.send('怎么投诉')
    })
    expect(result.current.status).toBe('error')

    chat.mockResolvedValue(FALLBACK_REPLY)
    await act(async () => {
      await result.current.retry()
    })

    expect(result.current.status).toBe('idle')
    expect(result.current.error).toBeNull()
    expect(result.current.messages).toHaveLength(2)
    expect(result.current.messages[1]?.text).toBe(FALLBACK_REPLY.reply)
    expect(streamAssistChat.mock.calls[1]?.[0]).toMatchObject({ message: '怎么投诉' })
  })

  it('没有失败过的输入时 retry 不发请求', async () => {
    const { result } = renderHook(() => useAssistChat())

    await act(async () => {
      await result.current.retry()
    })

    expect(streamAssistChat).not.toHaveBeenCalled()
    expect(chat).not.toHaveBeenCalled()
  })
})

describe('useAssistChat · 清空会话', () => {
  it('clear 清空消息、错误、会话号与本地载荷,并调 removeSession', async () => {
    streamAssistChat.mockResolvedValue(DONE_REPLY)
    const { result } = renderHook(() => useAssistChat())
    await act(async () => {
      await result.current.send('怎么投诉')
    })
    expect(result.current.messages).toHaveLength(2)

    await act(async () => {
      await result.current.clear()
    })

    expect(result.current.messages).toEqual([])
    expect(result.current.actions).toEqual([])
    expect(result.current.error).toBeNull()
    expect(result.current.sessionId).toBeNull()
    expect(window.sessionStorage.getItem(ASSIST_SESSION_STORAGE_KEY)).toBeNull()
    expect(removeSession).toHaveBeenCalledTimes(1)
  })

  it('removeSession 失败也要清本地(不因服务端失败留下会话)', async () => {
    streamAssistChat.mockResolvedValue(DONE_REPLY)
    removeSession.mockRejectedValue(new ApiError('网关不可用', { kind: 'http', status: 502 }))
    const { result } = renderHook(() => useAssistChat())
    await act(async () => {
      await result.current.send('怎么投诉')
    })

    await act(async () => {
      await result.current.clear()
    })

    expect(result.current.messages).toEqual([])
    expect(result.current.sessionId).toBeNull()
    expect(window.sessionStorage.getItem(ASSIST_SESSION_STORAGE_KEY)).toBeNull()
  })
})

describe('useAssistChat · 本地交换', () => {
  it('pushLocalExchange 直接入流,不发请求', () => {
    const { result } = renderHook(() => useAssistChat())

    act(() => {
      result.current.pushLocalExchange({
        userText: '附近的投诉点',
        reply: '已为您打开快捷操作。',
        actions: [{ type: 'OPERATE', title: '提交投诉' }],
      })
    })

    expect(streamAssistChat).not.toHaveBeenCalled()
    expect(result.current.messages.map((message) => message.text)).toEqual([
      '附近的投诉点',
      '已为您打开快捷操作。',
    ])
    expect(result.current.actions).toEqual([{ type: 'OPERATE', title: '提交投诉' }])
  })
})