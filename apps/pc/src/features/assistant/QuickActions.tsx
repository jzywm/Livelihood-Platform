/**
 * 快捷操作卡(openspec/changes/add-assistant-dock tasks 5.1、spec「快捷卡按角色下发」)。
 *
 * 口径:
 * - 打开浮窗即按当前角色拉取(`GET /assist/quick-actions`);`role` 变化后重取,
 *   角色不可用的卡由后端过滤,前端**不另建一份角色→卡片清单**(spec 硬约束);
 * - 加载 / 失败两态都给可行动的反馈:失败时对话输入不受影响(本组件只占快捷卡区域),
 *   并保留「重试」按钮;
 * - stale-guard:每次请求记一个运行序号,角色快速切换时旧响应(含旧角色的失败)一律丢弃,
 *   不让旧卡片覆盖新角色的结果(与 `useAssistChat` 的 runId 同口径);
 * - `disabled`(对话在途)只禁止点击,不隐藏卡片,也不发新请求。
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { assist } from '@minsheng/api-client'
import type { Role } from '@minsheng/shared'
import { designTokens } from '@minsheng/ui'
import type { QuickAction } from './types'

export interface QuickActionsProps {
  /** 当前登录角色:变化即重取(卡片由后端按角色下发) */
  role: Role
  /** 点击卡片:由浮窗决定走对话还是代做(本组件不判断意图) */
  onSelect: (card: QuickAction) => void
  /** 对话在途时禁用点击 */
  disabled?: boolean
}

const listStyle = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: designTokens.space['2'],
  margin: 0,
  padding: 0,
  listStyle: 'none',
} satisfies CSSProperties

const chipStyle = {
  padding: `${designTokens.space['1']} ${designTokens.space['3']}`,
  border: `1px solid ${designTokens.color.border}`,
  borderRadius: designTokens.radius.full,
  background: designTokens.color.bgContainer,
  color: designTokens.color.primary,
  fontSize: designTokens.fontSize.sm,
  lineHeight: designTokens.lineHeight.bodySmall,
  cursor: 'pointer',
} satisfies CSSProperties

const disabledChipStyle = {
  ...chipStyle,
  color: designTokens.color.textDisabled,
  cursor: 'not-allowed',
} satisfies CSSProperties

const hintStyle = {
  display: 'flex',
  alignItems: 'center',
  gap: designTokens.space['2'],
  margin: 0,
  color: designTokens.color.textSecondary,
  fontSize: designTokens.fontSize.sm,
  lineHeight: designTokens.lineHeight.bodySmall,
} satisfies CSSProperties

const retryButtonStyle = {
  padding: `0 ${designTokens.space['2']}`,
  border: `1px solid ${designTokens.color.border}`,
  borderRadius: designTokens.radius.sm,
  background: designTokens.color.bgContainer,
  color: designTokens.color.text,
  fontSize: designTokens.fontSize.sm,
  lineHeight: designTokens.lineHeight.bodySmall,
  cursor: 'pointer',
} satisfies CSSProperties

export function QuickActions({ role, onSelect, disabled = false }: QuickActionsProps) {
  const [cards, setCards] = useState<QuickAction[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [reloadToken, setReloadToken] = useState(0)
  /** 运行序号:角色切换 / 重试都会自增,旧响应据此丢弃(stale-guard) */
  const runIdRef = useRef(0)

  useEffect(() => {
    runIdRef.current += 1
    const runId = runIdRef.current
    let cancelled = false
    setFailed(false)

    void assist
      .listQuickActions()
      .then((result) => {
        // 卸载或角色已切换:旧响应不得覆盖当前角色
        if (cancelled || runId !== runIdRef.current) return
        setCards(result.actions)
      })
      .catch(() => {
        if (cancelled || runId !== runIdRef.current) return
        setFailed(true)
      })

    return () => {
      cancelled = true
    }
  }, [role, reloadToken])

  const retry = useCallback((): void => {
    setReloadToken((current) => current + 1)
  }, [])

  if (failed) {
    return (
      <div data-testid="assistant-quick-actions-error" role="alert" style={hintStyle}>
        <span>快捷操作加载失败</span>
        <button type="button" data-testid="assistant-quick-actions-retry" onClick={retry} style={retryButtonStyle}>
          重试
        </button>
      </div>
    )
  }

  if (cards === null) {
    return (
      <p data-testid="assistant-quick-actions-loading" style={hintStyle}>
        正在加载快捷操作…
      </p>
    )
  }

  if (cards.length === 0) return null

  return (
    <ul data-testid="assistant-quick-actions" aria-label="快捷操作" style={listStyle}>
      {cards.map((card) => (
        <li key={card.key}>
          <button
            type="button"
            data-testid={`assistant-quick-action-${card.key}`}
            disabled={disabled}
            onClick={() => onSelect(card)}
            style={disabled ? disabledChipStyle : chipStyle}
          >
            {card.label}
          </button>
        </li>
      ))}
    </ul>
  )
}

export default QuickActions