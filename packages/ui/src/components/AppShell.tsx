import { Layout } from 'antd'
import type { ReactNode } from 'react'
import { designTokens } from '../tokens/tokens'

/**
 * 后台外壳容器(openSpec 变更 adopt-antd-backoffice-shell 任务 2.3 / design.md D9-1)。
 *
 * 为什么这个件在 `packages/ui` 而不是 `apps/pc/src/layouts`:`eslint.config.mjs` 的
 * `no-restricted-imports` 对 `apps/pc/**` 生效(design.md D2「页面层不得直连 antd」),
 * 而 tasks 2.3 要求外壳由 antd `Layout/Sider/Content` 承载——两条只能同时成立的写法,
 * 就是把布局件下沉到本包、由页面层经 `@minsheng/ui` 装配(D9-1 的裁决)。
 *
 * 透传面 / 收窄面:
 * - 透传:`header` / `sider` / `children` 三个槽位的内容原样渲染,本组件不读路由、不读角色、
 *   不判断登录态;侧栏是否出现由调用方决定(`sider` 缺省即不渲染侧栏与折叠控件,对齐
 *   spec「未登录不渲染后台导航」);
 * - 收窄:宽度(200 / 64)、折叠控件的位置(antd `Sider` 底部 trigger)、底色与内容区留白
 *   全部由本组件固化,不开放 `width` / `collapsedWidth` / `className` / `style`;
 *   `collapsed` 受控,`onCollapse` 只回调目标态、不自行改状态——折叠态的唯一事实源是调用方
 *   (应用层是 `uiStore`,D5/D9-2);
 * - 地标:内容区用 `Layout.Content`(渲染 `<main>`,主地标由外壳唯一提供);侧栏只做容器,
 *   `<nav>` 地标仍由 `SideNav` 提供,本组件不替换、不吞掉它(design.md D3)。
 *
 * 尺寸出处:展开 200 / 折叠 64 沿用改造前 `SideNav` 的常量(`UI设计规范.md:179`;
 * 令牌层无宽度档,故在此登记为常量,不新造数值)。
 */
const SIDER_WIDTH = 200
const SIDER_COLLAPSED_WIDTH = 64

export interface AppShellProps {
  /** 顶栏槽:应用层放 `AppHeader`(其根节点已是 `Layout.Header`) */
  header?: ReactNode
  /** 侧栏槽:应用层放 `SideNav`;缺省即不渲染侧栏与折叠控件(未登录态) */
  sider?: ReactNode
  /** 内容槽:路由出口 */
  children?: ReactNode
  /** 折叠态(受控):默认展开,状态由调用方持有 */
  collapsed?: boolean
  /** 折叠回调:参数是 Sider 计算出的**目标态**(尚未生效,需调用方回写) */
  onCollapse?: (collapsed: boolean) => void
  /** 断言定位标识,缺省 `app-shell`;折叠控件同时派生出 `{testId}-sider-trigger` */
  testId?: string
}

export function AppShell({
  header,
  sider,
  children,
  collapsed = false,
  onCollapse,
  testId = 'app-shell',
}: AppShellProps) {
  // 折叠控件的可访问名称逐字沿用改造前 RootLayout 的「收起/展开侧边导航」文案,
  // 折叠入口则回到 antd `Sider` 的原生位置(侧栏底部 trigger,D5),不再有全高「收起」条。
  const triggerLabel = collapsed ? '展开侧边导航' : '收起侧边导航'

  return (
    <Layout data-testid={testId} style={{ minHeight: '100vh' }}>
      {header}
      {/* 横向区固定 hasSider:侧栏由本组件装配,避免 antd 首帧按无侧栏排版造成跳动 */}
      <Layout hasSider={sider !== undefined}>
        {sider === undefined ? null : (
          <Layout.Sider
            /* light 主题:沿用改造前侧栏的浅底(token.colorBgContainer),不取 antd 默认深色 */
            theme="light"
            collapsible
            collapsed={collapsed}
            onCollapse={(next) => onCollapse?.(next)}
            width={SIDER_WIDTH}
            collapsedWidth={SIDER_COLLAPSED_WIDTH}
            /* 触发器即 Sider 的原生 trigger:本组件只把内容换成一个有可访问名称的原生按钮,
               点击事件仍由 antd 的 trigger 容器接管(冒泡),位置与尺寸都不变 */
            trigger={
              <button
                type="button"
                data-testid={`${testId}-sider-trigger`}
                aria-label={triggerLabel}
                style={{
                  width: '100%',
                  height: '100%',
                  padding: 0,
                  border: 0,
                  background: 'transparent',
                  color: 'inherit',
                  font: 'inherit',
                  cursor: 'pointer',
                }}
              >
                {collapsed ? '展开' : '收起'}
              </button>
            }
          >
            {sider}
          </Layout.Sider>
        )}
        <Layout.Content
          style={{
            minWidth: 0,
            // 内容区留白沿用改造前 RootLayout 的 24px(令牌 space['6']),页面版式另有自己的版心
            padding: designTokens.space['6'],
          }}
        >
          {children}
        </Layout.Content>
      </Layout>
    </Layout>
  )
}

export default AppShell