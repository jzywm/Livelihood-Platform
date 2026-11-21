/**
 * G-01 登录 / 注册(路由 `/auth/login` · M1 · I-01)页面。
 *
 * 出处:
 * - openspec/changes/add-frontend-home-first-screen/specs/consumer-login/spec.md:三条 Requirement、
 *   七个 Scenario(手机号 + 人机验证闭环 / 成功回到来路 / 第三方入口待对接且不降级到人工证件核验);
 * - 同变更 design.md D2(图形人机验证 `type=IMAGE`,不做滑块)、D3(真实闭环,不注入 dev 令牌)、
 *   D7(独立成文件 + 路由级懒加载,不进首屏 chunk);
 * - docs/接口文档汇总.md ACC-01 / ACC-02 / ACC-06;字段名一律以生成物为准:
 *   `CaptchaChallenge.captchaId / backgroundImage / expireAt`、
 *   `CaptchaVerifyResult.success / verifyToken`、`LoginRequest.mobile / captchaToken`、
 *   `SessionView.accessToken / accountId / role`(refresh 长 token 仅经 Set-Cookie,不在响应体);
 * - apps/docs/线框图/01-全局公共区-M1.md G-01(第三方一键登录在上、手机号登录在下、主按钮唯一);
 * - apps/docs/03-组件与交互规范.md §2.1(异步按钮 loading + 禁用)、§2.2(错误信息具体)。
 *
 * 三条纪律:
 * 1. 令牌只经 `useSessionStore.getState().login()` 交给统一鉴权模块(`packages/shared` 的 auth,
 *    内存态);本页不读、不写任何浏览器可读存储(MUST,apps/docs/06 §2);
 * 2. 手机号先在本地判格式(与 ACC-06 契约 `pattern: ^1[3-9]\d{9}$` 同口径),非法 MUST NOT 发请求;
 *    人机验证失败(`success=false`)不建会话,给出可理解原因并允许重取;
 * 3. 回跳只接受守卫写入的站内路径(`useLocation().state.from`,以单个 `/` 开头);无有效来路时
 *    按本次登录回传的角色落地(`loginLandingRoute` 的「角色 → 落地路由」单一映射,见
 *    refactor-multi-end-routing spec「登录按主角色落地」与 design.md D5),角色尚未回填则回首页
 *    ——不自行拼接、不硬编码其它固定值,也挡掉 `//evil.example` 这类开放重定向。
 *
 * 第三方入口为何用 `aria-disabled` 而非原生 `disabled`:spec Scenario「第三方未对接时如实告知」
 * 要求「点击 → 提示待对接」,而原生 `disabled` 的按钮收不到点击、提示无法送达;因此保留入口
 * 可聚焦、以 `aria-disabled` 声明不可用,配 `title` 与常驻说明文案,点击只提示「待对接」并引导
 * 改用手机号登录。**不渲染任何证件上传 / 人工核验入口**(R-02:实名仅经第三方回传)。
 *
 * 版式与视觉(complete-frontend-visual-baseline tasks 3.4 / 5.1 / 1.5):
 * - 版心交给 `PageLayout width="narrow"`(design.md D7),本文件不再包含内容最大宽度常量;
 * - 页面底取浅底令牌 `color.bgPage`,内容承载于白底 + `radius.lg` + `shadow.e1` 的卡片,
 *   卡片顶部是纯文字品牌区(「民生甄选 · 从种子到餐桌」「全程透明」),不引入图片资源(design.md D9);
 * - 字体族与行高一律取令牌。除上述版式与视觉外,文案、字段、可访问名称与验证码流程保持原样。
 */
import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { ApiError, acc } from '@minsheng/api-client'
import { isRole } from '@minsheng/shared'
import type { Role } from '@minsheng/shared'
import { PageLayout, designTokens } from '@minsheng/ui'
import { loginLandingRoute } from '../routes/registry'
import { useSessionStore } from '../stores/sessionStore'

/**
 * 契约出参类型一律从端点函数推导,不手写同形 DTO
 * (spec「手写同形类型被检出」;端点签名以 packages/api-client/src/endpoints/acc/index.ts 为准)。
 */
type CaptchaChallenge = Awaited<ReturnType<typeof acc.listCaptcha>>
type CaptchaVerifyResult = Awaited<ReturnType<typeof acc.verifyCaptcha>>
type SessionView = Awaited<ReturnType<typeof acc.loginAuth>>

/** 手机号格式:ACC-06 契约 `pattern: ^1[3-9]\d{9}$`,本地先拦一次(MUST NOT 发请求) */
const MOBILE_PATTERN = /^1[3-9]\d{9}$/

/** 图形验证码答案:契约示例为 4 位字符(`8A3F`),本地只判长度与字符集,答案正确性由 ACC-02 判定 */
const CAPTCHA_CODE_PATTERN = /^[0-9A-Za-z]{4}$/

/**
 * 缺少有效来路、且角色尚未回填时的落点:首页(消费端根命名空间,也是既有的默认退化值)。
 * 角色已回填时改按 `loginLandingRoute(role)` 落地,本常量只在 `role === null` 时生效。
 */
const HOME_PATH = '/'

const MOBILE_INVALID_MESSAGE = '请输入 11 位手机号（1 开头，第二位为 3-9）'
const CAPTCHA_INVALID_MESSAGE = '请输入图片中的 4 位字符'

/**
 * 页面底:浅底令牌 `color.bgPage`(design.md D9「页面背景取浅底令牌」),卡片浮于其上。
 * 版心不再由页面自己表达(tasks 3.4):交给 `PageLayout width="narrow"`,本文件内不出现
 * 任何内容最大宽度;字体族取令牌 `fontFamily.sans`(tasks 1.5),不再自写系统字体栈。
 */
const pageStyle = {
  minHeight: '100%',
  boxSizing: 'border-box',
  padding: `${designTokens.space['10']} ${designTokens.space['4']}`,
  background: designTokens.color.bgPage,
  color: designTokens.color.text,
  fontFamily: designTokens.fontFamily.sans,
} as const

/**
 * 卡片:白底 `color.bgContainer` + 卡片档圆角 `radius.lg`(UI设计规范 §4.1「卡片 12px」)
 * + `shadow.e1` + 令牌内边距 `space['6']`(规范「卡片内边距 16~24」),不出现字面数值。
 */
const cardStyle = {
  padding: designTokens.space['6'],
  background: designTokens.color.bgContainer,
  borderRadius: designTokens.radius.lg,
  boxShadow: designTokens.shadow.e1,
  color: designTokens.color.text,
} as const

/**
 * 品牌区:纯文字,不引入图片 / SVG / 图标(design.md D9)。用 `p` 而非标题元素——
 * 本页唯一的一级标题由 `PageLayout` 的 `title` 渲染,此处只作视觉块,避免两个 h1。
 */
const brandStyle = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['1'],
  marginBottom: designTokens.space['4'],
  paddingBottom: designTokens.space['4'],
  borderBottom: `1px solid ${designTokens.color.divider}`,
} as const

const brandNameStyle = {
  margin: 0,
  fontSize: designTokens.fontSize.xl,
  fontWeight: 600,
  lineHeight: designTokens.lineHeight.h2,
  color: designTokens.color.text,
} as const

const brandTaglineStyle = {
  margin: 0,
  fontSize: designTokens.fontSize.sm,
  lineHeight: designTokens.lineHeight.bodySmall,
  color: designTokens.color.textSecondary,
} as const

const thirdPartyStyle = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['2'],
} as const

/** 待对接入口的视觉:沿用次要按钮外形并取禁用文字色(仍可聚焦,见文件头) */
const pendingButtonStyle = {
  width: '100%',
  padding: `${designTokens.space['3']} ${designTokens.space['4']}`,
  border: `1px solid ${designTokens.color.border}`,
  borderRadius: designTokens.radius.md,
  background: designTokens.color.divider,
  color: designTokens.color.textDisabled,
  fontSize: designTokens.fontSize.md,
  cursor: 'not-allowed',
} as const

const noteStyle = {
  margin: `${designTokens.space['2']} 0 0`,
  fontSize: designTokens.fontSize.xs,
  lineHeight: designTokens.lineHeight.bodySmall,
  color: designTokens.color.textTertiary,
} as const

const hintStyle = {
  margin: `${designTokens.space['3']} 0 0`,
  fontSize: designTokens.fontSize.sm,
  lineHeight: designTokens.lineHeight.bodySmall,
  color: designTokens.color.textSecondary,
} as const

const dividerStyle = {
  margin: `${designTokens.space['5']} 0`,
  textAlign: 'center',
  fontSize: designTokens.fontSize.sm,
  color: designTokens.color.textTertiary,
} as const

const fieldStyle = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['2'],
  marginBottom: designTokens.space['4'],
} as const

const labelStyle = {
  fontSize: designTokens.fontSize.md,
  color: designTokens.color.textSecondary,
} as const

const inputStyle = {
  padding: `${designTokens.space['2']} ${designTokens.space['3']}`,
  border: `1px solid ${designTokens.color.border}`,
  borderRadius: designTokens.radius.md,
  background: designTokens.color.bgContainer,
  color: designTokens.color.text,
  fontSize: designTokens.fontSize.md,
} as const

const secondaryButtonStyle = {
  padding: `${designTokens.space['2']} ${designTokens.space['4']}`,
  border: `1px solid ${designTokens.color.border}`,
  borderRadius: designTokens.radius.md,
  background: designTokens.color.bgContainer,
  color: designTokens.color.text,
  fontSize: designTokens.fontSize.md,
  cursor: 'pointer',
} as const

/** 主按钮:本页唯一 primary(03 §2.1「一页一个主色按钮」) */
const primaryButtonStyle = {
  width: '100%',
  padding: `${designTokens.space['3']} ${designTokens.space['5']}`,
  border: 'none',
  borderRadius: designTokens.radius.md,
  background: designTokens.color.primary,
  color: designTokens.color.textOnPrimary,
  fontSize: designTokens.fontSize.lg,
  cursor: 'pointer',
} as const

const captchaRowStyle = {
  display: 'flex',
  alignItems: 'center',
  gap: designTokens.space['3'],
  flexWrap: 'wrap',
} as const

const captchaImageStyle = {
  borderRadius: designTokens.radius.sm,
  border: `1px solid ${designTokens.color.border}`,
} as const

const errorStyle = {
  margin: 0,
  fontSize: designTokens.fontSize.sm,
  color: designTokens.color.error,
} as const

/**
 * 把请求层错误翻译成可理解的提示(设计口径:失败态一律有文案,不得渲染成空白)。
 *
 * 按契约语义分档(ACC-01/02/06 与 `_common` ErrorCode):
 * - 429 + 2004 限流 → 请求过于频繁;
 * - 401 + 2001(票据无效/已消费、账户不存在/注销/冻结,后端不区分原因)→ 统一提示重取验证码;
 * - 1xxx / 422 参数类 → 提交内容不合法;
 * - 5xxx → 服务暂不可用;
 * - 网络 / 超时各给可行动提示。
 */
export function describeFailure(cause: unknown): string {
  if (!(cause instanceof ApiError)) return '登录失败，请稍后重试'
  if (cause.kind === 'rate-limited' || cause.code === 2004) return '请求过于频繁，请稍后再试'
  if (cause.kind === 'unauthenticated' || cause.code === 2001) {
    return '手机号未注册或验证凭证已失效，请重新获取验证码后再试'
  }
  if (cause.kind === 'timeout') return '请求超时，请稍后重试'
  if (cause.kind === 'network') return '网络异常，请检查网络后重试'
  if (cause.status === 422 || cause.status === 400) return '提交内容不合法，请检查手机号与验证码'
  if (cause.code !== undefined && cause.code >= 1001 && cause.code <= 1003) {
    return '提交内容不合法，请检查手机号与验证码'
  }
  if (cause.code !== undefined && cause.code >= 5000) return '登录服务暂不可用，请稍后重试'
  return cause.message.trim() === '' ? '登录失败，请稍后重试' : cause.message
}

/**
 * 回跳目标:优先取守卫写入的站内路径(单 `/` 开头),否则按本次登录的角色落地。
 *
 * 来路由 `RequireAuth` 写入(`state.from = pathname + search`),本页 MUST NOT 自行拼接;
 * 拒绝 `//host` 形式的协议相对地址,避免开放重定向——被拒的 `from` 一律走角色兜底,
 * MUST NOT 因此跳到站外。落地路由取自注册表的 `loginLandingRoute`(角色 → 路由的单一映射,
 * design.md D5):消费端 `/`、经营端 `/workspace`、监管 `/supervise`、运营 `/ops`。
 * `role === null`(会话回包未带合法角色)时退化为首页,不在前端猜角色。
 */
export function resolveRedirectTarget(state: unknown, role: Role | null): string {
  const from = (state as { from?: unknown } | null | undefined)?.from
  if (typeof from === 'string' && from.startsWith('/') && !from.startsWith('//')) return from
  return role === null ? HOME_PATH : loginLandingRoute(role)
}

/** G-01 登录 / 注册:手机号 + 图形人机验证(ACC-01 → ACC-02 → ACC-06) */
export function LoginPage() {
  const navigate = useNavigate()
  const location = useLocation()

  const [mobile, setMobile] = useState('')
  const [code, setCode] = useState('')
  const [challenge, setChallenge] = useState<CaptchaChallenge | null>(null)
  const [captchaLoading, setCaptchaLoading] = useState(true)
  const [captchaError, setCaptchaError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [hint, setHint] = useState<string | null>(null)

  /** ACC-01:取图形验证挑战(`type=IMAGE`),失败可重取 */
  const loadCaptcha = useCallback(async () => {
    setCaptchaLoading(true)
    setCaptchaError(null)
    try {
      const next = await acc.listCaptcha({ type: 'IMAGE' })
      setChallenge(next)
      setCode('')
    } catch (cause) {
      setChallenge(null)
      setCaptchaError(describeFailure(cause))
    } finally {
      setCaptchaLoading(false)
    }
  }, [])

  useEffect(() => {
    // 进入页面即取图(线框 G-01 的图形验证码区);失败不阻塞手机号输入,重取按钮始终可用
    void loadCaptcha()
  }, [loadCaptcha])

  /** 第三方一键登录:未对接,点击只提示,不出现任何证件上传 / 人工核验引导(R-02) */
  const showThirdPartyPending = (channel: string) => {
    setError(null)
    setHint(
      `${channel}一键登录待对接：该方式的实名信息仅由第三方回传，平台不收集证件照片，` +
        '也不提供人工上传证件核验的降级入口（R-02）。请先使用手机号登录。',
    )
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setHint(null)
    setError(null)

    const trimmedMobile = mobile.trim()
    // 本地拦下非法手机号:契约 `pattern` 之外的值不进入请求链
    if (!MOBILE_PATTERN.test(trimmedMobile)) {
      setError(MOBILE_INVALID_MESSAGE)
      return
    }

    if (challenge === null) {
      setError('人机验证尚未就绪，请点击「换一张」重新获取')
      return
    }

    const answer = code.trim()
    if (!CAPTCHA_CODE_PATTERN.test(answer)) {
      setError(CAPTCHA_INVALID_MESSAGE)
      return
    }

    setSubmitting(true)
    try {
      // ACC-02:用 captchaId + 图形答案换一次性凭证 verifyToken
      const verified: CaptchaVerifyResult = await acc.verifyCaptcha({
        captchaId: challenge.captchaId,
        code: answer,
      })

      if (!verified.success || verified.verifyToken === undefined || verified.verifyToken === null || verified.verifyToken === '') {
        // 答案错误 / 挑战过期:不建会话,提示并自动重取一张(同时允许用户手动「换一张」)
        setError('验证码错误或已过期，请重新输入或点击「换一张」')
        await loadCaptcha()
        return
      }

      // ACC-06:手机号 + verifyToken 免密登录(长 token 仅经 Set-Cookie,本页不接触)
      const session: SessionView = await acc.loginAuth({
        mobile: trimmedMobile,
        captchaToken: verified.verifyToken,
      })

      // 会话写入只经统一鉴权模块:令牌不进浏览器可读存储,也不在 store 里留副本。
      // 角色按契约字段(SessionView.role)回填;缺失时交给首页 useAccountProfile 经 /acc/me 回填,
      // 不在登录页猜角色(refactor-multi-end-routing D3)。
      const role = isRole(session.role) ? session.role : null
      useSessionStore.getState().login({
        token: session.accessToken,
        userId: session.accountId,
        ...(role === null ? {} : { roles: [role], primaryRole: role }),
      })

      // 回跳:守卫写入的来路(含查询串)优先;无有效来路时按本次登录回传的角色落地
      // (refactor-multi-end-routing spec「登录按主角色落地」,落地路由只由 loginLandingRoute 决定)
      navigate(resolveRedirectTarget(location.state, role), { replace: true })
    } catch (cause) {
      setError(describeFailure(cause))
    } finally {
      setSubmitting(false)
    }
  }

  const image = challenge?.backgroundImage ?? null
  const canRetryCaptcha = !captchaLoading

  return (
    <div style={pageStyle}>
      <PageLayout title="登录 / 注册" width="narrow">
        <section aria-label="登录 / 注册" style={cardStyle}>
          <div style={brandStyle}>
            <p style={brandNameStyle}>民生甄选 · 从种子到餐桌</p>
            <p style={brandTaglineStyle}>全程透明</p>
          </div>

          <div style={thirdPartyStyle}>
            <button
              type="button"
              aria-disabled="true"
              title="待对接"
              onClick={() => showThirdPartyPending('微信')}
              style={pendingButtonStyle}
            >
              微信一键登录（待对接）
            </button>
            <button
              type="button"
              aria-disabled="true"
              title="待对接"
              onClick={() => showThirdPartyPending('支付宝')}
              style={pendingButtonStyle}
            >
              支付宝一键登录（待对接）
            </button>
          </div>
          <p style={noteStyle}>
            第三方一键登录待对接：实名信息仅经微信 / 支付宝回传，平台不收集证件照片，也不提供人工上传证件的降级方式（R-02）。
          </p>
          {hint !== null ? (
            <p role="status" style={hintStyle}>
              {hint}
            </p>
          ) : null}

          <p style={dividerStyle}>或</p>

          <form onSubmit={(event) => void handleSubmit(event)} noValidate>
            <div style={fieldStyle}>
              <label htmlFor="login-mobile" style={labelStyle}>
                手机号
              </label>
              <input
                id="login-mobile"
                name="mobile"
                // 可访问名称同时给 aria-label:jsx-a11y/control-has-associated-label 只认嵌套 label 或 aria-label
                aria-label="手机号"
                type="tel"
                inputMode="numeric"
                autoComplete="tel"
                maxLength={11}
                placeholder="请输入 11 位手机号"
                value={mobile}
                onChange={(event) => setMobile(event.target.value)}
                style={inputStyle}
              />
            </div>

            <div style={fieldStyle}>
              <label htmlFor="login-captcha" style={labelStyle}>
                图形验证码
              </label>
              <div style={captchaRowStyle}>
                <input
                  id="login-captcha"
                  name="captcha"
                  aria-label="图形验证码"
                  type="text"
                  inputMode="text"
                  autoComplete="off"
                  maxLength={4}
                  placeholder="请填写图片中的 4 位字符"
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                  style={inputStyle}
                />
                {image !== null && image !== '' ? (
                  <img
                    src={image}
                    alt="图形验证码"
                    width={120}
                    height={40}
                    style={captchaImageStyle}
                  />
                ) : (
                  <span style={noteStyle}>
                    {captchaLoading ? '验证码加载中…' : '验证码图片未就绪'}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => void loadCaptcha()}
                  disabled={!canRetryCaptcha}
                  style={secondaryButtonStyle}
                >
                  {captchaLoading ? '获取中…' : '换一张'}
                </button>
              </div>
              {captchaError !== null ? (
                <p role="alert" style={errorStyle}>
                  {captchaError}
                </p>
              ) : null}
            </div>

            {error !== null ? (
              <p role="alert" style={{ ...errorStyle, marginBottom: designTokens.space['3'] }}>
                {error}
              </p>
            ) : null}

            <button
              type="submit"
              disabled={submitting}
              aria-busy={submitting}
              style={primaryButtonStyle}
            >
              {submitting ? '登录中…' : '登录'}
            </button>
            <p style={noteStyle}>登录即表示同意《用户协议》与《隐私政策》。</p>
          </form>
        </section>
      </PageLayout>
    </div>
  )
}

export default LoginPage