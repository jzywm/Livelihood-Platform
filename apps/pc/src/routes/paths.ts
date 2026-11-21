/**
 * 路由路径口径(唯一一处):四个角色前缀、经营工作台入口、登录页、结算路径。
 *
 * 注意(openspec refactor-multi-end-routing-followups tasks 2.3):`/login` 短别名与
 * `/supervise/data-demo` 样例路由属**基础设施路由**,权威登记在 `routes/registry.ts` 的
 * `INFRA_ROUTES`,路由生成侧从那里取路径;本文件不再持有它们的拼装常量。
 * 出处:
 * - apps/docs/页面清单与信息架构.md:78(五个工作台入口页)、:84-91(四个角色前缀与 /auth/*)
 * - apps/docs/页面清单与信息架构.md:95(入口页与能力页并存:/workspace 不是 /manage 的别名)
 * - docs/design/diagrams/pageflow-key-paths.json:48(login = /auth/login)、:52(checkout = 结算 · /orders)
 * - openspec/changes/prepare-frontend-dev-env design.md D3(四前缀各为独立布局 + 守卫 + 懒加载)
 * - openspec/changes/refactor-multi-end-routing design.md D1、D5(落地用 ROLE_HOME_ROUTE)
 */
import { ROLE_HOME_ROUTE, ROLE_VALUES, ROUTE_SCOPE } from '@minsheng/shared'
import type { Role, RouteScope } from '@minsheng/shared'

/** 结算(下单)落地路径:pageflow-key-paths.json:52 的 checkout 节点为「结算 · /orders」 */
export const CHECKOUT_PATH = '/orders'

/** 登录页路径:/auth/login(信息架构 §1.3 与 pageflow 的 login 节点一致) */
export const LOGIN_PATH = '/auth/login'

/**
 * 经营工作台入口页(M-01)。
 *
 * 「入口页」与「前缀」是两个概念(IA:78、IA:235):`/workspace` 是场景工作台的**入口页**,
 * 不带 `/*` 子路由;`/manage/*` 是经营**能力**页前缀(M-02~M-40),二者并存且互不重定向 ——
 * apps/docs/页面清单与信息架构.md:95「入口页与能力页并存」、:236(§3.3 标题原文
 * 「`/workspace` + `/manage/*`」;M-01 行见 :240)。故 `/workspace` 不进 `ROUTE_SCOPE`
 * (那是四个能力域前缀),而作为根级独立路由由 `routes/router.tsx` 生成
 * (refactor-multi-end-routing 任务 3.1、design.md D1)。
 */
export const WORKSPACE_PATH = '/workspace'

/** 消费端根命名空间的路径(消费工作台入口) */
export const CONSUMER_HOME_PATH = '/'

/** 四个角色前缀的中文标识(布局标识文案与侧边导航共用) */
export const SCOPE_LABEL: Record<RouteScope, string> = {
  [ROUTE_SCOPE.MANAGE]: '经营工作台',
  [ROUTE_SCOPE.SUPERVISE]: '监管工作台',
  [ROUTE_SCOPE.OPS]: '运营工作台',
  [ROUTE_SCOPE.RIDER]: '骑手工作台',
}

/**
 * 角色 → 所属工作台前缀(design.md D5:落地用 ROLE_HOME_ROUTE,前缀由落地路由反推)。
 * - `/`(消费根命名空间)不属于任何角色专属前缀,返回 null;
 * - 经营端有两个落点:入口页 `/workspace` 与能力页 `/manage/*`,二者都归 MANAGE;
 * - 其余落地路由本身即前缀(`/supervise`、`/ops`、`/rider`)。
 */
export function scopeOfRole(role: Role): RouteScope | null {
  switch (ROLE_HOME_ROUTE[role]) {
    case CONSUMER_HOME_PATH:
      return null
    case WORKSPACE_PATH:
    case ROUTE_SCOPE.MANAGE:
      return ROUTE_SCOPE.MANAGE
    case ROUTE_SCOPE.SUPERVISE:
      return ROUTE_SCOPE.SUPERVISE
    case ROUTE_SCOPE.OPS:
      return ROUTE_SCOPE.OPS
    case ROUTE_SCOPE.RIDER:
      return ROUTE_SCOPE.RIDER
    default:
      // Role 是闭合枚举,六个取值均已覆盖;未知落地路由不猜测前缀,按无名空间处理
      return null
  }
}

/**
 * 某个角色前缀放行的角色集合:按 scopeOfRole 反查,不另建一份映射。
 * 因此 MANAGE = [MERCHANT, SUPPLIER](消费端落在 `/`,不属于经营前缀)。
 */
export function rolesForScope(scope: RouteScope): readonly Role[] {
  return ROLE_VALUES.filter((role) => scopeOfRole(role) === scope)
}