import { beforeEach, describe, expect, it } from 'vitest'
import {
  clearSession,
  getAuthHeader,
  getPrimaryRole,
  getRoles,
  getToken,
  hasAnyRole,
  hasRole,
  isAuthenticated,
  setPrimaryRole,
  setRoles,
  setSession,
  setToken,
} from './auth'
import { Role } from './status'

beforeEach(() => {
  clearSession()
})

describe('令牌持有', () => {
  it('初始状态无令牌、空角色集合、无主角色、未登录', () => {
    expect(getToken()).toBeNull()
    expect(getRoles()).toEqual([])
    expect(getPrimaryRole()).toBeNull()
    expect(isAuthenticated()).toBe(false)
    expect(getAuthHeader()).toBeNull()
  })

  it('写入令牌后可按 Bearer 形式取出请求头', () => {
    setToken(' jwt-token ')
    expect(getToken()).toBe('jwt-token')
    expect(getAuthHeader()).toBe('Bearer jwt-token')
    expect(isAuthenticated()).toBe(true)
  })

  it('空串令牌等价于清除', () => {
    setToken('jwt-token')
    setToken('  ')
    expect(getToken()).toBeNull()
    expect(getAuthHeader()).toBeNull()
    setSession({ token: '  ' })
    expect(getToken()).toBeNull()
  })

  it('令牌不写入本地可读存储与地址栏(apps/docs/06 §2)', () => {
    setSession({
      token: 'jwt-token',
      roles: [Role.REGULATOR],
      primaryRole: Role.REGULATOR,
    })
    expect(window.localStorage.length).toBe(0)
    expect(window.sessionStorage.length).toBe(0)
    expect(window.location.search).toBe('')
  })
})

describe('过期判定', () => {
  it('未设置 expiresAt 时只按令牌有无判定', () => {
    setSession({ token: 'jwt-token' })
    expect(isAuthenticated(Number.MAX_SAFE_INTEGER)).toBe(true)
  })

  it('到期时刻之前已登录,到达后未登录', () => {
    setSession({ token: 'jwt-token', expiresAt: 1_000 })
    expect(isAuthenticated(999)).toBe(true)
    expect(isAuthenticated(1_000)).toBe(false)
  })
})

describe('角色集合:空集合分支(未回填时不做否定判定)', () => {
  it('未回填角色时集合为空,hasRole / hasAnyRole 一律 false', () => {
    setToken('jwt-token')
    expect(getRoles()).toEqual([])
    expect(getPrimaryRole()).toBeNull()
    expect(hasRole(Role.OPERATOR)).toBe(false)
    expect(hasAnyRole([Role.OPERATOR, Role.REGULATOR])).toBe(false)
    expect(hasAnyRole([])).toBe(false)
  })

  it('setRoles 写入空集合等价于清空集合', () => {
    setRoles([Role.WORKER])
    expect(getRoles()).toEqual([Role.WORKER])
    setRoles([])
    expect(getRoles()).toEqual([])
    expect(hasRole(Role.WORKER)).toBe(false)
  })
})

describe('角色集合:单角色分支', () => {
  it('单角色写入后按该角色命中,其它角色不命中', () => {
    setSession({ token: 'jwt-token', roles: [Role.REGULATOR], primaryRole: Role.REGULATOR })
    expect(getRoles()).toEqual([Role.REGULATOR])
    expect(getPrimaryRole()).toBe(Role.REGULATOR)
    expect(hasRole(Role.REGULATOR)).toBe(true)
    expect(hasRole(Role.OPERATOR)).toBe(false)
    expect(hasAnyRole([Role.CONSUMER, Role.REGULATOR])).toBe(true)
    expect(hasAnyRole([Role.OPERATOR])).toBe(false)
  })

  it('只给 primaryRole 时集合退化为该单元素集合(主角色恒属于集合)', () => {
    setSession({ token: 'jwt-token', primaryRole: Role.WORKER })
    expect(getRoles()).toEqual([Role.WORKER])
    expect(getPrimaryRole()).toBe(Role.WORKER)
    expect(hasRole(Role.WORKER)).toBe(true)
  })

  it('回填角色集合不影响已持有令牌,也支持清空集合', () => {
    setToken('jwt-token')
    setRoles([Role.WORKER])
    expect(getRoles()).toEqual([Role.WORKER])
    expect(getToken()).toBe('jwt-token')
    setRoles([])
    expect(getRoles()).toEqual([])
  })
})

describe('角色集合:多角色分支(一人多角色,跨场景)', () => {
  it('多角色集合中任一角色命中即为 true(集合求交)', () => {
    setSession({
      token: 'jwt-token',
      roles: [Role.CONSUMER, Role.MERCHANT],
      primaryRole: Role.MERCHANT,
    })
    expect(getRoles()).toEqual([Role.CONSUMER, Role.MERCHANT])
    expect(getPrimaryRole()).toBe(Role.MERCHANT)
    expect(hasRole(Role.CONSUMER)).toBe(true)
    expect(hasRole(Role.MERCHANT)).toBe(true)
    expect(hasRole(Role.REGULATOR)).toBe(false)
    expect(hasAnyRole([Role.MERCHANT])).toBe(true)
    expect(hasAnyRole([Role.REGULATOR, Role.OPERATOR])).toBe(false)
  })

  it('重复角色去重,且主角色并入集合(不重复)', () => {
    setSession({
      token: 'jwt-token',
      roles: [Role.CONSUMER, Role.MERCHANT, Role.CONSUMER],
      primaryRole: Role.MERCHANT,
    })
    expect(getRoles()).toEqual([Role.CONSUMER, Role.MERCHANT])

    // 无主角色时纯去重(带主角色时见下一条:「漏掉主角色会被并回」)
    clearSession()
    setRoles([Role.OPERATOR, Role.OPERATOR])
    expect(getRoles()).toEqual([Role.OPERATOR])
  })

  it('setRoles 漏掉既有主角色时把它并回集合(主角色恒属于集合)', () => {
    setPrimaryRole(Role.MERCHANT)
    expect(getRoles()).toEqual([Role.MERCHANT])

    setRoles([Role.CONSUMER])
    expect(getPrimaryRole()).toBe(Role.MERCHANT)
    expect(getRoles()).toEqual([Role.CONSUMER, Role.MERCHANT])
    expect(hasRole(Role.MERCHANT)).toBe(true)

    // 集合里已含主角色时不再重复追加
    setRoles([Role.MERCHANT, Role.CONSUMER])
    expect(getRoles()).toEqual([Role.MERCHANT, Role.CONSUMER])
  })

  it('setPrimaryRole 只改主角色,同时把它并入集合', () => {
    setRoles([Role.CONSUMER])
    setPrimaryRole(Role.SUPPLIER)
    expect(getPrimaryRole()).toBe(Role.SUPPLIER)
    expect(getRoles()).toEqual([Role.CONSUMER, Role.SUPPLIER])
    expect(hasRole(Role.CONSUMER)).toBe(true)

    setPrimaryRole(null)
    expect(getPrimaryRole()).toBeNull()
    // 清主角色不反向删除集合成员(集合由 setRoles 管)
    expect(getRoles()).toEqual([Role.CONSUMER, Role.SUPPLIER])
  })

  it('setToken 只换令牌,角色集合与主角色保留', () => {
    setSession({ token: 'old', roles: [Role.CONSUMER, Role.MERCHANT], primaryRole: Role.MERCHANT })
    setToken('new')
    expect(getToken()).toBe('new')
    expect(getRoles()).toEqual([Role.CONSUMER, Role.MERCHANT])
    expect(getPrimaryRole()).toBe(Role.MERCHANT)
  })
})

describe('角色集合:退出清理分支', () => {
  it('clearSession 一并清空令牌、角色集合、主角色与过期时刻', () => {
    setSession({
      token: 'jwt-token',
      roles: [Role.CONSUMER, Role.MERCHANT],
      primaryRole: Role.MERCHANT,
      expiresAt: Date.now() + 60_000,
    })
    clearSession()

    expect(getToken()).toBeNull()
    expect(getRoles()).toEqual([])
    expect(getPrimaryRole()).toBeNull()
    expect(isAuthenticated()).toBe(false)
    expect(hasRole(Role.CONSUMER)).toBe(false)
    expect(hasRole(Role.MERCHANT)).toBe(false)
    expect(hasAnyRole([Role.CONSUMER, Role.MERCHANT])).toBe(false)
    expect(getAuthHeader()).toBeNull()
    // 过期时刻也被清空:重新登录前不得残留旧会话的过期判定
    expect(isAuthenticated(Number.MAX_SAFE_INTEGER)).toBe(false)
  })

  it('clearSession 后重新登录得到新集合,不残留上一账号角色', () => {
    setSession({ token: 'a', roles: [Role.REGULATOR], primaryRole: Role.REGULATOR })
    clearSession()
    setSession({ token: 'b', roles: [Role.OPERATOR], primaryRole: Role.OPERATOR })

    expect(getRoles()).toEqual([Role.OPERATOR])
    expect(hasRole(Role.REGULATOR)).toBe(false)
    expect(hasRole(Role.OPERATOR)).toBe(true)
  })
})