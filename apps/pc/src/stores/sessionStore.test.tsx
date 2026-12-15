import { afterEach, describe, expect, it } from 'vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import {
  Role,
  getPrimaryRole,
  getRoles,
  getToken,
  isAuthenticated,
  setSession,
} from '@minsheng/shared'
import { loginLandingRoute, requiredRolesByScope } from '../routes/registry'
import { hasSessionHint, markSessionHint } from '../lib/sessionHint'
import type { RouteScopeKey } from '../routes/registry'
import { resolveGuard } from '../guards/RequireAuth'
import type { GuardDecision } from '../guards/RequireAuth'
import {
  selectAuthenticated,
  selectPrimaryRole,
  selectRole,
  selectRoleLoading,
  selectRoles,
  selectUserId,
  useSessionStore,
} from './index'

afterEach(() => {
  cleanup()
  // logout 同时清 shared auth 与 store 镜像,天然完成用例间隔离
  useSessionStore.getState().logout()
})

/** 组件 A:只订阅「是否登录 + 角色 + 角色加载态」 */
function AuthBadge() {
  const authenticated = useSessionStore(selectAuthenticated)
  const roles = useSessionStore(selectRoles)
  const role = useSessionStore(selectRole)
  const roleLoading = useSessionStore(selectRoleLoading)
  return (
    <p data-testid="badge">
      {[
        `${authenticated ? '已登录' : '未登录'}`,
        roles.join('+') || '无角色',
        role ?? '无主角色',
        roleLoading ? '加载中' : '已就绪',
      ].join('/')}
    </p>
  )
}

/** 组件 B:只订阅当前用户标识;与 A 之间没有任何 props / Context 传值 */
function UserLabel() {
  const userId = useSessionStore(selectUserId)
  return <p data-testid="user">{userId ?? '匿名'}</p>
}

describe('sessionStore:跨组件共享会话状态(任务 3.2)', () => {
  it('两个互不相连的组件共享同一 store 实例,一次登录动作使两者同步变化', () => {
    render(
      <>
        <AuthBadge />
        <UserLabel />
      </>,
    )

    expect(screen.getByTestId('badge').textContent).toBe('未登录/无角色/无主角色/已就绪')
    expect(screen.getByTestId('user').textContent).toBe('匿名')

    act(() => {
      useSessionStore.getState().login({
        token: 'jwt-token',
        roles: [Role.REGULATOR],
        primaryRole: Role.REGULATOR,
        userId: 'u-1001',
      })
    })

    // 两个组件同时变化 = 它们订阅的是同一个模块单例 store,而不是各自复制的状态
    expect(screen.getByTestId('badge').textContent).toBe('已登录/REGULATOR/REGULATOR/已就绪')
    expect(screen.getByTestId('user').textContent).toBe('u-1001')
    expect(useSessionStore.getState().userId).toBe('u-1001')
  })
})

describe('sessionStore:动作编排(写操作一律委托 shared auth)', () => {
  it('login 把令牌与角色集合交给 shared auth,store 状态里没有令牌字段', () => {
    act(() => {
      useSessionStore.getState().login({
        token: 'jwt-token',
        roles: [Role.CONSUMER, Role.MERCHANT],
        primaryRole: Role.MERCHANT,
      })
    })

    expect(getToken()).toBe('jwt-token')
    expect(getRoles()).toEqual([Role.CONSUMER, Role.MERCHANT])
    expect(getPrimaryRole()).toBe(Role.MERCHANT)
    expect(isAuthenticated()).toBe(true)
    // 令牌不另存副本:store 深一层也没有 token 字段
    expect(Object.keys(useSessionStore.getState())).not.toContain('token')
  })

  it('登录未同时给角色集合时置 roleLoading,setRoles 回填后加载态结束', () => {
    act(() => {
      useSessionStore.getState().login({ token: 'jwt-token' })
    })
    expect(useSessionStore.getState().roleLoading).toBe(true)
    expect(useSessionStore.getState().roles).toEqual([])
    expect(useSessionStore.getState().role).toBeNull()

    act(() => {
      useSessionStore.getState().setRoles([Role.OPERATOR], Role.OPERATOR)
    })
    expect(useSessionStore.getState()).toMatchObject({
      roles: [Role.OPERATOR],
      primaryRole: Role.OPERATOR,
      role: Role.OPERATOR,
      roleLoading: false,
    })
    expect(getRoles()).toEqual([Role.OPERATOR])
    expect(getPrimaryRole()).toBe(Role.OPERATOR)
  })

  it('多角色集合镜像:`role` 只作 primaryRole 别名,selectRoles 给出完整集合', () => {
    act(() => {
      useSessionStore.getState().login({
        token: 'jwt-token',
        roles: [Role.CONSUMER, Role.MERCHANT],
        primaryRole: Role.MERCHANT,
      })
    })

    expect(selectRoles(useSessionStore.getState())).toEqual([Role.CONSUMER, Role.MERCHANT])
    expect(selectPrimaryRole(useSessionStore.getState())).toBe(Role.MERCHANT)
    expect(selectRole(useSessionStore.getState())).toBe(Role.MERCHANT)
  })

  it('setRoles 可整体换集合,clearRoles 只清角色不退出登录', () => {
    act(() => {
      useSessionStore.getState().login({
        token: 'jwt-token',
        roles: [Role.CONSUMER],
        primaryRole: Role.CONSUMER,
      })
    })
    act(() => {
      useSessionStore.getState().setRoles([Role.SUPPLIER, Role.MERCHANT], Role.SUPPLIER)
    })
    expect(useSessionStore.getState().roles).toEqual([Role.SUPPLIER, Role.MERCHANT])
    expect(useSessionStore.getState().role).toBe(Role.SUPPLIER)
    expect(getRoles()).toEqual([Role.SUPPLIER, Role.MERCHANT])

    act(() => {
      useSessionStore.getState().clearRoles()
    })
    expect(useSessionStore.getState().roles).toEqual([])
    expect(useSessionStore.getState().role).toBeNull()
    expect(useSessionStore.getState().primaryRole).toBeNull()
    expect(getRoles()).toEqual([])
    expect(getPrimaryRole()).toBeNull()
    expect(useSessionStore.getState().authenticated).toBe(true)
    expect(getToken()).toBe('jwt-token')
  })

  it('setRoles 省略主角色时保留既有主角色(不按集合顺序猜)', () => {
    act(() => {
      useSessionStore.getState().login({
        token: 'jwt-token',
        roles: [Role.CONSUMER, Role.MERCHANT],
        primaryRole: Role.MERCHANT,
      })
    })
    act(() => {
      useSessionStore.getState().setRoles([Role.CONSUMER, Role.MERCHANT, Role.SUPPLIER])
    })

    expect(useSessionStore.getState().primaryRole).toBe(Role.MERCHANT)
  })

  it('setPrimaryRole 切换主角色并托管到 shared auth', () => {
    act(() => {
      useSessionStore.getState().setPrimaryRole(Role.REGULATOR)
    })

    expect(useSessionStore.getState().role).toBe(Role.REGULATOR)
    expect(useSessionStore.getState().roles).toEqual([Role.REGULATOR])
    expect(getPrimaryRole()).toBe(Role.REGULATOR)
    expect(useSessionStore.getState().roleLoading).toBe(false)
  })

  it('logout 同时清 shared auth 与 store 镜像', () => {
    act(() => {
      useSessionStore.getState().login({
        token: 'jwt-token',
        roles: [Role.OPERATOR, Role.REGULATOR],
        primaryRole: Role.OPERATOR,
        userId: 'u-7',
      })
    })
    act(() => {
      useSessionStore.getState().logout()
    })

    expect(getToken()).toBeNull()
    expect(isAuthenticated()).toBe(false)
    expect(useSessionStore.getState()).toMatchObject({
      authenticated: false,
      userId: null,
      roles: [],
      primaryRole: null,
      role: null,
      roleLoading: false,
    })
  })

  it('setUserId / setRoleLoading / syncFromAuth 各自更新对应镜像', () => {
    act(() => {
      useSessionStore.getState().setUserId('u-9')
    })
    expect(useSessionStore.getState().userId).toBe('u-9')

    act(() => {
      useSessionStore.getState().setRoleLoading(true)
    })
    expect(useSessionStore.getState().roleLoading).toBe(true)

    // 外部(如请求拦截器)直接写 shared auth 后,用 syncFromAuth 对齐镜像
    setSession({
      token: 'ext-token',
      roles: [Role.CONSUMER, Role.WORKER],
      primaryRole: Role.WORKER,
    })
    act(() => {
      useSessionStore.getState().syncFromAuth()
    })
    expect(useSessionStore.getState()).toMatchObject({
      authenticated: true,
      roles: [Role.CONSUMER, Role.WORKER],
      primaryRole: Role.WORKER,
      role: Role.WORKER,
    })
  })

  it('登录动作不落盘:浏览器存储仍为空(令牌只驻留内存)', () => {
    act(() => {
      useSessionStore.getState().login({
        token: 'jwt-token',
        roles: [Role.OPERATOR],
        primaryRole: Role.OPERATOR,
        userId: 'u-1',
      })
    })

    // 整个 apps/pc/src 中唯一一处触及浏览器存储的代码:只断言它没有被写入
    expect([localStorage.length, sessionStorage.length]).toEqual([0, 0])
  })
})

/**
 * 当前会话的落地路由:先取会话层的主角色,再问注册表 `loginLandingRoute`。
 * 本测试 MUST NOT 另写「角色 → 路径」映射——落点是注册表的单一事实源(design.md D6)。
 */
function landingRouteOfSession(): string | null {
  const primaryRole = useSessionStore.getState().primaryRole
  return primaryRole === null ? null : loginLandingRoute(primaryRole)
}

/**
 * 真实守卫的判定:所需角色取自注册表(`router.tsx` 就是这么挂 `RequireAuth` 的),
 * 判定走守卫导出的纯函数 `resolveGuard`,不在测试里另写一套放行规则。
 */
function guardDecisionFor(scope: RouteScopeKey): GuardDecision {
  const { authenticated, roles, roleLoading } = useSessionStore.getState()
  return resolveGuard({
    authenticated,
    roles,
    roleLoading,
    requiredRoles: requiredRolesByScope(scope),
  })
}

describe('sessionStore:演示身份注入 MERCHANT / REGULATOR(任务 4.1、design.md D6)', () => {
  it('演示登录 MERCHANT:角色经会话层注入,落地 /workspace', () => {
    act(() => {
      useSessionStore.getState().loginAsDemo(Role.MERCHANT)
    })

    const state = useSessionStore.getState()
    // 角色事实源仍是 shared auth(store 只是镜像),演示身份不新增第二个角色持有者
    expect(state.roles).toEqual([Role.MERCHANT])
    expect(state.primaryRole).toBe(Role.MERCHANT)
    expect(state.role).toBe(Role.MERCHANT)
    expect(state.roleLoading).toBe(false)
    expect(isAuthenticated()).toBe(true)
    expect(getRoles()).toEqual([Role.MERCHANT])
    expect(getPrimaryRole()).toBe(Role.MERCHANT)
    // 落点由注册表派生:精确断言经营端入口页
    expect(landingRouteOfSession()).toBe('/workspace')
    // 演示登录同样不落盘(令牌只驻留内存)
    expect([localStorage.length, sessionStorage.length]).toEqual([0, 0])
  })

  it('演示登录 REGULATOR:角色经会话层注入,落地 /supervise', () => {
    act(() => {
      useSessionStore.getState().loginAsDemo(Role.REGULATOR)
    })

    const state = useSessionStore.getState()
    expect(state.roles).toEqual([Role.REGULATOR])
    expect(state.primaryRole).toBe(Role.REGULATOR)
    expect(state.role).toBe(Role.REGULATOR)
    expect(state.roleLoading).toBe(false)
    expect(isAuthenticated()).toBe(true)
    expect(getRoles()).toEqual([Role.REGULATOR])
    expect(getPrimaryRole()).toBe(Role.REGULATOR)
    // 落点由注册表派生:精确断言监管端工作台
    expect(landingRouteOfSession()).toBe('/supervise')
  })

  it('跨角色访问仍被守卫拒绝:监管身份进不了经营前缀,经营身份也进不了监管前缀', () => {
    act(() => {
      useSessionStore.getState().loginAsDemo(Role.REGULATOR)
    })
    // 只拿到监管角色:本域放行,跨域给无权限态(不是跳登录,不是放行)
    expect(guardDecisionFor('supervise')).toBe('allow')
    expect(guardDecisionFor('manage')).toBe('forbidden')
    // 演示登录是整体替换角色集合,不把上一次的身份叠加进来
    expect(useSessionStore.getState().roles).toEqual([Role.REGULATOR])

    act(() => {
      useSessionStore.getState().loginAsDemo(Role.MERCHANT)
    })
    expect(guardDecisionFor('manage')).toBe('allow')
    expect(guardDecisionFor('supervise')).toBe('forbidden')
    expect(useSessionStore.getState().roles).toEqual([Role.MERCHANT])
  })

  it('无身份时不放行:未登录跳登录,登录但无对应角色给无权限态,演示开关不构成放行依据', () => {
    act(() => {
      useSessionStore.getState().logout()
    })
    // 未登录:两个后台前缀一律先跳登录(MUST NOT 因演示开关直接放行)
    expect(guardDecisionFor('manage')).toBe('login')
    expect(guardDecisionFor('supervise')).toBe('login')

    // 已登录、角色加载结束但集合为空:没有角色就是没有凭据,给无权限态
    act(() => {
      useSessionStore.getState().login({ token: 'jwt-token' })
      useSessionStore.getState().setRoleLoading(false)
    })
    expect(useSessionStore.getState().roles).toEqual([])
    expect(guardDecisionFor('manage')).toBe('forbidden')
    expect(guardDecisionFor('supervise')).toBe('forbidden')

    // 演示身份只能经显式注入获得:消费身份(未注入后台角色)进不了两个后台前缀
    act(() => {
      useSessionStore.getState().login({
        token: 'jwt-token',
        roles: [Role.CONSUMER],
        primaryRole: Role.CONSUMER,
      })
    })
    expect(useSessionStore.getState().roles).toEqual([Role.CONSUMER])
    expect(guardDecisionFor('manage')).toBe('forbidden')
    expect(guardDecisionFor('supervise')).toBe('forbidden')
  })

  it('默认行为不变:未显式注入演示身份时仍是消费身份,登录不写入后台角色', () => {
    // 联调通道(mock / 本地登录)默认回 CONSUMER:会话层照旧落消费身份与 `/`
    act(() => {
      useSessionStore.getState().login({
        token: 'jwt-token',
        roles: [Role.CONSUMER],
        primaryRole: Role.CONSUMER,
      })
    })
    const consumerState = useSessionStore.getState()
    expect(consumerState.roles).toEqual([Role.CONSUMER])
    expect(consumerState.primaryRole).toBe(Role.CONSUMER)
    expect(consumerState.roles).not.toContain(Role.MERCHANT)
    expect(consumerState.roles).not.toContain(Role.REGULATOR)
    expect(landingRouteOfSession()).toBe('/')

    // 登录只给令牌、角色待 /acc/me 回填的链路同样不会凭空注入后台角色
    act(() => {
      useSessionStore.getState().login({ token: 'jwt-token' })
    })
    expect(useSessionStore.getState().roles).toEqual([])
    expect(useSessionStore.getState().primaryRole).toBeNull()
    expect(landingRouteOfSession()).toBeNull()
  })
})
describe('sessionStore:「本机曾登录」标记(add-desktop-session-bootstrap tasks 2.1)', () => {
  it('登出清除标记;登录动作本身不写标记(置位由登录页负责)', () => {
    window.localStorage.clear()

    act(() => {
      useSessionStore.getState().login({
        token: 'jwt-token',
        roles: [Role.MERCHANT],
        primaryRole: Role.MERCHANT,
      })
    })
    expect(hasSessionHint()).toBe(false)

    markSessionHint()
    expect(hasSessionHint()).toBe(true)

    act(() => {
      useSessionStore.getState().logout()
    })
    expect(hasSessionHint()).toBe(false)
  })
})
