import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { isAuthenticated } from '@minsheng/shared'
import type { Role } from '@minsheng/shared'
import { ForbiddenPage } from '../pages/placeholders'
import { selectBootstrapping, useSessionStore } from '../stores/sessionStore'
import { LOGIN_PATH } from '../routes/paths'

/** 守卫判定结果:放行 / 跳登录 / 无权限态 */
export type GuardDecision = 'allow' | 'login' | 'forbidden'

/**
 * 守卫判定(纯函数,便于单测,不依赖 React)。
 *
 * 判定顺序即语义(refactor-multi-end-routing spec「角色判定基于角色集合」、
 * design.md D3/D7):
 * 1. 未登录:一律先登录(pageflow「checkout → login」拦截点),并保留来路;
 * 2. 角色加载中(会话已建立、`/acc/me` 未返回):放行等待,MUST NOT 按无权限处理;
 * 3. `requiredRoles` 为空:共享能力域 / 消费端路由,只判登录(D2、spec「共享能力域」);
 * 4. 加载已结束但角色集合为空:不得放行角色专属前缀(没有角色就是没有凭据),
 *    给无权限态而不是当作「还没拿到」(空集合 + 加载中已在第 2 步放行);
 * 5. 集合求交:当前角色集合与目标路由所需角色有交集即放行,否则给无权限态
 *    (D7:只负责「进不了这条路由」,数据级越权不进守卫)。
 */
export function resolveGuard(input: {
  authenticated: boolean
  roles: readonly Role[]
  /** 角色加载态,来自 sessionStore */
  roleLoading: boolean
  requiredRoles: readonly Role[]
}): GuardDecision {
  if (!input.authenticated) return 'login'
  if (input.roleLoading) return 'allow'
  if (input.requiredRoles.length === 0) return 'allow'
  if (input.roles.length === 0) return 'forbidden'
  return input.roles.some((role) => input.requiredRoles.includes(role)) ? 'allow' : 'forbidden'
}

/**
 * 路由守卫:挂在需要登录/角色的路由上,放行时渲染子路由(Outlet)。
 * 令牌的事实源仍是 shared 的 auth(store 不另存令牌副本);角色集合与加载态
 * 从 sessionStore 读(design.md D3:一人多角色,判定对集合成立)。
 */
export default function RequireAuth({ requiredRoles = [] }: { requiredRoles?: readonly Role[] }) {
  const location = useLocation()
  const roles = useSessionStore((state) => state.roles)
  const roleLoading = useSessionStore((state) => state.roleLoading)
  const bootstrapping = useSessionStore(selectBootstrapping)

  /**
   * 启动引导未决:此刻会话还没恢复,`isAuthenticated()` 必然是 false,
   * 按常规判定会把用户甩去登录页(并留下一条假的来路),所以此处什么都不渲染、
   * 也**不做任何判定**;结论出来(`SessionGate` 收尾)后本组件会重新渲染。
   */
  if (bootstrapping) return null

  const decision = resolveGuard({
    authenticated: isAuthenticated(),
    roles,
    roleLoading,
    requiredRoles,
  })

  if (decision === 'login') {
    return (
      <Navigate
        to={LOGIN_PATH}
        replace
        state={{ from: `${location.pathname}${location.search}` }}
      />
    )
  }

  if (decision === 'forbidden') return <ForbiddenPage />

  return <Outlet />
}
