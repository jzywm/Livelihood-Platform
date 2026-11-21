/**
 * acc 登录三接口的契约骨架 handler(openspec 变更 `add-frontend-home-first-screen` 任务 2.3)。
 *
 * 为什么需要(design.md D4):登录链路依赖 ACC-01 / ACC-02 / ACC-06。本地未起 ACC 后端时
 * 登录会一律失败,首页仍然看不见——本变更的核心目标就落空。故由既有联调通道承接这三个端点,
 * 让「取图 → 校验 → 登录 → 写会话 → 回跳」在**无后端**时也能走通。
 *
 * 边界(必须与真实后端区分开):
 * - 只承接**登录闭环这三个端点**,其余 /acc/* 请求仍按 `onUnhandledRequest: 'bypass'` 直连网关
 *   (acc 是已有后端的服务,联调通道不得抢走它的职责,见 `handlers/fallback.ts` 文件头);
 * - 假数据只在本目录出现,页面组件不得内置(design.md D4 硬约束);
 * - **mock 能登录 ≠ 联调通过**:真实语义(限流、验证码过期、一次性票据消费、token 轮换)
 *   仍由 ACC 后端决定,mock 只保证「结构合法 + 闭环可走通」。
 *
 * 契约字段名逐字取自生成物(`packages/api-client/src/generated/acc.d.ts`):
 * - `CaptchaChallenge`:captchaId / type / backgroundImage / expireAt;
 * - `CaptchaVerifyResult`:success / verifyToken;
 * - `LoginRequest`:mobile / captchaToken;`SessionView`:accessToken / tokenType / expiresIn /
 *   accountId / role / mfa(长 token refresh 仅经 Set-Cookie,不在响应体内,故 mock 也不返回它)。
 *
 * 形状自证:`MockData<…>` / `MockBody<…>` 注解(见 `mocks/types.ts`)让结构不合法在
 * `pnpm typecheck` 阶段直接失败;运行期断言见 `handlers.test.ts`。
 */
import { http } from 'msw'
import type { acc } from '@minsheng/api-client'
import { apiPattern } from '../env'
import { fail, ok } from '../envelope'
import { applyScenario } from '../scenario'
import type { MockBody, MockData } from '../types'

type Paths = acc.ContractPaths
type CaptchaChallenge = MockData<Paths, '/acc/captcha', 'get'>
type CaptchaVerifyResult = MockData<Paths, '/acc/captcha/verify', 'post'>
type SessionView = MockData<Paths, '/acc/auth/login', 'post'>
type CaptchaVerifyBody = MockBody<Paths, '/acc/captcha/verify', 'post'>
type LoginBody = MockBody<Paths, '/acc/auth/login', 'post'>

/** 固定挑战 ID(校验时回传,页面不解析内容) */
const CAPTCHA_ID = 'cap_mock_0001'

/** 固定图形验证码答案:只有这一个值能通过 ACC-02,其余一律 success=false(验证失败支线) */
const CAPTCHA_ANSWER = '1234'

/** ACC-02 成功时下发的一次性凭证;ACC-06 只认它,其余值返回 2001 */
const VERIFY_TOKEN = 'ct_mock_0001'

/** 登录成功后写入会话的账户标识(与 /acc/me 的 accountId 口径一致) */
const ACCOUNT_ID = 'acc_1001'

/** 短 token 占位:页面只透传给统一鉴权模块,不解析内容(命名带 MOCK_ 前缀,便于凭据粗筛识别为假值) */
const MOCK_ACCESS_TOKEN = 'mock-access-token'

/** 图形码有效期(契约 `expireAt` 为 date-time,每次请求按当前时间推 5 分钟) */
const CAPTCHA_TTL_MS = 5 * 60 * 1000

/**
 * 图形验证码占位图:内联 SVG(不引外网资源),把固定答案画出来,
 * 这样无后端时人眼能读到码并完成一次真实登录;色值取默认(不在此硬编码主题色)。
 */
const CAPTCHA_IMAGE = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40" viewBox="0 0 120 40">' +
    '<text x="60" y="28" font-family="monospace" font-size="22" text-anchor="middle" letter-spacing="4">' +
    `${CAPTCHA_ANSWER}</text></svg>`,
)}`

export const accHandlers = [
  /**
   * ACC-01 获取人机验证:页面以 `type=IMAGE` 取图形码(design.md D2:不做滑块)。
   * 返回 captchaId + 图片 + 过期时间;`type` 按请求回显,缺省按契约取 SLIDER。
   */
  http.get(apiPattern('/acc/captcha'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked

    const requested = new URL(request.url).searchParams.get('type')
    const challenge: CaptchaChallenge = {
      captchaId: CAPTCHA_ID,
      type: requested === 'IMAGE' ? 'IMAGE' : 'SLIDER',
      // 滑块缺口图仅 SLIDER 使用;图形码只给背景图
      backgroundImage: requested === 'IMAGE' ? CAPTCHA_IMAGE : null,
      sliderImage: requested === 'IMAGE' ? null : CAPTCHA_IMAGE,
      expireAt: new Date(Date.now() + CAPTCHA_TTL_MS).toISOString(),
    }
    return ok(challenge)
  }),

  /**
   * ACC-02 校验人机验证结果:答案错误 / 挑战过期按契约返回 `success=false`(HTTP 200,非错误),
   * 页面据此提示并重取;成功时下发一次性 `verifyToken`。
   */
  http.post(apiPattern('/acc/captcha/verify'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked

    const body = (await request.json()) as CaptchaVerifyBody
    const passed = body.captchaId === CAPTCHA_ID && (body.code ?? '').trim() === CAPTCHA_ANSWER
    const result: CaptchaVerifyResult = passed
      ? { success: true, verifyToken: VERIFY_TOKEN }
      : { success: false, verifyToken: null }
    return ok(result, passed ? 'ok' : '人机验证未通过')
  }),

  /**
   * ACC-06 免密登录:只认 ACC-02 下发的 verifyToken;无效票据按契约统一 401 + 2001
   * (真实后端不区分「账户不存在 / 已冻结 / 票据已消费」,mock 同样只给一个码)。
   */
  http.post(apiPattern('/acc/auth/login'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked

    const body = (await request.json()) as LoginBody
    if (body.captchaToken !== VERIFY_TOKEN) {
      return fail(2001, '登录因子无效:人机验证凭证无效或已消费')
    }
    const session: SessionView = {
      accessToken: MOCK_ACCESS_TOKEN,
      tokenType: 'Bearer',
      expiresIn: 900,
      accountId: ACCOUNT_ID,
      role: 'CONSUMER',
      mfa: false,
    }
    return ok(session)
  }),
]