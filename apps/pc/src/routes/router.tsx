/**
 * 路由树：由注册表（`./registry`）生成，全应用只有这一处（tasks 3.2、design.md D4/D8）。
 *
 * 两条硬约束：
 * - **本文件不写任何字面量路径**：路径只来自注册表条目、`INFRA_ROUTES`（基础设施路由）与 `./paths` 的常量。
 *   这条由 `routes/registry.gate.test.ts` 扫描本文件源码守住（tasks 2.4、spec「路由元数据以注册表为单一事实源」）。
 * - **不内联任何页面组件**：一律经 `getPageComponent(pageId)` 取用，取不到回落到唯一占位
 *   `PagePlaceholder`（design.md D8）。四端不各造占位。
 *
 * 结构（spec「路由按命名空间与端分层，端只体现在布局与入口页」、design.md D1）：
 * - 根命名空间：注册表中 `consumer` / `shared` 的条目（`/`、`/auth/*`、`/me/*` 与共享能力域顶层路径）。
 *   `public` 条目（G-01/G-02）不包守卫；其余统一由一层无路径的 `RequireAuth requiredRoles=[]` 包裹，
 *   即只判登录、MUST NOT 施加角色限定（design.md D2）；
 * - 经营端两个落点（D1/D3）：入口页 `/workspace`（M-01）是根级独立路由；能力页 `/manage/*` 是另一个前缀树，
 *   其 index 不是页面，重定向到入口页；
 * - 监管 / 运营 / 骑手各一棵前缀树，index 分别渲染注册表中的 R-01 / O-01 / D-01；
 * - `/supervise/data-demo` 是基础设施样例路由（不是注册表页面），保留；
 * - 末尾兜底 `NotFoundPage`。
 */
import { Suspense, lazy } from 'react'
import type { ReactElement, ReactNode } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { ROUTE_SCOPE } from '@minsheng/shared'
import type { Role, RouteScope } from '@minsheng/shared'
import RequireAuth from '../guards/RequireAuth'
import RootLayout from '../layouts/RootLayout'
import { NotFoundPage, RouteFallback } from '../pages/placeholders'
import { PagePlaceholder } from '../pages/PagePlaceholder'
import { getPageComponent } from './pages'
import { INFRA_ROUTES, requiredRolesByScope, routesForScope } from './registry'
import type { InfraRoute, RouteEntry, RouteScopeKey } from './registry'
import { CONSUMER_HOME_PATH, LOGIN_PATH, WORKSPACE_PATH } from './paths'

// 路由级懒加载：四个角色布局各自一个独立 chunk（tasks 3.2 验证：构建产物仍为四个布局 chunk）
const ManageLayout = lazy(() => import('../layouts/ManageLayout'))
const SuperviseLayout = lazy(() => import('../layouts/SuperviseLayout'))
const OpsLayout = lazy(() => import('../layouts/OpsLayout'))
const RiderLayout = lazy(() => import('../layouts/RiderLayout'))
// 示例数据区域（任务 3.3）同样按路由分包：数据层与四态容器不进入首屏 chunk（docs/05 §8）
const DemoDataRegion = lazy(() =>
  import('../features/supervise/DemoDataRegion').then((module) => ({ default: module.DemoDataRegion })),
)

/** 注册表中 `path` 非空的条目（G-10 是常驻侧边组件，不是独立路由，故 `path` 为 `null`） */
type RoutableEntry = RouteEntry & { readonly path: string }

/** 过滤出可路由条目；窄化 `path` 供相对段拼接使用（构造性守卫，不猜类型） */
function routable(entries: readonly RouteEntry[]): RoutableEntry[] {
  return entries.filter((entry): entry is RoutableEntry => entry.path !== null)
}

/** 嵌套路由的相对路径（去掉前导斜杠） */
function segment(path: string): string {
  return path.replace(/^\//, '')
}

/** 前缀树内的相对路径：先去掉所属前缀，再去掉前导斜杠 */
function relativeSegment(prefix: string, path: string): string {
  return segment(path.startsWith(prefix) ? path.slice(prefix.length) : path)
}

/**
 * 基础设施路由的路径：按 `kind` 从注册表登记的 `INFRA_ROUTES` 取（design.md D2）。
 *
 * 路由生成侧 MUST NOT 另写这两个路径的字面量；登记缺失即抛错，让「改名/删登记」在路由树
 * 构造期就暴露，而不是静默少挂一条路由。
 */
function infraPath(kind: InfraRoute['kind']): string {
  const route = INFRA_ROUTES.find((candidate) => candidate.kind === kind)
  if (route === undefined) {
    throw new Error(`INFRA_ROUTES 缺少 kind=${kind} 的登记（design.md D2）`)
  }
  return route.path
}

/**
 * 一条注册表条目的渲染（design.md D8、tasks 3.2）：
 * 有组件 → 组件（懒加载时元素外再加一层 `Suspense`，回退仍是既有 `RouteFallback`，不新增第二套回退组件）；
 * 无组件 → 唯一占位 `PagePlaceholder`（展示页面编号、名称、里程碑）。
 */
function entryElement(entry: RouteEntry): ReactElement {
  const Component = getPageComponent(entry.pageId)
  if (Component === null) {
    return <PagePlaceholder entry={entry} />
  }
  return (
    <Suspense fallback={<RouteFallback />}>
      <Component />
    </Suspense>
  )
}

/**
 * 根命名空间守卫的角色集合：消费端与共享能力域**条目自身的** `requiredRoles` 一律为空数组
 * （语义 = 全员、只判登录；由 `registry.test.ts` 逐条锁定），故这里不再另建第二份角色清单。
 * 非前缀条目按自身声明放行，前缀树的角色集合才走 `requiredRolesByScope`（design.md D4）。
 */
const NO_REQUIRED_ROLES: readonly Role[] = []

/** 根命名空间条目：消费端 + 共享能力域，两者都只判登录、不判角色 */
const ROOT_NAMESPACE_ENTRIES: readonly RoutableEntry[] = routable([
  ...routesForScope('consumer'),
  ...routesForScope('shared'),
])

/** 免登录条目：仅 `public` 的 G-01 / G-02 */
const PUBLIC_ENTRIES: readonly RoutableEntry[] = ROOT_NAMESPACE_ENTRIES.filter((entry) => entry.public)

/** 其余根命名空间条目：统一由一层只判登录的守卫包裹 */
const LOGIN_ONLY_ENTRIES: readonly RoutableEntry[] = ROOT_NAMESPACE_ENTRIES.filter((entry) => !entry.public)

/** 根命名空间的一条路由：消费工作台入口（`/`）用 index，其余用相对段 */
function rootEntryRoute(entry: RoutableEntry): ReactElement {
  const element = entryElement(entry)
  return entry.path === CONSUMER_HOME_PATH ? (
    <Route key={entry.pageId} index element={element} />
  ) : (
    <Route key={entry.pageId} path={segment(entry.path)} element={element} />
  )
}

/** 一棵「守卫 → 懒加载布局（含 `Suspense`）→ 子路由」的树，四棵树与 `/workspace` 入口页共用同一骨架 */
function layoutTree(input: {
  readonly path: string
  readonly requiredRoles: readonly Role[]
  readonly layout: ReactElement
  readonly index: ReactNode
  readonly children?: ReactNode
}): ReactElement {
  return (
    <Route path={input.path} element={<RequireAuth requiredRoles={input.requiredRoles} />}>
      <Route element={<Suspense fallback={<RouteFallback />}>{input.layout}</Suspense>}>
        <Route index element={input.index} />
        {input.children}
      </Route>
    </Route>
  )
}

/** 一棵前缀树的声明：注册表能力域键 + URL 前缀 + 独立 chunk 布局 */
interface PrefixTree {
  /** 注册表的能力域键（`RouteScopeKey`，无前导斜杠），守卫角色由它从条目 `requiredRoles` 派生 */
  readonly registryKey: RouteScopeKey
  /** URL 前缀（`ROUTE_SCOPE` 的取值，带前导斜杠），同时是相对段的基准 */
  readonly scope: RouteScope
  readonly layout: ReactElement
  /** 前缀本身不是页面时的重定向目标（`/manage` 落到工作台入口页） */
  readonly redirectTo?: string
  /** 该前缀下是否挂载基础设施样例路由（`/supervise/data-demo`） */
  readonly withDemoRegion?: boolean
}

/**
 * 一棵前缀树：守卫角色由 `requiredRolesByScope(registryKey)` 从**条目字段**派生（design.md D4，
 * 不再用前缀→角色的第二份映射），index 取注册表中 `path` 等于该前缀的那一条（监管 R-01、运营 O-01、
 * 骑手 D-01），其余条目按相对段挂在布局的 Outlet 下，保证深链刷新仍留在布局内而不是掉到全站兜底页。
 */
function prefixTree(tree: PrefixTree): ReactElement {
  const entries = routable(routesForScope(tree.registryKey)).filter(
    (entry) => entry.path === tree.scope || entry.path.startsWith(`${tree.scope}/`),
  )
  const indexEntry = entries.find((entry) => entry.path === tree.scope)
  const childEntries = entries.filter((entry) => entry.path !== tree.scope)
  const index: ReactNode =
    tree.redirectTo === undefined
      ? indexEntry === undefined
        ? null
        : entryElement(indexEntry)
      : <Navigate to={tree.redirectTo} replace />

  return (
    <Route
      key={tree.scope}
      path={segment(tree.scope)}
      element={<RequireAuth requiredRoles={requiredRolesByScope(tree.registryKey)} />}
    >
      <Route element={<Suspense fallback={<RouteFallback />}>{tree.layout}</Suspense>}>
        <Route index element={index} />
        {childEntries.map((entry) => (
          <Route
            key={entry.pageId}
            path={relativeSegment(tree.scope, entry.path)}
            element={entryElement(entry)}
          />
        ))}
        {tree.withDemoRegion === true ? (
          <Route
            path={relativeSegment(tree.scope, infraPath('demo'))}
            element={<DemoDataRegion />}
          />
        ) : null}
      </Route>
    </Route>
  )
}

/** 四棵前缀树：顺序按 IA §4.2 的能力分组（经营 → 监管 → 运营 → 骑手） */
const PREFIX_TREES: readonly PrefixTree[] = [
  {
    registryKey: 'manage',
    scope: ROUTE_SCOPE.MANAGE,
    layout: <ManageLayout />,
    // `/manage` 本身不是页面（入口页是 M-01 `/workspace`），故 index 重定向到入口页
    redirectTo: WORKSPACE_PATH,
  },
  {
    registryKey: 'supervise',
    scope: ROUTE_SCOPE.SUPERVISE,
    layout: <SuperviseLayout />,
    withDemoRegion: true,
  },
  { registryKey: 'ops', scope: ROUTE_SCOPE.OPS, layout: <OpsLayout /> },
  { registryKey: 'rider', scope: ROUTE_SCOPE.RIDER, layout: <RiderLayout /> },
]

/** 经营工作台入口页（M-01）的注册表条目：按注册表路径取，不从字面量或页面编号表反推 */
const WORKSPACE_ENTRY: RoutableEntry | undefined = routable(routesForScope('manage')).find(
  (entry) => entry.path === WORKSPACE_PATH,
)

/** 入口页树：`/workspace` 是根级独立路由，与能力页前缀 `/manage/*` 并存且互不重定向（design.md D1/D3） */
function workspaceTree(): ReactElement {
  return layoutTree({
    path: segment(WORKSPACE_PATH),
    // 入口页属经营能力域：守卫角色与 `/manage/*` 同源（从 manage 条目派生，design.md D4）
    requiredRoles: requiredRolesByScope('manage'),
    layout: <ManageLayout />,
    index: WORKSPACE_ENTRY === undefined ? null : entryElement(WORKSPACE_ENTRY),
  })
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path={CONSUMER_HOME_PATH} element={<RootLayout />}>
        {/* 免登录条目（G-01 登录 / G-02 实名回传确认）：不包守卫 */}
        {PUBLIC_ENTRIES.map(rootEntryRoute)}
        {/* 其余根命名空间条目：只判登录，MUST NOT 施加角色限定（design.md D2） */}
        <Route element={<RequireAuth requiredRoles={NO_REQUIRED_ROLES} />}>
          {LOGIN_ONLY_ENTRIES.map(rootEntryRoute)}
        </Route>
        {/* 短别名重定向（任务书用 /login，权威文档用 /auth/login，两者都通）：路径取自 INFRA_ROUTES */}
        <Route path={segment(infraPath('alias'))} element={<Navigate to={LOGIN_PATH} replace />} />
        {workspaceTree()}
        {PREFIX_TREES.map(prefixTree)}
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  )
}