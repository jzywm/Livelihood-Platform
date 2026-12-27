/**
 * 对话编排 hook(openspec/changes/add-assistant-dock tasks 3.1~3.3、5.3)。
 *
 * 分工:
 * - `chatReducer` 管状态迁移(纯函数,单测见 `chatReducer.test.ts`);
 * - 本 hook 管副作用:SSE 流式调用、失败后的一次 JSON 回退、取消、会话标识写入与清空。
 *
 * 流式与降级(design.md D2、tasks 3.2/3.3):
 * - `streamAssistChat({ message, sessionId, stream: true }, { signal, onEvent })`;
 * - `token` 逐段追加、`action` 收集、`done` 用完整 `reply` 校正同一条消息;
 * - 流失败(含 `error` 帧、断流、非 2xx)后**只回退一次** `assist.chat({ stream: false })`,
 *   成功则把完整回复补进同一条消息;再失败才进入错误态(`toUiError`);
 * - 取消(用户点停止)不产生错误气泡、也不触发回退。
 */
import { useCallback, useEffect, useReducer, useRef } from 'react'
import { assist } from '@minsheng/api-client'
import { chatReducer, initialChatState } from './chatReducer'
import type { ChatReplyPayload } from './chatReducer'
import { toUiError } from './errorMessages'
import type { AssistAction, ChatMessage, ChatStatus, UiError } from './types'
import { useAssistSession } from './useAssistSession'

export interface UseAssistChatResult {
  messages: ChatMessage[]
  actions: AssistAction[]
  status: ChatStatus
  error: UiError | null
  sessionId: string | null
  send(text: string): Promise<void>
  stop(): void
  retry(): Promise<void>
  clear(): Promise<void>
  /** 本地交换入流(G5 的快捷卡 / 代做结果):不经过网络,不可重试 */
  pushLocalExchange(input: { userText?: string; reply: string; actions?: AssistAction[] }): void
}

/** 界面内消息 id 序号(只用做 React key 与消息定位,不用作契约 messageId) */
let messageSequence = 0

function nextMessageId(prefix: 'u' | 'a'): string {
  messageSequence += 1
  return `${prefix}-${Date.now().toString(36)}-${messageSequence}`
}

/** 契约 `ChatAction` → 界面动作卡(字段收窄,不复制 DTO) */
function toAssistAction(action: {
  type: AssistAction['type']
  title: string
  route?: string
  needConfirm?: boolean
  params?: AssistAction['params']
}): AssistAction {
  return {
    type: action.type,
    title: action.title,
    ...(action.route === undefined ? {} : { route: action.route }),
    ...(action.needConfirm === undefined ? {} : { needConfirm: action.needConfirm }),
    ...(action.params === undefined ? {} : { params: action.params }),
  }
}

/** 契约 `ChatReply` → reducer 的收窄载荷;`citations.title` 缺省时用 source 兜底展示 */
function toReplyPayload(reply: {
  reply: string
  messageId: string
  citations?: { source: string; title?: string }[]
  actions?: {
    type: AssistAction['type']
    title: string
    route?: string
    needConfirm?: boolean
    params?: AssistAction['params']
  }[]
}): ChatReplyPayload {
  return {
    text: reply.reply,
    messageId: reply.messageId,
    ...(reply.citations === undefined
      ? {}
      : {
          citations: reply.citations.map((citation) => ({
            source: citation.source,
            title: citation.title ?? citation.source,
          })),
        }),
    ...(reply.actions === undefined ? {} : { actions: reply.actions.map(toAssistAction) }),
  }
}

export function useAssistChat(): UseAssistChatResult {
  const [state, dispatch] = useReducer(chatReducer, initialChatState)
  const { sessionId, remember, forget } = useAssistSession()

  // 供异步回调读最新会话号:闭包捕获的是发起那一刻的会话,不能在 await 之后读旧值
  const sessionIdRef = useRef<string | null>(sessionId)
  useEffect(() => {
    sessionIdRef.current = sessionId
  }, [sessionId])

  /** 当前在途请求的取消句柄(同时用于停止与清空) */
  const abortRef = useRef<AbortController | null>(null)
  /** 在途标记:先于 React 重渲染生效,发送按钮的 disabled 之外再加一道去重 */
  const busyRef = useRef(false)
  /** 本次运行的序号:取消 / 重试 / 清空后,旧请求的迟到回调一律丢弃 */
  const runIdRef = useRef(0)
  const lastUserTextRef = useRef<string | null>(null)
  const lastAssistantIdRef = useRef<string | null>(null)

  const rememberSession = useCallback(
    (id: string | undefined): void => {
      if (id !== undefined && id !== '') remember(id)
    },
    [remember],
  )

  /** 一次对话请求:先流式,失败回退一次非流式,再失败转错误态 */
  const run = useCallback(
    async (text: string, assistantMessageId: string): Promise<void> => {
      runIdRef.current += 1
      const runId = runIdRef.current
      busyRef.current = true
      const isCurrent = (): boolean => runIdRef.current === runId

      const controller = new AbortController()
      abortRef.current = controller

      const streamBody = (): { message: string; sessionId?: string } => {
        const current = sessionIdRef.current
        return current === null ? { message: text } : { message: text, sessionId: current }
      }

      try {
        try {
          const reply = await assist.streamAssistChat(
            { ...streamBody(), stream: true },
            {
              signal: controller.signal,
              onEvent: (event) => {
                if (!isCurrent()) return
                if (event.type === 'token') {
                  dispatch({ type: 'token', messageId: assistantMessageId, text: event.text })
                    return
                }
                if (event.type === 'action') {
                  dispatch({ type: 'action', action: toAssistAction(event.action) })
                }
              },
            },
          )
          if (!isCurrent()) return
          dispatch({ type: 'done', messageId: assistantMessageId, reply: toReplyPayload(reply) })
          rememberSession(reply.sessionId)
          return
        } catch (streamError) {
          // 取消:停止 / 清空已经改过状态,这里既不上报错误也不回退(D2「回退只做一次」的前提)
          if (!isCurrent() || controller.signal.aborted) return
          // 断流 / error 帧 / 非 2xx:交给下面的一次 JSON 回退;原始错误不展示给用户
          void streamError
        }

        // 回退:只做一次,成功则补全同一条消息(3.3)
        const fallback = await assist.chat({ ...streamBody(), stream: false })
        if (!isCurrent()) return
        dispatch({ type: 'done', messageId: assistantMessageId, reply: toReplyPayload(fallback) })
        rememberSession(fallback.sessionId)
      } catch (fallbackError) {
        if (!isCurrent()) return
        // 业务码 → 用户可行动的错误态;原始 code / 堆栈不出界面(design.md D7)
        dispatch({ type: 'error', error: toUiError(fallbackError) })
      } finally {
        if (isCurrent()) {
          busyRef.current = false
          abortRef.current = null
        }
      }
    },
    [rememberSession],
  )

  const send = useCallback(
    async (text: string): Promise<void> => {
      const trimmed = text.trim()
      if (trimmed === '' || busyRef.current) return
      const userMessageId = nextMessageId('u')
      const assistantMessageId = nextMessageId('a')
      lastUserTextRef.current = trimmed
      lastAssistantIdRef.current = assistantMessageId
      dispatch({ type: 'send', userMessageId, assistantMessageId, text: trimmed })
      await run(trimmed, assistantMessageId)
    },
    [run],
  )

  const stop = useCallback((): void => {
    // 先让在途请求失效,再 abort:避免取消后仍走回退或误报错误气泡
    runIdRef.current += 1
    busyRef.current = false
    abortRef.current?.abort()
    abortRef.current = null
    dispatch({ type: 'stop' })
  }, [])

  const retry = useCallback(async (): Promise<void> => {
    const text = lastUserTextRef.current
    const assistantMessageId = lastAssistantIdRef.current
    if (text === null || assistantMessageId === null || busyRef.current) return
    dispatch({ type: 'retry', messageId: assistantMessageId })
    await run(text, assistantMessageId)
  }, [run])

  const clear = useCallback(async (): Promise<void> => {
    runIdRef.current += 1
    busyRef.current = false
    abortRef.current?.abort()
    abortRef.current = null
    lastUserTextRef.current = null
    lastAssistantIdRef.current = null
    dispatch({ type: 'clear' })
    forget()
    try {
      await assist.removeSession()
    } catch {
      // 服务端清理失败也要清本地(5.3 的验收口径):本地标识已删,界面已空
    }
  }, [forget])

  const pushLocalExchange = useCallback(
    (input: { userText?: string; reply: string; actions?: AssistAction[] }): void => {
      dispatch({
        type: 'local',
        userMessageId: nextMessageId('u'),
        assistantMessageId: nextMessageId('a'),
        ...(input.userText === undefined ? {} : { userText: input.userText }),
        reply: input.reply,
        ...(input.actions === undefined ? {} : { actions: input.actions }),
      })
    },
    [],
  )

  return {
    messages: state.messages,
    actions: state.actions,
    status: state.status,
    error: state.error,
    sessionId,
    send,
    stop,
    retry,
    clear,
    pushLocalExchange,
  }
}
