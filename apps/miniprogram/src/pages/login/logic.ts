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

import { ApiError } from '@minsheng/api-client'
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

/** 登录页全部可渲染状态(由页面用 `reactive` 包一层) */
export interface LoginState {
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
  /** DataState 错误态的两档 */
  challengeErrorKind: ChallengeErrorKind
}

/** 初始状态:空表单,挑战未取 */
export const createInitialLoginState = (): LoginState => ({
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
  challengeErrorKind: 'network',
})

/** 三个取数动作;默认实现走 `src/request` 的统一出口,单测经假传输覆盖 */
export interface LoginApi {
  readonly fetchChallenge: () => Promise<CaptchaChallenge>
  readonly verifyCaptcha: (body: CaptchaVerifyRequest) => Promise<CaptchaVerifyResult>
  readonly login: (body: LoginRequest) => Promise<ClientSessionView>
}

/** 生产实现:全部经统一请求层(信封拆解、业务码归一、链路标识都在那一层) */
export const defaultLoginApi: LoginApi = {
  fetchChallenge: () =>
    request<CaptchaChallenge>(CAPTCHA_PATH, { method: 'GET', query: { type: CAPTCHA_TYPE } }),
  verifyCaptcha: (body) =>
    request<CaptchaVerifyResult>(CAPTCHA_VERIFY_PATH, { method: 'POST', body }),
  login: (body) =>
    request<ClientSessionView>(LOGIN_PATH, { method: 'POST', body }),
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

/** 提单失败结果(失败时 `state.message` 同步为页面提示) */
export interface SubmitFailure {
  readonly ok: false
  readonly reason: SubmitFailureReason
  /** 来自 `describeRequestError` 的归一文案;本地闸门失败时缺省 */
  readonly error?: RequestErrorCopy
}

/** 提单结果:成功带落点(来路或首页) */
export type SubmitResult = { readonly ok: true; readonly target: string } | SubmitFailure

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
}

/** 页面控制器:一个状态对象 + 两个动作 */
export interface LoginController {
  readonly state: LoginState
  refreshChallenge: () => Promise<void>
  submit: () => Promise<SubmitResult>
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

  /**
   * 提交主体:本地闸门(手机号/答案/票据)→ 校验换票 → 登录 → 落会话 → 回跳。
   * 登录一次即消费票据,失败后不再拿同一张票据发请求。
   */
  const runSubmit = async (): Promise<SubmitResult> => {
    state.mobileError = null
    state.codeError = null

    const mobile = normalizeMobile(state.mobile)
    if (!isValidMobile(mobile)) {
      state.mobileError = MOBILE_INVALID_MESSAGE
      return { ok: false, reason: 'invalid-mobile' }
    }

    // 票据已被上一次登录消费:本地归一为 401 + 2001,不发任何请求(界面已有重新获取入口)
    if (state.verifyToken === null && state.needsRefetch) {
      if (state.ticketConsumed) {
        const error = describeRequestError(TICKET_CONSUMED_ERROR)
        state.message = error.message
        return { ok: false, reason: 'ticket-consumed', error }
      }
      state.message = state.message ?? CAPTCHA_VERIFY_FAILED_MESSAGE
      return { ok: false, reason: 'needs-refetch' }
    }

    let captchaToken = state.verifyToken
    if (captchaToken === null) {
      const challenge = state.challenge
      if (state.phase !== 'ready' || challenge === null) {
        state.message = CAPTCHA_REQUIRED_MESSAGE
        return { ok: false, reason: 'no-challenge' }
      }
      const code = state.code.trim()
      if (code === '') {
        state.codeError = CAPTCHA_CODE_REQUIRED_MESSAGE
        return { ok: false, reason: 'invalid-code' }
      }
      state.message = null
      let verified: CaptchaVerifyResult
      try {
        verified = await api.verifyCaptcha({ captchaId: challenge.captchaId, code })
      } catch (error) {
        const copy = describeRequestError(error)
        state.message = copy.message
        return { ok: false, reason: 'verify-failed', error: copy }
      }
      const token = verified.verifyToken
      if (verified.success !== true || typeof token !== 'string' || token.trim() === '') {
        // 答案错误/挑战过期:本次票据不存在,要求重新取挑战(spec「验证失败可重试」)
        state.verifyToken = null
        state.ticketConsumed = false
        state.needsRefetch = true
        state.message = CAPTCHA_VERIFY_FAILED_MESSAGE
        return { ok: false, reason: 'verify-failed' }
      }
      state.verifyToken = token
      captchaToken = token
    }

    try {
      const session = await api.login({ mobile, captchaToken })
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

  return { state, refreshChallenge, submit }
}
