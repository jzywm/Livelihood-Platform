/**
 * 运行时统一出口单测（change: fix-miniprogram-uni-runtime，任务 1.2）。
 *
 * 覆盖：注入替身命中、宿主 `uni` 命中、两者皆缺的显式失败、测试模式不上报、
 * 非测试模式同源只上报一次且不同来源各报一次；H5 入口注册的宿主运行时
 * 优先于宿主 `uni`，但排在单测注入替身之后。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  RuntimeUnavailableError,
  getRuntime,
  resetRuntimeForTest,
  setHostRuntime,
  setRuntimeForTest,
  tryRuntime,
} from './uni'

interface FakeRuntime {
  navigateTo?: (options: { url: string }) => void
}

const hostRuntime: FakeRuntime = { navigateTo: vi.fn() }

beforeEach(() => {
  resetRuntimeForTest()
})

afterEach(() => {
  resetRuntimeForTest()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('注入替身命中', () => {
  it('setRuntimeForTest 后 tryRuntime / getRuntime 命中注入对象且不读宿主', () => {
    vi.stubGlobal('uni', { navigateTo: vi.fn(), fromHost: true })
    const injected: FakeRuntime = { navigateTo: vi.fn() }
    setRuntimeForTest(injected)

    expect(tryRuntime<FakeRuntime>('test/injected')).toBe(injected)
    expect(getRuntime<FakeRuntime>('test/injected')).toBe(injected)
  })
})

describe('宿主 uni 命中', () => {
  it('未注入替身时取宿主 uni 标识符，tryRuntime 与 getRuntime 返回同一对象', () => {
    vi.stubGlobal('uni', hostRuntime)

    expect(tryRuntime<FakeRuntime>('test/host')).toBe(hostRuntime)
    expect(getRuntime<FakeRuntime>('test/host')).toBe(hostRuntime)
  })
})

describe('H5 入口注册的宿主运行时', () => {
  it('注册的运行时优先于宿主 uni，注入替身仍优先于注册的运行时', () => {
    vi.stubGlobal('uni', hostRuntime)
    const h5Runtime: FakeRuntime = { navigateTo: vi.fn() }
    setHostRuntime(h5Runtime)

    expect(tryRuntime<FakeRuntime>('test/h5')).toBe(h5Runtime)
    expect(getRuntime<FakeRuntime>('test/h5')).toBe(h5Runtime)

    const injected: FakeRuntime = { navigateTo: vi.fn() }
    setRuntimeForTest(injected)
    expect(tryRuntime<FakeRuntime>('test/h5')).toBe(injected)
  })

  it('resetRuntimeForTest 清空已注册运行时后回落到宿主 uni', () => {
    vi.stubGlobal('uni', hostRuntime)
    const h5Runtime: FakeRuntime = { navigateTo: vi.fn() }
    setHostRuntime(h5Runtime)
    expect(tryRuntime<FakeRuntime>('test/h5')).toBe(h5Runtime)

    resetRuntimeForTest()
    expect(tryRuntime<FakeRuntime>('test/h5')).toBe(hostRuntime)
  })
})

describe('两者皆缺的显式失败', () => {
  it('getRuntime 抛出带 name 与 source 的 RuntimeUnavailableError', () => {
    vi.stubGlobal('uni', undefined)

    let caught: unknown
    try {
      getRuntime('test/missing')
    } catch (error) {
      caught = error
    }

    expect(caught).toBeInstanceOf(RuntimeUnavailableError)
    const error = caught as RuntimeUnavailableError
    expect(error.name).toBe('RuntimeUnavailableError')
    expect(error.source).toBe('test/missing')
    expect(error.message).toContain('test/missing')
  })

  it('测试模式下 tryRuntime 返回 null 且不上报 console.error', () => {
    vi.stubGlobal('uni', undefined)
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(import.meta.env.MODE).toBe('test')

    expect(tryRuntime('test/missing')).toBeNull()
    expect(tryRuntime('test/missing')).toBeNull()
    expect(errorSpy).not.toHaveBeenCalled()
  })
})

describe('非测试模式的按来源上报', () => {
  it('同一来源上报一次，不同来源各报一次', () => {
    vi.stubGlobal('uni', undefined)
    vi.stubEnv('MODE', 'production')
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    expect(tryRuntime('source/a')).toBeNull()
    expect(tryRuntime('source/a')).toBeNull()
    expect(tryRuntime('source/b')).toBeNull()
    expect(tryRuntime('source/b')).toBeNull()

    expect(errorSpy).toHaveBeenCalledTimes(2)
    expect(errorSpy.mock.calls[0]?.[0]).toContain('source/a')
    expect(errorSpy.mock.calls[1]?.[0]).toContain('source/b')
  })

  it('resetRuntimeForTest 清空上报记录，复位后同源可再次上报', () => {
    vi.stubGlobal('uni', undefined)
    vi.stubEnv('MODE', 'production')
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    tryRuntime('source/reset')
    tryRuntime('source/reset')
    expect(errorSpy).toHaveBeenCalledTimes(1)

    resetRuntimeForTest()
    tryRuntime('source/reset')
    expect(errorSpy).toHaveBeenCalledTimes(2)
  })
})
