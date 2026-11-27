/**
 * 对话消息流(openspec/changes/add-assistant-dock tasks 3.4、design.md D6)。
 *
 * 渲染口径(D6):
 * - **纯文本**:保留换行(`white-space: pre-wrap`),不解析 HTML、不解析 Markdown,
 *   也**不把链接自动变成可点击的 `<a>`**;因此这里不出现 `dangerouslySetInnerHTML`,
 *   也不引入任何富文本依赖——内容安全的第一道闸在后端,前端不再开第二个 XSS 面。
 * - 屏幕阅读器(spec「流式回复可被播报」):只有**正在流式的那条消息**带
 *   `aria-live="polite"`,活动区域只覆盖这一条文本节点,所以播报的是新增文本,
 *   不会把整段历史重复念一遍;`aria-atomic="false"` 让播报只报新增部分。
 * - 引用与反馈:`citations` 只作为来源标签展示;反馈按钮由 G5 经 `renderFeedback` 注入,
 *   本组件不 import G5 的组件(避免 G4/G5 循环依赖)。
 */
import type { CSSProperties, ReactNode } from 'react'
import { designTokens } from '@minsheng/ui'
import type { ChatMessage } from './types'

export interface MessageListProps {
  messages: ChatMessage[]
  /** 正在流式接收的消息 id:该条文本挂 `aria-live`(缺省表示当前没有流式消息) */
  streamingId?: string
  /** 反馈槽(G5 注入「有用 / 没用」);不传则不渲染 */
  renderFeedback?: (message: ChatMessage) => ReactNode
}

const listStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['4'],
}

const textStyle: CSSProperties = {
  // D6:保留换行;长串(URL / 无空格文本)按词内断行,避免撑破 380px 浮窗
  whiteSpace: 'pre-wrap',
  wordBreak: 'break-word',
  margin: 0,
  color: designTokens.color.text,
  fontSize: designTokens.fontSize.md,
  lineHeight: designTokens.lineHeight.body,
}

/** 引用来源标签:只做展示,不是链接(IA:375「不对外链」) */
function CitationList({ citations }: { citations: NonNullable<ChatMessage['citations']> }) {
  return (
    <ul
      data-testid="assistant-citations"
      style={{
        listStyle: 'none',
        margin: `${designTokens.space['2']} 0 0`,
        padding: 0,
        display: 'flex',
        flexWrap: 'wrap',
        gap: designTokens.space['1'],
      }}
    >
      {citations.map((citation) => (
        <li
          key={`${citation.source}-${citation.title}`}
          style={{
            padding: `0 ${designTokens.space['2']}`,
            borderRadius: designTokens.radius.tag,
            background: designTokens.color.bgPage,
            color: designTokens.color.textSecondary,
            fontSize: designTokens.fontSize.xs,
            lineHeight: designTokens.lineHeight.bodySmall,
          }}
        >
          {citation.title === citation.source
            ? citation.source
            : `${citation.source} · ${citation.title}`}
        </li>
      ))}
    </ul>
  )
}

export function MessageList({ messages, streamingId, renderFeedback }: MessageListProps) {
  return (
    <div data-testid="assistant-message-list" style={listStyle}>
      {messages.map((message) => {
        const streaming = message.id === streamingId
        const isAssistant = message.role === 'assistant'
        return (
          <div
            key={message.id}
            data-testid={`assistant-message-${message.role}`}
            data-message-id={message.messageId}
            data-streaming={streaming ? 'true' : undefined}
            style={
              isAssistant
                ? {
                    maxWidth: '100%',
                    padding: designTokens.space['3'],
                    borderRadius: designTokens.radius.md,
                    background: designTokens.color.bgPage,
                  }
                : { maxWidth: '100%' }
            }
          >
            <p
              style={{
                margin: `0 0 ${designTokens.space['1']}`,
                color: designTokens.color.textTertiary,
                fontSize: designTokens.fontSize.xs,
                lineHeight: designTokens.lineHeight.bodySmall,
              }}
            >
              {isAssistant ? '民生小助手' : '我'}
            </p>
            <p
              data-testid={isAssistant ? 'assistant-answer' : 'assistant-question'}
              style={textStyle}
              aria-live={streaming ? 'polite' : undefined}
              aria-atomic={streaming ? false : undefined}
            >
              {message.text}
            </p>
            {message.citations === undefined ? null : <CitationList citations={message.citations} />}
            {isAssistant && renderFeedback !== undefined && message.messageId !== undefined
              ? renderFeedback(message)
              : null}
          </div>
        )
      })}
    </div>
  )
}

export default MessageList