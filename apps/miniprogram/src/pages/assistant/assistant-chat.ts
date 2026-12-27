/**
 * 助手对话状态(任务 2.7;design.md D5「整段返回」)。
 *
 * - 一次 `POST /assist/chat`(缺省 `stream=false`)的完整应答只落成**一条**助手消息,
 *   不解析 SSE、不逐字追加;首字前的等待态由 `pending` 表达,页面据此显示「正在输入」;
 * - 错误文案统一走 `describeRequestError`(未认证与限流的分流由请求层负责);
 * - 会话号只在服务端返回后保存,后续对话携带同一个 `sessionId`(契约 `ChatRequest.sessionId`)。
 */

import { ref } from 'vue'
import type { Ref } from 'vue'
import { describeRequestError, request } from '../../request'
import type { RequestErrorCopy } from '../../request'
import type { ChatActionFrame } from './action-frame'

/** 「正在输入」= 请求已发出、应答未返回之间的等待态(spec「首字之前可感知」) */
export const TYPING_INDICATOR_TEXT = '正在输入'

/**
 * 契约 `Candidate`:对话内推荐的一条候选(字段对齐
 * `services/assist/docs/openapi.yaml#/components/schemas/Candidate`,含 v1.3.0 新增的
 * `reasonTraceIds`)。端侧只读展示,不重排、不改写理由。
 */
export interface ChatRecommendation {
  readonly itemId: string
  readonly name: string
  readonly category?: string
  readonly price: number
  readonly creditScore: number
  readonly traceComplete: boolean
  readonly reviewRate?: number
  readonly reasons: readonly string[]
  readonly reasonTraceIds?: readonly string[]
}

/**
 * 契约 `ChatReply` 中本页用到的字段(其它字段如 citations / suggestions 不参与跳转闭环)。
 *
 * `recommendations` 为契约 v1.3.0 新增的对话内推荐完整候选列表:仅规则推荐分支返回,
 * 其余分支不出现该键;推荐分支无候选时为空数组。页面直接渲染该字段的候选与理由,
 * 不再依赖动作帧 `params` 二次请求 AS-4(仅在应答缺该键时保留旧回退路径)。
 */
export interface ChatReplyPayload {
  readonly messageId: string
  readonly sessionId?: string
  readonly reply: string
  readonly intent?: string
  readonly actions?: readonly ChatActionFrame[]
  readonly recommendations?: readonly ChatRecommendation[]
  readonly disclaimer?: string
}

/** 一次对话请求的入参(不含 `stream`,由 `requestChat` 固定为 false) */
export interface ChatSenderPayload {
  readonly message: string
  readonly sessionId?: string
}

/** 对话发送函数:默认走统一请求层,单测可注入替身 */
export type ChatSender = (payload: ChatSenderPayload) => Promise<ChatReplyPayload>

/** 页面内的一条消息:用户问题或助手整段应答 */
export interface AssistantMessage {
  readonly id: string
  readonly role: 'user' | 'assistant'
  readonly text: string
  /** 识别出的意图键:动作帧缺 `route` 时用它调 `/assist/navigate` */
  readonly intent?: string
  readonly actions: readonly ChatActionFrame[]
  /**
   * 服务端 `ChatReply.recommendations` 原样带上的对话内推荐候选;
   * 仅当应答带该键时存在(空数组也保留,用于区分「推荐分支无候选」与「非推荐分支」)。
   */
  readonly recommendations?: readonly ChatRecommendation[]
  readonly disclaimer?: string
}

/** 对话控制器:页面只读这些状态并调用 `send` / `retry` */
export interface AssistantChat {
  readonly messages: Ref<AssistantMessage[]>
  readonly pending: Ref<boolean>
  readonly error: Ref<RequestErrorCopy | null>
  readonly sessionId: Ref<string | null>
  readonly send: (text: string) => Promise<void>
  readonly retry: () => Promise<void>
}

/**
 * 对话控制器的挂载点(任务 3.2):应答追加成一条助手消息后回调一次。
 *
 * 页面在应答未携带 `recommendations` 时回退到动作帧触发对话内推荐(`recommend.ts`);
 * 本回调**不参与**对话状态,抛错也不会改写已上屏的应答
 * (推荐失败 MUST NOT 影响对话,spec「推荐失败不影响对话」)。
 */
export interface AssistantChatOptions {
  readonly onReply?: (message: AssistantMessage) => void
}

/**
 * 真实对话请求:显式 `stream=false`(design.md D5:小程序首版不做流式),
 * 路径与请求体字段取自 `services/assist/docs/openapi.yaml#/assist/chat`。
 */
export const requestChat: ChatSender = (payload) =>
  request<ChatReplyPayload>('/assist/chat', {
    method: 'POST',
    body: { ...payload, stream: false },
  })

/** 构造对话控制器;`sendChat` 缺省走真实请求,单测注入替身即可不起网络 */
export const useAssistantChat = (
  sendChat: ChatSender = requestChat,
  options: AssistantChatOptions = {},
): AssistantChat => {
  const messages = ref<AssistantMessage[]>([])
  const pending = ref(false)
  const error = ref<RequestErrorCopy | null>(null)
  const sessionId = ref<string | null>(null)

  let messageSeq = 0
  let lastPrompt: string | null = null

  const nextMessageId = (role: AssistantMessage['role']): string => {
    messageSeq += 1
    return `${role}-${messageSeq}`
  }

  /**
   * 发送一次问题。
   * `appendUser=false` 只用于重试:重试复用上一条用户问题,不重复追加气泡。
   */
  const dispatch = async (text: string, appendUser: boolean): Promise<void> => {
    const content = text.trim()
    if (content === '' || pending.value) return

    pending.value = true
    error.value = null
    lastPrompt = content

    if (appendUser) {
      messages.value = [
        ...messages.value,
        { id: nextMessageId('user'), role: 'user', text: content, actions: [] },
      ]
    }

    try {
      const payload: ChatSenderPayload =
        sessionId.value === null
          ? { message: content }
          : { message: content, sessionId: sessionId.value }
      const reply = await sendChat(payload)

      if (typeof reply.sessionId === 'string' && reply.sessionId !== '') {
        sessionId.value = reply.sessionId
      }
      // 只有数组才算服务端确实下发了 recommendations;缺键或非法值按「未携带」处理
      const recommendations = Array.isArray(reply.recommendations)
        ? (reply.recommendations as readonly ChatRecommendation[])
        : undefined
      const assistantMessage: AssistantMessage = {
        id: nextMessageId('assistant'),
        role: 'assistant',
        text: reply.reply,
        intent: reply.intent,
        actions: reply.actions ?? [],
        recommendations,
        disclaimer: reply.disclaimer,
      }
      messages.value = [...messages.value, assistantMessage]
      // 应答已上屏后才通知页面(缺 recommendations 时的回退取数在回调里独立进行,失败只影响推荐区)
      options.onReply?.(assistantMessage)
    } catch (cause) {
      error.value = describeRequestError(cause)
    } finally {
      pending.value = false
    }
  }

  const send = (text: string): Promise<void> => dispatch(text, true)

  const retry = (): Promise<void> => {
    if (lastPrompt === null) return Promise.resolve()
    return dispatch(lastPrompt, false)
  }

  return { messages, pending, error, sessionId, send, retry }
}
