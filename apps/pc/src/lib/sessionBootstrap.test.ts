import { afterEach, describe, expect, it, vi } from 'vitest'
import { Role } from '@minsheng/shared'
import type { RenewedSession, SessionRenewResult } from '@minsheng/api-client'
import { loginLandingRoute } from '../routes/registry'
import { LOGIN_PATH } from '../routes/paths'
import {
  BOOTSTRAP_TIMEOUT_MS,
  bootstrapSession,
  resolveBootstrapLanding,
} from './sessionBootstrap'
import type { SessionBootstrapDeps } from './sessionBootstrap'

/**
 * 启动引导编排单测(add-desktop-session-bootstrap tasks 2.3 / 2.4)。
 *
 * 四类结论各一条,外加两条易错边界:
 * - 服务端「成功」但没带回令牌材料 → 不得当作 restored(否则回填出半截会话);
 * - 超时 → `unavailable` 且**不清**提示标记(下次启动还有机会),同时证明启动路径
 *   真的把上限压到 `BOOTSTRAP_TIMEOUT_MS`。
 */
const SESSION: RenewedSession = {
  accessToken: 'tk-start',
  expiresIn: 900,
  accountId: 'acc_1001',
  role: 'MERCHANT',
}

interface Spies {
  hasCredential: ReturnType<typeof vi.fn>
  renew: ReturnType<typeof vi.fn>
  restore: ReturnType<typeof vi.fn>
  markCredential: ReturnType<typeof vi.fn>
  clearCredential: ReturnType<typeof vi.fn>
}

function makeDeps(result: SessionRenewResult | Promise<SessionRenewResult>, hasCredential = true) {
  const spies: Spies = {
    hasCredential: vi.fn(() => hasCredential),
    renew: vi.fn(() => Promise.resolve(result)),
    restore: vi.fn(),
    markCredential: vi.fn(),
    clearCredential: vi.fn(),
  }
  const deps: SessionBootstrapDeps = {
    hasCredential: () => spies.hasCredential() as boolean,
    renew: (options) => spies.renew(options) as Promise<SessionRenewResult>,
    restore: (session) => {
      spies.restore(session)
    },
    markCredential: () => spies.markCredential(),
    clearCredential: () => spies.clearCredential(),
    log: () => {},
  }
  return { deps, spies }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('bootstrapSession · 四类结论', () => {
  it('本地无「曾登录」标记 → no-credential,一次请求都不发', async () => {
    const { deps, spies } = makeDeps({ outcome: 'renewed', session: SESSION }, false)

    await expect(bootstrapSession(deps)).resolves.toBe('no-credential')
    expect(spies.renew).not.toHaveBeenCalled()
    expect(spies.restore).not.toHaveBeenCalled()
    expect(spies.markCredential).not.toHaveBeenCalled()
    expect(spies.clearCredential).not.toHaveBeenCalled()
  })

  it('有标记且换发成功 → restored:回填会话 + 置位标记', async () => {
    const { deps, spies } = makeDeps({ outcome: 'renewed', session: SESSION })

    await expect(bootstrapSession(deps)).resolves.toBe('restored')
    expect(spies.restore).toHaveBeenCalledWith(SESSION)
    expect(spies.markCredential).toHaveBeenCalledTimes(1)
    expect(spies.clearCredential).not.toHaveBeenCalled()
  })

  it('服务端拒绝(2001)→ expired:清标记,不重试、不置位', async () => {
    const { deps, spies } = makeDeps({ outcome: 'rejected', session: null })

    await expect(bootstrapSession(deps)).resolves.toBe('expired')
    expect(spies.clearCredential).toHaveBeenCalledTimes(1)
    expect(spies.restore).not.toHaveBeenCalled()
    expect(spies.markCredential).not.toHaveBeenCalled()
    // 不重试:换发只发生一次
    expect(spies.renew).toHaveBeenCalledTimes(1)
  })

  it('传输异常 → unavailable:不清标记(下次启动还有机会)', async () => {
    const { deps, spies } = makeDeps({ outcome: 'error', session: null })

    await expect(bootstrapSession(deps)).resolves.toBe('unavailable')
    expect(spies.clearCredential).not.toHaveBeenCalled()
    expect(spies.markCredential).not.toHaveBeenCalled()
    expect(spies.restore).not.toHaveBeenCalled()
  })

  it('结论为成功但没带回令牌材料 → 不当作 restored(避免回填半截会话)', async () => {
    const { deps, spies } = makeDeps({ outcome: 'renewed', session: null })

    await expect(bootstrapSession(deps)).resolves.toBe('unavailable')
    expect(spies.restore).not.toHaveBeenCalled()
  })
})

describe('bootstrapSession · 超时', () => {
  it('换发挂住超过上限 → unavailable,且只等满 BOOTSTRAP_TIMEOUT_MS', async () => {
    vi.useFakeTimers()
    const { deps, spies } = makeDeps(new Promise<SessionRenewResult>(() => {}))

    const pending = bootstrapSession(deps)
    await vi.advanceTimersByTimeAsync(BOOTSTRAP_TIMEOUT_MS)
    await expect(pending).resolves.toBe('unavailable')

    // 上限真的压到了启动路径上,且沿用契约层约定的超时入参形态
    expect(spies.renew).toHaveBeenCalledWith({ timeoutMs: BOOTSTRAP_TIMEOUT_MS })
    expect(spies.clearCredential).not.toHaveBeenCalled()
  })
})

describe('resolveBootstrapLanding · 只在入口位按主角色导航', () => {
  it('入口位 / 与登录页按主角色落地(复用注册表的单一映射)', () => {
    for (const role of [Role.CONSUMER, Role.MERCHANT, Role.REGULATOR, Role.WORKER]) {
      expect(resolveBootstrapLanding('/', role)).toBe(loginLandingRoute(role))
      expect(resolveBootstrapLanding(LOGIN_PATH, role)).toBe(loginLandingRoute(role))
    }
  })

  it('可进入的深链保留原路径(不把用户从收藏页拽走)', () => {
    expect(resolveBootstrapLanding('/workspace/orders', Role.MERCHANT)).toBeNull()
    expect(resolveBootstrapLanding('/supervise/funds', Role.REGULATOR)).toBeNull()
  })

  it('没有主角色(服务端未回传)时不猜落点', () => {
    expect(resolveBootstrapLanding('/', null)).toBeNull()
    expect(resolveBootstrapLanding(LOGIN_PATH, null)).toBeNull()
  })
})
