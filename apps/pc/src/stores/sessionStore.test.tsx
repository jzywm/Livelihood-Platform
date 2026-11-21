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