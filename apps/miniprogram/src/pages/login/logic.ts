/**
 * P-01 登录页逻辑层(任务 2.1;spec「登录页闭环」)。
 *
 * 两步闭环(契约见 `./params` 与 `services/acc/docs/openapi.yaml`):
 * 1. 取挑战 `GET /acc/captcha?type=IMAGE` → 展示图形验证码;
 * 2. 提交「手机号 + 答案」:先 `POST /acc/captcha/verify` 换一次性 `verifyToken`,
 *    再 `POST /acc/auth/miniprogram/login` 换 `ClientSessionView`;
 * 3. 成功经 `src/session` 的 `saveSession` 落本机会话,落点复用 `src/router` 的
 *    `resolvePostLoginRoute`(有效来路 → 来路;无来路/非法来路 → 首页),再 `reLaunch`。
 *
 * 票据一次性(本页的唯一状态机红线):
 * - `verifyToken` 一经提交给登录接口即作废(成功或失败都一样),本页不会拿同一张票据再发第二次;
 * - 登录失败后置 `needsRefetch`,下一次提交在本地就归一到「401 + 2001 认证失败」并**不发请求**,
 *   界面同时给出「重新获取验证码」入口(与后端「票据无效/已消费 → 401 + 2001」同语义);
 * - 验证答案错误(`success=false`)或票据过期同样要求重新取挑战,不在失败态上原地打转。
 *
 * 并发红线(BUG-002 / BUG-014):
 * - 取码(`refreshChallenge`)一把 in-flight 锁:在途期间重复触发复用同一请求,一次进入只取一张挑战;
 * - 提交(`submit`)一把 in-flight 锁:`submitting` 从开始校验前置位、`finally` 释放,
 *   校验/登录在途时重复点击返回既有 `busy` 语义,不发第二次 verify;
 * - 两把锁都不做防抖:请求落定即释放,失败后照常允许重新取码与重试。
 *
 * 本模块不依赖 Vue、不读 `uni` 全局:存储与跳转走 `src/session` / `src/router` 的既有实现,
 * 单测注入假实现即可;取数只经 `src/request` 的统一出口,页面目录不直连 `uni.request`(R8)。
 */

import { ApiError, acc as accApi } from '@minsheng/api-client'
import type { ApiErrorKind, acc } from '@minsheng/api-client'
import { describeRequestError, request } from '../../request'
import type { RequestErrorCopy } from '../../request'
import { reLaunchTo, resolvePostLoginRoute } from '../../router'
import { saveSession } from '../../session'
import type { ClientSessionView } from '../../session'
import {
  CAPTCHA_PATH,
  CAPTCHA_TYPE,
  CAPTCHA_VERIFY_PATH,
  LOGIN_PATH,
  isValidMobile,
  normalizeMobile,
} from './params'

/** 人机验证挑战(契约 `CaptchaChallenge`) */
export type CaptchaChallenge = acc.components['schemas']['CaptchaChallenge']

/** 人机验证校验请求(契约 `CaptchaVerifyRequest`;IMAGE 用 `code`) */
export type CaptchaVerifyRequest = acc.components['schemas']['CaptchaVerifyRequest']

/** 人机验证校验结果(契约 `CaptchaVerifyResult`;成功时带一次性 `verifyToken`) */
export type CaptchaVerifyResult = acc.components['schemas']['CaptchaVerifyResult']

/** 登录请求体(契约 `LoginRequest{mobile, captchaToken}`) */
export type LoginRequest = acc.components['schemas']['LoginRequest']

/** 注册请求体(契约 `RegisterRequest{mobile, role, captchaToken}`) */
export type RegisterRequest = acc.components['schemas']['RegisterRequest']

/** 注册结果(契约 `RegisterResult`;`bizId` 用于轮询实名状态) */
export type RegisterResult = acc.components['schemas']['RegisterResult']

/** 实名状态查询结果(契约 `RealnameStatusResult`) */
export type RealnameStatusResult = acc.components['schemas']['RealnameStatusResult']

/** 注册角色固定为消费者(用户 2026-12-29 拍板,本期不提供其他角色) */
export const REGISTER_ROLE = 'CONSUMER' as const

/** 页面本地提示:手机号不满足契约 pattern 时就地提示,不发请求 */
export const MOBILE_INVALID_MESSAGE = '请输入正确的 11 位手机号'

/** 页面本地提示:图形验证码答案为空 */
export const CAPTCHA_CODE_REQUIRED_MESSAGE = '请输入图形验证码'

/** 页面本地提示:挑战不可用(未取到/已失效)时要求先取挑战 */
export const CAPTCHA_REQUIRED_MESSAGE = '请重新获取验证码后再登录'

/**
 * 图形验证码图片缺省时的占位文案。
 *
 * 契约 `CaptchaChallenge.image` 是**可选**字段(缺省时后端未接入图形验证码 SDK),
 * 页面不臆造图片、也不因此挡住登录:保留「换一张」让用户重取,重取仍缺省就显示这句。
 */
export const CAPTCHA_IMAGE_MISSING_MESSAGE = '验证码图片未随挑战下发，请点「换一张」重试'

/**
 * 取图形验证码的图片地址(契约 `CaptchaChallenge`)。
 *
 * 字段分工(见 `services/acc/docs/openapi.yaml` 的 `CaptchaChallenge.image` 描述):
 * - `image` 只服务 `IMAGE` 图形验证码,是本页的首选;
 * - `backgroundImage` 只服务 `SLIDER` 滑块背景图,作为 `image` 缺省时的回退;
 * - 两者都没有 → 返回 `null`,由页面渲染占位文案并保留「换一张」。
 *
 * 空串 / 纯空白按缺省处理:拿到 `null` 才渲染占位,避免 `<image src="">` 白块。
 */
export const resolveCaptchaImage = (challenge: CaptchaChallenge | null): string | null => {
  if (challenge === null) return null
  const image = challenge.image
  if (typeof image === 'string' && image.trim() !== '') return image
  const background = challenge.backgroundImage
  if (typeof background === 'string' && background.trim() !== '') return background
  return null
}

/** 校验接口返回 `success=false`(答案错误/挑战过期)时的提示 */
export const CAPTCHA_VERIFY_FAILED_MESSAGE = '验证码不正确或已过期，请重新获取'

/** 注册模式下挑战不可用时的提示(与登录文案区分场景) */
export const REGISTER_CAPTCHA_REQUIRED_MESSAGE = '请重新获取验证码后再注册'

/** 注册成功后的提示(D5:不自动登录,回到登录视图并预填手机号) */
export const REGISTER_SUCCESS_MESSAGE = '注册成功，请使用新手机号登录'

/** 实名状态为 `SUSPENDED` 时的失败提示 */
export const REGISTER_SUSPENDED_MESSAGE = '实名认证已暂停，注册失败，请重试'

/** 轮询超时(约 20 秒)时的失败提示 */
export const REGISTER_TIMEOUT_MESSAGE = '实名认证超时，注册失败，请重试'

/** 注册接口/实名状态接口在注入实现里未提供时的提示 */
export const REGISTER_UNAVAILABLE_MESSAGE = '注册服务暂不可用，请稍后重试'

/** 实名轮询节奏(D6):约每秒一次 */
export const REGISTER_POLL_INTERVAL_MS = 1000

/** 实名轮询上限(D6):约 20 秒 */
export const REGISTER_POLL_TIMEOUT_MS = 20000

/**
 * 本页对「票据已消费」的本地刻画:后端对重复提交/已消费票据统一回 `401 + 2001`
 * (见 `/acc/auth/miniprogram/login` 的 401 说明),本页在票据已用掉时不再发请求,
 * 用同一形状的错误交给 `describeRequestError` 归一,保证文案与真实 401 一致。
 */
const TICKET_CONSUMED_ERROR = new ApiError('人机验证票据已消费', {
  kind: 'unauthenticated',
  code: 2001,
  status: 401,
})

/** 挑战获取阶段:闲置 / 加载 / 就绪 / 失败 */
export type CaptchaPhase = 'idle' | 'loading' | 'ready' | 'failed'

/** `DataState` 错误态的两档(网络 / 服务),由 `describeRequestError` 的 kind 派生 */
export type ChallengeErrorKind = 'network' | 'service'

/** 同页视图:D1 登录 / 注册切换,不新增路由 */
export type LoginMode = 'login' | 'register'

/** 注册提交后的实名等待阶段 */
export type RegistrationPhase = 'idle' | 'polling' | 'failed'

/** 登录页全部可渲染状态(由页面用 `reactive` 包一层) */
export interface LoginState {
  /** 当前视图:登录 / 注册 */
  mode: LoginMode
  /** 手机号输入框原文 */
  mobile: string
  /** 图形验证码答案输入框原文(IMAGE 分支) */
  code: string
  /** 挑战获取阶段 */
  phase: CaptchaPhase
  /** 当前挑战(失败/加载中为 null) */
  challenge: CaptchaChallenge | null
  /** 一次性票据;提交登录后立即清空 */
  verifyToken: string | null
  /** 票据是否已被一次登录提交消费 */
  ticketConsumed: boolean
  /** 当前挑战/票据是否已不可用,必须重新获取验证码 */
  needsRefetch: boolean
  /** 登录请求在途(按钮置灰) */
  submitting: boolean
  /** 手机号就地校验提示 */
  mobileError: string | null
  /** 验证码答案就地校验提示 */
  codeError: string | null
  /** 页面级提示(提交失败等);挑战获取失败由 DataState 错误态承载 */
  message: string | null
  /** 注册成功提示(仅在切回登录视图后展示;不随取码被清掉) */
  successMessage: string | null
  /** 注册提交后的实名等待阶段;`failed` 时页面展示失败与重试入口 */
  registrationPhase: RegistrationPhase
  /** DataState 错误态的两档 */
  challengeErrorKind: ChallengeErrorKind
}

/** 初始状态:空表单,挑战未取 */
export const createInitialLoginState = (): LoginState => ({
  mode: 'login',
  mobile: '',
  code: '',
  phase: 'idle',
  challenge: null,
  verifyToken: null,
  ticketConsumed: false,
  needsRefetch: false,
  submitting: false,
  mobileError: null,
  codeError: null,
  message: null,
  successMessage: null,
  registrationPhase: 'idle',
  challengeErrorKind: 'network',
})

/** 三个取数动作;默认实现走 `src/request` 的统一出口,单测经假传输覆盖 */
export interface LoginApi {
  readonly fetchChallenge: () => Promise<CaptchaChallenge>
  readonly verifyCaptcha: (body: CaptchaVerifyRequest) => Promise<CaptchaVerifyResult>
  readonly login: (body: LoginRequest) => Promise<ClientSessionView>
  /**
   * 注册与实名状态查询为可选项:既有单测只注入三个登录方法(BUG-014),
   * 默认实现经 `@minsheng/api-client` 已有的 register / listRealnameStatus 封装取数。
   */
  readonly register?: (body: RegisterRequest) => Promise<RegisterResult>
  readonly fetchRealnameStatus?: (query: { readonly bizId: string }) => Promise<RealnameStatusResult>
}

/** 生产实现:全部经统一请求层(信封拆解、业务码归一、链路标识都在那一层) */
export const defaultLoginApi: LoginApi = {
  fetchChallenge: () =>
    request<CaptchaChallenge>(CAPTCHA_PATH, { method: 'GET', query: { type: CAPTCHA_TYPE } }),
  verifyCaptcha: (body) =>
    request<CaptchaVerifyResult>(CAPTCHA_VERIFY_PATH, { method: 'POST', body }),
  login: (body) =>
    request<ClientSessionView>(LOGIN_PATH, { method: 'POST', body }),
  register: (body) => accApi.register(body),
  fetchRealnameStatus: (query) => accApi.listRealnameStatus({ bizId: query.bizId }),
}

/** 提单失败原因:本地闸门与网络/业务失败分开,便于单测断言「没有发请求」 */
export type SubmitFailureReason =
  | 'busy'
  | 'invalid-mobile'
  | 'invalid-code'
  | 'no-challenge'
  | 'needs-refetch'
  | 'verify-failed'
  | 'ticket-consumed'
  | 'login-failed'
  | 'register-failed'
  | 'register-unavailable'
  | 'cancelled'

/** 提单失败结果(失败时 `state.message` 同步为页面提示) */
export interface SubmitFailure {
  readonly ok: false
  readonly reason: SubmitFailureReason
  /** 来自 `describeRequestError` 的归一文案;本地闸门失败时缺省 */
  readonly error?: RequestErrorCopy
}

/** 提单结果:成功带落点(来路或首页) */
export type SubmitResult = { readonly ok: true; readonly target: string } | SubmitFailure

/** 注册提单结果:成功表示已受理并进入实名轮询状态(真正结果由轮询落定) */
export type RegisterSubmitResult = { readonly ok: true; readonly bizId: string } | SubmitFailure

/** 控制器依赖:状态对象必传;存储/跳转/来路/取数均可注入 */
export interface LoginControllerDeps {
  readonly state: LoginState
  /** 读取守卫写入的来路(缺省视为无来路 → 首页) */
  readonly readReturnTo?: () => string | null
  /** 写会话,缺省 `src/session` 的 `saveSession` */
  readonly saveSession?: (session: ClientSessionView) => void
  /** 登录成功后的跳转,缺省 `src/router` 的 `reLaunchTo` */
  readonly navigate?: (url: string) => void
  /** 取数实现,缺省 `defaultLoginApi` */
  readonly loginApi?: LoginApi
  /** 实名轮询间隔,缺省 1000ms(单测可缩短;生产不允许跳过等待) */
  readonly registerPollIntervalMs?: number
  /** 实名轮询总上限,缺省 20000ms */
  readonly registerPollTimeoutMs?: number
}

/** 页面控制器:登录 / 注册共用状态对象与验证码流程 */
export interface LoginController {
  readonly state: LoginState
  refreshChallenge: () => Promise<void>
  submit: () => Promise<SubmitResult>
  submitRegister: () => Promise<RegisterSubmitResult>
  retryRegistration: () => Promise<void>
  setMode: (mode: LoginMode) => void
  dispose: () => void
}

/** `describeRequestError` 的 kind → `DataState` 错误态两档 */
const toChallengeErrorKind = (kind: ApiErrorKind): ChallengeErrorKind =>
  kind === 'network' || kind === 'timeout' ? 'network' : 'service'

/** 构造登录页控制器(页面持有一份,单测可注入假传输/假存储/假跳转) */
export const createLoginController = (deps: LoginControllerDeps): LoginController => {
  const { state } = deps
  const api = deps.loginApi ?? defaultLoginApi
  const save = deps.saveSession ?? saveSession
  const navigate = deps.navigate ?? reLaunchTo
  const readReturnTo = deps.readReturnTo ?? (() => null)

  /**
   * 取码单飞锁(BUG-002):in-flight 期间再次触发(页面 `onLoad`、守卫、「换一张」)
   * 一律复用同一个 Promise,一次进入只会发出一次 `GET /acc/captcha`;
   * 请求结束后锁释放,正常重试仍会真发新请求(不是防抖,不吞重试)。
   */
  let challengeInFlight: Promise<void> | null = null

  /** 真发一次取挑战请求;成败都只写状态,锁由 `refreshChallenge` 统一释放 */
  const loadChallenge = async (): Promise<void> => {
    try {
      state.challenge = await api.fetchChallenge()
      state.phase = 'ready'
    } catch (error) {
      const copy = describeRequestError(error)
      state.phase = 'failed'
      state.challengeErrorKind = toChallengeErrorKind(copy.kind)
      state.message = copy.message
    }
  }

  /**
   * 重新取挑战:清空旧票据与旧答案;取失败时进入 `failed`,由 DataState 错误态给出重试入口。
   * 取码在途时重入直接复用同一把 in-flight(不并发发第二次);提交在途时忽略。
   */
  const refreshChallenge = (): Promise<void> => {
    if (challengeInFlight !== null) return challengeInFlight
    if (state.submitting) return Promise.resolve()
    state.phase = 'loading'
    state.challenge = null
    state.verifyToken = null
    state.ticketConsumed = false
    state.needsRefetch = false
    state.code = ''
    state.codeError = null
    state.message = null
    // `.finally` 在 Promise 落定后的微任务里执行,此时 `task` 已赋值,可安全比对
    let task: Promise<void> = Promise.resolve()
    task = loadChallenge().finally(() => {
      if (challengeInFlight === task) challengeInFlight = null
    })
    challengeInFlight = task
    return task
  }

  /**
   * 提交单飞锁(BUG-014):从**开始校验**起就置 `submitting`,直到 `finally` 释放;
   * 在途期间重复点击直接返回 `busy` 语义,不产生第二次 `verify`/`login` 请求。
   */
  let submitInFlight: Promise<SubmitResult> | null = null

  /** 注册提单的单飞锁:与登录共用 `state.submitting`,互斥避免同时消费同一张票据 */
  let registerInFlight: Promise<RegisterSubmitResult> | null = null

  /** 实名轮询定时器;切回登录、重试、卸载都会清掉,不遗留后台请求 */
  let pollTimer: ReturnType<typeof setTimeout> | null = null

  /**
   * 注册流程版本号:提交/切换视图/卸载时递增,在途的注册响应与旧轮询回调
   * 发现版本不一致就直接丢弃,不会把页面重新带回「实名认证中」。
   */
  let registrationVersion = 0

  /** 组件卸载后停止一切注册轮询 */
  let disposed = false

  const clearPollTimer = (): void => {
    if (pollTimer !== null) {
      clearTimeout(pollTimer)
      pollTimer = null
    }
  }

  const cancelRegistration = (): void => {
    registrationVersion += 1
    clearPollTimer()
  }

  type CaptchaTokenResult =
    | { readonly ok: true; readonly token: string }
    | { readonly ok: false; readonly failure: SubmitFailure }

  /**
   * 登录/注册共用的验证码换票:校验挑战就绪、答案非空、调 `/acc/captcha/verify`
   * 换一次性 `verifyToken`,失败时写页面提示。只此一份,不在两处复制。
   */
  const acquireCaptchaToken = async (requiredMessage: string): Promise<CaptchaTokenResult> => {
    // 票据已被上一次提交消费:本地归一为 401 + 2001,不发任何请求(界面已有重新获取入口)
    if (state.verifyToken === null && state.needsRefetch) {
      if (state.ticketConsumed) {
        const error = describeRequestError(TICKET_CONSUMED_ERROR)
        state.message = error.message
        return { ok: false, failure: { ok: false, reason: 'ticket-consumed', error } }
      }
      state.message = state.message ?? CAPTCHA_VERIFY_FAILED_MESSAGE
      return { ok: false, failure: { ok: false, reason: 'needs-refetch' } }
    }

    let captchaToken = state.verifyToken
    if (captchaToken === null) {
      const challenge = state.challenge
      if (state.phase !== 'ready' || challenge === null) {
        state.message = requiredMessage
        return { ok: false, failure: { ok: false, reason: 'no-challenge' } }
      }
      const code = state.code.trim()
      if (code === '') {
        state.codeError = CAPTCHA_CODE_REQUIRED_MESSAGE
        return { ok: false, failure: { ok: false, reason: 'invalid-code' } }
      }
      state.message = null
      let verified: CaptchaVerifyResult
      try {
        verified = await api.verifyCaptcha({ captchaId: challenge.captchaId, code })
      } catch (error) {
        const copy = describeRequestError(error)
        state.message = copy.message
        return {
          ok: false,
          failure: { ok: false, reason: 'verify-failed', error: copy },
        }
      }
      const token = verified.verifyToken
      if (verified.success !== true || typeof token !== 'string' || token.trim() === '') {
        // 答案错误/挑战过期:本次票据不存在,要求重新取挑战(spec「验证失败可重试」)
        state.verifyToken = null
        state.ticketConsumed = false
        state.needsRefetch = true
        state.message = CAPTCHA_VERIFY_FAILED_MESSAGE
        return { ok: false, failure: { ok: false, reason: 'verify-failed' } }
      }
      state.verifyToken = token
      captchaToken = token
    }

    return { ok: true, token: captchaToken }
  }

  /**
   * 提交主体:本地闸门(手机号/答案/票据)→ 校验换票 → 登录 → 落会话 → 回跳。
   * 登录一次即消费票据,失败后不再拿同一张票据发请求。
   */
  const runSubmit = async (): Promise<SubmitResult> => {
    state.mobileError = null
    state.codeError = null
    state.successMessage = null

    const mobile = normalizeMobile(state.mobile)
    if (!isValidMobile(mobile)) {
      state.mobileError = MOBILE_INVALID_MESSAGE
      return { ok: false, reason: 'invalid-mobile' }
    }

    const tokenResult = await acquireCaptchaToken(CAPTCHA_REQUIRED_MESSAGE)
    if (!tokenResult.ok) return tokenResult.failure

    try {
      const session = await api.login({ mobile, captchaToken: tokenResult.token })
      // 票据随本次登录被服务端消费;成功路径随即离开本页,置位只为防跳转失败后复用
      state.verifyToken = null
      state.ticketConsumed = true
      state.needsRefetch = true
      state.message = null
      save(session)
      const target = resolvePostLoginRoute(readReturnTo())
      navigate(target)
      return { ok: true, target }
    } catch (error) {
      const copy = describeRequestError(error)
      // 请求已发出即视为票据作废:后端对无效/已消费票据统一 401 + 2001,本页不再原票重放
      state.verifyToken = null
      state.ticketConsumed = true
      state.needsRefetch = true
      state.message = copy.message
      return { ok: false, reason: 'login-failed', error: copy }
    }
  }

  /**
   * 提交入口:`busy` 位从开始校验前置位(`runSubmit` 第一段本地闸门起就在锁内),
   * 由 `finally` 释放;在途期间重复触发一律返回既有 `busy` 语义,不产生第二次请求。
   */
  const submit = (): Promise<SubmitResult> => {
    if (submitInFlight !== null || state.submitting) {
      return Promise.resolve({ ok: false, reason: 'busy' })
    }
    state.submitting = true
    let task: Promise<SubmitResult> = Promise.resolve({ ok: false, reason: 'busy' })
    task = runSubmit().finally(() => {
      if (submitInFlight === task) {
        submitInFlight = null
        state.submitting = false
      }
    })
    submitInFlight = task
    return task
  }

  /** 注册轮询失败落定:保留手机号,给出失败提示与重试入口,绝不显示注册成功 */
  const failRegistration = (message: string): void => {
    clearPollTimer()
    state.registrationPhase = 'failed'
    state.message = message
    state.successMessage = null
  }

  /**
   * 实名状态 `REALNAMED`:停止轮询,回到登录视图并预填该手机号;
   * 不自动登录(D5),同时重新取一张挑战供随后的登录使用。
   */
  const completeRegistration = (): void => {
    clearPollTimer()
    registrationVersion += 1
    state.registrationPhase = 'idle'
    state.mode = 'login'
    state.mobile = normalizeMobile(state.mobile)
    state.successMessage = REGISTER_SUCCESS_MESSAGE
    state.message = null
    state.mobileError = null
    state.codeError = null
    state.verifyToken = null
    state.ticketConsumed = false
    state.needsRefetch = false
    state.code = ''
    void refreshChallenge()
  }

  /** 按版本/视图/卸载状态判断本次轮询是否仍有效 */
  const isCurrentRegistration = (version: number): boolean =>
    !disposed && version === registrationVersion && state.mode === 'register'

  async function pollRegistrationOnce(
    bizId: string,
    version: number,
    startedAt: number,
  ): Promise<void> {
    const fetchStatus = api.fetchRealnameStatus
    if (fetchStatus === undefined) {
      failRegistration(REGISTER_UNAVAILABLE_MESSAGE)
      return
    }
    let result: RealnameStatusResult
    try {
      result = await fetchStatus({ bizId })
    } catch (error) {
      if (!isCurrentRegistration(version)) return
      const copy = describeRequestError(error)
      failRegistration(`实名认证查询失败：${copy.message}`)
      return
    }
    if (!isCurrentRegistration(version)) return
    if (result.realNameStatus === 'REALNAMED') {
      completeRegistration()
      return
    }
    if (result.realNameStatus === 'SUSPENDED') {
      failRegistration(REGISTER_SUSPENDED_MESSAGE)
      return
    }
    scheduleRegistrationPoll(bizId, version, startedAt)
  }

  function scheduleRegistrationPoll(bizId: string, version: number, startedAt: number): void {
    if (!isCurrentRegistration(version)) return
    const remaining = pollTimeoutMs - (Date.now() - startedAt)
    if (remaining <= 0) {
      failRegistration(REGISTER_TIMEOUT_MESSAGE)
      return
    }
    const delay = Math.min(pollIntervalMs, remaining)
    clearPollTimer()
    pollTimer = setTimeout(() => {
      pollTimer = null
      if (!isCurrentRegistration(version)) return
      if (Date.now() - startedAt >= pollTimeoutMs) {
        failRegistration(REGISTER_TIMEOUT_MESSAGE)
        return
      }
      void pollRegistrationOnce(bizId, version, startedAt)
    }, delay)
  }

  const pollIntervalMs = deps.registerPollIntervalMs ?? REGISTER_POLL_INTERVAL_MS
  const pollTimeoutMs = deps.registerPollTimeoutMs ?? REGISTER_POLL_TIMEOUT_MS

  /**
   * 注册主体:与登录完全相同的手机号/验证码闸门 → `POST /acc/register`
   * (角色固定 CONSUMER)→ 进入实名轮询。票据在发出注册请求前作废。
   */
  const runRegisterSubmit = async (version: number): Promise<RegisterSubmitResult> => {
    state.mobileError = null
    state.codeError = null
    state.successMessage = null

    const mobile = normalizeMobile(state.mobile)
    if (!isValidMobile(mobile)) {
      state.mobileError = MOBILE_INVALID_MESSAGE
      return { ok: false, reason: 'invalid-mobile' }
    }

    const tokenResult = await acquireCaptchaToken(REGISTER_CAPTCHA_REQUIRED_MESSAGE)
    if (!tokenResult.ok) return tokenResult.failure
    if (!isCurrentRegistration(version)) {
      return { ok: false, reason: 'cancelled' }
    }

    const register = api.register
    if (register === undefined) {
      state.registrationPhase = 'failed'
      state.message = REGISTER_UNAVAILABLE_MESSAGE
      return { ok: false, reason: 'register-unavailable' }
    }

    // 注册请求一经发出即消费票据,失败后不会原票重放
    state.verifyToken = null
    state.ticketConsumed = true
    state.needsRefetch = true
    state.message = null

    let result: RegisterResult
    try {
      result = await register({
        mobile,
        role: REGISTER_ROLE,
        captchaToken: tokenResult.token,
      })
    } catch (error) {
      if (!isCurrentRegistration(version)) return { ok: false, reason: 'cancelled' }
      const copy = describeRequestError(error)
      state.registrationPhase = 'failed'
      state.message = `注册失败：${copy.message}`
      return { ok: false, reason: 'register-failed', error: copy }
    }
    if (!isCurrentRegistration(version)) return { ok: false, reason: 'cancelled' }

    state.registrationPhase = 'polling'
    state.message = null
    scheduleRegistrationPoll(result.bizId, version, Date.now())
    return { ok: true, bizId: result.bizId }
  }

  const submitRegister = (): Promise<RegisterSubmitResult> => {
    if (
      registerInFlight !== null ||
      submitInFlight !== null ||
      state.submitting ||
      state.registrationPhase === 'polling'
    ) {
      return Promise.resolve({ ok: false, reason: 'busy' })
    }
    if (state.mode !== 'register') {
      return Promise.resolve({ ok: false, reason: 'cancelled' })
    }
    clearPollTimer()
    registrationVersion += 1
    const version = registrationVersion
    state.submitting = true
    let task: Promise<RegisterSubmitResult> = Promise.resolve({
      ok: false,
      reason: 'busy',
    })
    task = runRegisterSubmit(version).finally(() => {
      if (registerInFlight === task) {
        registerInFlight = null
        state.submitting = false
      }
    })
    registerInFlight = task
    return task
  }

  /** 失败后重试:清掉失败态与已消费票据,重新取挑战回到注册表单 */
  const retryRegistration = async (): Promise<void> => {
    cancelRegistration()
    state.registrationPhase = 'idle'
    state.message = null
    state.successMessage = null
    state.mobileError = null
    state.codeError = null
    state.verifyToken = null
    state.ticketConsumed = false
    state.needsRefetch = false
    await refreshChallenge()
  }

  /** 同页切换登录/注册;切走即停止实名轮询并清掉上一视图的提示 */
  const setMode = (mode: LoginMode): void => {
    if (state.mode === mode) return
    cancelRegistration()
    state.mode = mode
    state.registrationPhase = 'idle'
    state.message = null
    state.successMessage = null
    state.mobileError = null
    state.codeError = null
  }

  /** 组件卸载:停掉轮询定时器;在途响应因版本号变化会被忽略 */
  const dispose = (): void => {
    disposed = true
    cancelRegistration()
    state.registrationPhase = 'idle'
  }

  return {
    state,
    refreshChallenge,
    submit,
    submitRegister,
    retryRegistration,
    setMode,
    dispose,
  }
}
