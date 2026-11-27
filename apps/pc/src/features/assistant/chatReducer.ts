/**
 * 对话状态 reducer(openspec/changes/add-assistant-dock tasks 3.1、design.md D3)。
 *
 * 为什么用 reducer 而不是在 `AssistantDock` 里散放多个 `useState`:
 * 一次对话有「发送 → 逐段追加 → 完成校正 → 失败 / 停止 → 重试」多条交错的状态迁移,
 * 分散写会在 token 与 done 竞态时产生半截消息;收敛成纯函数后,每条迁移都能单测(3.1)。
 *
 * 边界(D3):
 * - 只在内存里持有消息与动作卡,**不写任何浏览器持久化存储**(会话只存 `sessionId`);
 * - 不发起请求、不读环境:发送/停止/重试的编排在 `useAssistChat`。
 */
import type { AssistAction, ChatMessage, ChatStatus, UiError } from './types'

/** 一条完整回复的界面投影(`done` 帧 / 非流式 JSON 应答共用的收窄形态) */
export interface ChatReplyPayload {
  /** 完整回复文本:流式过程中已到达的分段由它校正(3.2「done 用完整 reply 校正」) */
  text: string
  /** 契约 `ChatReply.messageId`(反馈用) */
  messageId?: string
  citations?: { source: string; title: string }[]
  actions?: AssistAction[]
}

export interface ChatState {
  messages: ChatMessage[]
  /** 本轮对话收集到的动作卡(SSE `action` 帧与 `done.actions` 的并集由 `done` 校正) */
  actions: AssistAction[]
  status: ChatStatus
  error: UiError | null
  /** 最近一次用户输入:重试时原样重发(3.1 的 retry) */
  lastUserText: string | null
  /** 最近一条助手消息的界面 id:流式追加与失败回退都补到同一条消息(3.3) */
  lastAssistantId: string | null
}

export type ChatReducerAction =
  | {
      type: 'send'
      userMessageId: string
      assistantMessageId: string
      text: string
    }
  | { type: 'token'; messageId: string; text: string }
  | { type: 'action'; action: AssistAction }
  | { type: 'done'; messageId: string; reply: ChatReplyPayload }
  | { type: 'error'; error: UiError }
  | { type: 'stop' }
  | { type: 'retry'; messageId: string }
  | {
      type: 'local'
      userMessageId: string
      assistantMessageId: string
      userText?: string
      reply: string
      actions?: AssistAction[]
    }
  | { type: 'clear' }

/** 初始态:四条状态字段 + 两条重试所需的记认字段 */
export const initialChatState: ChatState = {
  messages: [],
  actions: [],
  status: 'idle',
  error: null,
  lastUserText: null,
  lastAssistantId: null,
}

/** 替换某条消息的不可变写法;找不到时原样返回(避免出现重复 id 的幽灵消息) */
function patchMessage(
  messages: ChatMessage[],
  messageId: string,
  patch: (message: ChatMessage) => ChatMessage,
): ChatMessage[] {
  return messages.map((message) => (message.id === messageId ? patch(message) : message))
}

export function chatReducer(state: ChatState, action: ChatReducerAction): ChatState {
  switch (action.type) {
    // 发送:用户消息落流 + 一条空的助手占位消息;本轮动作卡从零开始
    case 'send':
      return {
        ...state,
        messages: [
          ...state.messages,
          { id: action.userMessageId, role: 'user', text: action.text },
          { id: action.assistantMessageId, role: 'assistant', text: '' },
        ],
        actions: [],
        status: 'sending',
        error: null,
        lastUserText: action.text,
        lastAssistantId: action.assistantMessageId,
      }

    // token 帧:按到达顺序追加到同一条助手消息,状态切到 streaming
    case 'token':
      return {
        ...state,
        messages: patchMessage(state.messages, action.messageId, (message) => ({
          ...message,
          text: message.text + action.text,
        })),
        status: 'streaming',
      }

    // action 帧:只收集,不渲染(G5 的 ActionCards 消费),同一轮内按到达顺序追加
    case 'action':
      return { ...state, actions: [...state.actions, action.action] }

    // done 帧:用完整 reply 校正文本(流式期间的分段可能缺尾),并补齐反馈与引用所需字段
    case 'done':
      return {
        ...state,
        messages: patchMessage(state.messages, action.messageId, (message) => ({
          ...message,
          text: action.reply.text,
          ...(action.reply.messageId === undefined ? {} : { messageId: action.reply.messageId }),
          ...(action.reply.citations === undefined ? {} : { citations: action.reply.citations }),
          ...(action.reply.actions === undefined ? {} : { actions: action.reply.actions }),
        })),
        // done 帧的 actions 是权威集合;没有时才保留流式期间收集的分帧
        actions: action.reply.actions ?? state.actions,
        status: 'idle',
        error: null,
      }

    // 失败:保留已到达的文本(回退成功时会被 done 补全),状态转 error 交给界面提示
    case 'error':
      return { ...state, status: 'error', error: action.error }

    // 停止:取消不产生错误气泡,已到达的部分留在消息里
    case 'stop':
      return { ...state, status: 'idle' }

    // 重试:把失败那条助手消息清空并回到 sending,由调用方用 lastUserText 重发
    case 'retry':
      return {
        ...state,
        messages: patchMessage(state.messages, action.messageId, (message) => ({
          ...message,
          text: '',
        })),
        status: 'sending',
        error: null,
        lastAssistantId: action.messageId,
      }

    // 本地交换(G5 的快捷卡结果直接入流):不经过网络,也不改 lastUserText(不可重试)
    case 'local': {
      const userMessages: ChatMessage[] =
        action.userText === undefined || action.userText.trim() === ''
          ? []
          : [{ id: action.userMessageId, role: 'user', text: action.userText }]
      return {
        ...state,
        messages: [
          ...state.messages,
          ...userMessages,
          {
            id: action.assistantMessageId,
            role: 'assistant',
            text: action.reply,
            ...(action.actions === undefined ? {} : { actions: action.actions }),
          },
        ],
        actions: action.actions ?? state.actions,
        status: 'idle',
        error: null,
        lastAssistantId: action.assistantMessageId,
      }
    }

    // 清空会话:消息、动作卡、错误与重试记认全部归零(本地会话标识由 useAssistSession 删)
    case 'clear':
      return initialChatState

    default:
      return state
  }
}