import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { ROLE_VALUES, ROUTE_SCOPE, Role, clearSession } from '@minsheng/shared'
import RequireAuth, { resolveGuard } from './RequireAuth'
import { useSessionStore } from '../stores/sessionStore'
import { rolesForScope } from '../routes/paths'

afterEach(() => {
  cleanup()
  clearSession()
  // logout 同时清 shared auth 与 store 镜像(角色集合 / 主角色 / 加载态)
  useSessionStore.getState().logout()
})

/**
 * 角色专属前缀的代表:`/ops`(运营)。
 *
 * `rolesForScope(OPS)` 是稳定的单元素集合:`routes/paths.ts` 按父 agent 裁决 R-6 用显式表
 * `ROLE_SCOPE` 登记能力域归属,`OPERATOR → OPS` 恒成立,**与登录落地改指 `/` 无关**
 * (落地语义只由 `ROLE_HOME_ROUTE` 表达,design D8 只改落地点、不改能力域归属)。
 * 本期 `/ops` 前缀树被开关摘除(任务 2.3)也不影响本文件:这里的 `<Routes>` 是自建的最小路由树,
 * 守卫直接挂在 `/ops` 上,不依赖 `router.tsx` 的挂载状态与布局 chunk。故 fixture 仍取
 * `/ops` + `rolesForScope(OPS)`,直接覆盖 OPS 能力域前缀的守卫分支;
 * **断言语义(加载中放行 / 加载结束无角色拒绝 / 命中放行)一条未改**。
 */
const ROLE_SCOPED_REQUIRED = rolesForScope(ROUTE_SCOPE.OPS)

/** 把守卫挂在 /orders 上:未登录时 Navigate 到 /auth/login,放行时渲染子路由 */
function renderGuarded(path: string, requiredRoles: readonly Role[]) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path={path} element={<RequireAuth requiredRoles={requiredRoles} />}>
          <Route index element={<p>守卫放行内容</p>} />
        </Route>
        <Route path="/auth/login" element={<p>登录页</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('resolveGuard 分支(tasks 3.3:集合求交)', () => {
  it('分支一 未登录 → login(任何允许集合都不放行)', () => {
    expect(
      resolveGuard({
        authenticated: false,
        roles: [],
        roleLoading: false,
        requiredRoles: ROLE_VALUES,
      }),
    ).toBe('login')
    // 角色已回填但令牌失效(会话过期)同样先登录
    expect(
      resolveGuard({
        authenticated: false,
        roles: [Role.OPERATOR],
        roleLoading: false,
        requiredRoles: ROLE_VALUES,
      }),
    ).toBe('login')
  })

  it('分支二 角色加载中(集合为空)→ allow(等待回填,不误判无权限)', () => {
    expect(
      resolveGuard({
        authenticated: true,
        roles: [],
        roleLoading: true,
        requiredRoles: ROLE_SCOPED_REQUIRED,
      }),
    ).toBe('allow')
  })

  it('分支三 加载已结束且角色集合为空 + 非空 requiredRoles → forbidden(没有角色就不能进角色专属前缀)', () => {
    expect(
      resolveGuard({
        authenticated: true,
        roles: [],
        roleLoading: false,
        requiredRoles: ROLE_SCOPED_REQUIRED,
      }),
    ).toBe('forbidden')
  })

  it('分支三之补 加载已结束且角色集合为空 + 空 requiredRoles → allow(只判登录的页面)', () => {
    expect(
      resolveGuard({
        authenticated: true,
        roles: [],
        roleLoading: false,
        requiredRoles: [],
      }),
    ).toBe('allow')
  })

  it('分支四 requiredRoles 为空且已登录 → allow(共享能力域只判登录)', () => {
    expect(
      resolveGuard({
        authenticated: true,
        roles: [Role.WORKER],
        roleLoading: false,
        requiredRoles: [],
      }),
    ).toBe('allow')
  })

  it('分支五 角色集合与 requiredRoles 无交集 → forbidden', () => {
    expect(
      resolveGuard({
        authenticated: true,
        roles: [Role.OPERATOR],
        roleLoading: false,
        requiredRoles: rolesForScope(ROUTE_SCOPE.SUPERVISE),
      }),
    ).toBe('forbidden')
  })

  it('多角色集合中含所需角色 → allow(不被其他角色拖成无权限)', () => {
    expect(
      resolveGuard({
        authenticated: true,
        roles: [Role.CONSUMER, Role.MERCHANT],
        roleLoading: false,
        requiredRoles: rolesForScope(ROUTE_SCOPE.MANAGE),
      }),
    ).toBe('allow')
    expect(
      resolveGuard({
        authenticated: true,
        roles: [Role.CONSUMER, Role.REGULATOR],
        roleLoading: false,
        requiredRoles: rolesForScope(ROUTE_SCOPE.SUPERVISE),
      }),
    ).toBe('allow')
  })
})

describe('RequireAuth 从 sessionStore 读角色集合', () => {
  it('未登录渲染跳转登录页(from 来路保留由 router.test 的 LocationProbe 断言)', () => {
    renderGuarded('/orders', ROLE_VALUES)

    expect(screen.getByText('登录页')).toBeTruthy()
    expect(screen.queryByText('守卫放行内容')).toBeNull()
  })

  it('已登录但 store 置 roleLoading=true 时放行等待', () => {
    useSessionStore.getState().login({ token: 'jwt-token' })

    renderGuarded('/ops', ROLE_SCOPED_REQUIRED)

    expect(screen.getByText('守卫放行内容')).toBeTruthy()
  })

  it('加载结束且角色集合与该前缀无交集时渲染无权限态而非空白', () => {
    useSessionStore.getState().login({
      token: 'jwt-token',
      roles: [Role.REGULATOR],
      primaryRole: Role.REGULATOR,
    })

    renderGuarded('/ops', ROLE_SCOPED_REQUIRED)

    expect(screen.getByRole('heading', { name: '无权限' })).toBeTruthy()
    expect(screen.queryByText('守卫放行内容')).toBeNull()
  })

  it('加载结束且角色集合命中时放行', () => {
    useSessionStore.getState().login({
      token: 'jwt-token',
      roles: [Role.OPERATOR],
      primaryRole: Role.OPERATOR,
    })

    renderGuarded('/ops', ROLE_SCOPED_REQUIRED)

    expect(screen.getByText('守卫放行内容')).toBeTruthy()
  })

  it('加载结束但角色集合仍为空时,角色专属前缀给无权限态(不再当作等待)', () => {
    useSessionStore.getState().login({ token: 'jwt-token' })
    // 模拟 /acc/me 已失败或返回不可识别角色:加载态收口,但集合仍为空
    useSessionStore.getState().setRoleLoading(false)

    renderGuarded('/ops', ROLE_SCOPED_REQUIRED)

    expect(screen.getByRole('heading', { name: '无权限' })).toBeTruthy()
    expect(screen.queryByText('守卫放行内容')).toBeNull()
  })

  it('多角色集合中含所需角色时放行(跨场景不被拦截)', () => {
    useSessionStore.getState().login({
      token: 'jwt-token',
      roles: [Role.CONSUMER, Role.MERCHANT],
      primaryRole: Role.MERCHANT,
    })

    renderGuarded('/manage', rolesForScope(ROUTE_SCOPE.MANAGE))
    expect(screen.getByText('守卫放行内容')).toBeTruthy()
  })
})