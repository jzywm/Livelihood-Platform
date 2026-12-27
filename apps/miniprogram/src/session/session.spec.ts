/**
 * 会话态与静默换发单测(openspec 任务 1.3;spec「会话与静默换发」四个 Scenario)。
 *
 * 驱动方式:
 * - 请求链路用 1.2 组交付的 `installFakeUni` 假实现,不发真实网络请求;
 * - 换发请求在「自动重试」「轮换覆盖」用例里用注入的假函数,避免多一次 uni 请求;
 * - 「换发失败引导登录」与「令牌不落日志」用真实换发实现端到端跑请求层管道。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@minsheng/api-client'
import {
  clearSession as clearSharedSession,
  getPrimaryRole,
  getRoles,
} from '@minsheng/shared'
import {
  configureSessionHooks,
  installMiniProgramTransport,
  request,
  setRequestLogger,
} from '../request'
import type { RequestLogEntry } from '../request'
import { installFakeUni, uninstallFakeUni } from '../request/test-utils/fake-uni'
import { resetNavigationStateForTest } from '../runtime/navigation'
import { tryRuntime } from '../runtime/uni'
import {
  LOGIN_ROUTE,
  MINIPROGRAM_REFRESH_PATH,
  SESSION_STORAGE_KEYS,
  clearSession,
  createRefreshAccessToken,
  createSessionHooks,
  getAccessToken,
  handleUnauthorized,
  installSession,
  readSession,
  saveSession,
} from './index'
import type { ClientSessionView, SessionRequest } from './index'

/** 一次成功信封(业务码 0) */
const successEnvelope = (data: unknown, traceId = 'trace-ok') => ({
  statusCode: 200,
  data: { code: 0, message: 'ok', data, traceId },
})

/** 访问令牌过期的响应:401 + 2001,请求层据此触发静默换发 */
const expiredEnvelope = () => ({
  statusCode: 401,
  data: { code: 2001, message: '访问令牌过期', traceId: 'trace-expired' },
})

/** 登录 / 换发成功响应体(口径 P-32:access 900 秒、refresh 7 天) */
const sessionView = (overrides: Partial<ClientSessionView> = {}): ClientSessionView => ({
  accessToken: 'at-default',
  tokenType: 'Bearer',
  expiresIn: 900,
  accountId: 'acc_1001',
  role: 'CONSUMER',
  refreshToken: 'rt-default',
  refreshExpiresIn: 604800,
  ...overrides,
})

interface SessionRuntimeFake {
  readonly storage: Map<string, unknown>
  readonly relaunches: { url: string }[]
}

/**
 * 在 1.2 组的 fake uni 上补本地存储与 `reLaunch`。
 * 不另造第二份 `uni.request` 假实现:请求仍由 `installFakeUni` 统一记录与应答。
 */
const installSessionRuntime = (): SessionRuntimeFake => {
  const storage = new Map<string, unknown>()
  const relaunches: { url: string }[] = []
  const runtime = tryRuntime<Record<string, unknown>>('session.spec')
  if (runtime === null) throw new Error('用例需先 installFakeUni')
  runtime.setStorageSync = (key: string, data: unknown) => {
    storage.set(key, data)
  }
  runtime.getStorageSync = (key: string) => storage.get(key)
  runtime.removeStorageSync = (key: string) => {
    storage.delete(key)
  }
  runtime.reLaunch = (options: { url: string }) => {
    relaunches.push({ url: options.url })
  }
  return { storage, relaunches }
}

beforeEach(() => {
  // 静音默认请求日志,用例按需注入 spy
  setRequestLogger(() => {})
  configureSessionHooks({ getAccessToken: null, refreshToken: null, onUnauthorized: null })
  installMiniProgramTransport()
  // 登录跳转去重是模块级时间窗:每条用例从「未跳转过」起步,避免跨用例串味
  resetNavigationStateForTest()
  // shared 的角色槽是模块级内存态:每条用例从「无角色」起步,避免跨用例串味
  clearSharedSession()
})

afterEach(() => {
  vi.restoreAllMocks()
  uninstallFakeUni()
  setRequestLogger(null)
  configureSessionHooks({ getAccessToken: null, refreshToken: null, onUnauthorized: null })
})

describe('登录:写入两枚令牌与过期时间', () => {
  it('登录响应写入访问令牌、刷新令牌与两个过期时刻,读取与存储一致', () => {
    installFakeUni(() => successEnvelope(null))
    const runtime = installSessionRuntime()
    const before = Date.now()

    saveSession(sessionView({ accessToken: 'at-login', refreshToken: 'rt-login' }))

    const after = Date.now()
    expect(runtime.storage.get(SESSION_STORAGE_KEYS.accessToken)).toBe('at-login')
    expect(runtime.storage.get(SESSION_STORAGE_KEYS.refreshToken)).toBe('rt-login')

    const session = readSession()
    expect(session).not.toBeNull()
    if (session === null) throw new Error('期望读到登录写入的会话')
    expect(session.accessToken).toBe('at-login')
    expect(session.refreshToken).toBe('rt-login')
    expect(session.accessExpiresAt).toBeGreaterThanOrEqual(before + 900 * 1000)
    expect(session.accessExpiresAt).toBeLessThanOrEqual(after + 900 * 1000)
    expect(session.refreshExpiresAt).toBeGreaterThanOrEqual(before + 604800 * 1000)
    expect(session.refreshExpiresAt).toBeLessThanOrEqual(after + 604800 * 1000)
    expect(getAccessToken()).toBe('at-login')
  })

  it('本地存储不可用时:读取按无会话处理,保存直接失败', () => {
    installFakeUni(() => successEnvelope(null))

    expect(readSession()).toBeNull()
    expect(getAccessToken()).toBeNull()
    expect(() => clearSession()).not.toThrow()
    expect(() => saveSession(sessionView())).toThrow('本地存储不可用')
  })
})

/**
 * 任务 4.9:登录成功后把 `ClientSessionView.role` 回填到 `@minsheng/shared` 的会话角色槽,
 * 「我的」页的经营入口(P-08)经 `getPrimaryRole()` 读它显隐;
 * 角色缺失 / 非法一律 fail-closed(不猜默认角色)。
 */
describe('会话角色回填', () => {
  it('登录成功后 primaryRole 等于会话角色', () => {
    installFakeUni(() => successEnvelope(null))
    installSessionRuntime()

    saveSession(sessionView({ role: 'MERCHANT' }))

    expect(getPrimaryRole()).toBe('MERCHANT')
    // shared 的不变量:主角色恒并入角色集合
    expect(getRoles()).toContain('MERCHANT')
  })

  it('清理会话后 primaryRole 被清空', () => {
    installFakeUni(() => successEnvelope(null))
    installSessionRuntime()
    saveSession(sessionView({ role: 'MERCHANT' }))
    expect(getPrimaryRole()).toBe('MERCHANT')

    clearSession()

    expect(getPrimaryRole()).toBeNull()
    expect(getRoles()).toEqual([])
  })

  it('角色缺失或非法时 fail-closed:清空主角色,不猜默认角色', () => {
    installFakeUni(() => successEnvelope(null))
    installSessionRuntime()

    const invalidRoles: unknown[] = [null, undefined, '', 'ADMIN', 0]
    for (const role of invalidRoles) {
      // 先写入一个合法角色,确保下面的断言不是「本来就没写过」的假通过
      saveSession(sessionView({ role: 'MERCHANT' }))
      expect(getPrimaryRole()).toBe('MERCHANT')

      saveSession(sessionView({ role: role as string }))

      expect(getPrimaryRole()).toBeNull()
      // 上一会话的角色不得残留,否则 P-08 入口会在角色未知时仍可见
      expect(getRoles()).toEqual([])
    }
  })

  it('重新登录换角色后只保留本次响应的角色,不累积上一会话', () => {
    installFakeUni(() => successEnvelope(null))
    installSessionRuntime()

    saveSession(sessionView({ role: 'MERCHANT' }))
    saveSession(sessionView({ role: 'CONSUMER' }))

    expect(getPrimaryRole()).toBe('CONSUMER')
    expect(getRoles()).toEqual(['CONSUMER'])
  })
})

describe('令牌最小形态校验', () => {
  /** 直接把坏值写进本地存储：模拟存储被别的版本或调试代码写成字面量文本 */
  const storageWith = (raw: unknown): SessionRuntimeFake => {
    installFakeUni(() => successEnvelope(null))
    const runtime = installSessionRuntime()
    runtime.storage.set(SESSION_STORAGE_KEYS.accessToken, raw)
    return runtime
  }

  const badTokens: Array<{ label: string; raw: unknown }> = [
    { label: '字面量 "null"', raw: 'null' },
    { label: '字面量 "undefined"', raw: 'undefined' },
    { label: '空串', raw: '' },
    { label: '前后带引号', raw: '"abc"' },
    { label: 'JSON 残片', raw: '{bad json' },
    { label: '前后带空白', raw: '  at-padded  ' },
    { label: '对象', raw: { accessToken: 'at-in-object' } },
    { label: '数字', raw: 42 },
  ]

  it.each(badTokens)('$label 不被当成令牌：返回 null 且不抛错', ({ raw }) => {
    storageWith(raw)

    expect(() => getAccessToken()).not.toThrow()
    expect(getAccessToken()).toBeNull()
    // 坏令牌不得拼成 `Bearer null`:请求层只会看到「无令牌」
    expect(readSession()).toBeNull()
  })

  it('getStorageSync 抛异常时按无会话处理，不抛错', () => {
    storageWith('at-legit-0123456789')
    const uni = tryRuntime<{ getStorageSync: () => unknown }>('session.spec')
    if (uni === null) throw new Error('用例需先 installFakeUni')
    uni.getStorageSync = () => {
      throw new Error('本地存储读取失败')
    }

    expect(() => getAccessToken()).not.toThrow()
    expect(getAccessToken()).toBeNull()
  })

  it('合法令牌原样返回，不做结构校验', () => {
    storageWith('at-legit-0123456789')

    expect(getAccessToken()).toBe('at-legit-0123456789')
  })
})

describe('Scenario 过期后静默换发一次', () => {
  it('换发成功自动重试:refreshToken 调一次、原请求用新令牌重放一次、总请求数 2、不引导登录', async () => {
    const fake = installFakeUni((_call, attempt) =>
      attempt === 0 ? expiredEnvelope() : successEnvelope({ id: 1 }, 'trace-replayed'),
    )
    const runtime = installSessionRuntime()
    saveSession(sessionView({ accessToken: 'at-old', refreshToken: 'rt-old' }))
    const refreshRequest = vi.fn<SessionRequest>(async () =>
      sessionView({ accessToken: 'at-new', refreshToken: 'rt-new' }),
    )
    installSession({ request: refreshRequest })

    const data = await request<{ id: number }>('/prod/items/1')

    expect(data).toEqual({ id: 1 })
    expect(refreshRequest).toHaveBeenCalledTimes(1)
    expect(refreshRequest.mock.calls[0]?.[0]).toBe(MINIPROGRAM_REFRESH_PATH)
    expect(refreshRequest.mock.calls[0]?.[1]).toEqual({
      method: 'POST',
      body: { refreshToken: 'rt-old' },
    })
    // 两次:原请求 + 重放;换发由注入的假函数完成,不额外打 uni
    expect(fake.calls).toHaveLength(2)
    expect(fake.calls[0]?.header.Authorization).toBe('Bearer at-old')
    expect(fake.calls[1]?.header.Authorization).toBe('Bearer at-new')
    expect(runtime.relaunches).toHaveLength(0)
    expect(readSession()?.refreshToken).toBe('rt-new')
  })

  it('会话失效处理:handleUnauthorized 清空会话并跳转 /pages/login/index', () => {
    installFakeUni(() => successEnvelope(null))
    const runtime = installSessionRuntime()
    saveSession(sessionView({ accessToken: 'at-old', refreshToken: 'rt-old' }))

    handleUnauthorized()

    expect(readSession()).toBeNull()
    expect(runtime.storage.size).toBe(0)
    expect(runtime.relaunches).toEqual([{ url: LOGIN_ROUTE }])
  })
})

describe('Scenario 换发失败引导登录', () => {
  it('换发失败引导登录:两枚令牌被清空、onUnauthorized 调一次、不重试业务请求、跳转登录页', async () => {
    const fake = installFakeUni(() => expiredEnvelope())
    const runtime = installSessionRuntime()
    saveSession(sessionView({ accessToken: 'at-old', refreshToken: 'rt-rejected' }))
    const refreshRequest = vi.fn<SessionRequest>(async () => {
      throw new ApiError('刷新令牌已失效', {
        kind: 'unauthenticated',
        code: 2001,
        status: 401,
      })
    })
    const hooks = createSessionHooks({ request: refreshRequest })
    const onUnauthorized = vi.fn(() => {
      hooks.onUnauthorized()
    })
    configureSessionHooks({ ...hooks, onUnauthorized })

    await expect(request('/prod/items/1')).rejects.toBeInstanceOf(ApiError)

    expect(onUnauthorized).toHaveBeenCalledTimes(1)
    // 不继续发起业务请求:uni 只看到最初那一次 401
    expect(fake.calls).toHaveLength(1)
    expect(readSession()).toBeNull()
    expect(runtime.storage.has(SESSION_STORAGE_KEYS.accessToken)).toBe(false)
    expect(runtime.storage.has(SESSION_STORAGE_KEYS.refreshToken)).toBe(false)
    expect(runtime.storage.has(SESSION_STORAGE_KEYS.accessExpiresAt)).toBe(false)
    expect(runtime.storage.has(SESSION_STORAGE_KEYS.refreshExpiresAt)).toBe(false)
    expect(runtime.relaunches).toEqual([{ url: LOGIN_ROUTE }])
  })

  it('换发响应缺少令牌时按失败处理,清空会话并返回 null', async () => {
    installFakeUni(() => successEnvelope(null))
    installSessionRuntime()
    saveSession(sessionView({ accessToken: 'at-old', refreshToken: 'rt-old' }))
    const refreshRequest = vi.fn<SessionRequest>(
      async () => ({ accessToken: '', refreshToken: '' }) as unknown as ClientSessionView,
    )
    const refreshToken = createRefreshAccessToken({ request: refreshRequest })

    expect(await refreshToken()).toBeNull()
    expect(readSession()).toBeNull()
  })

  // 本用例只验换发函数本身；请求层「换发返回 null → onUnauthorized」的接线见
  // `src/request/request.spec.ts`「换发返回 false 时调 onUnauthorized 且不重试」，
  // 下面一条用例再验本模块(真实 createSessionHooks)接上请求层后的完整清理与跳转。
  it('createRefreshAccessToken 遇非鉴权失败只回 null,清理与跳转由请求层钩子负责', async () => {
    installFakeUni(() => successEnvelope(null))
    installSessionRuntime()
    saveSession(sessionView({ accessToken: 'at-keep', refreshToken: 'rt-keep' }))
    const refreshRequest = vi.fn<SessionRequest>(async () => {
      throw new ApiError('网络异常,请检查网络后重试', { kind: 'network' })
    })
    const refreshToken = createRefreshAccessToken({ request: refreshRequest })

    expect(await refreshToken()).toBeNull()
    expect(readSession()?.refreshToken).toBe('rt-keep')
  })

  it('refreshToken 返回 null 时经 request():onUnauthorized 调一次、四枚键清空、跳转登录页', async () => {
    // 端到端链路(本用例覆盖,不在本文件重复第二份):
    // 换发只回 null → 传输适配器回「换发被拒」信封 → request() 调 onUnauthorized 清会话并跳登录
    const fake = installFakeUni((_call, attempt) =>
      attempt === 0 ? expiredEnvelope() : successEnvelope({ id: 1 }),
    )
    const runtime = installSessionRuntime()
    saveSession(sessionView({ accessToken: 'at-old', refreshToken: 'rt-old' }))
    const hooks = createSessionHooks({
      request: vi.fn<SessionRequest>(async () => {
        throw new ApiError('网络异常,请检查网络后重试', { kind: 'network' })
      }),
    })
    const onUnauthorized = vi.fn(() => {
      hooks.onUnauthorized()
    })
    configureSessionHooks({ ...hooks, onUnauthorized })

    await expect(request('/prod/items/1')).rejects.toBeInstanceOf(ApiError)

    expect(onUnauthorized).toHaveBeenCalledTimes(1)
    // 不继续发起业务请求:uni 只看到最初那一次 401
    expect(fake.calls).toHaveLength(1)
    expect(readSession()).toBeNull()
    for (const key of Object.values(SESSION_STORAGE_KEYS)) {
      expect(runtime.storage.has(key), `未清空 ${key}`).toBe(false)
    }
    expect(runtime.storage.size).toBe(0)
    expect(runtime.relaunches).toEqual([{ url: LOGIN_ROUTE }])
  })

  it('本地无刷新令牌时不发换发请求,直接返回 null', async () => {
    installFakeUni(() => successEnvelope(null))
    installSessionRuntime()
    const refreshRequest = vi.fn<SessionRequest>(async () => sessionView())
    const refreshToken = createRefreshAccessToken({ request: refreshRequest })

    expect(await refreshToken()).toBeNull()
    expect(refreshRequest).not.toHaveBeenCalled()
  })
})

describe('Scenario 登录跳转健壮性(W106)', () => {
  it('并发 401 触发多次 handleUnauthorized 只发起一次登录跳转', () => {
    installFakeUni(() => successEnvelope(null))
    const runtime = installSessionRuntime()
    saveSession(sessionView({ accessToken: 'at-old', refreshToken: 'rt-old' }))

    handleUnauthorized()
    handleUnauthorized()
    handleUnauthorized()

    expect(runtime.relaunches).toEqual([{ url: LOGIN_ROUTE }])
    expect(readSession()).toBeNull()
  })

  it('reLaunch 返回拒绝的 Promise 时不产生未处理拒绝,并记录失败语义', async () => {
    installFakeUni(() => successEnvelope(null))
    installSessionRuntime()
    const uni = tryRuntime<Record<string, unknown>>('session.spec')
    if (uni === null) throw new Error('用例需先 installFakeUni')
    const failure = { errMsg: 'reLaunch:fail' }
    uni.reLaunch = () => Promise.reject(failure)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    handleUnauthorized()
    await Promise.resolve()
    await Promise.resolve()

    expect(warn).toHaveBeenCalledTimes(1)
    expect(String(warn.mock.calls[0]?.[0])).toContain('[miniprogram-navigation]')
    expect(String(warn.mock.calls[0]?.[0])).toContain(LOGIN_ROUTE)
    expect(warn.mock.calls[0]?.[1]).toBe(failure)
  })

  it('reLaunch 同步抛错时不外抛,仍记录失败语义', () => {
    installFakeUni(() => successEnvelope(null))
    installSessionRuntime()
    const uni = tryRuntime<Record<string, unknown>>('session.spec')
    if (uni === null) throw new Error('用例需先 installFakeUni')
    const failure = new Error('导航运行时异常')
    uni.reLaunch = () => {
      throw failure
    }
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    expect(() => handleUnauthorized()).not.toThrow()
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]?.[1]).toBe(failure)
    expect(readSession()).toBeNull()
  })
})

describe('Scenario 轮换覆盖旧值', () => {
  it('换发后存储的刷新令牌为新值,后续换发请求体只带新值', async () => {
    installFakeUni(() => successEnvelope(null))
    const runtime = installSessionRuntime()
    saveSession(sessionView({ accessToken: 'at-old', refreshToken: 'rt-old' }))
    const refreshRequest = vi.fn<SessionRequest>()
    refreshRequest
      .mockResolvedValueOnce(
        sessionView({ accessToken: 'at-new-1', refreshToken: 'rt-new-1' }),
      )
      .mockResolvedValueOnce(
        sessionView({ accessToken: 'at-new-2', refreshToken: 'rt-new-2' }),
      )
    const refreshToken = createRefreshAccessToken({ request: refreshRequest })

    const first = await refreshToken()

    expect(first).toBe('at-new-1')
    expect(readSession()).toMatchObject({
      accessToken: 'at-new-1',
      refreshToken: 'rt-new-1',
    })
    expect(runtime.storage.get(SESSION_STORAGE_KEYS.refreshToken)).toBe('rt-new-1')
    expect(getAccessToken()).toBe('at-new-1')

    await refreshToken()

    const secondBody = refreshRequest.mock.calls[1]?.[1].body
    expect(secondBody).toEqual({ refreshToken: 'rt-new-1' })
    expect(JSON.stringify(secondBody)).not.toContain('rt-old')
    expect(readSession()?.refreshToken).toBe('rt-new-2')
  })
})

describe('Scenario 刷新令牌不落日志', () => {
  it('换发全程日志与埋点文本不含刷新令牌原值', async () => {
    const oldRefreshToken = 'rt-sentinel-old-0123456789'
    const newRefreshToken = 'rt-sentinel-new-0123456789'
    const fake = installFakeUni((_call, attempt) => {
      if (attempt === 0) return expiredEnvelope()
      if (attempt === 1) {
        return successEnvelope(
          sessionView({ accessToken: 'at-rotated', refreshToken: newRefreshToken }),
          'trace-refresh',
        )
      }
      return successEnvelope({ id: 1 }, 'trace-replayed')
    })
    installSessionRuntime()
    saveSession(sessionView({ accessToken: 'at-old', refreshToken: oldRefreshToken }))
    const entries: RequestLogEntry[] = []
    setRequestLogger((entry) => {
      entries.push(entry)
    })
    const consoleSpies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
      vi.spyOn(console, method).mockImplementation(() => {}),
    )
    // 生产接线:换发改走真实请求层 → uni(刷新端点),不注入假函数
    installSession()

    await request('/prod/items/1')

    // 三次成功回调都应经日志出口留痕,确保下面的「不含令牌」不是空集合上的假通过
    expect(entries).toHaveLength(3)
    const written = [
      ...entries.map((entry) => JSON.stringify(entry)),
      ...consoleSpies.flatMap((spy) => spy.mock.calls.map((args) => args.map(String).join(' '))),
    ].join('\n')
    expect(written).not.toContain(oldRefreshToken)
    expect(written).not.toContain(newRefreshToken)
    // 换发令牌确实经请求体传给端点(不是日志出口)
    expect(fake.calls).toHaveLength(3)
    expect(fake.calls[1]?.url).toBe(MINIPROGRAM_REFRESH_PATH)
    expect(fake.calls[1]?.method).toBe('POST')
    expect(JSON.parse(String(fake.calls[1]?.data))).toEqual({ refreshToken: oldRefreshToken })
    expect(fake.calls[2]?.header.Authorization).toBe('Bearer at-rotated')
    expect(readSession()?.refreshToken).toBe(newRefreshToken)
  })
})
