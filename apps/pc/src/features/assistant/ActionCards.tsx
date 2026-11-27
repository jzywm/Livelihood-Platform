/**
 * 助手动作卡(openspec/changes/add-assistant-dock tasks 4.1~4.4、design.md D4/D5)。
 *
 * 输入是 SSE `action` 帧与 JSON `done.actions` 归并后的同一份 `AssistAction[]`
 * (归并在 G4 的 `chatReducer` 里完成,本组件不区分来源),按 `type` 渲染四类卡片:
 *
 * - `NAVIGATE`:**先** `findAssistantTarget(action.route, roles)` 反查注册表条目,
 *   反查不到(白名单外 / 越权 / 外部链接)时渲染禁用卡「目标不可达」,**不弹确认、不跳转**;
 *   命中后调 `confirmAssistantJump(entry, confirm)` 二次确认,返回 `true` 才 `onNavigate(entry.path)`。
 *   确认文案与目标页名一律取自注册表,不信任后端 title(D4「单一事实源」);
 * - `OPERATE`:展示标题(后端下发的操作说明),仅当后端给了 `route` 且该 `route` 命中白名单时
 *   才显示跳转按钮,跳转前同样二次确认;否则只给说明、不给跳转。
 *   契约 `ChatAction` 没有 `autoExecute` 字段:后端 `chat.py#build_actions` 只在
 *   `auto_execute && route` 时才把 `route` 放进动作卡(`OperateResult.route` 的
 *   「autoExecute=true」同义),因此**有 route = 安全操作可代做**是契约本身的信号,
 *   本组件不另造字段;`OperateResult.steps` 由 `AssistantDock` 串成回复文本入消息流;
 * - `RECOMMEND`:`recommendEnabled` 为 false 时**不渲染**;为 true 时渲染标题卡 +
 *   持续可见的「演示数据」标识,不渲染任何候选/商品(D5 演示数据不得冒充真实接入);
 * - `CLARIFY`:只渲染标题。
 *
 * 安全边界:本组件只做「反查 → 确认 → 回调」,不 import 路由环境、不调用 `navigate`;
 * 外部链接与越权由 `findAssistantTarget` / `confirmAssistantJump` 双重拒绝。
 */
import type { CSSProperties, ReactElement, ReactNode } from 'react'
import type { Role } from '@minsheng/shared'
import { designTokens } from '@minsheng/ui'
import type { RouteEntry } from '../../routes/registry'
import type { AssistAction } from './types'
import { confirmAssistantJump, findAssistantTarget } from './whitelist'

export interface ActionCardsProps {
  /** SSE `action` 帧与 JSON `actions` 归并后的动作卡列表(来源不同、渲染同一) */
  actions: AssistAction[]
  /** 当前登录角色集合:白名单反查与越权过滤的唯一依据 */
  roles: readonly Role[]
  /** 确认通过后的跳转回调(由浮窗注入 `useNavigate`) */
  onNavigate: (path: string) => void
  /** 推荐入口开关(design.md D5,默认关闭):false 时不渲染 RECOMMEND */
  recommendEnabled: boolean
  /** 二次确认实现:默认 `window.confirm`,测试注入替身 */
  confirm?: (message: string) => boolean
}

/** 演示数据的固定标识(D5:入口或结果旁持续可见) */
export const DEMO_BADGE_TEXT = '演示数据'

/** 白名单外 / 越权 / 外部链接的固定提示(spec「越权或外部链接不跳转」) */
export const UNREACHABLE_TEXT = '目标不可达'

const listStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['2'],
  margin: 0,
  padding: 0,
  listStyle: 'none',
}

const cardStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['2'],
  padding: designTokens.space['3'],
  border: `1px solid ${designTokens.color.border}`,
  borderRadius: designTokens.radius.md,
  background: designTokens.color.bgPage,
}

const titleStyle: CSSProperties = {
  margin: 0,
  color: designTokens.color.text,
  fontSize: designTokens.fontSize.md,
  lineHeight: designTokens.lineHeight.body,
}

const jumpButtonStyle: CSSProperties = {
  alignSelf: 'flex-start',
  padding: `${designTokens.space['1']} ${designTokens.space['3']}`,
  border: `1px solid ${designTokens.color.primary}`,
  borderRadius: designTokens.radius.sm,
  background: designTokens.color.primary,
  color: designTokens.color.textOnPrimary,
  fontSize: designTokens.fontSize.sm,
  lineHeight: designTokens.lineHeight.bodySmall,
  cursor: 'pointer',
}

const disabledButtonStyle: CSSProperties = {
  ...jumpButtonStyle,
  border: `1px solid ${designTokens.color.border}`,
  background: designTokens.color.bgContainer,
  color: designTokens.color.textDisabled,
  cursor: 'not-allowed',
}

const demoBadgeStyle: CSSProperties = {
  alignSelf: 'flex-start',
  padding: `0 ${designTokens.space['2']}`,
  borderRadius: designTokens.radius.tag,
  background: designTokens.color.warningBg,
  color: designTokens.color.warning,
  fontSize: designTokens.fontSize.xs,
  lineHeight: designTokens.lineHeight.bodySmall,
}

/** 四类动作卡共用的容器(测试按 `data-action-type` 定位) */
function CardShell({
  type,
  reachable,
  children,
}: {
  type: AssistAction['type']
  reachable?: boolean
  children: ReactNode
}) {
  return (
    <li
      data-testid="assistant-action-card"
      data-action-type={type}
      data-reachable={reachable === undefined ? undefined : reachable ? 'true' : 'false'}
      style={cardStyle}
    >
      {children}
    </li>
  )
}

function ActionCardItem({
  action,
  roles,
  onNavigate,
  confirm,
}: {
  action: AssistAction
  roles: readonly Role[]
  onNavigate: (path: string) => void
  confirm?: (message: string) => boolean
}) {
  /**
   * 反查在当前角色白名单里的目标条目:NAVIGATE / OPERATE 共用。
   * 没有 route(OPERATE 的步骤卡、RECOMMEND / CLARIFY)时直接 null,不触发确认。
   */
  const target: RouteEntry | null =
    action.route === undefined ? null : findAssistantTarget(action.route, roles)

  /** 二次确认 + 跳转:确认实现只有 `confirmAssistantJump` 一处(design.md D4) */
  const jump = (entry: RouteEntry): void => {
    if (!confirmAssistantJump(entry, confirm)) return
    // `findAssistantTarget` 已排除 path === null 的条目,这里只做类型收窄
    if (entry.path === null) return
    onNavigate(entry.path)
  }

  const jumpButton = (entry: RouteEntry): ReactElement => (
    <button
      type="button"
      data-testid="assistant-action-navigate"
      onClick={() => jump(entry)}
      style={jumpButtonStyle}
    >
      前往「{entry.name}」
    </button>
  )

  if (action.type === 'NAVIGATE') {
    // 白名单反查在确认之前:反查不到就渲染禁用卡,不弹确认、不跳转
    if (target === null || target.path === null) {
      return (
        <CardShell type="NAVIGATE" reachable={false}>
          <p data-testid="assistant-action-title" style={titleStyle}>
            {action.title}
          </p>
          <button type="button" data-testid="assistant-action-unreachable" disabled style={disabledButtonStyle}>
            {UNREACHABLE_TEXT}
          </button>
        </CardShell>
      )
    }
    return (
      <CardShell type="NAVIGATE" reachable>
        <p data-testid="assistant-action-title" style={titleStyle}>
          {action.title}
        </p>
        {jumpButton(target)}
      </CardShell>
    )
  }

  if (action.type === 'OPERATE') {
    // 只在「有 route(安全操作)且命中白名单」时给跳转;否则只展示操作说明
    const executable = target !== null && target.path !== null
    return (
      <CardShell type="OPERATE" reachable={executable}>
        <p data-testid="assistant-action-title" style={titleStyle}>
          {action.title}
        </p>
        {executable ? jumpButton(target) : null}
      </CardShell>
    )
  }

  if (action.type === 'RECOMMEND') {
    return (
      <CardShell type="RECOMMEND">
        <p data-testid="assistant-action-title" style={titleStyle}>
          {action.title}
        </p>
        {/* D5:推荐仍是演示数据,标识必须持续可见,不随交互消失 */}
        <span data-testid="assistant-demo-badge" style={demoBadgeStyle}>
          {DEMO_BADGE_TEXT}
        </span>
      </CardShell>
    )
  }

  // CLARIFY:仅标题卡
  return (
    <CardShell type="CLARIFY">
      <p data-testid="assistant-action-title" style={titleStyle}>
        {action.title}
      </p>
    </CardShell>
  )
}

export function ActionCards({ actions, roles, onNavigate, recommendEnabled, confirm }: ActionCardsProps) {
  // 推荐开关关闭时不渲染推荐卡,也不显示任何替代入口(D5)
  const visible = actions.filter((action) => action.type !== 'RECOMMEND' || recommendEnabled)
  if (visible.length === 0) return null

  return (
    <ul data-testid="assistant-action-cards" aria-label="助手建议的操作" style={listStyle}>
      {visible.map((action, index) => (
        <ActionCardItem
          key={`${action.type}-${action.title}-${index}`}
          action={action}
          roles={roles}
          onNavigate={onNavigate}
          {...(confirm === undefined ? {} : { confirm })}
        />
      ))}
    </ul>
  )
}

export default ActionCards