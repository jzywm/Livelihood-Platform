/**
 * P-01 登录页的契约常量(任务 2.1)。
 *
 * 全部取自 `services/acc/docs/openapi.yaml`,此处不新增也不改名:
 * - `GET /acc/captcha`(:43 起):取人机验证挑战,`type` 缺省 SLIDER、可传 IMAGE 降级图形;
 * - `POST /acc/captcha/verify`(:74 起):提交答案换一次性 `verifyToken`(5 分钟有效、一次性消费);
 * - `POST /acc/auth/miniprogram/login`(:379 起):`LoginRequest{mobile, captchaToken}` 换 `ClientSessionView`;
 * - `LoginRequest.mobile` 的 pattern `^1[3-9]\d{9}$`(:1174)。
 *
 * 页面与单测只从这里取路径、验证类型与手机号规则,不在页面里硬编码字符串。
 */

/** 取人机验证挑战的契约路径 */
export const CAPTCHA_PATH = '/acc/captcha'

/** 校验人机验证答案的契约路径(成功返回一次性 `verifyToken`) */
export const CAPTCHA_VERIFY_PATH = '/acc/captcha/verify'

/** 小程序免密登录的契约路径(body 为 `LoginRequest`) */
export const LOGIN_PATH = '/acc/auth/miniprogram/login'

/**
 * 本页使用图形验证码(IMAGE)分支。
 *
 * spec「登录页闭环」要求「先取图形验证码并展示」;契约 `CaptchaVerifyRequest.code` 正是
 * IMAGE 类型的答案字段(`offsetX` 只用于 SLIDER),因此答案经 `code` 提交。
 *
 * 口径 **P-40**(已定:契约已改,后端实现待排期):契约 `CaptchaChallenge` 已补**可选** `image`
 * (仅 `IMAGE`,与 `backgroundImage` 按 `type` 互斥);端侧优先读 `image`、缺省回退
 * `backgroundImage`,两者都为空时页面显示「换一张」占位、不阻塞登录。
 * 后端 `CaptchaController.CaptchaChallengeView` 尚未回该字段,故回退路径仍需保留。
 */
export const CAPTCHA_TYPE = 'IMAGE'

/** `LoginRequest.mobile` 的契约 pattern(不得放宽) */
export const MOBILE_PATTERN = /^1[3-9]\d{9}$/

/** 手机号归一:去掉首尾空白;中间空白不剔除(剔除会把非法写法洗成合法) */
export const normalizeMobile = (mobile: string): string => mobile.trim()

/** 手机号是否满足契约 pattern */
export const isValidMobile = (mobile: string): boolean => MOBILE_PATTERN.test(normalizeMobile(mobile))
