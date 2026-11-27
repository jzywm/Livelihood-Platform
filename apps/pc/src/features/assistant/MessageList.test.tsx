/**
 * 消息流单测(openspec/changes/add-assistant-dock tasks 3.4、design.md D6)。
 *
 * 三条渲染红线:D6 纯文本(不解析 HTML / Markdown、链接不自动可点击)、
 * spec「流式回复可被播报」(只有流式那条消息带 `aria-live="polite"`)、
 * 引用只作来源标签、反馈槽由 G5 注入。
 */
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { MessageList } from './MessageList'
import type { ChatMessage } from './types'

/**
 * 卸载上个用例的渲染结果。本仓库未开 vitest `globals`,RTL 的自动 cleanup 不会注册,
 * 不手动清理时前几个用例的 DOM 会留在 `document.body` 里,`getByTestId` 会因
 * 命中多个同名节点而报 "Found multiple elements"(与组件实现无关)。
 */
afterEach(() => {
  cleanup()
})

const userMessage: ChatMessage = { id: 'u1', role: 'user', text: '怎么投诉一家店?' }

function assistant(text: string, extra: Partial<ChatMessage> = {}): ChatMessage {
  return { id: 'a1', role: 'assistant', text, ...extra }
}

describe('MessageList · 纯文本渲染(D6)', () => {
  it('保留换行:文本按原样呈现,不折叠成一行', () => {
    render(<MessageList messages={[assistant('第一步:选商户\n第二步:选类别')]} />)

    const answer = screen.getByTestId('assistant-answer')
    expect(answer.textContent).toBe('第一步:选商户\n第二步:选类别')
    expect(answer.style.whiteSpace).toBe('pre-wrap')
  })

  it('注入的 <script> 只当文本,不生成脚本节点、不走 dangerouslySetInnerHTML', () => {
    const payload = '<script>window.__pwned = true</script>'
    const { container } = render(<MessageList messages={[assistant(payload)]} />)

    expect(container.querySelector('script')).toBeNull()
    expect(screen.getByTestId('assistant-answer').textContent).toBe(payload)
    expect((window as unknown as { __pwned?: boolean }).__pwned).toBeUndefined()
  })

  it('**bold** 与 Markdown 语法按字面量呈现,不生成 <strong> / <em>', () => {
    const payload = '**加粗** 与 `代码` 与 [链接](https://example.com)'
    const { container } = render(<MessageList messages={[assistant(payload)]} />)

    expect(container.querySelector('strong')).toBeNull()
    expect(container.querySelector('code')).toBeNull()
    expect(screen.getByTestId('assistant-answer').textContent).toBe(payload)
  })

  it('链接不自动可点击:不出 <a>,role=link 查不到', () => {
    const { container } = render(
      <MessageList messages={[assistant('详见 https://example.com/complain')]} />,
    )

    expect(container.querySelector('a')).toBeNull()
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.getByTestId('assistant-answer').textContent).toBe('详见 https://example.com/complain')
  })
})

describe('MessageList · 播报(spec「流式回复可被播报」)', () => {
  it('只有 streamingId 命中的消息带 aria-live="polite",历史消息不带', () => {
    const { container } = render(
      <MessageList
        messages={[
          userMessage,
          { ...assistant('上一轮已完成的回答'), id: 'a1', messageId: 'msg_1' },
          { ...assistant('正在到达的'), id: 'a2' },
        ]}
        streamingId="a2"
      />,
    )

    const liveRegions = container.querySelectorAll('[aria-live="polite"]')
    expect(liveRegions).toHaveLength(1)
    expect(liveRegions[0]?.textContent).toBe('正在到达的')
    expect(liveRegions[0]?.getAttribute('aria-atomic')).toBe('false')
  })

  it('没有流式消息时不渲染活动区域(不重复播报历史)', () => {
    const { container } = render(<MessageList messages={[userMessage, assistant('已完成')]} />)

    expect(container.querySelector('[aria-live]')).toBeNull()
  })
})

describe('MessageList · 引用与反馈槽', () => {
  it('引用只作来源标签展示,不是链接', () => {
    const { container } = render(
      <MessageList
        messages={[
          assistant('已为您找到「我要投诉」', {
            citations: [{ source: '投诉直达流程 D-02', title: '投诉直达' }],
          }),
        ]}
      />,
    )

    expect(screen.getByTestId('assistant-citations').textContent).toBe('投诉直达流程 D-02 · 投诉直达')
    expect(container.querySelector('a')).toBeNull()
  })

  it('renderFeedback 只注入助手消息,且要求有 messageId', () => {
    render(
      <MessageList
        messages={[
          userMessage,
          { ...assistant('有 messageId'), id: 'a1', messageId: 'msg_1' },
          { ...assistant('没有 messageId'), id: 'a2' },
        ]}
        renderFeedback={(message) => <button type="button">反馈 {message.messageId}</button>}
      />,
    )

    const buttons = screen.getAllByRole('button')
    expect(buttons).toHaveLength(1)
    expect(buttons[0]?.textContent).toBe('反馈 msg_1')
  })

  it('空列表只渲染容器(空态由浮窗容器负责)', () => {
    render(<MessageList messages={[]} />)

    expect(screen.getByTestId('assistant-message-list').children).toHaveLength(0)
  })
})