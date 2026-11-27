/**
 * 对话状态 reducer 单测(openspec/changes/add-assistant-dock tasks 3.1)。
 *
 * 覆盖 3.1 点名的六条迁移:发送、token 追加、done、error、stop、retry;
 * 另补本 reducer 自有的本地交换(local)与清空(clear),以及「未知动作原样返回」的兜底分支。
 */
import { describe, expect, it } from 'vitest'
import { chatReducer, initialChatState } from './chatReducer'
import type { ChatState } from './chatReducer'

const SEND = {
  type: 'send',
  userMessageId: 'u1',
  assistantMessageId: 'a1',
  text: '怎么投诉一家店?',
} as const

/** 发送后的基准态:多数用例从它继续推进 */
function afterSend(): ChatState {
  return chatReducer(initialChatState, SEND)
}

describe('chatReducer · 发送', () => {
  it('追加用户消息与空的助手占位消息,状态转 sending 并记住重试所需的输入', () => {
    const state = afterSend()

    expect(state.messages).toEqual([
      { id: 'u1', role: 'user', text: '怎么投诉一家店?' },
      { id: 'a1', role: 'assistant', text: '' },
    ])
    expect(state.status).toBe('sending')
    expect(state.error).toBeNull()
    expect(state.lastUserText).toBe('怎么投诉一家店?')
    expect(state.lastAssistantId).toBe('a1')
  })

  it('新一轮发送清空上一轮的动作卡与错误', () => {
    const previous: ChatState = {
      ...afterSend(),
      actions: [{ type: 'NAVIGATE', title: '上一轮动作卡', route: '/complain/create' }],
      error: { kind: 'network', message: '网络连接不稳定,请检查网络后重试。' },
    }

    const state = chatReducer(previous, { ...SEND, userMessageId: 'u2', assistantMessageId: 'a2' })

    expect(state.actions).toEqual([])
    expect(state.error).toBeNull()
    expect(state.messages).toHaveLength(4)
  })
})

describe('chatReducer · token 追加', () => {
  it('按到达顺序追加到同一条助手消息,状态转 streaming', () => {
    const first = chatReducer(afterSend(), { type: 'token', messageId: 'a1', text: '已为您' })
    const second = chatReducer(first, { type: 'token', messageId: 'a1', text: '找到投诉入口。' })

    expect(second.messages[1]?.text).toBe('已为您找到投诉入口。')
    expect(second.status).toBe('streaming')
    // 用户消息不受影响
    expect(second.messages[0]?.text).toBe('怎么投诉一家店?')
  })

  it('找不到目标消息时原样返回,不新增幽灵消息', () => {
    const state = chatReducer(afterSend(), { type: 'token', messageId: 'nope', text: 'x' })

    expect(state.messages).toHaveLength(2)
    expect(state.messages[1]?.text).toBe('')
  })
})

describe('chatReducer · action 帧收集', () => {
  it('按到达顺序收集动作卡,不改消息与状态', () => {
    const action = { type: 'NAVIGATE', title: '已为您找到「我要投诉」', route: '/complain/create' } as const
    const state = chatReducer(afterSend(), { type: 'action', action })

    expect(state.actions).toEqual([action])
    expect(state.status).toBe('sending')
  })
})

describe('chatReducer · done', () => {
  it('用完整 reply 校正流式期间的分段文本,并补齐 messageId / 引用 / 动作卡', () => {
    const streamed = chatReducer(afterSend(), { type: 'token', messageId: 'a1', text: '已为您找到投' })
    const state = chatReducer(streamed, {
      type: 'done',
      messageId: 'a1',
      reply: {
        text: '已为您找到「我要投诉」,点击直达。',
        messageId: 'msg_1',
        citations: [{ source: '投诉直达流程 D-02', title: '投诉直达' }],
        actions: [{ type: 'NAVIGATE', title: '已为您找到「我要投诉」', route: '/complain/create' }],
      },
    })

    expect(state.messages[1]).toMatchObject({
      id: 'a1',
      role: 'assistant',
      text: '已为您找到「我要投诉」,点击直达。',
      messageId: 'msg_1',
      citations: [{ source: '投诉直达流程 D-02', title: '投诉直达' }],
    })
    expect(state.actions).toEqual([
      { type: 'NAVIGATE', title: '已为您找到「我要投诉」', route: '/complain/create' },
    ])
    expect(state.status).toBe('idle')
    expect(state.error).toBeNull()
  })

  it('done 没有 actions 时保留流式期间收集的分帧', () => {
    const action = { type: 'CLARIFY', title: '想了解哪类投诉?' } as const
    const withAction = chatReducer(afterSend(), { type: 'action', action })
    const state = chatReducer(withAction, {
      type: 'done',
      messageId: 'a1',
      reply: { text: '请补充信息。' },
    })

    expect(state.actions).toEqual([action])
  })
})

describe('chatReducer · error', () => {
  it('错误态保留已到达文本并写入 UiError(不含业务码)', () => {
    const streamed = chatReducer(afterSend(), { type: 'token', messageId: 'a1', text: '半截回复' })
    const error = { kind: 'network', message: '网络连接不稳定,请检查网络后重试。' } as const
    const state = chatReducer(streamed, { type: 'error', error })

    expect(state.status).toBe('error')
    expect(state.error).toEqual(error)
    expect(state.messages[1]?.text).toBe('半截回复')
  })
})

describe('chatReducer · stop', () => {
  it('停止只把状态拉回 idle:已到达文本留在消息里,不产生错误', () => {
    const streamed = chatReducer(afterSend(), { type: 'token', messageId: 'a1', text: '已为您' })
    const state = chatReducer(streamed, { type: 'stop' })

    expect(state.status).toBe('idle')
    expect(state.error).toBeNull()
    expect(state.messages[1]?.text).toBe('已为您')
  })
})

describe('chatReducer · retry', () => {
  it('清空失败那条助手消息并回到 sending,保留用户消息与 lastUserText', () => {
    const failed = chatReducer(afterSend(), {
      type: 'error',
      error: { kind: 'generic', message: '助手暂时无法回答,请稍后重试。' },
    })
    const state = chatReducer(failed, { type: 'retry', messageId: 'a1' })

    expect(state.status).toBe('sending')
    expect(state.error).toBeNull()
    expect(state.messages[1]?.text).toBe('')
    expect(state.messages[0]?.text).toBe('怎么投诉一家店?')
    expect(state.lastUserText).toBe('怎么投诉一家店?')
    expect(state.lastAssistantId).toBe('a1')
  })
})

describe('chatReducer · 本地交换与清空', () => {
  it('local 直接把结果入流(带用户文本时先落一条用户消息),不改 lastUserText', () => {
    const state = chatReducer(afterSend(), {
      type: 'local',
      userMessageId: 'u2',
      assistantMessageId: 'a2',
      userText: '附近的投诉点',
      reply: '已为您打开快捷操作。',
      actions: [{ type: 'OPERATE', title: '提交投诉' }],
    })

    expect(state.messages).toHaveLength(4)
    expect(state.messages[2]).toEqual({ id: 'u2', role: 'user', text: '附近的投诉点' })
    expect(state.messages[3]).toMatchObject({ id: 'a2', role: 'assistant', text: '已为您打开快捷操作。' })
    expect(state.actions).toEqual([{ type: 'OPERATE', title: '提交投诉' }])
    expect(state.lastUserText).toBe('怎么投诉一家店?')
  })

  it('local 未给用户文本时只落助手消息', () => {
    const state = chatReducer(initialChatState, {
      type: 'local',
      userMessageId: 'u9',
      assistantMessageId: 'a9',
      reply: '已为您打开快捷操作。',
    })

    expect(state.messages).toEqual([{ id: 'a9', role: 'assistant', text: '已为您打开快捷操作。' }])
  })

  it('clear 把所有字段归零', () => {
    const state = chatReducer(afterSend(), { type: 'clear' })

    expect(state).toEqual(initialChatState)
  })

  it('未知动作原样返回(向前兼容)', () => {
    const base = afterSend()
    // 故意绕过联合类型模拟未来新增动作
    const state = chatReducer(base, { type: 'unknown' } as unknown as Parameters<typeof chatReducer>[1])

    expect(state).toBe(base)
  })
})