import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { renewSession } from '@minsheng/api-client'
import { Role, clearSession } from '@minsheng/shared'
import SessionGate from './SessionGate'
import { SESSION_HINT_KEY } from '../lib/sessionHint'
import { useSessionStore } from '../stores/sessionStore'

/**
 * 启动引导门单测(add-desktop-session-bootstrap tasks 2.3)。
 *
 * 只替换换发入口(`renewSession`),断言的编排结果:引导期不渲染业务路由、
 * 结论为 restored 时回填会话并置位标记、被拒时清标记、浏览器直开一次请求都不发。
 */
vi.mock('@minsheng/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@minsheng/api-client')>()
  return { ...actual, renewSession: vi.fn() }
})

const renew = vi.mocked(renewSession)

/** 模拟/撤销 preload 的桌面标记(jsdom 里 window 上默认没有) */
function setDesktopRuntime(on: boolean): void {
  if (on) {
    Object.defineProperty(window, 'desktop', {
      value: { platform: 'win32' },
      configurable: true,
      writable: true,
    })
    return
  }
  Reflect.deleteProperty(window, 'desktop')
}

function renderGate() {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <SessionGate>
        <p>已进入应用</p>
      </SessionGate>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  renew.mockReset()
  window.localStorage.clear()
  clearSession()
  useSessionStore.getState().logout()
})

afterEach(() => {
  cleanup()
  setDesktopRuntime(false)
  window.localStorage.clear()
  clearSession()
  useSessionStore.getState().logout()
})

describe('SessionGate · 浏览器直开', () => {
  it('非桌面运行时立即渲染路由,不进入引导、不发任何请求', () => {
    setDesktopRuntime(false)

    renderGate()

    expect(screen.getByText('已进入应用')).toBeTruthy()
    expect(screen.queryByTestId('session-gate-skeleton')).toBeNull()
    expect(renew).not.toHaveBeenCalled()
  })
})

describe('SessionGate · 桌面端启动', () => {
  it('没有「曾登录」标记 → 不做换发,直接渲染路由', async () => {
    setDesktopRuntime(true)

    renderGate()

    await waitFor(() => expect(screen.getByText('已进入应用')).toBeTruthy())
    expect(renew).not.toHaveBeenCalled()
  })

  it('引导未决时只渲染骨架,不渲染业务路由(避免首帧把已登录用户甩到登录页)', async () => {
    setDesktopRuntime(true)
    window.localStorage.setItem(SESSION_HINT_KEY, '1')
    renew.mockResolvedValue({
      outcome: 'renewed',
      session: { accessToken: 'tk-start', expiresIn: 900, accountId: 'acc_1001', role: 'MERCHANT' },
    })

    renderGate()

    // 首帧:骨架可见,业务内容不可见
    expect(screen.getByTestId('session-gate-skeleton')).toBeTruthy()
    expect(screen.queryByText('已进入应用')).toBeNull()
    // store 标记未决态,守卫据此不判未登录
    expect(useSessionStore.getState().bootstrapping).toBe(true)

    await waitFor(() => expect(screen.getByText('已进入应用')).toBeTruthy())
  })

  it('换发成功 → 回填会话(令牌 + 账户 + 主角色)并置位标记', async () => {
    setDesktopRuntime(true)
    window.localStorage.setItem(SESSION_HINT_KEY, '1')
    renew.mockResolvedValue({
      outcome: 'renewed',
      session: { accessToken: 'tk-start', expiresIn: 900, accountId: 'acc_1001', role: 'MERCHANT' },
    })

    renderGate()

    await waitFor(() => expect(screen.getByText('已进入应用')).toBeTruthy())

    const state = useSessionStore.getState()
    expect(state.authenticated).toBe(true)
    expect(state.userId).toBe('acc_1001')
    expect(state.roles).toEqual([Role.MERCHANT])
    expect(state.primaryRole).toBe(Role.MERCHANT)
    expect(state.bootstrapping).toBe(false)
    expect(window.localStorage.getItem(SESSION_HINT_KEY)).toBe('1')
  })

  it('服务端拒绝 → 不建会话、清标记,落到登录页路径(引导结束)', async () => {
    setDesktopRuntime(true)
    window.localStorage.setItem(SESSION_HINT_KEY, '1')
    renew.mockResolvedValue({ outcome: 'rejected', session: null })

    renderGate()

    await waitFor(() => expect(screen.getByText('已进入应用')).toBeTruthy())
    expect(useSessionStore.getState().authenticated).toBe(false)
    expect(useSessionStore.getState().bootstrapping).toBe(false)
    expect(window.localStorage.getItem(SESSION_HINT_KEY)).toBeNull()
  })

  it('传输失败 → 放行到路由且保留标记(下次启动再试)', async () => {
    setDesktopRuntime(true)
    window.localStorage.setItem(SESSION_HINT_KEY, '1')
    renew.mockResolvedValue({ outcome: 'error', session: null })

    renderGate()

    await waitFor(() => expect(screen.getByText('已进入应用')).toBeTruthy())
    expect(useSessionStore.getState().authenticated).toBe(false)
    expect(window.localStorage.getItem(SESSION_HINT_KEY)).toBe('1')
  })

  it('换发返回不可识别角色时不把角色写进会话(交给后续 /acc/me 回填)', async () => {
    setDesktopRuntime(true)
    window.localStorage.setItem(SESSION_HINT_KEY, '1')
    renew.mockResolvedValue({
      outcome: 'renewed',
      session: { accessToken: 'tk-start', accountId: 'acc_1001', role: 'NOT_A_ROLE' },
    })

    renderGate()

    await waitFor(() => expect(screen.getByText('已进入应用')).toBeTruthy())
    expect(useSessionStore.getState().authenticated).toBe(true)
    expect(useSessionStore.getState().primaryRole).toBeNull()
  })
})
