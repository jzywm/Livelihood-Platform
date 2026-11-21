import { afterEach, describe, expect, it } from 'vitest'
import { Role, ROUTE_SCOPE, getPrimaryRole, getRoles } from '@minsheng/shared'
import { useSessionStore } from './sessionStore'
import {
  selectHomeScope,
  selectPermissionPrimaryRole,
  selectPermissionRole,
  selectPermissionRoleLoading,
  selectPermissionRoles,
  usePermissionStore,
} from './permissionStore'

afterEach(() => {
  useSessionStore.getState().logout()
})

describe('permissionStore:无角色态', () => {
  it('无角色时 hasRole / hasAnyRole / canEnterScope 一律 false,homeScope 为 null', () => {
    const store = usePermissionStore.getState()

    expect(selectPermissionRole(store)).toBeNull()
    expect(selectPermissionRoles(store)).toEqual([])
    expect(selectPermissionPrimaryRole(store)).toBeNull()
    expect(store.hasRole(Role.OPERATOR)).toBe(false)
    expect(store.hasAnyRole([Role.OPERATOR, Role.REGULATOR])).toBe(false)
    expect(store.canEnterScope(ROUTE_SCOPE.OPS)).toBe(false)
    expect(store.canEnterScope(ROUTE_SCOPE.MANAGE)).toBe(false)
    expect(selectHomeScope(store)).toBeNull()
  })
})

describe('permissionStore:单角色镜像(任务 3.4)', () => {
  it('登录单角色后集合、主角色与 role 别名一致,canEnterScope 按角色所属前缀生效', () => {
    useSessionStore.getState().login({
      token: 'jwt-token',
      roles: [Role.REGULATOR],
      primaryRole: Role.REGULATOR,
      userId: 'u-2',
    })

    const store = usePermissionStore.getState()
    expect(store.role).toBe(Role.REGULATOR)
    expect(store.primaryRole).toBe(Role.REGULATOR)
    expect(store.roles).toEqual([Role.REGULATOR])
    expect(store.hasRole(Role.REGULATOR)).toBe(true)
    expect(store.hasRole(Role.OPERATOR)).toBe(false)
    expect(store.canEnterScope(ROUTE_SCOPE.SUPERVISE)).toBe(true)
    expect(store.canEnterScope(ROUTE_SCOPE.OPS)).toBe(false)
    expect(selectHomeScope(store)).toBe(ROUTE_SCOPE.SUPERVISE)
  })

  it('消费端角色落在根命名空间:不属于任何工作台前缀,homeScope 为 null', () => {
    useSessionStore.getState().login({
      token: 'jwt-token',
      roles: [Role.CONSUMER],
      primaryRole: Role.CONSUMER,
    })

    const store = usePermissionStore.getState()
    expect(store.hasRole(Role.CONSUMER)).toBe(true)
    // 消费端落地是 /(根命名空间),不是 /manage 前缀
    expect(store.canEnterScope(ROUTE_SCOPE.MANAGE)).toBe(false)
    expect(selectHomeScope(store)).toBeNull()
  })

  it('经营角色经 /workspace 入口归 MANAGE 前缀(design.md D5 反推)', () => {
    useSessionStore.getState().login({
      token: 'jwt-token',
      roles: [Role.SUPPLIER],
      primaryRole: Role.SUPPLIER,
    })

    const store = usePermissionStore.getState()
    expect(store.canEnterScope(ROUTE_SCOPE.MANAGE)).toBe(true)
    expect(store.canEnterScope(ROUTE_SCOPE.SUPERVISE)).toBe(false)
    expect(selectHomeScope(store)).toBe(ROUTE_SCOPE.MANAGE)
  })
})

describe('permissionStore:多角色镜像(一人多角色,跨场景)', () => {
  it('消费端 + 经营端:两个工作台都可进,hasRole 对集合判定', () => {
    useSessionStore.getState().login({
      token: 'jwt-token',
      roles: [Role.CONSUMER, Role.MERCHANT],
      primaryRole: Role.MERCHANT,
    })

    const store = usePermissionStore.getState()
    expect(store.roles).toEqual([Role.CONSUMER, Role.MERCHANT])
    expect(store.primaryRole).toBe(Role.MERCHANT)
    expect(store.role).toBe(Role.MERCHANT)
    expect(store.hasRole(Role.CONSUMER)).toBe(true)
    expect(store.hasRole(Role.MERCHANT)).toBe(true)
    expect(store.hasRole(Role.REGULATOR)).toBe(false)
    // 集合中存在角色其落地前缀落在该端即放行:MANAGE 由 MERCHANT 命中
    expect(store.canEnterScope(ROUTE_SCOPE.MANAGE)).toBe(true)
    expect(store.canEnterScope(ROUTE_SCOPE.SUPERVISE)).toBe(false)
    expect(selectHomeScope(store)).toBe(ROUTE_SCOPE.MANAGE)
  })

  it('监管 + 运营:两个前缀同时可进,hasAnyRole 对集合求交', () => {
    useSessionStore.getState().login({
      token: 'jwt-token',
      roles: [Role.REGULATOR, Role.OPERATOR],
      primaryRole: Role.REGULATOR,
    })

    const store = usePermissionStore.getState()
    expect(store.canEnterScope(ROUTE_SCOPE.SUPERVISE)).toBe(true)
    expect(store.canEnterScope(ROUTE_SCOPE.OPS)).toBe(true)
    expect(store.canEnterScope(ROUTE_SCOPE.MANAGE)).toBe(false)
    expect(store.hasAnyRole([Role.CONSUMER, Role.OPERATOR])).toBe(true)
    expect(store.hasAnyRole([Role.MERCHANT])).toBe(false)
    expect(store.hasAnyRole([])).toBe(false)
    // 主角色只影响登录落地,不影响集合准入
    expect(selectHomeScope(store)).toBe(ROUTE_SCOPE.SUPERVISE)
  })
})

describe('permissionStore:写入口唯一(委托 sessionStore 落到 shared auth)', () => {
  it('setRoles 写 shared auth,镜像随之更新', () => {
    usePermissionStore.getState().setRoles([Role.WORKER], Role.WORKER)

    expect(getRoles()).toEqual([Role.WORKER])
    expect(getPrimaryRole()).toBe(Role.WORKER)
    expect(usePermissionStore.getState().roles).toEqual([Role.WORKER])
    expect(usePermissionStore.getState().canEnterScope(ROUTE_SCOPE.RIDER)).toBe(true)
  })

  it('setPrimaryRole 委托 sessionStore:主角色与集合同时落到 shared auth', () => {
    usePermissionStore.getState().setPrimaryRole(Role.OPERATOR)

    expect(getPrimaryRole()).toBe(Role.OPERATOR)
    expect(usePermissionStore.getState().role).toBe(Role.OPERATOR)
    expect(usePermissionStore.getState().canEnterScope(ROUTE_SCOPE.OPS)).toBe(true)
  })

  it('clearRoles 清空集合与主角色,所有判断回到 false,但登录态保留', () => {
    useSessionStore.getState().login({
      token: 'jwt-token',
      roles: [Role.OPERATOR, Role.MERCHANT],
      primaryRole: Role.OPERATOR,
    })
    usePermissionStore.getState().clearRoles()

    const store = usePermissionStore.getState()
    expect(store.role).toBeNull()
    expect(store.roles).toEqual([])
    expect(store.hasRole(Role.OPERATOR)).toBe(false)
    expect(store.canEnterScope(ROUTE_SCOPE.OPS)).toBe(false)
    expect(store.canEnterScope(ROUTE_SCOPE.MANAGE)).toBe(false)
    expect(getRoles()).toEqual([])
    expect(getPrimaryRole()).toBeNull()
    expect(useSessionStore.getState().authenticated).toBe(true)
  })

  it('roleLoading 镜像自 sessionStore(守卫据此放行等待)', () => {
    useSessionStore.getState().login({ token: 'jwt-token' })
    expect(selectPermissionRoleLoading(usePermissionStore.getState())).toBe(true)

    useSessionStore.getState().setRoles([Role.CONSUMER], Role.CONSUMER)
    expect(selectPermissionRoleLoading(usePermissionStore.getState())).toBe(false)
    expect(usePermissionStore.getState().role).toBe(Role.CONSUMER)
  })
})