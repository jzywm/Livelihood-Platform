/**
 * P-01 登录页单测(任务 2.1;spec「登录页闭环」的三条 Scenario + 手机号契约)。
 *
 * 全部用例走**真实请求链路**:假 `uni.request`(`src/request/test-utils/fake-uni`)+
 * `installMiniProgramTransport()` 注入的传输适配器,断言页面对 `GET /acc/captcha`、
 * `POST /acc/captcha/verify`、`POST /acc/auth/miniprogram/login` 的调用次数与顺序,
 * 不 mock `src/request` 的 `request` 本身——这样「票据复用不再发登录请求」才是真的没发。
 *
 * 覆盖:
 * - 票据一次性:登录失败后再次提交同一票据 → 本地归一为 401 + 2001,且不再发登录请求;
 * - 验证失败可重试:答案错误后重新取挑战并最终登录成功;
 * - 成功回原目标 / 无来路落首页(复用 1.5 的 `resolvePostLoginRoute` 白名单);
 * - 手机号格式:不满足 `^1[3-9]\d{9}$` 时不发请求、就地提示。
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  UNAUTHENTICATED_MESSAGE,
  configureSessionHooks,
  installMiniProgramTransport,
  setRequestLogger,
} from '../../request'
import type { FakeUni, RecordedUniCall } from '../../request/test-utils/fake-uni'
import { installFakeUni, uninstallFakeUni } from '../../request/test-utils/fake-uni'
import { HOME_ROUTE, PAGE_PATHS } from '../../router'
import { readSession } from '../../session'
import type { ClientSessionView } from '../../session'
import {
  CAPTCHA_CODE_REQUIRED_MESSAGE,
  CAPTCHA_IMAGE_MISSING_MESSAGE,
  CAPTCHA_VERIFY_FAILED_MESSAGE,
  MOBILE_INVALID_MESSAGE,
  createInitialLoginState,
  createLoginController,
  resolveCaptchaImage,
} from './logic'
import type { SubmitFailure, SubmitResult } from './logic'
import {
  CAPTCHA_PATH,
  CAPTCHA_VERIFY_PATH,
  LOGIN_PATH,
  MOBILE_PATTERN,
  isValidMobile,
} from './params'

/** 成功信封(业务码 0) */
const envelope = (data: unknown) => ({
  statusCode: 200,
  data: { code: 0, message: 'ok', data },
})

/** 登录失败的契约形状:401 + 2001(票据无效/已消费、账户不存在等不区分) */
const loginRejected = {
  statusCode: 401,
  data: { code: 2001, message: '未认证' },
}

/** 契约 `CaptchaChallenge`(IMAGE 分支) */
const challengeOf = (captchaId: string) => ({
  captchaId,
  type: 'IMAGE' as const,
  backgroundImage: 'data:image/png;base64,AAAA',
  expireAt: '2026-01-15T10:35:00Z',
})

/** 契约 `ClientSessionView` */
const sessionOf = (): ClientSessionView => ({
  accessToken: 'access-token-1',
  tokenType: 'Bearer',
  expiresIn: 900,
  accountId: 'acc_1',
  role: 'CONSUMER',
  refreshToken: 'refresh-token-1',
  refreshExpiresIn: 604800,
})

/** 假后端:按 URL/方法应答,并把三个端点的调用都记进 `fake.calls` */
const installBackend = (
  options: {
    readonly rejectLogin?: boolean
    readonly rejectLoginTimes?: number
    readonly correctCode?: string
  } = {},
): FakeUni => {
  const correctCode = options.correctCode ?? '8A3F'
  let captchaSeq = 0
  let verifySeq = 0
  let loginSeq = 0
  return installFakeUni((call) => {
    const path = call.url.split('?')[0] ?? ''
    if (path === CAPTCHA_PATH && call.method === 'GET') {
      captchaSeq += 1
      return envelope(challengeOf(`cap_${captchaSeq}`))
    }
    if (path === CAPTCHA_VERIFY_PATH && call.method === 'POST') {
      const body = JSON.parse(String(call.data)) as { code?: string }
      if (body.code !== correctCode) return envelope({ success: false })
      verifySeq += 1
      return envelope({ success: true, verifyToken: `ct_${verifySeq}` })
    }
    if (path === LOGIN_PATH && call.method === 'POST') {
      if (options.rejectLogin === true) return loginRejected
      loginSeq += 1
      if (loginSeq <= (options.rejectLoginTimes ?? 0)) return loginRejected
      return envelope(sessionOf())
    }
    return { statusCode: 500, data: { code: 5000, message: `未预期的请求:${call.url}` } }
  })
}

/** 命中某一契约路径的调用(忽略 query 串) */
const callsTo = (fake: FakeUni, path: string): RecordedUniCall[] =>
  fake.calls.filter((call) => call.url.split('?')[0] === path)

/** 断言结果失败并收窄类型,避免每个用例写 `if (result.ok)` 样板 */
const expectFailure = (result: SubmitResult): SubmitFailure => {
  if (result.ok) throw new Error(`期望失败,实际成功并落到 ${result.target}`)
  return result
}

interface Harness {
  readonly state: ReturnType<typeof createInitialLoginState>
  readonly controller: ReturnType<typeof createLoginController>
  readonly saved: ClientSessionView[]
  readonly navigated: string[]
}

/** 造一个控制器:默认注入假存储/假跳转,来路按用例给 */
const createHarness = (returnTo: string | null = null): Harness => {
  const state = createInitialLoginState()
  const saved: ClientSessionView[] = []
  const navigated: string[] = []
  const controller = createLoginController({
    state,
    readReturnTo: () => returnTo,
    saveSession: (session) => {
      saved.push(session)
    },
    navigate: (url) => {
      navigated.push(url)
    },
  })
  return { state, controller, saved, navigated }
}

beforeEach(() => {
  // 静音请求日志:本文件只断言页面行为,不让访问日志刷屏
  setRequestLogger(() => {})
  // 清空会话钩子,避免令牌/换发残留影响本页用例(登录端点本身也在换发豁免名单内)
  configureSessionHooks({ getAccessToken: null, refreshToken: null, onUnauthorized: null })
  installMiniProgramTransport()
})

afterEach(() => {
  uninstallFakeUni()
  setRequestLogger(null)
  configureSessionHooks({ getAccessToken: null, refreshToken: null, onUnauthorized: null })
})

describe('P-01 登录页:票据一次性', () => {
  it('同一票据第二次提交被拒为 401 + 2001,且不再发登录请求', async () => {
    const fake = installBackend({ rejectLogin: true })
    const { state, controller } = createHarness()
    await controller.refreshChallenge()
    state.mobile = '13800138000'
    state.code = '8A3F'

    const first = expectFailure(await controller.submit())
    expect(first.reason).toBe('login-failed')
    expect(first.error?.kind).toBe('unauthenticated')
    // 一次登录提交:取挑战 1 次、校验 1 次、登录 1 次
    expect(callsTo(fake, CAPTCHA_PATH)).toHaveLength(1)
    expect(callsTo(fake, CAPTCHA_VERIFY_PATH)).toHaveLength(1)
    expect(callsTo(fake, LOGIN_PATH)).toHaveLength(1)
    // 票据已随第一次提交作废,必须重新取验证码
    expect(state.verifyToken).toBeNull()
    expect(state.ticketConsumed).toBe(true)
    expect(state.needsRefetch).toBe(true)

    // 不重新取挑战、直接再提交:同一张票据复用,本地即拒
    const second = expectFailure(await controller.submit())
    expect(second.reason).toBe('ticket-consumed')
    expect(second.error?.kind).toBe('unauthenticated')
    expect(second.error?.message).toBe(UNAUTHENTICATED_MESSAGE)

    // 关键断言:第二次提交没有再发任何请求(尤其登录)
    expect(callsTo(fake, CAPTCHA_PATH)).toHaveLength(1)
    expect(callsTo(fake, CAPTCHA_VERIFY_PATH)).toHaveLength(1)
    expect(callsTo(fake, LOGIN_PATH)).toHaveLength(1)
    expect(fake.calls).toHaveLength(3)
  })
})

describe('P-01 登录页:验证失败可重试', () => {
  it('校验接口失败后能重新取挑战,再次提交登录成功', async () => {
    const fake = installBackend()
    const { state, controller, navigated } = createHarness()
    await controller.refreshChallenge()
    state.mobile = '13800138000'
    state.code = 'WRONG'

    const failed = expectFailure(await controller.submit())
    expect(failed.reason).toBe('verify-failed')
    expect(state.message).toBe(CAPTCHA_VERIFY_FAILED_MESSAGE)
    expect(state.needsRefetch).toBe(true)
    // 校验没过就不会去登录
    expect(callsTo(fake, CAPTCHA_VERIFY_PATH)).toHaveLength(1)
    expect(callsTo(fake, LOGIN_PATH)).toHaveLength(0)

    // 重新获取验证码:真发第二次 GET /acc/captcha,拿到新挑战
    await controller.refreshChallenge()
    expect(callsTo(fake, CAPTCHA_PATH)).toHaveLength(2)
    expect(state.phase).toBe('ready')
    expect(state.challenge?.captchaId).toBe('cap_2')
    expect(state.code).toBe('')
    expect(state.needsRefetch).toBe(false)

    state.code = '8A3F'
    const retried = await controller.submit()
    expect(retried.ok).toBe(true)
    if (!retried.ok) return
    expect(retried.target).toBe(HOME_ROUTE)
    expect(callsTo(fake, CAPTCHA_VERIFY_PATH)).toHaveLength(2)
    expect(callsTo(fake, LOGIN_PATH)).toHaveLength(1)
    expect(navigated).toEqual([HOME_ROUTE])
  })

  it('校验失败后不重新取挑战就再次提交:被本地拦下,不再发请求', async () => {
    const fake = installBackend()
    const { state, controller } = createHarness()
    await controller.refreshChallenge()
    state.mobile = '13800138000'
    state.code = 'WRONG'
    expectFailure(await controller.submit())
    const callsAfterFailure = fake.calls.length

    const blocked = expectFailure(await controller.submit())
    expect(blocked.reason).toBe('needs-refetch')
    expect(state.message).toBe(CAPTCHA_VERIFY_FAILED_MESSAGE)
    expect(fake.calls).toHaveLength(callsAfterFailure)
  })

  it('答案为空时就地提示,不发校验/登录请求', async () => {
    const fake = installBackend()
    const { state, controller } = createHarness()
    await controller.refreshChallenge()
    state.mobile = '13800138000'

    const failure = expectFailure(await controller.submit())
    expect(failure.reason).toBe('invalid-code')
    expect(state.codeError).toBe(CAPTCHA_CODE_REQUIRED_MESSAGE)
    expect(callsTo(fake, CAPTCHA_VERIFY_PATH)).toHaveLength(0)
    expect(callsTo(fake, LOGIN_PATH)).toHaveLength(0)
  })
})

describe('P-01 登录页:登录失败可重新获取验证码', () => {
  it('登录失败后重新取挑战并再次登录成功,第二次用新票据而不是复用旧的', async () => {
    const fake = installBackend({ rejectLoginTimes: 1 })
    const { state, controller, saved, navigated } = createHarness(PAGE_PATHS.mine)
    await controller.refreshChallenge()
    state.mobile = '13800138000'
    state.code = '8A3F'

    expect(expectFailure(await controller.submit()).reason).toBe('login-failed')
    expect(state.needsRefetch).toBe(true)
    expect(state.message).toBe(UNAUTHENTICATED_MESSAGE)

    // 失败态给出重新获取入口:点一下就能换一张挑战,不留在失败态
    await controller.refreshChallenge()
    expect(callsTo(fake, CAPTCHA_PATH)).toHaveLength(2)
    expect(state.phase).toBe('ready')

    state.code = '8A3F'
    expect((await controller.submit()).ok).toBe(true)
    expect(callsTo(fake, LOGIN_PATH)).toHaveLength(2)
    // 第二次登录带的是新票据(ct_2),第一次的 ct_1 没有被复用
    expect(JSON.parse(String(callsTo(fake, LOGIN_PATH)[1]?.data)).captchaToken).toBe('ct_2')
    expect(saved).toHaveLength(1)
    expect(navigated).toEqual([PAGE_PATHS.mine])
  })
})

describe('P-01 登录页:成功后回原目标', () => {
  it('带合法来路:登录成功落回该来路', async () => {
    const fake = installBackend()
    const { state, controller, saved, navigated } = createHarness(PAGE_PATHS.mine)
    await controller.refreshChallenge()
    state.mobile = '13800138000'
    state.code = '8A3F'

    const result = await controller.submit()
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.target).toBe(PAGE_PATHS.mine)
    expect(navigated).toEqual([PAGE_PATHS.mine])
    // 登录响应体原样交给会话层
    expect(saved).toEqual([sessionOf()])
    expect(callsTo(fake, LOGIN_PATH)).toHaveLength(1)
    // 提交的 body 与契约一致:手机号 + 一次性票据
    const loginCall = callsTo(fake, LOGIN_PATH)[0]
    expect(JSON.parse(String(loginCall?.data))).toEqual({
      mobile: '13800138000',
      captchaToken: 'ct_1',
    })
  })

  it('无来路:登录成功落首页', async () => {
    installBackend()
    const { state, controller, navigated } = createHarness(null)
    await controller.refreshChallenge()
    state.mobile = '13800138000'
    state.code = '8A3F'

    const result = await controller.submit()
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.target).toBe(HOME_ROUTE)
    expect(navigated).toEqual([HOME_ROUTE])
  })

  it('非法来路(未注册页面)按无来路处理,落首页', async () => {
    installBackend()
    const { state, controller, navigated } = createHarness('/pages/not-registered/index')
    await controller.refreshChallenge()
    state.mobile = '13800138000'
    state.code = '8A3F'

    expect((await controller.submit()).ok).toBe(true)
    expect(navigated).toEqual([HOME_ROUTE])
  })

  it('登录成功经 src/session 的 saveSession 写入本机会话(四枚键齐全)', async () => {
    const fake = installBackend()
    const storage = new Map<string, unknown>()
    const runtime = fake.uni as unknown as Record<string, unknown>
    runtime.setStorageSync = (key: string, value: unknown) => {
      storage.set(key, value)
    }
    runtime.getStorageSync = (key: string) => storage.get(key)
    runtime.removeStorageSync = (key: string) => {
      storage.delete(key)
    }
    const state = createInitialLoginState()
    // 不注入 saveSession:走生产默认实现,证明写入复用 src/session 既有能力
    const controller = createLoginController({ state })
    await controller.refreshChallenge()
    state.mobile = '13800138000'
    state.code = '8A3F'

    expect((await controller.submit()).ok).toBe(true)
    const session = readSession()
    expect(session?.accessToken).toBe('access-token-1')
    expect(session?.refreshToken).toBe('refresh-token-1')
    expect(storage.size).toBe(4)
  })
})

describe('P-01 登录页:手机号格式', () => {
  it('不满足 ^1[3-9]\\d{9}$ 时就地提示且不发任何请求', async () => {
    const fake = installBackend()
    const { state, controller } = createHarness()
    await controller.refreshChallenge()
    const callsBefore = fake.calls.length
    state.mobile = '12345678901'
    state.code = '8A3F'

    const failure = expectFailure(await controller.submit())
    expect(failure.reason).toBe('invalid-mobile')
    expect(state.mobileError).toBe(MOBILE_INVALID_MESSAGE)
    expect(fake.calls).toHaveLength(callsBefore)
  })

  it('契约 pattern 的边界:段位/位数不符一律拒绝,合法号通过', () => {
    expect(MOBILE_PATTERN.test('13800138000')).toBe(true)
    expect(isValidMobile(' 13900139000 ')).toBe(true)
    expect(isValidMobile('12800138000')).toBe(false)
    expect(isValidMobile('1380013800')).toBe(false)
    expect(isValidMobile('138001380000')).toBe(false)
    expect(isValidMobile('23800138000')).toBe(false)
    expect(isValidMobile('138 0013 8000')).toBe(false)
  })
})

describe('P-01 登录页:挑战获取失败与并发闸门', () => {
  it('挑战获取失败进入错误态(网络档),重新获取成功后回到表单', async () => {
    let attempts = 0
    installFakeUni(() => {
      attempts += 1
      if (attempts === 1) return { fail: 'request:fail' }
      return envelope(challengeOf('cap_after_retry'))
    })
    const { state, controller } = createHarness()

    await controller.refreshChallenge()
    expect(state.phase).toBe('failed')
    expect(state.challengeErrorKind).toBe('network')
    expect(state.challenge).toBeNull()

    await controller.refreshChallenge()
    expect(state.phase).toBe('ready')
    expect(state.challenge?.captchaId).toBe('cap_after_retry')
  })

  it('尚未取到挑战时提交不发任何请求', async () => {
    const fake = installBackend()
    const { state, controller } = createHarness()
    state.mobile = '13800138000'
    state.code = '8A3F'

    const failure = expectFailure(await controller.submit())
    expect(failure.reason).toBe('no-challenge')
    expect(fake.calls).toHaveLength(0)
  })

  it('校验接口抛网络错误时用 describeRequestError 文案,不发登录请求', async () => {
    const fake = installFakeUni((call) => {
      const path = call.url.split('?')[0] ?? ''
      if (path === CAPTCHA_PATH) return envelope(challengeOf('cap_net'))
      return { fail: 'request:fail' }
    })
    const { state, controller } = createHarness()
    await controller.refreshChallenge()
    state.mobile = '13800138000'
    state.code = '8A3F'

    const failure = expectFailure(await controller.submit())
    expect(failure.reason).toBe('verify-failed')
    expect(failure.error?.kind).toBe('network')
    expect(state.message).toBe(failure.error?.message)
    expect(callsTo(fake, LOGIN_PATH)).toHaveLength(0)
  })

  it('提交在途时再次提交被忽略,不会并发发第二次请求', async () => {
    const fake = installBackend()
    const { state, controller } = createHarness()
    await controller.refreshChallenge()
    state.submitting = true

    const failure = expectFailure(await controller.submit())
    expect(failure.reason).toBe('busy')
    expect(callsTo(fake, LOGIN_PATH)).toHaveLength(0)
  })
})

describe('P-01 登录页:图形验证码图片字段(契约 image,缺省回退 backgroundImage)', () => {
  /** 按给定 `CaptchaChallenge` 应答 `GET /acc/captcha` 的假后端 */
  const installChallenge = (challenge: Record<string, unknown>) =>
    installFakeUni((call) => {
      const path = call.url.split('?')[0] ?? ''
      if (path === CAPTCHA_PATH && call.method === 'GET') return envelope(challenge)
      return { statusCode: 500, data: { code: 5000, message: `未预期的请求:${call.url}` } }
    })

  it('有 image 用 image', async () => {
    const fake = installChallenge({
      ...challengeOf('cap_image'),
      // 契约分工:IMAGE 图形验证码的图只来自 `image`
      image: 'data:image/png;base64,IMAGEOFIMAGE',
    })
    const { state, controller } = createHarness()

    await controller.refreshChallenge()

    expect(callsTo(fake, CAPTCHA_PATH)).toHaveLength(1)
    expect(state.phase).toBe('ready')
    expect(state.challenge?.image).toBe('data:image/png;base64,IMAGEOFIMAGE')
    // 有 image 时优先用它,不因 backgroundImage 同时存在就去用滑块背景图
    expect(resolveCaptchaImage(state.challenge)).toBe('data:image/png;base64,IMAGEOFIMAGE')
  })

  it('无 image 回退占位', async () => {
    // 1) image 缺省 → 回退 `backgroundImage`(契约里的占位图)
    const fallback = installChallenge(challengeOf('cap_no_image'))
    const first = createHarness()
    await first.controller.refreshChallenge()

    expect(callsTo(fallback, CAPTCHA_PATH)).toHaveLength(1)
    expect(first.state.challenge?.image).toBeUndefined()
    expect(resolveCaptchaImage(first.state.challenge)).toBe('data:image/png;base64,AAAA')

    // 2) 两个字段都缺省 → 不臆造图片地址,页面显示占位文案,「换一张」仍可重取
    const neither = installChallenge({
      captchaId: 'cap_none',
      type: 'IMAGE' as const,
      expireAt: '2026-01-15T10:35:00Z',
    })
    const second = createHarness()
    await second.controller.refreshChallenge()

    expect(resolveCaptchaImage(second.state.challenge)).toBeNull()
    expect(CAPTCHA_IMAGE_MISSING_MESSAGE).toContain('换一张')
    expect(callsTo(neither, CAPTCHA_PATH)).toHaveLength(1)

    // 换一张:真发第二次 GET /acc/captcha(重取能力不随缺省字段一起丢掉)
    await second.controller.refreshChallenge()
    expect(callsTo(neither, CAPTCHA_PATH)).toHaveLength(2)
  })
})

describe('巡页回归:已知页面缺陷（docs/qa/MP-缺陷台账.md）', () => {
  // BUG-014 (= 静态 S-07):`submitting` 在 verify 成功后才置位,校验在途时连点会发两次
  // POST /acc/captcha/verify（第二张票据随后作废）。修复后本用例由 fails 转正。
  it('BUG-014:验证码校验在途时连点只发一次 verify', async () => {
    const state = createInitialLoginState()
    state.phase = 'ready'
    state.challenge = { captchaId: 'cap_1', type: 'IMAGE', expireAt: '2026-12-07T10:00:00Z' }
    state.mobile = '13800001111'
    state.code = 'ABCD'

    let verifyCalls = 0
    let loginCalls = 0
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const controller = createLoginController({
      state,
      saveSession: () => undefined,
      navigate: () => undefined,
      loginApi: {
        fetchChallenge: async () => state.challenge as never,
        verifyCaptcha: async () => {
          verifyCalls += 1
          await gate
          return { success: true, verifyToken: 'vt_1' } as never
        },
        login: async () => {
          loginCalls += 1
          return {
            accessToken: 'a',
            refreshToken: 'r',
            expiresIn: 900,
            refreshExpiresIn: 604800,
            role: 'CONSUMER',
          } as never
        },
      },
    })

    const first = controller.submit()
    const second = controller.submit()
    await Promise.resolve()
    // 校验在途即 busy:第二次点击返回既有 busy 语义,且不再发第二次校验
    expect(verifyCalls).toBe(1)
    expect(state.submitting).toBe(true)
    const secondResult = expectFailure(await second)
    expect(secondResult.reason).toBe('busy')
    release()
    const firstResult = await first
    expect(firstResult.ok).toBe(true)
    expect(verifyCalls).toBe(1)
    expect(loginCalls).toBe(1)
    expect(state.submitting).toBe(false)
  })

  // BUG-002:一次进入（页面 onLoad 与守卫可能各触发一次）只允许取一张挑战。
  // 这里用「同一 tick 内连续两次 refreshChallenge」复现重复触发,断言 in-flight 复用。
  it('BUG-002:一次进入只取一张挑战,同一 tick 内两次取码只发 1 次 GET /acc/captcha', async () => {
    const fake = installBackend()
    const { state, controller } = createHarness()

    const first = controller.refreshChallenge()
    const second = controller.refreshChallenge()
    await Promise.all([first, second])

    expect(callsTo(fake, CAPTCHA_PATH)).toHaveLength(1)
    expect(state.phase).toBe('ready')
    expect(state.challenge?.captchaId).toBe('cap_1')

    // 锁在请求落定后释放:正常「换一张」仍会真发新请求,不被单飞吞掉
    await controller.refreshChallenge()
    expect(callsTo(fake, CAPTCHA_PATH)).toHaveLength(2)
    expect(state.challenge?.captchaId).toBe('cap_2')
  })

  it('校验失败后 submitting 由 finally 释放,可重新取码并重试成功', async () => {
    const fake = installBackend()
    const { state, controller } = createHarness()
    await controller.refreshChallenge()
    state.mobile = '13800138000'
    state.code = 'WRONG'

    const failed = expectFailure(await controller.submit())
    expect(failed.reason).toBe('verify-failed')
    // 失败后锁必须已释放,否则用户被永久卡在 busy
    expect(state.submitting).toBe(false)

    // 失败后重新取码:取码锁同样已释放,能真发新挑战
    await controller.refreshChallenge()
    expect(callsTo(fake, CAPTCHA_PATH)).toHaveLength(2)
    expect(state.submitting).toBe(false)

    state.code = '8A3F'
    const retried = await controller.submit()
    expect(retried.ok).toBe(true)
    expect(state.submitting).toBe(false)
    expect(callsTo(fake, CAPTCHA_VERIFY_PATH)).toHaveLength(2)
    expect(callsTo(fake, LOGIN_PATH)).toHaveLength(1)
  })
})
