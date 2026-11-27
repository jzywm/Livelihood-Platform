/**
 * 民生小助手浮窗(openspec/changes/add-assistant-dock · 任务 2.1/2.3、3.2~3.4、5.3/5.5)。
 *
 * 定位(design.md D1):挂在 `RootLayout` 的 `AppShell` 内容槽里,`position: fixed` 贴右侧,
 * **不占用独立路由**;可见性由外壳按「已登录 + 非 /auth/*」决定,本组件不再重复维护一份角色清单。
 *
 * 无障碍(spec「键盘与屏幕阅读器可用」):
 * - 面板是 `role="complementary"` + 可读 `aria-label`,入口按钮带 `aria-expanded` / `aria-controls`;
 * - 焦点在面板内按 Escape 关闭,关闭后焦点回到入口按钮;
 * - 流式文本的播报在 `MessageList`(只有流式那条消息带 `aria-live="polite"`)。
 *
 * 响应式(2.3):桌面固定右侧 380px;`(max-width: 767px)` 命中时全宽抽屉。断点经
 * `matchMedia` 订阅,jsdom / SSR 下无 `matchMedia` 时按桌面侧栏降级,不抛错。
 *
 * G5 接线(tasks 4.1~5.4):
 * - 动作卡槽换成 `<ActionCards>`:消费 `useAssistChat().actions`(SSE `action` 帧与
 *   JSON `done.actions` 已由 G4 的 reducer 归并为同一份列表),跳转走 `useNavigate`;
 * - 快捷卡槽换成 `<QuickActions>`:浮窗展开即按主角色拉取,点击后优先 `assist.operate`,
 *   结果经 `pushLocalExchange` 进入同一消息流;`operate` 任何失败都回退一次 `send(label)`,
 *   不自造 intent 白名单(契约 3006 / 2002 的判定在后端);
 * - `MessageList` 的 `renderFeedback` 注入 `<Feedback>`:成功在浮窗侧记下该条消息的反馈结论,
 *   失败由 `Feedback` 自己保留可重试操作。
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { CSSProperties } from 'react'
import { useNavigate } from 'react-router-dom'
import { assist } from '@minsheng/api-client'
import type { Role } from '@minsheng/shared'
import { designTokens } from '@minsheng/ui'
import { LOGIN_PATH } from '../../routes/paths'
import {
  selectPermissionPrimaryRole,
  selectPermissionRoles,
  usePermissionStore,
} from '../../stores/permissionStore'
import { ActionCards } from './ActionCards'
import { recommendEnabled } from './config'
import { isRetryable } from './errorMessages'
import { Feedback } from './Feedback'
import { MessageList } from './MessageList'
import { QuickActions } from './QuickActions'
import { useAssistChat } from './useAssistChat'
import type { QuickAction, UiError } from './types'

/** 桌面宽度:design.md D1 / 任务 2.3 的 380px,不再另立第二处数值 */
export const ASSIST_PANEL_WIDTH = 380

/** 窄屏断点(E-13 口径的移动端上限 767px):命中即全宽抽屉 */
const NARROW_QUERY = '(max-width: 767px)'

/** 面板 id:供入口按钮的 aria-controls 指向 */
const PANEL_ID = 'assistant-dock-panel'

/**
 * 订阅窄屏断点。`window.matchMedia` 在 jsdom / SSR 下可能不存在,
 * 此时返回空订阅并按桌面侧栏降级(不抛错)。
 */
function subscribeToNarrow(onChange: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {}
  }
  const query = window.matchMedia(NARROW_QUERY)
  query.addEventListener('change', onChange)
  return () => {
    query.removeEventListener('change', onChange)
  }
}

function getLayoutMode(): 'full' | 'side' {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return 'side'
  return window.matchMedia(NARROW_QUERY).matches ? 'full' : 'side'
}

const entryBaseStyle: CSSProperties = {
  position: 'fixed',
  right: 0,
  top: '42%',
  zIndex: 30,
  padding: `${designTokens.space['3']} ${designTokens.space['2']}`,
  border: `1px solid ${designTokens.color.border}`,
  borderRight: 0,
  borderRadius: `${designTokens.radius.md} 0 0 ${designTokens.radius.md}`,
  background: designTokens.color.bgContainer,
  color: designTokens.color.primary,
  boxShadow: designTokens.shadow.e2,
  cursor: 'pointer',
  fontSize: designTokens.fontSize.md,
  lineHeight: designTokens.lineHeight.body,
  writingMode: 'vertical-rl',
}

const inputStyle: CSSProperties = {
  flex: 1,
  minHeight: designTokens.space['12'],
  maxHeight: 120,
  resize: 'vertical',
  padding: designTokens.space['2'],
  border: `1px solid ${designTokens.color.border}`,
  borderRadius: designTokens.radius.sm,
  fontSize: designTokens.fontSize.md,
  lineHeight: designTokens.lineHeight.body,
  fontFamily: designTokens.fontFamily.sans,
  color: designTokens.color.text,
}

const buttonStyle: CSSProperties = {
  padding: `${designTokens.space['2']} ${designTokens.space['3']}`,
  border: `1px solid ${designTokens.color.border}`,
  borderRadius: designTokens.radius.sm,
  background: designTokens.color.bgContainer,
  color: designTokens.color.text,
  fontSize: designTokens.fontSize.sm,
  lineHeight: designTokens.lineHeight.bodySmall,
  cursor: 'pointer',
}

const primaryButtonStyle: CSSProperties = {
  ...buttonStyle,
  border: `1px solid ${designTokens.color.primary}`,
  background: designTokens.color.primary,
  color: designTokens.color.textOnPrimary,
}

/** 错误横幅:文案来自 `toUiError`,不含业务码 / 堆栈(design.md D7) */
function ErrorBanner({
  error,
  onRetry,
}: {
  error: UiError
  onRetry: () => void
}) {
  return (
    <div
      role="alert"
      data-testid="assistant-error"
      data-error-kind={error.kind}
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: designTokens.space['2'],
        padding: designTokens.space['3'],
        borderRadius: designTokens.radius.sm,
        background: designTokens.color.errorBg,
        color: designTokens.color.text,
        fontSize: designTokens.fontSize.sm,
        lineHeight: designTokens.lineHeight.bodySmall,
      }}
    >
      <span>{error.message}</span>
      {error.humanEntry === undefined ? null : (
        <span data-testid="assistant-human-entry">{error.humanEntry}</span>
      )}
      {isRetryable(error) ? (
        <button type="button" onClick={onRetry} style={{ ...buttonStyle, alignSelf: 'flex-start' }}>
          重试
        </button>
      ) : null}
    </div>
  )
}

export function AssistantDock() {
  const navigate = useNavigate()
  // 角色只读:可见性由 RootLayout 判定;这里用主角色拉快捷卡、用角色集合做白名单反查
  const roles = usePermissionStore(selectPermissionRoles)
  const primaryRole = usePermissionStore(selectPermissionPrimaryRole)
  const { messages, actions, status, error, send, stop, retry, clear, pushLocalExchange } =
    useAssistChat()

  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState('')
  /**
   * 每条已反馈回答的结论(键 = 契约 messageId)。
   * `ChatMessage.feedback` 是界面字段,但 G4 的 reducer 没有提供写入动作(不可改 G4 文件),
   * 故在浮窗容器里按 messageId 记一份,渲染时回填给 `Feedback` 做受控展示。
   */
  const [feedbackByMessageId, setFeedbackByMessageId] = useState<Record<string, 'useful' | 'useless'>>(
    {},
  )
  const entryRef = useRef<HTMLButtonElement | null>(null)
  const panelRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLTextAreaElement | null>(null)
  const wasOpenRef = useRef(false)

  const layout = useSyncExternalStore(subscribeToNarrow, getLayoutMode, (): 'full' | 'side' => 'side')
  const busy = status === 'sending' || status === 'streaming'
  // 构建期开关,默认关闭(D5);关闭时 ActionCards 不渲染 RECOMMEND
  const showRecommend = recommendEnabled()
  /** 快捷卡按主角色拉取;主角色未回填时退回角色集合首项,仍为空则不渲染 */
  const quickActionRole: Role | null = primaryRole ?? roles[0] ?? null

  /**
   * 登出清理(spec「登出清理本地会话」):角色集合清空即视为当前账号退出,
   * 删除本地会话标识并调 `DELETE /assist/session`。外壳在登出后会卸载本组件,
   * 因此卸载时的兜底清理在下面的 effect 里(两条路径都只清一次本地标识)。
   */
  useEffect(() => {
    if (roles.length === 0) void clear()
  }, [roles.length, clear])

  // 卸载(登出后外壳不再渲染浮窗 / 应用关闭)同样结束会话:清本地标识 + 清服务端会话
  const clearRef = useRef(clear)
  useEffect(() => {
    clearRef.current = clear
  }, [clear])
  useEffect(() => {
    return () => {
      void clearRef.current()
    }
  }, [])

  // 未登录(2001):按 D7 跳登录页,不把内部错误码展示给用户
  useEffect(() => {
    if (error !== null && error.kind === 'unauthenticated') navigate(LOGIN_PATH, { replace: true })
  }, [error, navigate])

  // 展开聚焦输入框;收起把焦点还给入口按钮(spec「键盘关闭浮窗」)
  useEffect(() => {
    if (open) {
      inputRef.current?.focus()
    } else if (wasOpenRef.current) {
      entryRef.current?.focus()
    }
    wasOpenRef.current = open
  }, [open])

  const close = useCallback((): void => {
    setOpen(false)
  }, [])

  /**
   * Escape 关闭(spec「键盘关闭浮窗」):挂在 document 上而不是给 `complementary` 面板绑
   * `onKeyDown`——非交互地标不应承载键盘交互(jsx-a11y/no-noninteractive-element-interactions),
   * 且焦点在输入框 / 按钮上时事件同样冒泡到 document。只处理落在面板内的按键。
   */
  useEffect(() => {
    if (!open) return undefined
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      const panel = panelRef.current
      if (panel === null || !(event.target instanceof Node) || !panel.contains(event.target)) return
      event.stopPropagation()
      close()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open, close])

  const onSend = useCallback((): void => {
    const text = draft
    setDraft('')
    void send(text)
  }, [draft, send])

  /**
   * 快捷卡点击(tasks 5.2):优先走代做;失败(3006 / 2002 / 网络等)回退到对话。
   * `operate` 的 3006 是「该意图不可代做」的正常分支,不是用户可见错误,因此静默回落 `send`,
   * 由对话链路给出 FAQ / 跳转卡结果。
   */
  const onQuickAction = useCallback(
    async (card: QuickAction): Promise<void> => {
      try {
        const result = await assist.operate({ intent: card.intent })
        const title = `已为您准备「${card.label}」`
        if (result.autoExecute && result.route !== undefined) {
          // 安全操作:带 OPERATE 动作卡入流,用户点卡片后再走二次确认 + 跳转(ActionCards)
          pushLocalExchange({
            userText: card.label,
            reply: title,
            actions: [{ type: 'OPERATE', title, route: result.route }],
          })
          return
        }
        // 非安全操作:把步骤串成回复,只给步骤、不给跳转(4.3)
        const steps = result.steps ?? []
        const reply =
          steps.length > 0
            ? steps.map((step) => `${step.no}. ${step.text}`).join('\n')
            : (result.disclaimer ?? title)
        pushLocalExchange({ userText: card.label, reply })
      } catch {
        // 不自造 intent 白名单:代做不成立的卡按对话意图继续走(J-15)
        await send(card.label)
      }
    },
    [pushLocalExchange, send],
  )

  /** 反馈成功:记录该条回答的结论,`Feedback` 随即显示已反馈(tasks 5.4) */
  const onFeedbackSubmitted = useCallback((messageId: string, useful: boolean): void => {
    setFeedbackByMessageId((current) => ({
      ...current,
      [messageId]: useful ? 'useful' : 'useless',
    }))
  }, [])

  /** 清空会话同时清掉反馈结论,避免下一轮同 id 消息继承上一轮状态 */
  const onClear = useCallback((): void => {
    setFeedbackByMessageId({})
    void clear()
  }, [clear])

  const streamingId = (() => {
    if (!busy) return undefined
    const last = messages[messages.length - 1]
    return last !== undefined && last.role === 'assistant' ? last.id : undefined
  })()

  const panelStyle: CSSProperties = {
    position: 'fixed',
    top: 0,
    right: 0,
    bottom: 0,
    zIndex: 20,
    width: layout === 'full' ? '100vw' : `${ASSIST_PANEL_WIDTH}px`,
    display: 'flex',
    flexDirection: 'column',
    gap: designTokens.space['3'],
    boxSizing: 'border-box',
    padding: designTokens.space['4'],
    background: designTokens.color.bgContainer,
    borderLeft: `1px solid ${designTokens.color.border}`,
    boxShadow: designTokens.shadow.e3,
  }

  return (
    <>
      <button
        ref={entryRef}
        type="button"
        data-testid="assistant-entry"
        aria-label={open ? '收起民生小助手' : '打开民生小助手'}
        aria-expanded={open}
        aria-controls={open ? PANEL_ID : undefined}
        onClick={() => setOpen((current) => !current)}
        style={
          open && layout === 'side'
            ? { ...entryBaseStyle, transform: `translateX(-${ASSIST_PANEL_WIDTH}px)` }
            : entryBaseStyle
        }
      >
        民生小助手
      </button>

      {open ? (
        <div
          ref={panelRef}
          id={PANEL_ID}
          data-testid="assistant-panel"
          data-layout={layout}
          role="complementary"
          aria-label="民生小助手对话面板"
          tabIndex={-1}
          style={panelStyle}
        >
          <header
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: designTokens.space['2'],
            }}
          >
            <h2
              data-testid="assistant-title"
              style={{
                flex: 1,
                margin: 0,
                color: designTokens.color.text,
                fontSize: designTokens.fontSize.lg,
                lineHeight: designTokens.lineHeight.h3,
              }}
            >
              民生小助手
            </h2>
            <button
              type="button"
              data-testid="assistant-clear"
              onClick={onClear}
              style={buttonStyle}
            >
              清空会话
            </button>
            <button
              type="button"
              data-testid="assistant-close"
              aria-label="关闭民生小助手"
              onClick={close}
              style={buttonStyle}
            >
              关闭
            </button>
          </header>

          {error === null ? null : <ErrorBanner error={error} onRetry={() => void retry()} />}

          {/* 快捷卡:打开浮窗即按主角色拉取,角色变化由 QuickActions 自行重取(5.1) */}
          {quickActionRole === null ? null : (
            <QuickActions role={quickActionRole} onSelect={(card) => void onQuickAction(card)} disabled={busy} />
          )}

          <div
            style={{
              flex: 1,
              minHeight: 0,
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: designTokens.space['3'],
            }}
          >
            {messages.length === 0 ? (
              <div data-testid="assistant-empty-state">
                <p
                  style={{
                    margin: `0 0 ${designTokens.space['2']}`,
                    color: designTokens.color.text,
                    fontSize: designTokens.fontSize.md,
                    lineHeight: designTokens.lineHeight.body,
                  }}
                >
                  您好,我是民生小助手,可以帮您查找办事入口、常见问题与快捷操作。
                </p>
                <p
                  data-testid="assistant-empty-hint"
                  style={{
                    margin: 0,
                    color: designTokens.color.textTertiary,
                    fontSize: designTokens.fontSize.sm,
                    lineHeight: designTokens.lineHeight.bodySmall,
                  }}
                >
                  还没有对话,输入您的问题开始吧。
                </p>
              </div>
            ) : (
              <MessageList
                messages={messages}
                streamingId={streamingId}
                renderFeedback={(message) =>
                  message.messageId === undefined ? null : (
                    <Feedback
                      messageId={message.messageId}
                      {...(feedbackByMessageId[message.messageId] === undefined
                        ? {}
                        : { feedback: feedbackByMessageId[message.messageId] })}
                      onSubmitted={(useful) => onFeedbackSubmitted(message.messageId as string, useful)}
                    />
                  )
                }
              />
            )}
          </div>

          {/* 动作卡:SSE action 帧与 JSON actions 的统一出口(4.1) */}
          <ActionCards
            actions={actions}
            roles={roles}
            onNavigate={(path) => navigate(path)}
            recommendEnabled={showRecommend}
          />

          <form
            onSubmit={(event) => {
              event.preventDefault()
              onSend()
            }}
            style={{ display: 'flex', flexDirection: 'column', gap: designTokens.space['2'] }}
          >
            <textarea
              ref={inputRef}
              data-testid="assistant-input"
              aria-label="向民生小助手提问"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="输入您的问题"
              style={inputStyle}
            />
            <div style={{ display: 'flex', gap: designTokens.space['2'] }}>
              <button
                type="submit"
                data-testid="assistant-send"
                // 发送中禁止重复提交(3.4):在途时按钮 disabled,且 hook 内还有一道在途标记
                disabled={busy || draft.trim() === ''}
                style={busy || draft.trim() === '' ? buttonStyle : primaryButtonStyle}
              >
                发送
              </button>
              {busy ? (
                <button type="button" data-testid="assistant-stop" onClick={stop} style={buttonStyle}>
                  停止
                </button>
              ) : null}
            </div>
          </form>
        </div>
      ) : null}
    </>
  )
}

export default AssistantDock