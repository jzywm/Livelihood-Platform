import { Children, Fragment, isValidElement } from 'react'
import type { ReactNode } from 'react'
import { theme } from 'antd'
import { designTokens } from '../tokens/tokens'
import { devAssert } from './devAssert'

/**
 * 页面容器(spec「页面容器承载唯一主操作」,tasks 1.3)。
 *
 * ## 与 `PageLayout` 的分工(design.md D7 与 Risks 第 3 条,两处文件头各留一份)
 * - 需要「页头标题 + 面包屑 + 唯一 primary 操作槽」的页面 → 用本组件(`PageContainer`);
 * - 只要「版心 + 页头 `h1` + 区块 `h2` 节奏」的纯版式页面 → 用 `PageLayout`(`./PageLayout.tsx`)。
 * 两者各渲染一个 `h1`,故一个页面只能有一个「页头」。典型用法:`PageLayout` 在外层给版心与
 * 页标题,`PageContainer` 只用于带操作槽的完整页——**独立子视图**(抽屉 / 弹层里的完整详情页)
 * 用它承载自己的页头与操作槽;普通业务页面 MUST 在两者之间二选一,不得同屏叠两个同文本 `h1`。
 *
 * 透传面 / 收窄面(约定见 ./README.md):
 * - 透传:无——自绘展示件,不透传任何底层组件属性;颜色/字号取主题令牌,间距/圆角取 designTokens;
 * - 收窄:`primaryAction` 只承载一个主操作(03 §2.1「一个页面只有一个主色按钮」):传入多个子节点时
 *   首项保留主位、其余降级进次要操作区并触发开发期断言;面包屑只在本容器渲染一处(03 §5);
 * - 断言:「两个主色操作被拒或降级」「三级路由面包屑一次呈现」「无路由环境可渲染」
 *   (PageContainer.test.tsx)。
 */

/** 面包屑项:父级在前;提供 onNavigate 的项可点击返回上一级 */
export interface PageBreadcrumbItem {
  /** 稳定键;缺省用 label */
  key?: string
  label: string
  /** 点击该项的回调(通常导航到父级路由);缺省该项不可点击 */
  onNavigate?: () => void
}

export interface PageContainerProps {
  /** 页面标题:渲染为本页唯一的一级标题 */
  title: string
  /** 面包屑路径,父级在前;传入即在本容器渲染唯一一处面包屑 */
  breadcrumb?: readonly PageBreadcrumbItem[]
  /** 主操作槽:MUST 最多一个主色操作(03 §2.1);多个子节点触发降级与开发期断言 */
  primaryAction?: ReactNode
  /** 次要操作槽:与降级下来的主操作共同渲染在次要区 */
  secondaryActions?: readonly ReactNode[]
  /** 页面内容 */
  children?: ReactNode
  /** 断言定位标识 */
  testId?: string
}

/**
 * 把主操作槽的节点拆平:`Children.toArray` 只展平数组、不展平 Fragment,
 * 而调用方传两个主操作的自然写法恰恰是 `<><A/><B/></>`——不拆平就数不出来。
 * Fragment 递归展平一层以上;数组交给 `Children.toArray` 自带的展平。
 */
function flattenFragments(node: ReactNode): ReactNode[] {
  if (isValidElement(node) && node.type === Fragment) {
    return Children.toArray(node.props.children).flatMap(flattenFragments)
  }
  return Children.toArray(node)
}

export function PageContainer({
  title,
  breadcrumb,
  primaryAction,
  secondaryActions,
  children,
  testId = 'page-container',
}: PageContainerProps) {
  const { token } = theme.useToken()

  // 唯一主操作约束(收窄面):primaryAction 拆出的多个子节点 = 违反「一页一个主色按钮」。
  // 降级行为:首项保留主位,其余并入次要操作区——页面仍可用,违规在开发期可见、可断言。
  const primaryNodes = primaryAction === undefined ? [] : flattenFragments(primaryAction)
  devAssert(
    primaryNodes.length <= 1,
    `PageContainer.primaryAction 只接受一个主操作(apps/docs/03-组件与交互规范.md §2.1),收到 ${primaryNodes.length} 个:首项保留主位、其余已降级为次要操作`,
  )
  const [primaryNode = null, ...demotedNodes] = primaryNodes
  const secondaryNodes = [...demotedNodes, ...(secondaryActions ?? [])]

  const crumbItems = breadcrumb ?? []
  const lastCrumbIndex = crumbItems.length - 1

  return (
    <section data-testid={testId} aria-label={title}>
      <header
        data-testid={`${testId}-header`}
        style={{
          borderBottom: `1px solid ${token.colorBorder}`,
          paddingBottom: designTokens.space['4'],
          marginBottom: designTokens.space['5'],
        }}
      >
        {crumbItems.length > 0 ? (
          <nav
            aria-label="面包屑"
            data-testid={`${testId}-breadcrumb`}
            style={{ marginBottom: designTokens.space['2'] }}
          >
            <ol
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: designTokens.space['2'],
                listStyle: 'none',
                margin: 0,
                padding: 0,
                fontSize: token.fontSizeSM,
              }}
            >
              {crumbItems.map((crumb, index) => {
                const isLast = index === lastCrumbIndex
                return (
                  <li key={crumb.key ?? crumb.label} data-breadcrumb-key={crumb.key ?? crumb.label}>
                    {isLast || crumb.onNavigate === undefined ? (
                      <span
                        aria-current={isLast ? 'page' : undefined}
                        style={{ color: isLast ? token.colorText : token.colorTextTertiary }}
                      >
                        {crumb.label}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={crumb.onNavigate}
                        style={{
                          color: token.colorPrimary,
                          border: 'none',
                          background: 'transparent',
                          padding: 0,
                          cursor: 'pointer',
                          fontSize: token.fontSizeSM,
                        }}
                      >
                        {crumb.label}
                      </button>
                    )}
                  </li>
                )
              })}
            </ol>
          </nav>
        ) : null}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: designTokens.space['3'],
          }}
        >
          <h1
            style={{
              margin: 0,
              // 页面主标题字阶(02 §2.2:--font-size-2xl 页面分区标题一档,令牌层无 h1 专用档,取最近档)
              fontSize: designTokens.fontSize['2xl'],
              fontWeight: 600,
              color: token.colorText,
              lineHeight: 1.3,
            }}
          >
            {title}
          </h1>
          <div style={{ display: 'flex', alignItems: 'center', gap: designTokens.space['3'] }}>
            {primaryNode === null ? null : <div data-slot="primary">{primaryNode}</div>}
            {secondaryNodes.length === 0 ? null : (
              <div
                data-slot="secondary"
                style={{ display: 'flex', alignItems: 'center', gap: designTokens.space['2'] }}
              >
                {secondaryNodes.map((node, index) => (
                  <span key={index}>{node}</span>
                ))}
              </div>
            )}
          </div>
        </div>
      </header>
      <div data-testid={`${testId}-content`}>{children}</div>
    </section>
  )
}

export default PageContainer
