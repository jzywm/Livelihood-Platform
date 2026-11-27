import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import { AppHeader, AppShell, SideNav } from '@minsheng/ui'
import type { AppHeaderScope, SideNavGroup } from '@minsheng/ui'
import { ROUTE_SCOPE } from '@minsheng/shared'
import type { Role } from '@minsheng/shared'
import { AssistantDock } from '../features/assistant/AssistantDock'
import { CONSUMER_HOME_PATH, SCOPE_LABEL, WORKSPACE_PATH, scopeOfRole } from '../routes/paths'
import { navGroupsFor } from '../routes/registry'
import type { NavGroup } from '../routes/registry'
import { selectPermissionRoles, usePermissionStore } from '../stores/permissionStore'
import { selectSidebarCollapsed, useUiStore } from '../stores/uiStore'

/**
 * 全局外壳(tasks 2.1/2.2/2.3):AppShell + AppHeader + SideNav + 路由出口,顶栏与侧栏全应用只渲染一次。
 * 装配留应用层(design.md D1/D9-1):展示件只收数据与回调;角色经 permissionStore 只读订阅,
 * 折叠写入只经 uiStore.setSidebarCollapsed,布局层不写角色;搜索/扫码/费率公示/消息/个人中心
 * 槽位不接线(无后台能力,不造假入口,AppHeader 槽位缺省即不渲染)。
 *
 * 布局骨架(tasks 2.3):页面层禁直连 antd(D2),`Layout/Sider/Content` 的装配已下沉到
 * `@minsheng/ui` 的 `AppShell`(design.md D9-1):顶栏/侧栏/内容三槽由本层传入,内容区仍是
 * `<main>` 地标、SideNav 的 `<nav>` 地标照旧保留。改造前那条贯穿全高的折叠条已删除,
 * 折叠入口回到 Sider 底部 trigger(design.md D5),折叠态仍只写 uiStore(刷新由 persist 回填,D9-2)。
 *
 * 侧边导航(tasks 3.1)是注册表 `nav` 分组的纯投影,本层不持有任何分组名或条目清单:
 * 后台角色(MERCHANT / SUPPLIER / REGULATOR)由 `navGroupsFor(roles)` 给出「工作台 / 经营 / 监管」
 * 三组(公共组为空则不出现,分组名与顺序见注册表 `NAV_GROUPS`),消费端与共享能力入口不进后台菜单;
 * 消费 / 运营 / 骑手侧保持既有分组口径。改注册表某条目的 `nav.group` 或 `delivery` 即改侧栏,
 * 布局层无需改动(spec「分组仍来自注册表」)。
 *
 * 空角色不渲染导航(spec「未登录不渲染后台导航」):未登录访问 `/auth/*` 或角色尚未回填时,
 * 侧栏与折叠控件都不渲染(`sider` 槽缺省),外壳只剩顶栏与内容(design.md D5)。
 *
 * 助手浮窗(add-assistant-dock 任务 2.2):`<AssistantDock />` 与路由出口同槽渲染,
 * 用 `position: fixed` 贴右侧,不占独立路由(design.md D1)。可见性只在本层判定一次:
 * 未登录(角色集合为空)或 `/auth/*` 登录 / 注册页时不渲染;浮窗自身不再维护第二份角色清单。
 * 挂在内容槽而非 `createPortal(document.body)`,是为了让浮窗拿到路由上下文与角色 store(D1)。
 */

/**
 * 场景切换项:由角色集合反推各角色所属工作台入口(按 `scopeOfRole`,同一前缀只出现一次)。
 *
 * 口径(IA:332「场景切换仅多角色账号下呈现」+ AppHeader 契约 `scopes.length > 1`):
 * - 角色入口先按 key 去重收集;CONSUMER 的 `scopeOfRole` 为 null,不计入角色入口;
 * - `roles.length <= 1`:有角色入口就**只**返回该入口(单 MERCHANT → 仅 `/workspace`),
 *   无角色入口或无角色时返回消费工作台一项 —— 单角色恒为 1 项,顶栏便不渲染切换器;
 * - `roles.length > 1`:消费工作台(`/`)在前,后接去重后的角色入口(key 不为 `/`)。
 *
 * 经营端入口页取 `WORKSPACE_PATH`,不取能力域前缀 `/manage`
 * (apps/docs/页面清单与信息架构.md:78、:95)。
 * 纯函数供测试复用;入参为角色**集合**(design.md D3),顶栏切换器与侧边菜单同源。
 */
export function scopeOptionsForRole(roles: readonly Role[]): AppHeaderScope[] {
  const consumerScope: AppHeaderScope = { key: CONSUMER_HOME_PATH, label: '消费工作台' }
  const roleScopes: AppHeaderScope[] = []
  for (const role of roles) {
    const scope = scopeOfRole(role)
    if (scope === null) continue
    // 经营端的入口页是 /workspace(不是 /manage);监管/运营/骑手直接取前缀
    const key = scope === ROUTE_SCOPE.MANAGE ? WORKSPACE_PATH : scope
    if (roleScopes.some((option) => option.key === key)) continue
    roleScopes.push({ key, label: SCOPE_LABEL[scope] })
  }
  // 单角色(或无角色)恒为 1 项:顶栏据此不渲染场景切换器
  if (roles.length <= 1) {
    return roleScopes.length > 0 ? roleScopes : [consumerScope]
  }
  return [consumerScope, ...roleScopes.filter((option) => option.key !== CONSUMER_HOME_PATH)]
}

/**
 * 注册表的导航分组 → SideNav 的透传面。
 * `key`/`label` 逐字取 `NavGroup`(分组名即 §4.2 的白话分组,不自造 slug),
 * 条目只留 `{ key, label }`,路径不重复下发——选中判定仍基于注册表数据(见下)。
 */
export function toSideNavGroups(groups: readonly NavGroup[]): SideNavGroup[] {
  return groups.map((group) => ({
    key: group.key,
    label: group.label,
    items: group.items.map((item) => ({ key: item.key, label: item.label })),
  }))
}

/**
 * 当前选中项(tasks 4.1 的 R1 裁决):
 * 1. 先按当前地址精确命中菜单项(命中即取该页编号);
 * 2. 无命中时回退到**当前场景入口**——不写死 `'/'`,否则在经营/监管/运营场景里会把消费端
 *    菜单项误标为选中;消费根命名空间没有侧边菜单条目,故此时无选中项(不硬选)。
 * 纯函数,便于按地址逐条断言。
 */
export function resolveSelectedNavKey(
  groups: readonly NavGroup[],
  pathname: string,
  scopeEntryPath: string,
): string | undefined {
  const items = groups.flatMap((group) => group.items)
  const exact = items.find((item) => item.path === pathname)
  if (exact !== undefined) return exact.key
  return items.find((item) => item.path === scopeEntryPath)?.key
}

/**
 * 经营能力页前缀(`/manage/*`)是否命中:经营端有两个落点——入口页 `/workspace`(M-01)与
 * 能力页 `/manage/*`(M-02~M-40),二者同属经营场景(design.md D1),故能力页也要归属经营场景。
 */
function isManagePath(pathname: string): boolean {
  return pathname === ROUTE_SCOPE.MANAGE || pathname.startsWith(`${ROUTE_SCOPE.MANAGE}/`)
}

export default function RootLayout() {
  const navigate = useNavigate()
  const location = useLocation()
  // 布局层不写角色(design.md 风险「外壳与 permissionStore 双写」):这里只读订阅集合
  const roles = usePermissionStore(selectPermissionRoles)
  const collapsed = useUiStore(selectSidebarCollapsed)
  // 折叠态唯一事实源是 uiStore(D5/D9-2):Sider 只回调目标态,这里原样写回;
  // 刷新时由 store 的 persist 回填,布局层不另存一份折叠状态。
  const setSidebarCollapsed = useUiStore((state) => state.setSidebarCollapsed)

  const scopes = scopeOptionsForRole(roles)
  // 先取路径命中的非 '/' 前缀(切换项 key 即场景前缀)
  const matchedScope = scopes.find(
    (scope) => scope.key !== CONSUMER_HOME_PATH && location.pathname.startsWith(scope.key),
  )?.key
  // `/manage/*` 不匹配任何切换项 key(切换项只有入口页 `/workspace`),但归属经营场景:
  // 若回落到消费工作台,顶栏会在经营能力页高亮错项、侧栏也失去选中(M-01)
  const currentScope =
    matchedScope ??
    (isManagePath(location.pathname) && scopes.some((scope) => scope.key === WORKSPACE_PATH)
      ? WORKSPACE_PATH
      : CONSUMER_HOME_PATH)

  // 菜单分组唯一来源:注册表 `nav` 分组 ∩ 当前角色集合可进入的能力域
  const navGroups = navGroupsFor(roles)
  const selectedKey = resolveSelectedNavKey(navGroups, location.pathname, currentScope)
  // 未登录(或会话已建立但角色尚未回填)时不渲染空导航(design.md D5、spec「未登录不渲染后台导航」):
  // `sider` 槽缺省 → AppShell 既不渲染侧栏、也不渲染 Sider 的折叠控件,顶栏与内容保留——
  // 把 /auth/* 移出 RootLayout 会改动根路由树与既有外壳测试。
  const showNav = roles.length > 0
  // 助手浮窗可见性(spec「助手浮窗的全局挂载与可见性」):已登录且不在 `/auth/*` 登录 / 注册页。
  // 角色尚未回填(roles 为空)与未登录是同一种判定,故一并排除。
  const showAssistant = showNav && !location.pathname.startsWith('/auth')

  return (
    <AppShell
      header={
        <AppHeader
          brand="民生甄选"
          scopes={scopes}
          currentScope={currentScope}
          onScopeChange={(key) => navigate(key)}
        />
      }
      sider={
        showNav ? (
          <SideNav
            groups={toSideNavGroups(navGroups)}
            selectedKey={selectedKey}
            collapsed={collapsed}
            onSelect={(key) => {
              // 点击菜单项跳到注册表登记的路径(菜单项 key 是页面编号,路径从分组数据里取)
              const target = navGroups
                .flatMap((group) => group.items)
                .find((item) => item.key === key)
              if (target !== undefined) navigate(target.path)
            }}
          />
        ) : undefined
      }
      collapsed={collapsed}
      onCollapse={setSidebarCollapsed}
    >
      <Outlet />
      {showAssistant ? <AssistantDock /> : null}
    </AppShell>
  )
}