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
  ROLE_VALUES,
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
// 任务 3.1 的映射完整性用例要核对注册表出口(纯函数,本文件只引函数不引组件树)
import { loginLandingRoute, routableRoutes } from './routes/registry'

afterEach(() => {
  clearSession()
})

/**
 * 登录落地表(fix-merchant-login-landing 任务 3.1、design.md D3 第 2 层「映射完整性层」)。
 *
 * 期望值一律**写字面量**,MUST NOT 从 `loginLandingRoute` / `ROLE_HOME_ROUTE` 推导:
 * 期望与实现同源会让「映射写错」自证通过(design.md D3 末段,本仓库已踩过)。
 * `Record<Role, string>` 的完整键同时让「新增角色漏登记」在 `tsc --noEmit` 阶段就报缺键。
 */
const LANDING_BY_ROLE: Record<Role, string> = {
  CONSUMER: '/',
  OPERATOR: '/',
  WORKER: '/',
  MERCHANT: '/workspace',
  SUPPLIER: '/workspace',
  REGULATOR: '/supervise',
}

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

/**
 * fix-merchant-login-landing 任务 3.1:映射完整性层(design.md D3 第 2 层)。
 *
 * 遍历 `Role` 全部取值,逐条断言注册表出口 `loginLandingRoute(role)` 等于硬编码表;
 * 漏一个角色(或把某个角色改指到别的落地页)时,这里先红,不必等页面级用例。
 */
describe('登录落地映射完整性(任务 3.1)', () => {
  it('遍历 Role 全部取值:loginLandingRoute 与硬编码落地表逐条一致', () => {
    for (const role of ROLE_VALUES) {
      expect(loginLandingRoute(role), `角色 ${role} 的落地路由`).toBe(LANDING_BY_ROLE[role])
    }
    // 遍历确实走满了六条取值(不是空集上「全绿」):表里出现的角色键与枚举取值逐一对应
    expect(Object.keys(LANDING_BY_ROLE)).toHaveLength(ROLE_VALUES.length)
  })

  it('Role 枚举取值与期望表键集合一致(新增角色漏登记时在此处红)', () => {
    // 枚举(运行时真值)与 ROLE_VALUES 必须同集合:新增取值而 ROLE_VALUES 未跟进时先红
    expect([...Object.values(Role)].sort()).toEqual([...ROLE_VALUES].sort())
    // 期望表必须覆盖每个取值:漏登记的期望不会因为遍历不到而「静默通过」
    expect(Object.keys(LANDING_BY_ROLE).sort()).toEqual([...ROLE_VALUES].sort())
  })

  it('每条落地路径都在注册表内可达(不指向 PC 端零页面的端)', () => {
    // 可达性判据取自注册表自身(`delivery` ∈ {in-scope, base} 且 path 非空),不另建路径清单
    const routablePaths = new Set(routableRoutes().map((entry) => entry.path))
    for (const [role, path] of Object.entries(LANDING_BY_ROLE)) {
      expect(routablePaths.has(path), `角色 ${role} 的落地 ${path} 不在可路由注册表内`).toBe(true)
    }
  })
})