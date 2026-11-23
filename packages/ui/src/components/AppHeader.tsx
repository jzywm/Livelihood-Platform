import { Badge, Dropdown, Layout, theme } from 'antd'
import type { ReactNode } from 'react'
import { designTokens } from '../tokens/tokens'

/**
 * 顶栏(spec「顶栏与侧栏只由外壳渲染一次」,tasks 1.4;tasks 2.1 换 antd 外壳件)。
 *
 * 呈现改由 antd 后台布局件承担(design.md D1):根节点是 `Layout.Header`(`<header>` 地标保留,
 * 对读屏仍是 banner);消息未读数用 `Badge`(溢出仍显示 99+);个人中心槽用 `Dropdown` 承接
 * 触发体。`AppHeaderProps` 签名不变,四个既有页面零改动(design.md D2)。
 *
 * 透传面 / 收窄面(约定见 ./README.md):
 * - 透传:无——槽位(brand/search/account)只收 ReactNode,不接 antd 子组件的任何属性;
 * - 收窄:场景切换仅在 `scopes` 多于一项时渲染(「仅多角色账号下呈现」);
 *   消息入口的未读数并入可访问名称(「未读数角标可达可访问名称」),角标本身对读屏隐藏;
 *   任一槽位/回调缺省即整块不渲染,不留空壳;
 *   `Dropdown` 的菜单项在 props 层没有来源(AppHeaderProps 无账号菜单字段),本变更不臆造下拉文案,
 *   故 `menu.items` 为空——账号菜单契约确定后再接线,见本组 NEEDS 汇报;
 * - 断言:「单角色不渲染场景切换」「未读数角标可达可访问名称」「槽位缺省不渲染空壳」
 *   「多场景渲染切换器」(AppHeader.test.tsx);同文件另有结构断言:
 *   `header.ant-layout-header`(Layout.Header)、`.ant-dropdown-trigger`(Dropdown 触发体)、
 *   `.ant-badge-count`(Badge 计数)。
 *
 * 结构尺寸:高 56px、白底、下边框 1px —— `apps/docs/UI设计规范.md:178`(该文档在本仓不存在,
 * 沿既有常量登记);高度令牌层无档,以常量登记(同 Skeleton.tsx 的 CARD_SKELETON_METRICS 做法),
 * 颜色/圆角/字号仍全取令牌。antd `Header` 自带 64px 高度与行高,故高度与行高都在内联样式中改回令牌值。
 */

/** 场景切换项:工作台前缀与其名称;由外壳装配层按角色计算后传入 */
export interface AppHeaderScope {
  key: string
  label: string
}

export interface AppHeaderProps {
  /** Logo / 产品名槽 */
  brand?: ReactNode
  /** 可切换的场景集合;仅多于一项时才渲染切换器(单角色账号不出现场景切换) */
  scopes?: readonly AppHeaderScope[]
  /** 当前场景 key;与 scopes 的某一项相等时该项标记为当前 */
  currentScope?: string
  /** 点击某个场景的回调(外壳装配层负责导航) */
  onScopeChange?: (key: string) => void
  /** 全局搜索槽(由调用方填入搜索框等内容) */
  search?: ReactNode
  /** 扫码验真入口;提供时渲染入口按钮 */
  onScan?: () => void
  /** 费率公示入口;提供时渲染入口按钮 */
  onOpenFeeDisclosure?: () => void
  /** 消息未读数;大于 0 时并入消息按钮的可访问名称并渲染角标 */
  unreadCount?: number
  /** 消息中心入口 */
  onOpenMessages?: () => void
  /** 个人中心槽 */
  account?: ReactNode
  /** 断言定位标识 */
  testId?: string
}

/** 顶栏高度:UI设计规范.md:178「白底 56px」;令牌层无高度档,常量登记 */
const HEADER_HEIGHT = 56
/** 未读角标封顶显示值;超过后显示 99+ 避免撑破角标 */
const UNREAD_CEILING = 99

export function AppHeader({
  brand,
  scopes,
  currentScope,
  onScopeChange,
  search,
  onScan,
  onOpenFeeDisclosure,
  unreadCount,
  onOpenMessages,
  account,
  testId = 'app-header',
}: AppHeaderProps) {
  const { token } = theme.useToken()

  // 场景切换只对多场景账号呈现(spec「场景切换 MUST 仅在多角色账号下呈现」)
  const switchScopes = scopes !== undefined && scopes.length > 1 ? scopes : null
  const unread = unreadCount !== undefined && unreadCount > 0 ? unreadCount : null

  const entryButtonStyle = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: designTokens.space['1'],
    padding: `${designTokens.space['1']} ${designTokens.space['3']}`,
    border: `1px solid ${token.colorBorder}`,
    borderRadius: token.borderRadiusSM,
    background: 'transparent',
    color: token.colorText,
    fontSize: token.fontSize,
    lineHeight: 1.4,
    cursor: 'pointer',
  } as const

  const messagesLabel = unread === null ? '消息' : `消息，${unread} 条未读`

  return (
    // 根节点由 `<header>` 改为 antd `Layout.Header`(design.md D1):标签仍是 `header`,
    // 地标不退化;antd 缺省的 64px 高度/行高在下面按令牌改回 56px。
    <Layout.Header
      data-testid={testId}
      style={{
        height: HEADER_HEIGHT,
        lineHeight: designTokens.lineHeight.body,
        display: 'flex',
        alignItems: 'center',
        gap: designTokens.space['5'],
        paddingInline: designTokens.space['6'],
        background: token.colorBgContainer,
        borderBottom: `1px solid ${token.colorBorder}`,
      }}
    >
      {brand === undefined ? null : (
        <div
          data-header-brand
          style={{ fontWeight: 600, fontSize: token.fontSizeLG, color: token.colorText }}
        >
          {brand}
        </div>
      )}

      {switchScopes === null ? null : (
        <nav
          aria-label="场景切换"
          data-testid={`${testId}-scopes`}
          style={{ display: 'flex', alignItems: 'center', gap: designTokens.space['1'] }}
        >
          {switchScopes.map((scope) => {
            const isCurrent = scope.key === currentScope
            return (
              <button
                key={scope.key}
                type="button"
                onClick={() => onScopeChange?.(scope.key)}
                data-current={isCurrent ? 'true' : undefined}
                aria-current={isCurrent ? 'true' : undefined}
                style={{
                  border: 'none',
                  borderRadius: token.borderRadiusSM,
                  padding: `${designTokens.space['1']} ${designTokens.space['3']}`,
                  background: isCurrent ? token.colorPrimaryBg : 'transparent',
                  color: isCurrent ? token.colorPrimary : token.colorTextSecondary,
                  fontSize: token.fontSize,
                  cursor: 'pointer',
                }}
              >
                {scope.label}
              </button>
            )
          })}
        </nav>
      )}

      {search === undefined ? null : (
        <div data-header-search style={{ display: 'flex', alignItems: 'center' }}>
          {search}
        </div>
      )}

      {/* 弹性空位:把右侧入口推到顶栏末端 */}
      <div style={{ flex: 1 }} />

      {onScan === undefined ? null : (
        <button type="button" onClick={onScan} data-header-scan style={entryButtonStyle}>
          扫码验真
        </button>
      )}

      {onOpenFeeDisclosure === undefined ? null : (
        <button
          type="button"
          onClick={onOpenFeeDisclosure}
          data-header-fee-disclosure
          style={entryButtonStyle}
        >
          费率公示
        </button>
      )}

      {onOpenMessages === undefined ? null : (
        <button
          type="button"
          onClick={onOpenMessages}
          data-header-messages
          aria-label={messagesLabel}
          style={{ ...entryButtonStyle, border: 'none' }}
        >
          消息
          {unread === null ? null : (
            // 角标交给 antd `Badge`(design.md D1);`aria-hidden` 包裹层保证角标不进可访问名称,
            // 未读数只经上面的 `aria-label` 表达(「角标可达可访问名称」)。
            <span
              data-unread
              aria-hidden="true"
              style={{ display: 'inline-flex', alignItems: 'center' }}
            >
              <Badge count={unread} overflowCount={UNREAD_CEILING} size="small" />
            </span>
          )}
        </button>
      )}

      {account === undefined ? null : (
        // 个人中心槽由 `Dropdown` 承接触发体(design.md D1):账号节点即触发体,
        // `ant-dropdown-trigger` 类名由 Dropdown 注入,测试据此断言「触发体」存在。
        // 菜单项在 AppHeaderProps 里没有来源,不臆造下拉文案,故 items 为空(NEEDS 汇报)。
        <Dropdown trigger={['click']} placement="bottomRight" menu={{ items: [] }}>
          <div data-header-account style={{ display: 'flex', alignItems: 'center' }}>
            {account}
          </div>
        </Dropdown>
      )}
    </Layout.Header>
  )
}

export default AppHeader