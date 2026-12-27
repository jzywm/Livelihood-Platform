/**
 * H5 宿主运行时装配单测（PRD34 3.x 后续）。
 *
 * 用 `@dcloudio/uni-h5` 的模块替身验证：命名导出被装配进 `h5HostRuntime`，
 * 注册后 `runtime/uni.ts` 与请求层能读到官方 `request`，且仍服从单测注入优先级。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as uniH5Api from '@dcloudio/uni-h5'

vi.mock('@dcloudio/uni-h5', () => {
  const task = () => vi.fn()
  return {
    request: task(),
    navigateTo: task(),
    navigateBack: task(),
    switchTab: task(),
    reLaunch: task(),
    getCurrentPages: vi.fn(() => []),
    addInterceptor: task(),
    getStorageSync: vi.fn(),
    setStorageSync: task(),
    removeStorageSync: task(),
    createMapContext: task(),
  }
})

import { readMiniProgramUni } from '../request/transport'
import { resetRuntimeForTest, setRuntimeForTest, tryRuntime } from './uni'
import { h5HostRuntime, installH5HostRuntime } from './uni-h5'

const API_KEYS = [
  'request',
  'navigateTo',
  'navigateBack',
  'switchTab',
  'reLaunch',
  'getCurrentPages',
  'addInterceptor',
  'getStorageSync',
  'setStorageSync',
  'removeStorageSync',
  'createMapContext',
] as const

beforeEach(() => {
  resetRuntimeForTest()
})

afterEach(() => {
  resetRuntimeForTest()
  vi.unstubAllGlobals()
})

describe('H5 宿主运行时装配', () => {
  it('h5HostRuntime 的每个字段都与 @dcloudio/uni-h5 的命名导出一致', () => {
    for (const key of API_KEYS) {
      expect(h5HostRuntime[key]).toBe(uniH5Api[key])
    }
  })

  it('installH5HostRuntime 后请求层在空 window.uni 占位下仍读到官方 request', () => {
    vi.stubGlobal('uni', {})
    installH5HostRuntime()

    expect(tryRuntime('test/h5')).toBe(h5HostRuntime)
    const runtime = readMiniProgramUni()
    expect(runtime).toBe(h5HostRuntime)
    expect(runtime?.request).toBe(uniH5Api.request)
  })

  it('单测注入替身优先于已注册的 H5 运行时', () => {
    vi.stubGlobal('uni', {})
    installH5HostRuntime()
    const injectedRequest = vi.fn()
    setRuntimeForTest({ request: injectedRequest })

    expect(readMiniProgramUni()?.request).toBe(injectedRequest)
  })
})
