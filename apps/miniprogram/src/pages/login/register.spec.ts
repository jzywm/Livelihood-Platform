/**
 * 注册流程单测(openspec `add-demo-registration` tasks 2.4)。
 *
 * 与登录单测同一口径:走真实请求链路(假 `uni.request` + 小程序传输适配器),
 * 断言 `/acc/captcha` → `/acc/captcha/verify` → `/acc/register` →
 * `/acc/realname/status` 的调用顺序、请求体、轮询节奏与成功/失败/超时/重试/切换视图。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  configureSessionHooks,
  installMiniProgramTransport,
  setRequestLogger,
} from '../../request'
import type { FakeUni, RecordedUniCall } from '../../request/test-utils/fake-uni'
import { installFakeUni, uninstallFakeUni } from '../../request/test-utils/fake-uni'
import type { ClientSessionView } from '../../session'
import {
  CAPTCHA_VERIFY_FAILED_MESSAGE,
  MOBILE_INVALID_MESSAGE,
  REGISTER_POLL_INTERVAL_MS,
  REGISTER_POLL_TIMEOUT_MS,
  REGISTER_SUSPENDED_MESSAGE,
  REGISTER_SUCCESS_MESSAGE,
  REGISTER_TIMEOUT_MESSAGE,
  createInitialLoginState,
  createLoginController,
} from './logic'
import type { LoginController } from './logic'

const CAPTCHA_PATH = '/acc/captcha'
const CAPTCHA_VERIFY_PATH = '/acc/captcha/verify'
const REGISTER_PATH = '/acc/register'
const REALNAME_STATUS_PATH = '/acc/realname/status'

const envelope = (data: unknown) => ({
  statusCode: 200,
  data: { code: 0, message: 'ok', data },
})

const challengeOf = (captchaId: string) => ({
  captchaId,
  type: 'IMAGE' as const,
  image: 'data:image/png;base64,AAAA',
  expireAt: '2026-12-29T10:35:00Z',
})

interface BackendOptions {
  /** 验证接口是否返回答案错误 */
  readonly verifyRejected?: boolean
  /** 注册接口前 N 次返回 502 */
  readonly registerFailures?: number
  /** 实名状态接口始终 500 */
  readonly statusFails?: boolean
  /** 实名状态序列,最后一个值会一直重复 */
  readonly statuses?: readonly string[]
}

interface Backend {
  readonly fake: FakeUni
  readonly statuses: { list: string[]; index: number }
  readonly statusFails: boolean
}

const installBackend = (options: BackendOptions = {}): Backend => {
  let captchaSeq = 0
  let verifySeq = 0
  let registerSeq = 0
  let registerFailures = options.registerFailures ?? 0
  const statuses = {
    list: [...(options.statuses ?? ['REALNAMED'])],
    index: 0,
  }
  const statusFails = options.statusFails ?? false
  const fake = installFakeUni((call) => {
    const path = call.url.split('?')[0] ?? ''
    if (path === CAPTCHA_PATH && call.method === 'GET') {
      captchaSeq += 1
      return envelope(challengeOf(`cap_${captchaSeq}`))
    }
    if (path === CAPTCHA_VERIFY_PATH && call.method === 'POST') {
      const body = JSON.parse(String(call.data)) as { code?: string }
      if (options.verifyRejected === true || body.code !== '8A3F') {
        return envelope({ success: false })
      }
      verifySeq += 1
      return envelope({ success: true, verifyToken: `ct_${verifySeq}` })
    }
    if (path === REGISTER_PATH && call.method === 'POST') {
      if (registerFailures > 0) {
        registerFailures -= 1
        return { statusCode: 502, data: { code: 5021, message: '注册服务不可用' } }
      }
      registerSeq += 1
      return envelope({
        bizId: `biz_${registerSeq}`,
        authorizeUrl: 'https://demo.invalid/realname',
        realNameStatus: 'REALNAMING',
      })
    }
    if (path === REALNAME_STATUS_PATH && call.method === 'GET') {
      if (statusFails) {
        return { statusCode: 500, data: { code: 5000, message: '实名状态查询失败' } }
      }
      const status =
        statuses.list[Math.min(statuses.index, statuses.list.length - 1)] ?? 'REALNAMING'
      statuses.index += 1
      return envelope({ realNameStatus: status })
    }
    return { statusCode: 500, data: { code: 5000, message: `未预期的请求:${call.url}` } }
  })
  return { fake, statuses, statusFails }
}

const callsTo = (fake: FakeUni, path: string): RecordedUniCall[] =>
  fake.calls.filter((call) => call.url.split('?')[0] === path)

const queryOf = (call: RecordedUniCall): URLSearchParams =>
  new URLSearchParams(call.url.split('?')[1] ?? '')

const created: LoginController[] = []

interface Harness {
  readonly state: ReturnType<typeof createInitialLoginState>
  readonly controller: LoginController
  readonly saved: ClientSessionView[]
  readonly navigated: string[]
}

const createHarness = (
  options: {
    readonly pollIntervalMs?: number
    readonly pollTimeoutMs?: number
  } = {},
): Harness => {
  const state = createInitialLoginState()
  state.mode = 'register'
  const saved: ClientSessionView[] = []
  const navigated: string[] = []
  const controller = createLoginController({
    state,
    readReturnTo: () => null,
    saveSession: (session) => {
      saved.push(session)
    },
    navigate: (url) => {
      navigated.push(url)
    },
    registerPollIntervalMs: options.pollIntervalMs ?? 10,
    registerPollTimeoutMs: options.pollTimeoutMs ?? 500,
  })
  created.push(controller)
  return { state, controller, saved, navigated }
}

/** 填好合法手机号并取一次挑战 */
const prepareRegister = async (
  backend: Backend,
  harness: Harness,
  code = '8A3F',
): Promise<void> => {
  await harness.controller.refreshChallenge()
  harness.state.mobile = '13800138000'
  harness.state.code = code
  expect(callsTo(backend.fake, CAPTCHA_PATH)).toHaveLength(1)
  expect(harness.state.phase).toBe('ready')
}

beforeEach(() => {
  setRequestLogger(() => {})
  configureSessionHooks({ getAccessToken: null, refreshToken: null, onUnauthorized: null })
  installMiniProgramTransport()
})

afterEach(() => {
  while (created.length > 0) created.pop()?.dispose()
  uninstallFakeUni()
  setRequestLogger(null)
  configureSessionHooks({ getAccessToken: null, refreshToken: null, onUnauthorized: null })
})

describe('注册流程:提交、请求体与成功回登录', () => {
  it('先 verify 换票,再以固定 CONSUMER 角色注册;REALNAMED 后切回登录并预填手机号', async () => {
    const backend = installBackend({ statuses: ['REALNAMING', 'REALNAMED'] })
    const { state, controller, saved, navigated } = createHarness()
    await prepareRegister(backend, { state, controller, saved, navigated })

    const result = await controller.submitRegister()
    expect(result).toEqual({ ok: true, bizId: 'biz_1' })
    expect(state.registrationPhase).toBe('polling')

    await vi.waitFor(() => {
      expect(state.mode).toBe('login')
      expect(state.successMessage).toBe(REGISTER_SUCCESS_MESSAGE)
    }, { timeout: 3000, interval: 10 })
    await vi.waitFor(() => {
      expect(callsTo(backend.fake, CAPTCHA_PATH)).toHaveLength(2)
    }, { timeout: 3000, interval: 10 })

    // 先校验再注册,注册请求体必须是固定角色 CONSUMER
    const verify = callsTo(backend.fake, CAPTCHA_VERIFY_PATH)[0]
    const register = callsTo(backend.fake, REGISTER_PATH)[0]
    expect(verify?.method).toBe('POST')
    expect(JSON.parse(String(verify?.data))).toEqual({ captchaId: 'cap_1', code: '8A3F' })
    expect(register?.method).toBe('POST')
    expect(JSON.parse(String(register?.data))).toEqual({
      mobile: '13800138000',
      role: 'CONSUMER',
      captchaToken: 'ct_1',
    })
    expect(backend.fake.calls.indexOf(verify as RecordedUniCall)).toBeLessThan(
      backend.fake.calls.indexOf(register as RecordedUniCall),
    )

    const statusCalls = callsTo(backend.fake, REALNAME_STATUS_PATH)
    expect(statusCalls).toHaveLength(2)
    expect(statusCalls.every((call) => call.method === 'GET')).toBe(true)
    expect(statusCalls.map(queryOf).map((q) => q.get('bizId'))).toEqual(['biz_1', 'biz_1'])

    // 成功后的状态:D5 不自动登录,回到登录视图并预填
    expect(state.mobile).toBe('13800138000')
    expect(state.registrationPhase).toBe('idle')
    expect(state.verifyToken).toBeNull()
    expect(state.ticketConsumed).toBe(false)
    expect(state.needsRefetch).toBe(false)
    expect(saved).toHaveLength(0)
    expect(navigated).toHaveLength(0)
    expect(callsTo(backend.fake, '/acc/auth/miniprogram/login')).toHaveLength(0)
    // 成功提示在重新取挑战后仍保留
    expect(state.successMessage).toBe('注册成功，请使用新手机号登录')
  })

  it('重复触发注册返回 busy,不会发第二次 verify/register', async () => {
    const backend = installBackend({ statuses: ['REALNAMED'] })
    const harness = createHarness()
    await prepareRegister(backend, harness)

    const first = harness.controller.submitRegister()
    const second = await harness.controller.submitRegister()
    expect(second).toEqual({ ok: false, reason: 'busy' })
    await first
    expect(callsTo(backend.fake, CAPTCHA_VERIFY_PATH)).toHaveLength(1)
    expect(callsTo(backend.fake, REGISTER_PATH)).toHaveLength(1)
  })

  it('默认轮询节奏常量是每秒一次、上限 20 秒', () => {
    expect(REGISTER_POLL_INTERVAL_MS).toBe(1000)
    expect(REGISTER_POLL_TIMEOUT_MS).toBe(20000)
  })
})

describe('注册流程:本地闸门与验证码复用', () => {
  it('手机号非法时就地提示,不发任何请求', async () => {
    const backend = installBackend()
    const harness = createHarness()
    harness.state.mobile = '1380013800'
    harness.state.code = '8A3F'

    const result = await harness.controller.submitRegister()
    expect(result).toEqual({ ok: false, reason: 'invalid-mobile' })
    expect(harness.state.mobileError).toBe(MOBILE_INVALID_MESSAGE)
    expect(backend.fake.calls).toHaveLength(0)
    expect(harness.state.registrationPhase).toBe('idle')
  })

  it('验证码校验失败后不调用注册接口;重新取挑战再提交可成功', async () => {
    const backend = installBackend({ statuses: ['REALNAMED'] })
    const harness = createHarness()
    await prepareRegister(backend, harness, 'WRONG')

    const rejected = await harness.controller.submitRegister()
    expect(rejected).toEqual({ ok: false, reason: 'verify-failed' })
    expect(harness.state.message).toBe(CAPTCHA_VERIFY_FAILED_MESSAGE)
    expect(harness.state.needsRefetch).toBe(true)
    expect(callsTo(backend.fake, CAPTCHA_VERIFY_PATH)).toHaveLength(1)
    expect(callsTo(backend.fake, REGISTER_PATH)).toHaveLength(0)
    expect(callsTo(backend.fake, REALNAME_STATUS_PATH)).toHaveLength(0)

    await harness.controller.refreshChallenge()
    expect(callsTo(backend.fake, CAPTCHA_PATH)).toHaveLength(2)
    harness.state.code = '8A3F'
    const accepted = await harness.controller.submitRegister()
    expect(accepted).toEqual({ ok: true, bizId: 'biz_1' })
    await vi.waitFor(() => {
      expect(harness.state.mode).toBe('login')
    }, { timeout: 3000, interval: 10 })
  })
})

describe('注册流程:失败、超时、重试与停止轮询', () => {
  it('注册接口报错时进入失败态,不显示注册成功', async () => {
    const backend = installBackend({ registerFailures: 1, statuses: ['REALNAMED'] })
    const harness = createHarness()
    await prepareRegister(backend, harness)

    const result = await harness.controller.submitRegister()
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.reason).toBe('register-failed')
    expect(harness.state.registrationPhase).toBe('failed')
    expect(harness.state.message).toContain('注册失败')
    expect(harness.state.successMessage).toBeNull()
    expect(harness.state.mode).toBe('register')
    expect(harness.state.verifyToken).toBeNull()
    expect(harness.state.ticketConsumed).toBe(true)
    expect(callsTo(backend.fake, REALNAME_STATUS_PATH)).toHaveLength(0)
  })

  it('实名状态 SUSPENDED 时失败并保留手机号', async () => {
    const backend = installBackend({ statuses: ['SUSPENDED'] })
    const harness = createHarness({ pollIntervalMs: 5 })
    await prepareRegister(backend, harness)
    await harness.controller.submitRegister()

    await vi.waitFor(() => {
      expect(harness.state.registrationPhase).toBe('failed')
    }, { timeout: 3000, interval: 5 })
    expect(harness.state.message).toBe(REGISTER_SUSPENDED_MESSAGE)
    expect(harness.state.successMessage).toBeNull()
    expect(harness.state.mode).toBe('register')
    expect(harness.state.mobile).toBe('13800138000')
    expect(callsTo(backend.fake, REALNAME_STATUS_PATH)).toHaveLength(1)
  })

  it('实名状态接口报错时进入失败态,不显示注册成功', async () => {
    const backend = installBackend({ statusFails: true })
    const harness = createHarness({ pollIntervalMs: 5 })
    await prepareRegister(backend, harness)
    await harness.controller.submitRegister()

    await vi.waitFor(() => {
      expect(harness.state.registrationPhase).toBe('failed')
    }, { timeout: 3000, interval: 5 })
    expect(harness.state.message).toContain('实名认证查询失败')
    expect(harness.state.message).not.toContain('注册成功')
    expect(harness.state.successMessage).toBeNull()
  })

  it('轮询超过上限后超时失败,不显示注册成功', async () => {
    const backend = installBackend({ statuses: ['REALNAMING'] })
    const harness = createHarness({ pollIntervalMs: 5, pollTimeoutMs: 35 })
    await prepareRegister(backend, harness)
    const result = await harness.controller.submitRegister()
    expect(result.ok).toBe(true)

    await vi.waitFor(() => {
      expect(harness.state.registrationPhase).toBe('failed')
    }, { timeout: 3000, interval: 5 })
    expect(harness.state.message).toBe(REGISTER_TIMEOUT_MESSAGE)
    expect(harness.state.successMessage).toBeNull()
    expect(harness.state.mode).toBe('register')
    expect(callsTo(backend.fake, REALNAME_STATUS_PATH).length).toBeGreaterThan(0)
  })

  it('失败后重试:重新取挑战并再次注册,成功后回到登录', async () => {
    const backend = installBackend({ statuses: ['SUSPENDED', 'REALNAMED'] })
    const harness = createHarness({ pollIntervalMs: 5 })
    await prepareRegister(backend, harness)
    await harness.controller.submitRegister()
    await vi.waitFor(() => {
      expect(harness.state.registrationPhase).toBe('failed')
    }, { timeout: 3000, interval: 5 })

    await harness.controller.retryRegistration()
    expect(harness.state.registrationPhase).toBe('idle')
    expect(harness.state.message).toBeNull()
    expect(harness.state.successMessage).toBeNull()
    expect(harness.state.phase).toBe('ready')
    expect(callsTo(backend.fake, CAPTCHA_PATH)).toHaveLength(2)

    harness.state.code = '8A3F'
    const retried = await harness.controller.submitRegister()
    expect(retried).toEqual({ ok: true, bizId: 'biz_2' })
    await vi.waitFor(() => {
      expect(harness.state.mode).toBe('login')
      expect(harness.state.successMessage).toBe(REGISTER_SUCCESS_MESSAGE)
    }, { timeout: 3000, interval: 5 })
    expect(callsTo(backend.fake, CAPTCHA_VERIFY_PATH)).toHaveLength(2)
    expect(callsTo(backend.fake, REGISTER_PATH)).toHaveLength(2)
    expect(callsTo(backend.fake, CAPTCHA_PATH)).toHaveLength(3)
  })

  it('切回登录视图会停止轮询,且不展示注册成功', async () => {
    const backend = installBackend({ statuses: ['REALNAMING'] })
    const harness = createHarness({ pollIntervalMs: 10 })
    await prepareRegister(backend, harness)
    await harness.controller.submitRegister()
    await vi.waitFor(() => {
      expect(callsTo(backend.fake, REALNAME_STATUS_PATH).length).toBeGreaterThanOrEqual(1)
    }, { timeout: 3000, interval: 5 })

    harness.controller.setMode('login')
    const statusCount = callsTo(backend.fake, REALNAME_STATUS_PATH).length
    await new Promise((resolve) => setTimeout(resolve, 80))
    expect(callsTo(backend.fake, REALNAME_STATUS_PATH)).toHaveLength(statusCount)
    expect(harness.state.mode).toBe('login')
    expect(harness.state.registrationPhase).toBe('idle')
    expect(harness.state.successMessage).toBeNull()
    expect(harness.state.message).toBeNull()
  })

  it('组件卸载(dispose)会停止轮询', async () => {
    const backend = installBackend({ statuses: ['REALNAMING'] })
    const harness = createHarness({ pollIntervalMs: 10 })
    await prepareRegister(backend, harness)
    await harness.controller.submitRegister()
    await vi.waitFor(() => {
      expect(callsTo(backend.fake, REALNAME_STATUS_PATH).length).toBeGreaterThanOrEqual(1)
    }, { timeout: 3000, interval: 5 })

    harness.controller.dispose()
    const statusCount = callsTo(backend.fake, REALNAME_STATUS_PATH).length
    await new Promise((resolve) => setTimeout(resolve, 80))
    expect(callsTo(backend.fake, REALNAME_STATUS_PATH)).toHaveLength(statusCount)
    expect(harness.state.registrationPhase).toBe('idle')
  })
})
