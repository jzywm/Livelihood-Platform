/**
 * 页面导航出口单测（W106）。
 *
 * 覆盖：reLaunch Promise 拒绝 / 同步抛错不外泄且记录失败、登录跳转时间窗去重
 * （带 query 同属登录页）、非登录跳转不去重、时间窗过期后可再次跳转、运行时缺失静默降级。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LOGIN_ROUTE } from '../router/routes'
import {
  LOGIN_REDIRECT_DEDUPE_WINDOW_MS,
  relaunchPage,
  resetNavigationStateForTest,
} from './navigation'
import { resetRuntimeForTest, setRuntimeForTest } from './uni'

interface TestRuntime {
  reLaunch?: (options: { url: string }) => unknown
}

const installRuntime = (reLaunch: (options: { url: string }) => unknown): void => {
  setRuntimeForTest({ reLaunch } satisfies TestRuntime)
}

const flushMicrotasks = async (): Promise<void> => {
  await Promise.resolve()
  await Promise.resolve()
}

beforeEach(() => {
  resetNavigationStateForTest()
})

afterEach(() => {
  vi.restoreAllMocks()
  resetNavigationStateForTest()
  resetRuntimeForTest()
})

describe('relaunchPage:Promise 拒绝与同步抛错', () => {
  it('reLaunch 返回拒绝的 Promise 时记录失败且不产生未处理拒绝', async () => {
    const failure = { errMsg: 'reLaunch:fail' }
    const reLaunch = vi.fn(() => Promise.reject(failure))
    installRuntime(reLaunch)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    expect(relaunchPage(LOGIN_ROUTE)).toBe(true)
    await flushMicrotasks()

    expect(reLaunch).toHaveBeenCalledWith({ url: LOGIN_ROUTE })
    expect(warn).toHaveBeenCalledTimes(1)
    expect(String(warn.mock.calls[0]?.[0])).toContain('[miniprogram-navigation]')
    expect(String(warn.mock.calls[0]?.[0])).toContain(LOGIN_ROUTE)
    expect(warn.mock.calls[0]?.[1]).toBe(failure)
  })

  it('reLaunch 返回已兑现的 Promise 时不记录失败', async () => {
    installRuntime(() => Promise.resolve())
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    expect(relaunchPage('/pages/home/index')).toBe(true)
    await flushMicrotasks()

    expect(warn).not.toHaveBeenCalled()
  })

  it('reLaunch 同步抛错时返回 false 且记录失败,不外抛', () => {
    const failure = new Error('导航运行时异常')
    installRuntime(() => {
      throw failure
    })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    let result: boolean | undefined

    expect(() => {
      result = relaunchPage(LOGIN_ROUTE)
    }).not.toThrow()

    expect(result).toBe(false)
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]?.[1]).toBe(failure)
  })

  it('reLaunch 返回非 Promise 值时不额外处理', () => {
    installRuntime(() => undefined)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    expect(relaunchPage(LOGIN_ROUTE)).toBe(true)
    expect(warn).not.toHaveBeenCalled()
  })

  it('运行时缺少 reLaunch 时静默返回 false', () => {
    resetRuntimeForTest()

    expect(relaunchPage(LOGIN_ROUTE)).toBe(false)
  })
})

describe('relaunchPage:登录跳转去重', () => {
  it('同一时刻多次登录跳转(含带 redirect 的登录 URL)只发起一次', () => {
    const reLaunch = vi.fn()
    installRuntime(reLaunch)

    expect(relaunchPage(LOGIN_ROUTE)).toBe(true)
    expect(relaunchPage(`${LOGIN_ROUTE}?redirect=%2Fpages%2Fhome%2Findex`)).toBe(false)
    expect(relaunchPage(LOGIN_ROUTE)).toBe(false)

    expect(reLaunch).toHaveBeenCalledTimes(1)
    expect(reLaunch).toHaveBeenCalledWith({ url: LOGIN_ROUTE })
  })

  it('非登录页跳转不去重', () => {
    const reLaunch = vi.fn()
    installRuntime(reLaunch)

    relaunchPage('/pages/home/index')
    relaunchPage('/pages/home/index')

    expect(reLaunch).toHaveBeenCalledTimes(2)
  })

  it('超过去重时间窗后可以再次跳转登录页', () => {
    const now = vi.spyOn(Date, 'now')
    now.mockReturnValue(10_000)
    const reLaunch = vi.fn()
    installRuntime(reLaunch)

    expect(relaunchPage(LOGIN_ROUTE)).toBe(true)
    now.mockReturnValue(10_000 + LOGIN_REDIRECT_DEDUPE_WINDOW_MS - 1)
    expect(relaunchPage(LOGIN_ROUTE)).toBe(false)
    now.mockReturnValue(10_000 + LOGIN_REDIRECT_DEDUPE_WINDOW_MS)
    expect(relaunchPage(LOGIN_ROUTE)).toBe(true)

    expect(reLaunch).toHaveBeenCalledTimes(2)
  })

  it('登录跳转失败后时间窗内仍受去重保护,避免并发补跳风暴', () => {
    const reLaunch = vi.fn(() => Promise.reject({ errMsg: 'reLaunch:fail' }))
    installRuntime(reLaunch)
    vi.spyOn(console, 'warn').mockImplementation(() => {})

    expect(relaunchPage(LOGIN_ROUTE)).toBe(true)
    expect(relaunchPage(LOGIN_ROUTE)).toBe(false)
    expect(reLaunch).toHaveBeenCalledTimes(1)
  })
})
