/**
 * 单条助手回答的反馈(openspec/changes/add-assistant-dock tasks 5.4、spec「回答反馈」)。
 *
 * 口径:
 * - 只提交契约 `FeedbackRequest` 的 `{ messageId, useful }` 两个字段,
 *   **不附加对话原文或个人信息**(spec 硬约束,载荷由本组件构造,页面不另拼);
 * - 成功:显示「已反馈」并把结论回传给浮窗(浮窗据此更新该条消息的反馈状态);
 * - 失败:显示失败提示并保留两个按钮,允许原样重试,不静默吞掉;
 * - 提交中禁用按钮,避免同一条回答重复计一次反馈。
 */
import { useCallback, useState } from 'react'
import { assist } from '@minsheng/api-client'
import { designTokens } from '@minsheng/ui'
import type { CSSProperties } from 'react'

export interface FeedbackProps {
  /** 契约 `ChatReply.messageId`:反馈唯一指向(没有 messageId 的消息不渲染本组件) */
  messageId: string
  /** 浮窗侧已记录的反馈结论(受控展示;缺省时用本组件的提交结果) */
  feedback?: 'useful' | 'useless'
  /** 提交成功回调:参数是用户的结论,浮窗据此更新该条消息状态 */
  onSubmitted?: (useful: boolean) => void
}

const wrapStyle: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: designTokens.space['2'],
  marginTop: designTokens.space['2'],
}

const hintStyle: CSSProperties = {
  margin: 0,
  color: designTokens.color.textTertiary,
  fontSize: designTokens.fontSize.xs,
  lineHeight: designTokens.lineHeight.bodySmall,
}

const buttonStyle: CSSProperties = {
  padding: `0 ${designTokens.space['2']}`,
  border: `1px solid ${designTokens.color.border}`,
  borderRadius: designTokens.radius.sm,
  background: designTokens.color.bgContainer,
  color: designTokens.color.text,
  fontSize: designTokens.fontSize.xs,
  lineHeight: designTokens.lineHeight.bodySmall,
  cursor: 'pointer',
}

const errorStyle: CSSProperties = {
  margin: 0,
  color: designTokens.color.error,
  fontSize: designTokens.fontSize.xs,
  lineHeight: designTokens.lineHeight.bodySmall,
}

export function Feedback({ messageId, feedback, onSubmitted }: FeedbackProps) {
  /** 本组件提交成功的结论(未受控时的兜底展示) */
  const [submitted, setSubmitted] = useState<'useful' | 'useless' | null>(null)
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)

  const current = feedback ?? submitted

  const submit = useCallback(
    async (useful: boolean): Promise<void> => {
      if (pending) return
      setPending(true)
      setFailed(false)
      try {
        // spec:只用该条回答的 messageId 提交,不加对话原文 / 个人信息
        await assist.createFeedback({ messageId, useful })
        setSubmitted(useful ? 'useful' : 'useless')
        onSubmitted?.(useful)
      } catch {
        // 失败保留操作:按钮仍在,用户可原样重试
        setFailed(true)
      } finally {
        setPending(false)
      }
    },
    [messageId, onSubmitted, pending],
  )

  if (current !== null) {
    return (
      <p data-testid="assistant-feedback-done" data-feedback={current} style={hintStyle}>
        已反馈：{current === 'useful' ? '有用' : '没用'}
      </p>
    )
  }

  return (
    <div data-testid="assistant-feedback" style={wrapStyle}>
      <span style={hintStyle}>这条回答有用吗？</span>
      <button
        type="button"
        data-testid="assistant-feedback-useful"
        disabled={pending}
        onClick={() => void submit(true)}
        style={buttonStyle}
      >
        有用
      </button>
      <button
        type="button"
        data-testid="assistant-feedback-useless"
        disabled={pending}
        onClick={() => void submit(false)}
        style={buttonStyle}
      >
        没用
      </button>
      {failed ? (
        <p data-testid="assistant-feedback-error" role="alert" style={errorStyle}>
          反馈提交失败，请重试
        </p>
      ) : null}
    </div>
  )
}

export default Feedback