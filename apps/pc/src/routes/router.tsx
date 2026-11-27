/**
 * 路由树：由注册表（`./registry`）生成，全应用只有这一处（tasks 3.2、design.md D4/D8）。
 *
 * 两条硬约束：
 * - **本文件不写任何字面量路径**：路径只来自注册表条目、`INFRA_ROUTES`（基础设施路由）与 `./paths` 的常量。
 *   这条由 `routes/registry.gate.test.ts` 扫描本文件源码守住（tasks 2.4、spec「路由元数据以注册表为单一事实源」）。
 * - **不内联任何页面组件**：一律经 `getPageComponent(pageId)` 取用，取不到回落到唯一占位
 *   `PagePlaceholder`（design.md D8）。四端不各造占位。
 *
 * 交付归属（spec「注册表条目声明交付归属」、design.md D1/D2）：
 * **只有**注册表里 `delivery` 为 `in-scope` / `base` 的条目进路由树，过滤条件唯一的来源是
 * `./registry` 导出的 `isRoutableEntry`（本文件不写任何 pageId / path 白名单，也不写第四种归属）。
 * 因此把某条目从「非 PC 承载」改回「PC 主线」只需改注册表字段，本条路由树自动跟着变。
 *
 * 结构（spec「路由按命名空间与端分层，端只体现在布局与入口页」、design.md D1）：
 * - 根命名空间：注册表中 `consumer` / `shared` 的条目（`/`、`/auth/*`、`/me/*` 与共享能力域顶层路径）。
 *   `public` 条目（G-01）不包守卫；其余统一由一层无路径的 `RequireAuth requiredRoles=[]` 包裹，
 *   即只判登录、MUST NOT 施加角色限定（design.md D2）；
 * - 经营端两个落点（D1/D3）：入口页 `/workspace`（M-01）是根级独立路由；能力页 `/manage/*` 是另一个前缀树，
 *   其 index 不是页面，重定向到入口页；
 * - 经营 / 监管 / 运营 / 骑手各一棵前缀树，index 分别渲染注册表中的入口条目；
 *   零可挂载条目的前缀树不挂载。运营 / 骑手两棵前缀树在本期**由开关摘除**
 *   （trim-pc-to-delivered-scope 任务 2.3、design D8）：两端在 PC 端零页面，`/ops`、`/rider`
 *   与未登记路径同语义落末尾兜底「页面不存在」；布局文件与树声明均保留，开关打开**且**注册表
 *   条目改为 PC 承载时才恢复挂载（只开开关不恢复：条目仍全为「非 PC 承载」，空树判据照样不建树）；
 * - `/supervise/data-demo` 是基础设施样例路由（不是注册表页面），保留；
 * - 末尾兜底 `NotFoundPage`（全站唯一兜底；非 PC 承载路径的承载说明由该页读注册表判定，不在本文件）。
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
import { PC_CONSUMER_OFFSCOPE_ENTRIES } from '../features/home/offScopeEntries'
import { getPageComponent } from './pages'
import { INFRA_ROUTES, isRoutableEntry, requiredRolesByScope, routesForScope } from './registry'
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

/**
 * 可挂载的注册表条目：交付归属为 `in-scope` / `base` 且 `path` 非空
 * （G-10 是常驻侧边组件，不是独立路由，故 `path` 为 `null`）。
 */
type RoutableEntry = RouteEntry & { readonly path: string }

/**
 * 可挂载条目：交付归属 ∈ {`in-scope`, `base`} 且具有独立路由。
 *
 * 判据只来自注册表导出的 `isRoutableEntry`（spec「注册表条目声明交付归属」：
 * 交付归属 MUST 由注册表单一事实源派生，MUST NOT 在路由生成处另建第二份清单）。
 * 窄化 `path` 供相对段拼接使用（构造性守卫，不猜类型）。
 */
function routable(entries: readonly RouteEntry[]): RoutableEntry[] {
  return entries.filter((entry): entry is RoutableEntry => isRoutableEntry(entry))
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
 * 根命名空间守卫的角色集合：消费端与共享能力域**条目自身的** `requiredRoles` 缺省为空数组
 * （语义 = 全员、只判登录；由 `registry.test.ts` 逐条锁定），故这里不再另建第二份角色清单。
 * 非前缀条目按自身声明放行，前缀树的角色集合才走 `requiredRolesByScope`（design.md D4）。
 */
const NO_REQUIRED_ROLES: readonly Role[] = []

/** 根命名空间条目：消费端 + 共享能力域；缺省只判登录，个别条目可按自身声明限定角色 */
const ROOT_NAMESPACE_ENTRIES: readonly RoutableEntry[] = routable([
  ...routesForScope('consumer'),
  ...routesForScope('shared'),
])

/** 免登录条目：仅 `public` 的 G-01 */
const PUBLIC_ENTRIES: readonly RoutableEntry[] = ROOT_NAMESPACE_ENTRIES.filter((entry) => entry.public)

/**
 * 需要角色限定的根命名空间条目（`requiredRoles` 非空）。
 *
 * 本变更（add-profile-management-page D8）新增的唯一例外是 G-08 画像管理：spec「页面准入与路由」
 * 要求它 MUST 受消费端角色守卫，故由注册表条目声明 `[CONSUMER]`，这里按条目逐条挂 `RequireAuth`。
 * 判定仍走同一个 `RequireAuth` / `resolveGuard`——不新写守卫、也不在页面内自行判角色。
 */
const ROLE_GATED_ENTRIES: readonly RoutableEntry[] = ROOT_NAMESPACE_ENTRIES.filter(
  (entry) => !entry.public && entry.requiredRoles.length > 0,
)

/** 其余根命名空间条目：统一由一层只判登录的守卫包裹（行为与引入逐条目覆盖前完全一致） */
const LOGIN_ONLY_ENTRIES: readonly RoutableEntry[] = ROOT_NAMESPACE_ENTRIES.filter(
  (entry) => !entry.public && entry.requiredRoles.length === 0,
)

/** 根命名空间的一条路由：消费工作台入口（`/`）用 index，其余用相对段 */
function rootEntryRoute(entry: RoutableEntry): ReactElement {
  const element = entryElement(entry)
  return entry.path === CONSUMER_HOME_PATH ? (
    <Route key={entry.pageId} index element={element} />
  ) : (
    <Route key={entry.pageId} path={segment(entry.path)} element={element} />
  )
}

/**
 * 需要角色限定的根命名空间条目：外面套一层该条目自己声明的 `RequireAuth`，页面本体挂在其 index。
 *
 * 只服务 `ROLE_GATED_ENTRIES`（当前仅 G-08）；登录判定、角色集合求交与无权限态全部复用同一条守卫，
 * 与 `/manage/*`、`/supervise/*` 的拒绝语义完全一致（spec「页面准入与路由」Scenario「非消费端角色被拒绝」）。
 */
function roleGatedEntryRoute(entry: RoutableEntry): ReactElement {
  return (
    <Route
      key={entry.pageId}
      path={segment(entry.path)}
      element={<RequireAuth requiredRoles={entry.requiredRoles} />}
    >
      <Route index element={entryElement(entry)} />
    </Route>
  )
}

/** 一棵「守卫 → 懒加载布局（含 `Suspense`）→ 子路由」的树，前缀树与 `/workspace` 入口页共用同一骨架 */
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
  /**
   * 本期是否由开关摘除挂载（trim-pc-to-delivered-scope 任务 2.3）。
   *
   * 标 `true` 的树**声明与布局都保留**，只在 `MOUNTED_PREFIX_TREES` 处按总开关过滤：
   * 关闭态该前缀不进路由树（直达落末尾兜底「页面不存在」）；恢复挂载要**同时**满足两层判据 ——
   * 开关打开**且**注册表条目改为 PC 承载，只开开关不恢复（条目全为「非 PC 承载」时
   * `prefixTree` 的空树判据仍返回 `null`）。
   * 运营 / 骑手两端在 PC 端零页面（注册表条目全为「非 PC 承载」，design D8），故标 `true`。
   */
  readonly offScope?: boolean
}

/**
 * 一棵前缀树：守卫角色由 `requiredRolesByScope(registryKey)` 从**条目字段**派生（design.md D4，
 * 不再用前缀→角色的第二份映射），index 取注册表中 `path` 等于该前缀的那一条（监管 R-01 等），
 * 其余条目按相对段挂在布局的 Outlet 下，保证深链刷新仍留在布局内而不是掉到全站兜底页。
 *
 * 该前缀下没有可挂载条目时**不挂载这棵树**（`null`）：只挂一座空布局会让 `/ops`、`/rider`
 * 成为「能直达但没有任何内容」的空页，与 Goal「演示时点不到空页」以及「非 PC 承载条目不在路由树中」
 * 冲突；这些路径应落到末尾唯一兜底页，呈现与未登记路径同语义的「页面不存在」
 * （trim-pc-to-delivered-scope 任务 1.5 起承载说明已 REMOVED，design D7）。
 * 判据仍是同一次 `routable()` 过滤：条目一旦被改成 PC 承载，这棵树会自动出现，无需改本文件。
 * 另有一层本期开关：声明 `offScope: true` 的树由 `MOUNTED_PREFIX_TREES` 直接摘除（任务 2.3）。
 */
function prefixTree(tree: PrefixTree): ReactElement | null {
  const entries = routable(routesForScope(tree.registryKey)).filter(
    (entry) => entry.path === tree.scope || entry.path.startsWith(`${tree.scope}/`),
  )
  if (entries.length === 0) {
    return null
  }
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

/**
 * 四棵前缀树的声明：顺序按 IA §4.2 的能力分组（经营 → 监管 → 运营 → 骑手）。
 * 这里声明的是「端 → 布局」的结构，不是页面清单；某棵树当前挂不挂得上由两层判据决定：
 * ① 注册表的交付归属（`prefixTree` 的空树判定：零可挂载条目不挂空布局）；
 * ② 本期开关标记 `offScope`（任务 2.3：运营 / 骑手两端 PC 零页面，关闭态整棵摘除）。
 * 两层都**不删声明与布局**：开关打开且注册表条目改成 PC 承载时，树自动重新挂载。
 */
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
  { registryKey: 'ops', scope: ROUTE_SCOPE.OPS, layout: <OpsLayout />, offScope: true },
  { registryKey: 'rider', scope: ROUTE_SCOPE.RIDER, layout: <RiderLayout />, offScope: true },
]

/**
 * 实际参与路由树的前缀树（trim-pc-to-delivered-scope 任务 2.3、design D8）。
 *
 * 「摘除 ops / rider」采取**开关 + 过滤**而不是物理删除（design D2）：两棵树的声明、布局懒加载
 * 与 `OpsLayout.tsx` / `RiderLayout.tsx` 文件全部保留，关闭态它们不参与建树，
 * `/ops`、`/rider` 落到末尾唯一兜底页 —— 与任意未登记路径同语义的「页面不存在」。
 *
 * 恢复挂载要**同时**满足两层判据（与上方 `PREFIX_TREES` 的 ①② 同源，缺一不可）：
 * 总开关 `PC_CONSUMER_OFFSCOPE_ENTRIES` 打开**且**注册表条目改为 PC 承载。
 * 当前只把开关改回 `true` **不会**恢复：ops / rider 的注册表条目仍全是「非 PC 承载」，
 * 条目归属没变，`prefixTree` 的空树判据（`entries.length === 0` → 返回 `null`）照样不建树，
 * `/ops`、`/rider` 仍落「页面不存在」。`.filter` 只读声明的 `offScope` 标记，不另建路径清单。
 */
const MOUNTED_PREFIX_TREES: readonly PrefixTree[] = PREFIX_TREES.filter(
  (tree) => tree.offScope !== true || PC_CONSUMER_OFFSCOPE_ENTRIES,
)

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
        {/* 免登录条目（仅 `public` 的 G-01 登录）：不包守卫 */}
        {PUBLIC_ENTRIES.map(rootEntryRoute)}
        {/* 其余根命名空间条目：只判登录，MUST NOT 施加角色限定（design.md D2） */}
        <Route element={<RequireAuth requiredRoles={NO_REQUIRED_ROLES} />}>
          {LOGIN_ONLY_ENTRIES.map(rootEntryRoute)}
        </Route>
        {/* 逐条目角色限定（当前仅 G-08）：守卫按条目声明的 requiredRoles 判定，仍走同一个 RequireAuth */}
        {ROLE_GATED_ENTRIES.map(roleGatedEntryRoute)}
        {/* 短别名重定向（任务书用 /login，权威文档用 /auth/login，两者都通）：路径取自 INFRA_ROUTES */}
        <Route path={segment(infraPath('alias'))} element={<Navigate to={LOGIN_PATH} replace />} />
        {workspaceTree()}
        {MOUNTED_PREFIX_TREES.map(prefixTree)}
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  )
}