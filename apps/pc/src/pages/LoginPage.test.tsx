/**
 * G-01 登录页单测(openspec 变更 add-frontend-home-first-screen · 任务 2.1)。
 *
 * 覆盖 spec consumer-login 的七条 Scenario 中可被单测断言的路径:
 * - 验证码正确 → ACC-02 换 verifyToken → ACC-06 登录 → 写会话 → 回跳到守卫写入的 from(含查询串);
 * - 验证码错误(`success=false`)→ 不建会话、给出提示并自动重取;
 * - 手机号非法 → 本地拦下,MUST NOT 发 ACC-02 / ACC-06 请求;
 * - 无 from → 按本次登录回传的角色落地(refactor-multi-end-routing spec「登录按主角色落地」:
 *   消费端 `/`、经营端 `/workspace`),角色未回填才回首页;
 * - `//` 开头的站外地址被拒:落点是角色落地页,MUST NOT 跳到站外(防开放重定向);
 * - 第三方入口 → 提示「待对接」且不出现任何证件上传入口(R-02);
 * - 429 限流 / 401(2001)两类失败态给可理解提示(不得渲染成空白)。
 *
 * 依赖注入:端点函数整体替换(`vi.mock('@minsheng/api-client')` 只换 `acc` 命名空间,
 * `ApiError` 等其余导出一律用真实实现),断言的是页面编排而不是请求层。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { ApiError } from '@minsheng/api-client'
import { Role, clearSession, getToken, isRole } from '@minsheng/shared'
// 视觉基线的期望值只取令牌(不写色值 / 圆角 / 阴影字面量)
import { designTokens } from '@minsheng/ui'
import { loginLandingRoute } from '../routes/registry'
import { SESSION_HINT_KEY } from '../lib/sessionHint'
import { useSessionStore } from '../stores/sessionStore'
import { LoginPage, describeFailure, resolveRedirectTarget } from './LoginPage'

// 只替换 acc 命名空间下的三个端点函数;ApiError 等其余导出保持真实,页面里的 instanceof 才有意义
vi.mock('@minsheng/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@minsheng/api-client')>()
  return {
    ...actual,
    acc: {
      ...actual.acc,
      listCaptcha: vi.fn(),
      verifyCaptcha: vi.fn(),
      loginAuth: vi.fn(),
    },
  }
})

// 必须放在 vi.mock 之后:拿到的是被替换后的 mock 函数
import { acc } from '@minsheng/api-client'

type CaptchaChallenge = Awaited<ReturnType<typeof acc.listCaptcha>>
type CaptchaVerifyResult = Awaited<ReturnType<typeof acc.verifyCaptcha>>
type SessionView = Awaited<ReturnType<typeof acc.loginAuth>>

const listCaptcha = vi.mocked(acc.listCaptcha)
const verifyCaptcha = vi.mocked(acc.verifyCaptcha)
const loginAuth = vi.mocked(acc.loginAuth)

const LOGIN_PATH = '/auth/login'
const VERIFY_TOKEN = 'ct_mock_0001'
const CAPTCHA_ID = 'cap_mock_0001'

/** ACC-01 出参:字段名取自契约(CaptchaChallenge),图片为 1x1 占位 data URI */
const CHALLENGE: CaptchaChallenge = {
  captchaId: CAPTCHA_ID,
  type: 'IMAGE',
  image: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  expireAt: '2026-11-17T13:00:00Z',
}

/** ACC-06 出参:SessionView(长 token 仅经 Set-Cookie,响应体只有短 token) */
const SESSION: SessionView = {
  accessToken: 'mock-access-token',
  tokenType: 'Bearer',
  expiresIn: 900,
  accountId: 'acc_1001',
  role: 'CONSUMER',
  mfa: false,
}

/** 把当前地址与查询串暴露给断言(声明式路由下没有 router.state 可读) */
function LocationProbe() {
  const location = useLocation()
  return (
    <>
      <p data-testid="path">{location.pathname}</p>
      <p data-testid="search">{location.search}</p>
    </>
  )
}

/** 只渲染登录页与三个落点,验证 navigate 的去向 */
function renderLogin(entry: { pathname: string; state?: unknown } = { pathname: LOGIN_PATH }) {
  render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path={LOGIN_PATH} element={<LoginPage />} />
        <Route path="/" element={<h2>首页占位</h2>} />
        {/* 经营端入口页(refactor-multi-end-routing spec「登录按主角色落地」):MERCHANT 落地处 */}
        <Route path="/workspace" element={<h2>经营工作台占位</h2>} />
        <Route
          path="/orders"
          element={
            <>
              <h2>结算页占位</h2>
              <LocationProbe />
            </>
          }
        />
      </Routes>
    </MemoryRouter>,
  )
}

/** 等 ACC-01 的图形码渲染出来(取图是页面挂载即发的异步动作) */
async function renderAndWaitCaptcha(entry: { pathname: string; state?: unknown } = { pathname: LOGIN_PATH }) {
  renderLogin(entry)
  await screen.findByAltText('图形验证码')
}

/** 填手机号 + 图形码并提交 */
function fillAndSubmit(mobile: string, code: string) {
  fireEvent.change(screen.getByLabelText('手机号'), { target: { value: mobile } })
  fireEvent.change(screen.getByLabelText('图形验证码'), { target: { value: code } })
  fireEvent.click(screen.getByRole('button', { name: '登录' }))
}

/** 当前页唯一失败提示的文案(失败态 MUST 有文案,所以这里直接取 role=alert) */
function alertText(): string {
  return screen.getByRole('alert').textContent ?? ''
}

beforeEach(() => {
  vi.clearAllMocks()
  listCaptcha.mockResolvedValue(CHALLENGE)
  verifyCaptcha.mockResolvedValue({ success: true, verifyToken: VERIFY_TOKEN })
  loginAuth.mockResolvedValue(SESSION)
})

afterEach(() => {
  cleanup()
  // logout 同时清 shared auth 与 store 镜像,天然完成用例间隔离
  useSessionStore.getState().logout()
  clearSession()
})

describe('登录闭环(spec「手机号与人机验证的登录闭环」)', () => {
  it('IMAGE 图形验证码读取 challenge.image 而不是 backgroundImage', async () => {
    listCaptcha.mockResolvedValueOnce({
      ...CHALLENGE,
      backgroundImage: 'data:image/png;base64,SLIDER_ONLY',
    })
    renderLogin()

    const image = await screen.findByAltText('图形验证码')
    // 契约：image 只服务 IMAGE、backgroundImage 只服务 SLIDER；同响应同时带两字段时
    // 登录页的 IMAGE 必须取 image，否则真实登录页会拿不到图形码。
    expect(image.getAttribute('src')).toBe(CHALLENGE.image)
  })

  it('验证码正确时登录成功,写入会话并回跳到 from(含查询串)', async () => {
    await renderAndWaitCaptcha({ pathname: LOGIN_PATH, state: { from: '/orders?tab=pay' } })

    fillAndSubmit('13800138000', '1234')

    // 回跳:守卫写入的来路(含查询串),不是一律回首页
    expect(await screen.findByRole('heading', { name: '结算页占位' })).toBeTruthy()
    expect(screen.getByTestId('path').textContent).toBe('/orders')
    expect(screen.getByTestId('search').textContent).toBe('?tab=pay')

    // ACC-02 用 captchaId + 图形答案换凭证;ACC-06 用该凭证登录
    expect(verifyCaptcha).toHaveBeenCalledWith({ captchaId: CAPTCHA_ID, code: '1234' })
    expect(loginAuth).toHaveBeenCalledWith({ mobile: '13800138000', captchaToken: VERIFY_TOKEN })

    // 会话经统一鉴权模块写入(令牌不落浏览器可读存储,store 里也没有副本)
    const session = useSessionStore.getState()
    expect(session.authenticated).toBe(true)
    expect(session.userId).toBe('acc_1001')
    expect(getToken()).toBe('mock-access-token')
  })

  it('验证码错误时不建会话,提示失败原因并允许重新获取', async () => {
    verifyCaptcha.mockResolvedValue({ success: false, verifyToken: null } satisfies CaptchaVerifyResult)
    await renderAndWaitCaptcha()

    fillAndSubmit('13800138000', '0000')

    await waitFor(() => {
      expect(alertText()).toContain('验证码错误或已过期')
    })
    // 未放行:不调登录、不建会话
    expect(loginAuth).not.toHaveBeenCalled()
    expect(useSessionStore.getState().authenticated).toBe(false)
    expect(getToken()).toBeNull()
    // 失败后自动重取一张(用户也可手动「换一张」)
    await waitFor(() => {
      expect(listCaptcha).toHaveBeenCalledTimes(2)
    })
  })

  it('手机号非法时本地拦下,不发任何登录请求', async () => {
    await renderAndWaitCaptcha()

    fillAndSubmit('12345', '1234')

    expect(alertText()).toContain('请输入 11 位手机号')
    expect(verifyCaptcha).not.toHaveBeenCalled()
    expect(loginAuth).not.toHaveBeenCalled()
    expect(useSessionStore.getState().authenticated).toBe(false)
  })
})

describe('登录成功回到来路(spec「登录成功回到来路」)', () => {
  it('无 from 且消费端角色时落首页(登录落地按主角色)', async () => {
    await renderAndWaitCaptcha({ pathname: LOGIN_PATH })

    fillAndSubmit('13800138000', '1234')

    expect(await screen.findByRole('heading', { name: '首页占位' })).toBeTruthy()
  })

  it('无 from 且经营端角色时落 /workspace(不是一律回首页)', async () => {
    loginAuth.mockResolvedValue({ ...SESSION, role: 'MERCHANT' })
    await renderAndWaitCaptcha({ pathname: LOGIN_PATH })

    fillAndSubmit('13800138000', '1234')

    expect(await screen.findByRole('heading', { name: '经营工作台占位' })).toBeTruthy()
    // 落点只由 loginLandingRoute(MERCHANT) 决定,不落 /manage 前缀
    expect(screen.queryByRole('heading', { name: '首页占位' })).toBeNull()
  })

  it('站外 from(// 开头)被拒,按角色落地而不跳站外', async () => {
    loginAuth.mockResolvedValue({ ...SESSION, role: 'MERCHANT' })
    await renderAndWaitCaptcha({ pathname: LOGIN_PATH, state: { from: '//evil.example/login' } })

    fillAndSubmit('13800138000', '1234')

    expect(await screen.findByRole('heading', { name: '经营工作台占位' })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: '首页占位' })).toBeNull()
  })

  /**
   * fix-merchant-login-landing 补:spec「落地表未登记的角色退化为首页并留记录」的端到端一侧。
   *
   * 登录回包(ACC-06 `SessionView.role`)带回落地表未登记的取值时(契约将来新增角色而前端未跟进),
   * 页面 MUST NOT 抛错、MUST NOT 按角色名猜路由,退化为首页;未登记值也不得写进会话角色集合。
   */
  it('登录回包带未登记角色时落首页,且不把该角色写进会话(不猜角色)', async () => {
    loginAuth.mockResolvedValue({ ...SESSION, role: 'RIDER' })
    await renderAndWaitCaptcha({ pathname: LOGIN_PATH })

    fillAndSubmit('13800138000', '1234')

    expect(await screen.findByRole('heading', { name: '首页占位' })).toBeTruthy()
    // 退化而不是抛错:会话照常建立,但未登记角色不进入角色集合,也不冒充主角色
    const session = useSessionStore.getState()
    expect(session.authenticated).toBe(true)
    expect(session.roles).toEqual([])
    expect(session.primaryRole).toBeNull()
  })

  /**
   * fix-merchant-login-landing 任务 3.4:spec「落地表未登记的角色退化为首页并留记录」的
   * 「留记录」必须发生在**真实登录链路**上,而不是只存在于 `loginLandingRoute` 的函数兜底里
   * (登录页 `isRole` 先把非法收窄成 `null`,那条兜底分支实际到不了)。
   *
   * 同时钉住「同一次登录至多一条」:收窄处记录后仍以 `role = null` 走既有退化,
   * `resolveRedirectTarget` 在 `loginLandingRoute` 之前返回,函数级兜底记录不会被再触发一次;
   * 因此这里直接断言 warn 总次数为 1(若两条记录同时刷出,总次数会变成 2)。
   */
  it('登录回包带未登记角色时只在收窄处留一条 DEV 记录(不重复刷屏)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      loginAuth.mockResolvedValue({ ...SESSION, role: 'RIDER' })
      await renderAndWaitCaptcha({ pathname: LOGIN_PATH })

      fillAndSubmit('13800138000', '1234')

      // 行为不变:仍然退化到首页(R18 记录只服务诊断,不改变落地)
      expect(await screen.findByRole('heading', { name: '首页占位' })).toBeTruthy()
      // 只数本仓自有前缀的记录(`[login]` 收窄处 / `[routes]` 函数兜底),不把 React Router
      // 之类的框架告警算进来(它们不走这两个前缀),用例顺序变化也不受影响。
      const landingRecords = warn.mock.calls.filter((call) =>
        /^\[(login|routes)\]/.test(String(call[0])),
      )
      expect(landingRecords).toHaveLength(1)
      // 记录确实来自登录链路,并带上非法取值本身,便于开发期定位
      expect(String(landingRecords[0]?.[0])).toMatch(/^\[login\]/)
      expect(String(landingRecords[0]?.[0])).toContain('RIDER')
      // registry.ts 的函数级兜底记录不应在本链路再响一次(同一次登录至多一条)
      expect(warn.mock.calls.filter((call) => String(call[0]).startsWith('[routes]'))).toHaveLength(0)
    } finally {
      warn.mockRestore()
    }
  })

  it('resolveRedirectTarget:合法站内 from 原样返回,含查询串', () => {
    expect(resolveRedirectTarget({ from: '/orders?x=1' }, Role.CONSUMER)).toBe('/orders?x=1')
    expect(resolveRedirectTarget({ from: '/orders?x=1' }, Role.MERCHANT)).toBe('/orders?x=1')
    expect(resolveRedirectTarget({ from: '/supervise/data-demo?x=1' }, Role.REGULATOR)).toBe(
      '/supervise/data-demo?x=1',
    )
  })

  it('resolveRedirectTarget:无 state 时按角色落地', () => {
    expect(resolveRedirectTarget(null, Role.MERCHANT)).toBe('/workspace')
    expect(resolveRedirectTarget(undefined, Role.CONSUMER)).toBe('/')
    expect(resolveRedirectTarget({}, Role.REGULATOR)).toBe('/supervise')
    // 运营端本期 PC 零页面,按 D8 落消费端首页(不再是 `/ops`)
    expect(resolveRedirectTarget({}, Role.OPERATOR)).toBe('/')
  })

  it('resolveRedirectTarget:非法 from(// 或 http)按角色落地,不返回外链', () => {
    expect(resolveRedirectTarget({ from: '//evil.example/login' }, Role.MERCHANT)).toBe('/workspace')
    expect(resolveRedirectTarget({ from: '//evil.example/login' }, Role.CONSUMER)).toBe('/')
    // 非法 from 被拒后按角色落地:运营端同样落 `/`(D8),不返回外链
    expect(resolveRedirectTarget({ from: 'https://evil.example' }, Role.OPERATOR)).toBe('/')
    // 相对路径(非单 `/` 开头)同样拒掉,不给站内相对跳转留口
    expect(resolveRedirectTarget({ from: 'orders' }, Role.REGULATOR)).toBe('/supervise')
    expect(resolveRedirectTarget({ from: 42 }, Role.MERCHANT)).toBe('/workspace')
  })

  it('resolveRedirectTarget:角色未回填(role=null)时退化为首页', () => {
    expect(resolveRedirectTarget(null, null)).toBe('/')
    expect(resolveRedirectTarget({}, null)).toBe('/')
    expect(resolveRedirectTarget({ from: '//evil.example' }, null)).toBe('/')
    // 有合法 from 时与角色无关:仍回到来路
    expect(resolveRedirectTarget({ from: '/orders?x=1' }, null)).toBe('/orders?x=1')
  })

  /**
   * fix-merchant-login-landing 任务 1.1:来路只在本角色可进入时胜出(design D1)。
   *
   * 期望路由一律写字面量,不从 `ROLE_HOME_ROUTE` / `loginLandingRoute` 推导:
   * 期望值与实现同源会让「映射写错」自证通过(design D3、R2)。
   * 第三参数是当前角色的角色集合(R1 最终签名),缺省等价 `role ? [role] : []`;
   * 新用例显式传入,既有两参调用保持可用。
   */
  const REDIRECT_CASES: ReadonlyArray<{
    readonly label: string
    readonly state: unknown
    readonly role: Role | null
    readonly roles: readonly Role[]
    readonly expected: string
  }> = [
    {
      // 本次缺陷的回归锚点:从 / 被守卫踢到登录页,经营身份 MUST 落 /workspace
      label: 'MERCHANT 来路 / → /workspace',
      state: { from: '/' },
      role: Role.MERCHANT,
      roles: [Role.MERCHANT],
      expected: '/workspace',
    },
    {
      label: 'REGULATOR 来路 / → /supervise',
      state: { from: '/' },
      role: Role.REGULATOR,
      roles: [Role.REGULATOR],
      expected: '/supervise',
    },
    {
      label: 'SUPPLIER 来路 / → /workspace',
      state: { from: '/' },
      role: Role.SUPPLIER,
      roles: [Role.SUPPLIER],
      expected: '/workspace',
    },
    {
      // 共享能力域只判登录:本角色可进入,深链回跳必须保留
      label: 'MERCHANT 来路 /shops/mer_202601001 → 原深链',
      state: { from: '/shops/mer_202601001' },
      role: Role.MERCHANT,
      roles: [Role.MERCHANT],
      expected: '/shops/mer_202601001',
    },
    {
      // 无权深链落角色首页,不把消费端身份带进经营命名空间
      label: 'CONSUMER 来路 /manage/products → /',
      state: { from: '/manage/products' },
      role: Role.CONSUMER,
      roles: [Role.CONSUMER],
      expected: '/',
    },
    {
      /*
       * 任务 3.4 防御分支回归锁:来路是注册表里未登记的路径(`scopeKeyOfPath` 返回 `null`),
       * MUST 保守按「不可进入」处理、落角色落地页,MUST NOT 用前缀猜归属把人送进来路。
       */
      label: 'MERCHANT 来路 /nonexistent-page → /workspace',
      state: { from: '/nonexistent-page' },
      role: Role.MERCHANT,
      roles: [Role.MERCHANT],
      expected: '/workspace',
    },
    {
      /*
       * 任务 3.4 防御分支回归锁:`role` 非空但角色集合为空(会话层尚未回填,不是「无权」证据)。
       * 守的不变式是 `resolveRedirectTarget` 的空集合早退:集合为空时不做否定判定,直接落该角色
       * 落地页。用共享域来路才能钉住这条分支——若删掉早退,本行会得到 `/shops/mer_202601001`
       * (共享域只判登录、`canEnterScope` 对空集合返回 false,两种错法都会让本行变红)。
       */
      label: 'MERCHANT 角色集合为空但来路可进入 → /workspace',
      state: { from: '/shops/mer_202601001' },
      role: Role.MERCHANT,
      roles: [],
      expected: '/workspace',
    },
    {
      // 既有退化不变:角色未回填时落首页
      label: 'role=null 无来路 → /',
      state: undefined,
      role: null,
      roles: [],
      expected: '/',
    },
  ]

  it.each(REDIRECT_CASES)('resolveRedirectTarget:$label', ({ state, role, roles, expected }) => {
    expect(resolveRedirectTarget(state, role, roles)).toBe(expected)
  })

  /**
   * fix-merchant-login-landing 补:spec「运营与骑手角色落在消费端首页」的 `WORKER` 一侧。
   *
   * 既有用例只覆盖 `OPERATOR`(「无 state 时按角色落地」),规格要求运营**与骑手**都落 `/`,
   * 且 MUST NOT 落在 `/ops` 或 `/rider`——两条端本期 PC 端零页面,原落地路由会落「页面不存在」。
   */
  it('resolveRedirectTarget:运营与骑手都落消费端首页,不落 /ops 与 /rider', () => {
    for (const role of [Role.OPERATOR, Role.WORKER]) {
      // 来路为根命名空间(最常见入口:从 `/` 被守卫踢到登录页)时同样落 `/`
      expect(resolveRedirectTarget({ from: '/' }, role)).toBe('/')
      // 无来路时按角色落地,同样是 `/`(不是各自那两条零页面的端)
      expect(resolveRedirectTarget(null, role)).toBe('/')
    }
    // 前缀不是落地结果:`/ops`、`/rider` 在本期没有页面
    expect(resolveRedirectTarget(null, Role.OPERATOR)).not.toBe('/ops')
    expect(resolveRedirectTarget(null, Role.WORKER)).not.toBe('/rider')
  })

  /**
   * fix-merchant-login-landing 补:spec「角色集合无序时不自行挑选主角色」。
   *
   * 服务端只回角色集合、未回传主角色(`role === null`)时,MUST NOT 按集合顺序猜落地;
   * 既定退化是「有合法来路则回跳,否则 `/`」。两种顺序各跑一遍:结果与顺序无关,
   * 也不会挑出集合里 `MERCHANT` 的 `/workspace` 当落地页。
   */
  it('resolveRedirectTarget:只有角色集合、无主角色时不按集合顺序猜落地', () => {
    const unorderedRoleSets: ReadonlyArray<readonly Role[]> = [
      [Role.CONSUMER, Role.MERCHANT],
      [Role.MERCHANT, Role.CONSUMER],
    ]
    for (const roles of unorderedRoleSets) {
      // 无来路 → 既定退化 `/`,不是首个角色的家(`/workspace` / `/` 都不由集合顺序决定)
      expect(resolveRedirectTarget(undefined, null, roles)).toBe('/')
      expect(resolveRedirectTarget(undefined, null, roles)).not.toBe('/workspace')
      // 有合法来路 → 沿用既有退化回跳,集合不参与选择
      expect(resolveRedirectTarget({ from: '/orders?x=1' }, null, roles)).toBe('/orders?x=1')
    }
  })

  /**
   * fix-merchant-login-landing 补(任务 3.3):spec「落地表未登记的角色退化为首页并留记录」。
   *
   * 退化点是 `loginLandingRoute` **自身**,不再只靠调用方的 `isRole` 收窄:运行期从接口拿到的
   * 旧枚举值(如 `RIDER`)被强转成 `Role` 后查不到落地路由,函数 MUST 返回 `/`、
   * MUST NOT 返回 `undefined`(否则调用方 `navigate(undefined)`),并留一条开发期可见的记录;
   * MUST NOT 抛错、MUST NOT 按角色名前缀猜路由。
   */
  it('loginLandingRoute:落地表未登记的角色由函数自身退化为首页并留记录', () => {
    // 旧骑手枚举值:不在 ROLE_HOME_ROUTE 的六个取值内
    const unregistered = 'RIDER' as Role
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      // 页面入口照旧会收窄这一事实不变,但下面的断言不依赖它兜底
      expect(isRole(unregistered)).toBe(false)

      // 函数自身退化:返回 `/`,且恒为 string(不是 `undefined`)
      const landing = loginLandingRoute(unregistered)
      expect(landing).toBe('/')
      expect(typeof landing).toBe('string')
      // 「留记录」:确实记录过一次(只断言发生,不断言日志文案)
      expect(warn).toHaveBeenCalled()
      // MUST NOT 按角色名前缀猜路由
      expect(landing).not.toBe('/RIDER')
      expect(landing).not.toBe('/rider')

      // 调用方即使没做 isRole 收窄,拿到的也恒是 string(不再把 `undefined` 传给路由)
      expect(() => resolveRedirectTarget(undefined, unregistered)).not.toThrow()
      expect(resolveRedirectTarget(undefined, unregistered)).toBe('/')
      // 非法来路同样退化为首页(不因非法角色而把外链当地址)
      expect(resolveRedirectTarget({ from: '//evil.example/rider' }, unregistered)).toBe('/')
    } finally {
      warn.mockRestore()
    }
  })
})

describe('第三方一键登录的降级口径(spec「第三方一键登录的降级口径」)', () => {
  it('点第三方提示待对接,且不出现证件上传入口', async () => {
    await renderAndWaitCaptcha()

    fireEvent.click(screen.getByRole('button', { name: /微信一键登录/ }))

    // 入口标注「待对接」,点击后给出可理解提示并引导改用手机号
    const pending = screen.getByRole('button', { name: /微信一键登录/ })
    expect(pending.getAttribute('aria-disabled')).toBe('true')
    expect(pending.getAttribute('title')).toBe('待对接')
    expect(screen.getByRole('status').textContent).toContain('待对接')
    expect(screen.getByRole('status').textContent).toContain('使用手机号登录')

    // R-02:不引导上传证件照片 / 人工核验
    expect(document.querySelector('input[type="file"]')).toBeNull()
    expect(screen.queryByRole('button', { name: /上传/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /证件/ })).toBeNull()
  })
})

describe('失败态不渲染成空白(契约语义提示)', () => {
  it('429 限流提示「请求过于频繁，请稍后再试」', async () => {
    verifyCaptcha.mockRejectedValue(
      new ApiError('请求过于频繁', { kind: 'rate-limited', code: 2004, status: 429 }),
    )
    await renderAndWaitCaptcha()

    fillAndSubmit('13800138000', '1234')

    await waitFor(() => {
      expect(alertText()).toContain('请求过于频繁，请稍后再试')
    })
    expect(useSessionStore.getState().authenticated).toBe(false)
  })

  it('登录 401(2001)提示凭证失效且不建会话', async () => {
    loginAuth.mockRejectedValue(
      new ApiError('未登录或 Token 失效', { kind: 'unauthenticated', code: 2001, status: 401 }),
    )
    await renderAndWaitCaptcha()

    fillAndSubmit('13800138000', '1234')

    await waitFor(() => {
      expect(alertText()).toContain('手机号未注册或验证凭证已失效')
    })
    expect(useSessionStore.getState().authenticated).toBe(false)
    expect(getToken()).toBeNull()
  })

  it('describeFailure 对未知异常也给可读文案(不抛、不返回空串)', () => {
    expect(describeFailure(new Error('boom'))).toBe('登录失败，请稍后重试')
    expect(describeFailure(new ApiError('', { kind: 'business', code: 5000 }))).toBe(
      '登录服务暂不可用，请稍后重试',
    )
    expect(describeFailure(new ApiError('参数错误', { kind: 'business', code: 1001 }))).toBe(
      '提交内容不合法，请检查手机号与验证码',
    )
  })
})

describe('取图失败时可重取(失败态可恢复)', () => {
  it('ACC-01 失败时给出提示,「换一张」可重新取图', async () => {
    listCaptcha.mockRejectedValueOnce(
      new ApiError('网络异常', { kind: 'network' }),
    )
    renderLogin()

    await waitFor(() => {
      expect(alertText()).toContain('网络异常，请检查网络后重试')
    })

    fireEvent.click(screen.getByRole('button', { name: '换一张' }))

    expect(await screen.findByAltText('图形验证码')).toBeTruthy()
  })
})

/**
 * 登录页视觉基线(complete-frontend-visual-baseline tasks 3.4 / 5.1、design.md D9)。
 *
 * DOM 锚点全取语义节点,不用 `div > div:nth-child(...)` 这类位置选择器:
 * 外层 `div`(页面底)→ `PageLayout`(`data-testid="page-layout"`,提供本页唯一 `h1`)
 * → 内容区 `div` → `section[aria-label="登录 / 注册"]`(卡片)。
 * 品牌区是该 `section` 内两个 `p`(「民生甄选 · 从种子到餐桌」「全程透明」),是视觉块而非标题。
 *
 * 期望值一律取 `designTokens`(白底 / 圆角 / 阴影 / 页面底),断言里不出现色值与数值字面量。
 */
describe('登录页视觉基线(白底卡片 / 品牌区 / 页面背景,tasks 5.1)', () => {
  /**
   * 令牌是 CSS 写法(`#FFFFFF` / `rgba(...)`),而 `getComputedStyle` 给出的是序列化写法
   * (`rgb(255, 255, 255)`)。这里用一个游离元素把同一令牌值写进 `background` 再读回,
   * 期望值仍然只来自 `designTokens`,断言里不出现色值字面量。
   */
  function computedColor(token: string): string {
    const probe = document.createElement('div')
    probe.style.background = token
    return window.getComputedStyle(probe).backgroundColor
  }

  /** 卡片:本页唯一带可访问名称(aria-label「登录 / 注册」)的 `section` */
  function card(): HTMLElement {
    return screen.getByRole('region', { name: '登录 / 注册' })
  }

  it('卡片取令牌:白底 color.bgContainer + radius.lg 圆角 + shadow.e1 阴影', async () => {
    await renderAndWaitCaptcha()

    const style = window.getComputedStyle(card())
    expect(style.backgroundColor).toBe(computedColor(designTokens.color.bgContainer))
    expect(style.borderRadius).toBe(designTokens.radius.lg)
    expect(style.boxShadow).toBe(designTokens.shadow.e1)
  })

  it('品牌区是纯文字块:含「民生甄选 · 从种子到餐桌」与「全程透明」', async () => {
    await renderAndWaitCaptcha()

    expect(card().textContent).toContain('民生甄选 · 从种子到餐桌')
    expect(card().textContent).toContain('全程透明')
    // 品牌语用 `p` 承载(视觉块),不是标题元素:一级标题归 `PageLayout`(见下一条用例)
    expect(screen.getByText('民生甄选 · 从种子到餐桌').tagName).toBe('P')
    expect(screen.getByText('全程透明').tagName).toBe('P')
  })

  it('页面背景取令牌:外层容器底色为 color.bgPage(白卡片浮于浅底之上)', async () => {
    await renderAndWaitCaptcha()

    // `PageLayout` 的父节点即页面的外层容器(页面底),元素自带稳定 testid
    const page = screen.getByTestId('page-layout').parentElement as HTMLElement
    expect(page).not.toBeNull()
    expect(window.getComputedStyle(page).backgroundColor).toBe(
      computedColor(designTokens.color.bgPage),
    )
  })

  it('页面只有一个 h1(由 PageLayout 提供),品牌语不是标题', async () => {
    await renderAndWaitCaptcha()

    const headings = screen.getAllByRole('heading', { level: 1 })
    expect(headings).toHaveLength(1)
    const h1 = headings[0] as HTMLElement
    expect(h1.textContent).toBe('登录 / 注册')
    // 品牌语是视觉块,不抢一级标题:既不等于 h1 文本,也不是 h1 元素
    expect(h1.textContent).not.toContain('从种子到餐桌')
    expect(screen.getByText('民生甄选 · 从种子到餐桌').tagName).not.toBe('H1')
  })
})

describe('「本机曾登录」提示标记(add-desktop-session-bootstrap tasks 2.1 / 3.2)', () => {
  it('登录成功后置位,且只写固定值 1(不含令牌/账户)', async () => {
    window.localStorage.clear()
    await renderAndWaitCaptcha()

    fillAndSubmit('13800138000', '1234')
    await waitFor(() => expect(useSessionStore.getState().authenticated).toBe(true))

    expect(window.localStorage.getItem(SESSION_HINT_KEY)).toBe('1')
    // 标记只有一个键:不得夹带令牌或账户号(可读存储里出现敏感值即违规)
    expect(window.localStorage.length).toBe(1)
    expect(window.localStorage.getItem(SESSION_HINT_KEY)).not.toContain(SESSION.accessToken)
    window.localStorage.clear()
  })

  it('验证码失败不建会话,也不置位标记', async () => {
    window.localStorage.clear()
    verifyCaptcha.mockResolvedValue({ success: false, verifyToken: null })
    await renderAndWaitCaptcha()

    fillAndSubmit('13800138000', '0000')

    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('验证码错误'))
    expect(useSessionStore.getState().authenticated).toBe(false)
    expect(window.localStorage.getItem(SESSION_HINT_KEY)).toBeNull()
  })
})
