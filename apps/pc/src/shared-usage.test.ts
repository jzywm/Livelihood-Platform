/**
 * 示例代码(同时是单测):在 apps/pc 中以工作区依赖方式使用 @minsheng/shared 的常量与鉴权模块,
 * 验证 tasks.md 2.2 的「一段使用 shared 常量的示例代码通过 tsc --noEmit」。
 * 放在测试文件中的原因:apps/pc/src 下全部 ts/tsx 计入覆盖率阈值,测试文件被 coverage.exclude 排除。
 */
import { afterEach, describe, expect, it } from 'vitest'
import {
  ErrorCode,
  GATEWAY_ERROR_CODES,
  HealthStatus,
  RealNameStatus,
  ROLE_HOME_ROUTE,
  ROUTE_SCOPE,
  Role,
  clearSession,
  getAuthHeader,
  getPrimaryRole,
  getRoles,
  hasAnyRole,
  hasRole,
  isRole,
  maskIdCard,
  maskPhone,
  setSession,
} from '@minsheng/shared'

afterEach(() => {
  clearSession()
})

describe('shared 枚举与状态常量', () => {
  it('业务码取值与后端契约一致', () => {
    expect(ErrorCode.SUCCESS).toBe(0)
    expect(ErrorCode.UNAUTHENTICATED).toBe(2001)
    expect(ErrorCode.STATE_NOT_ALLOWED).toBe(3007)
    expect(GATEWAY_ERROR_CODES).toContain(ErrorCode.GATEWAY_UNAVAILABLE)
  })

  it('状态枚举取值与后端契约一致', () => {
    expect(HealthStatus.DOWN).toBe('DOWN')
    expect(RealNameStatus.REALNAMED).toBe('REALNAMED')
  })

  it('角色字符串可被收窄为 Role', () => {
    expect(isRole('REGULATOR')).toBe(true)
    expect(isRole('RIDER')).toBe(false)
    expect(isRole(undefined)).toBe(false)
    expect(isRole(2001)).toBe(false)
  })

  it('角色决定登录后落入的工作台路由', () => {
    expect(ROLE_HOME_ROUTE[Role.CONSUMER]).toBe('/')
    expect(ROLE_HOME_ROUTE[Role.MERCHANT]).toBe('/workspace')
    expect(ROLE_HOME_ROUTE[Role.SUPPLIER]).toBe('/workspace')
    expect(ROLE_HOME_ROUTE[Role.REGULATOR]).toBe(ROUTE_SCOPE.SUPERVISE)
    // 运营 / 骑手两条端本期 PC 端零页面,落地改指消费端首页(trim-pc-to-delivered-scope design.md D8):
    // 原来的 `/ops`、`/rider` 会直接落「页面不存在」;前缀常量本身仍在 ROUTE_SCOPE 保留。
    expect(ROLE_HOME_ROUTE[Role.OPERATOR]).toBe('/')
    expect(ROLE_HOME_ROUTE[Role.WORKER]).toBe('/')
  })

  it('脱敏函数统一出口', () => {
    expect(maskPhone('13800000000')).toBe('138****0000')
    expect(maskIdCard('110101199001011234')).toBe('110101********1234')
  })
})

describe('shared 鉴权模块驱动页面级权限判断', () => {
  it('监管角色可进入监管工作台,但不能取运营角色能力', () => {
    setSession({ token: 'jwt-token', roles: [Role.REGULATOR], primaryRole: Role.REGULATOR })
    expect(getRoles()).toEqual([Role.REGULATOR])
    expect(getPrimaryRole()).toBe(Role.REGULATOR)
    expect(getAuthHeader()).toBe('Bearer jwt-token')
    expect(hasRole(Role.REGULATOR)).toBe(true)
    expect(hasAnyRole([Role.OPERATOR, Role.REGULATOR])).toBe(true)
    expect(hasAnyRole([Role.OPERATOR])).toBe(false)
  })

  it('多角色集合:任一角色命中即放行(跨场景)', () => {
    setSession({
      token: 'jwt-token',
      roles: [Role.CONSUMER, Role.MERCHANT],
      primaryRole: Role.MERCHANT,
    })
    expect(hasRole(Role.CONSUMER)).toBe(true)
    expect(hasRole(Role.MERCHANT)).toBe(true)
    expect(hasAnyRole([Role.MERCHANT])).toBe(true)
    expect(hasAnyRole([Role.REGULATOR, Role.OPERATOR])).toBe(false)
  })

  it('未登录时请求头为空', () => {
    clearSession()
    expect(getAuthHeader()).toBeNull()
    expect(getRoles()).toEqual([])
    expect(getPrimaryRole()).toBeNull()
    expect(hasRole(Role.CONSUMER)).toBe(false)
  })
})