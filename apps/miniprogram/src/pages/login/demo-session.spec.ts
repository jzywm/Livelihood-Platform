/**
 * 登录页演示会话与「登录成功落点」单测(任务 1.5;R6-b)。
 *
 * 登录页本任务只做占位壳,真实手机号 + 人机验证归 2.1;但「登录成功回原目标 / 无来路落首页」
 * 两条分支不能只靠点验,必须在单测里跑通:
 * - 演示会话字段与 `ClientSessionView` 齐备,且令牌以 `demo.` 开头一眼可辨;
 * - 有来路回原目标、无来路落首页;
 * - 不注入依赖时真的把会话写进本机存储(四枚键齐全);
 * - 演示按钮只在 `VITE_MP_DEMO_ENABLED === 'true'` 且非生产构建时渲染。
 */

import { afterEach, describe, expect, it } from 'vitest'
import { HOME_ROUTE, PAGE_PATHS, createAuthGuard, readRecordedReturnTo } from '../../router'
import { readSession } from '../../session'
import type { ClientSessionView } from '../../session'
import {
  DEMO_ACCOUNT_ID,
  completeDemoLogin,
  createDemoSession,
  shouldRenderDemoLoginButton,
} from './demo-session'
import { resetRuntimeForTest, setRuntimeForTest } from '../../runtime/uni'

interface FakeRuntime {
  readonly storage: Map<string, unknown>
  readonly relaunches: string[]
}

/** 最小 uni 假实现:本地存储 + reLaunch(reLaunch 记录跳转目标) */
const installRuntime = (): FakeRuntime => {
  const storage = new Map<string, unknown>()
  const relaunches: string[] = []
  const runtime = {
    setStorageSync: (key: string, value: unknown) => {
      storage.set(key, value)
    },
    getStorageSync: (key: string) => storage.get(key),
    removeStorageSync: (key: string) => {
      storage.delete(key)
    },
    reLaunch: (options: { url: string }) => {
      relaunches.push(options.url)
    },
  }
  setRuntimeForTest(runtime)
  return { storage, relaunches }
}

afterEach(() => {
  resetRuntimeForTest()
})

describe('演示会话(登录页占位壳)', () => {
  it('字段与 ClientSessionView 齐备,令牌以 demo. 开头可辨识为演示', () => {
    const session = createDemoSession(1700000000000)

    expect(session.accessToken).toBe('demo.access.1700000000000')
    expect(session.refreshToken).toBe('demo.refresh.1700000000000')
    expect(session.tokenType).toBe('Bearer')
    expect(session.accountId).toBe(DEMO_ACCOUNT_ID)
    expect(session.role).toBe('CONSUMER')
    expect(session.expiresIn).toBe(900)
    expect(session.refreshExpiresIn).toBe(604800)
  })

  it('演示按钮只在 VITE_MP_DEMO_ENABLED === true 且非生产构建时渲染', () => {
    expect(shouldRenderDemoLoginButton({ VITE_MP_DEMO_ENABLED: 'true' })).toBe(true)
    expect(shouldRenderDemoLoginButton({ VITE_MP_DEMO_ENABLED: 'true', MODE: 'test' })).toBe(true)
    expect(shouldRenderDemoLoginButton({ VITE_MP_DEMO_ENABLED: 'true', MODE: 'production' })).toBe(
      false,
    )
    expect(shouldRenderDemoLoginButton({ VITE_MP_DEMO_ENABLED: 'true', PROD: true })).toBe(false)
    expect(shouldRenderDemoLoginButton({ VITE_MP_DEMO_ENABLED: 'TRUE' })).toBe(false)
    expect(shouldRenderDemoLoginButton({ VITE_MP_DEMO_ENABLED: 'false' })).toBe(false)
    expect(shouldRenderDemoLoginButton({})).toBe(false)
  })
})

describe('登录成功落点(与守卫的来路回退对齐)', () => {
  it('有来路:登录成功回原目标,跳转目标等于记录的来路', () => {
    const saved: ClientSessionView[] = []
    const navigated: string[] = []
    const target = completeDemoLogin(PAGE_PATHS.mine, {
      save: (session) => {
        saved.push(session)
      },
      navigate: (url) => {
        navigated.push(url)
      },
    })

    expect(target).toBe(PAGE_PATHS.mine)
    expect(navigated).toEqual([PAGE_PATHS.mine])
    expect(saved).toHaveLength(1)
    expect(saved[0]?.accessToken.startsWith('demo.')).toBe(true)
  })

  it('无有效来路:登录成功落首页', () => {
    const navigated: string[] = []
    const target = completeDemoLogin(null, {
      save: () => {},
      navigate: (url) => {
        navigated.push(url)
      },
    })

    expect(target).toBe(HOME_ROUTE)
    expect(navigated).toEqual([HOME_ROUTE])
  })

  it('不注入依赖时真的写入本机会话(四枚键齐全)并跳转', () => {
    const runtime = installRuntime()

    const target = completeDemoLogin(PAGE_PATHS.rankings)

    const session = readSession()
    expect(target).toBe(PAGE_PATHS.rankings)
    expect(runtime.relaunches).toEqual([PAGE_PATHS.rankings])
    expect(session).not.toBeNull()
    expect(session?.accessToken.startsWith('demo.')).toBe(true)
    expect(runtime.storage.size).toBe(4)
  })

  it('闭环:未登录点「我的」被拦 → 演示登录 → 回到「我的」', () => {
    installRuntime()
    const navigated: string[] = []
    const guard = createAuthGuard({
      hasSession: () => readSession() !== null,
      navigate: (url) => {
        navigated.push(url)
      },
    })

    const decision = guard({ path: PAGE_PATHS.mine })
    expect(decision.action).toBe('redirect')
    expect(navigated).toHaveLength(1)

    const landing = completeDemoLogin(readRecordedReturnTo(decision.url))
    expect(landing).toBe(PAGE_PATHS.mine)
    expect(readSession()).not.toBeNull()
  })
})
