/**
 * 登录守卫与来路回退单测(任务 1.5;spec「访问守卫与来路回退」三条 Scenario)。
 *
 * 用 `createAuthGuard({ hasSession, navigate })` 的注入口驱动,不启浏览器:
 * - 未登录被引导登录:无会话打开「我的」→ 跳登录页,来路由守卫记录在 `redirect` 参数上;
 * - 登录后回到原目标:登录页读出来路 → 落点 URL 与记录的来路完全相等;
 * - 无有效来路时落首页:来路缺失 / 外链 / 未注册页 / 登录页自身 / 契约外参数名 → 首页。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HOME_ROUTE, LOGIN_ROUTE, PAGE_PATHS } from './routes'
import {
  LOGIN_REDIRECT_PARAM,
  buildLoginUrl,
  createAuthGuard,
  isValidReturnTo,
  parseHref,
  readRecordedReturnTo,
  readReturnToFromQuery,
  reLaunchTo,
  redirectToLoginWithReturn,
  resolvePostLoginRoute,
} from './guard'
import { redirectToLogin } from '../session'
import { resetNavigationStateForTest } from '../runtime/navigation'
import { resetRuntimeForTest, setRuntimeForTest } from '../runtime/uni'

const loggedOut = (): boolean => false
const loggedIn = (): boolean => true

describe('访问守卫:未登录被引导登录', () => {
  it('无会话打开「我的」tab → 重定向登录页,且来路被守卫记录', () => {
    const navigate = vi.fn()
    const guard = createAuthGuard({ hasSession: loggedOut, navigate })
    const decision = guard({ path: PAGE_PATHS.mine })

    expect(decision.action).toBe('redirect')
    expect(navigate).toHaveBeenCalledTimes(1)
    expect(navigate).toHaveBeenCalledWith(decision.url)
    expect(decision.url.startsWith(`${LOGIN_ROUTE}?${LOGIN_REDIRECT_PARAM}=`)).toBe(true)
    expect(readRecordedReturnTo(decision.url)).toBe(PAGE_PATHS.mine)
    expect(decision.redirect).toBe(PAGE_PATHS.mine)
  })

  it('已登录打开「我的」→ 放行,不发生跳转', () => {
    const navigate = vi.fn()
    const guard = createAuthGuard({ hasSession: loggedIn, navigate })
    const decision = guard({ path: PAGE_PATHS.mine })

    expect(decision.action).toBe('allow')
    expect(decision.url).toBe(PAGE_PATHS.mine)
    expect(decision.redirect).toBeNull()
    expect(navigate).not.toHaveBeenCalled()
  })

  it('带 query 的目标页:来路连同契约参数一起记录,且只编码一次', () => {
    const navigate = vi.fn()
    const guard = createAuthGuard({ hasSession: loggedOut, navigate })
    const decision = guard({ path: PAGE_PATHS.rankings, query: { type: 'PERSON', listType: 'BLACK' } })

    expect(decision.action).toBe('redirect')
    expect(decision.redirect).toBe('/pages/rankings/index?type=PERSON&listType=BLACK')
    expect(readRecordedReturnTo(decision.url)).toBe(decision.redirect)
    expect(decision.url).not.toContain('%25')
  })

  it('登录页是公开页:不拦截、不跳转;未注册路径按受保护处理(fail closed)', () => {
    const navigate = vi.fn()
    const guard = createAuthGuard({ hasSession: loggedOut, navigate })

    const login = guard({ path: PAGE_PATHS.login })
    expect(login.action).toBe('allow')
    expect(login.url).toBe(LOGIN_ROUTE)

    const unknown = guard({ path: '/pages/not-registered/index' })
    expect(unknown.action).toBe('redirect')
    // 未注册页不是有效来路,登录页不带 redirect,登录后落首页
    expect(unknown.url).toBe(LOGIN_ROUTE)
    expect(resolvePostLoginRoute(readRecordedReturnTo(unknown.url))).toBe(HOME_ROUTE)
  })
})

describe('登录后回到原目标', () => {
  it('有来路时登录成功落到原目标,目标 URL 等于记录的来路', () => {
    const guard = createAuthGuard({ hasSession: loggedOut, navigate: vi.fn() })
    const decision = guard({ path: PAGE_PATHS.mine })
    const recorded = readRecordedReturnTo(decision.url)

    const landing = resolvePostLoginRoute(recorded)

    expect(landing).toBe(decision.redirect)
    expect(landing).toBe(PAGE_PATHS.mine)
    expect(landing).not.toBe(HOME_ROUTE)
  })

  it('来路带 query 时也原样回到带参数的页面(一店一档 merchantId)', () => {
    const guard = createAuthGuard({ hasSession: loggedOut, navigate: vi.fn() })
    const decision = guard({ path: PAGE_PATHS.shopDetail, query: { merchantId: 'mer_1001' } })

    expect(resolvePostLoginRoute(readRecordedReturnTo(decision.url))).toBe(
      '/pages/shop/detail?merchantId=mer_1001',
    )
  })

  it('登录页 onLoad 的 query 与 URL 两条读法得到同一来路', () => {
    const loginUrl = buildLoginUrl(PAGE_PATHS.rankings)
    const fromUrl = readRecordedReturnTo(loginUrl)
    const fromQuery = readReturnToFromQuery(parseHref(loginUrl).query)

    expect(fromUrl).toBe(PAGE_PATHS.rankings)
    expect(fromQuery).toBe(fromUrl)
    expect(resolvePostLoginRoute(fromQuery)).toBe(PAGE_PATHS.rankings)
  })
})

describe('登录页 onLoad query 的 redirect 容错解码', () => {
  it('外层编码的 redirect 解码一次后通过白名单并回到原目标', () => {
    const decoded = readReturnToFromQuery({ redirect: '%2Fpages%2Fmine%2Findex' })

    expect(decoded).toBe(PAGE_PATHS.mine)
    expect(resolvePostLoginRoute(decoded)).toBe(PAGE_PATHS.mine)
  })

  it('带契约 query 的外层编码 redirect 解码后仍保留参数编码', () => {
    const decoded = readReturnToFromQuery({
      redirect: '%2Fpages%2Fshops%2Findex%3Fkeyword%3D%25E9%25A5%25AD%26page%3D2',
    })

    expect(decoded).toBe('/pages/shops/index?keyword=%E9%A5%AD&page=2')
    expect(resolvePostLoginRoute(decoded)).toBe('/pages/shops/index?keyword=%E9%A5%AD&page=2')
  })

  it('已经解码的值保持原样,不再二次解码其 query 中的编码', () => {
    const alreadyDecoded = '/pages/shops/index?keyword=%E9%A5%AD&page=2'

    expect(readReturnToFromQuery({ redirect: alreadyDecoded })).toBe(alreadyDecoded)
    expect(readReturnToFromQuery({ redirect: PAGE_PATHS.mine })).toBe(PAGE_PATHS.mine)
    expect(resolvePostLoginRoute(readReturnToFromQuery({ redirect: alreadyDecoded }))).toBe(
      alreadyDecoded,
    )
  })

  it('非法百分号编码不抛异常并保留原值,白名单判无效回落首页', () => {
    const malformed = '%E0%A4%A'

    expect(() => readReturnToFromQuery({ redirect: malformed })).not.toThrow()
    expect(readReturnToFromQuery({ redirect: malformed })).toBe(malformed)
    expect(resolvePostLoginRoute(readReturnToFromQuery({ redirect: malformed }))).toBe(HOME_ROUTE)
  })

  it('双重编码只解一次,不把 %252F 解成 /pages/ 后误放行', () => {
    const decodedOnce = readReturnToFromQuery({ redirect: '%252Fpages%252Fmine%252Findex' })

    expect(decodedOnce).toBe('%2Fpages%2Fmine%2Findex')
    expect(decodedOnce).not.toBe(PAGE_PATHS.mine)
    expect(resolvePostLoginRoute(decodedOnce)).toBe(HOME_ROUTE)
  })
})

describe('无有效来路时落首页', () => {
  it.each([
    ['缺省', undefined],
    ['null', null],
    ['空串', ''],
    ['外链', 'https://evil.example.com/pages/mine/index'],
    ['协议相对外链', '//evil.example.com/pages/mine/index'],
    ['登录页自身', LOGIN_ROUTE],
    ['未注册页面', '/pages/not-registered/index'],
    ['根路径', '/'],
    ['契约外参数名', '/pages/mine/index?from=push'],
    ['编码损坏', '/pages/mine/index%'],
  ])('非法来路(%s)登录成功 → 首页', (_label, candidate) => {
    expect(isValidReturnTo(candidate as string | null | undefined)).toBe(false)
    expect(resolvePostLoginRoute(candidate as string | null | undefined)).toBe(HOME_ROUTE)
  })

  it('直接打开登录页(无 redirect 参数)→ 登录成功落首页', () => {
    const guard = createAuthGuard({ hasSession: loggedOut, navigate: vi.fn() })
    const login = guard({ path: PAGE_PATHS.login })

    expect(login.url).toBe(LOGIN_ROUTE)
    expect(readReturnToFromQuery(parseHref(login.url).query)).toBeNull()
    expect(resolvePostLoginRoute(readReturnToFromQuery(parseHref(login.url).query))).toBe(HOME_ROUTE)
  })

  it('有效来路按契约名保留(不把 query 丢掉,也不改参数名)', () => {
    expect(resolvePostLoginRoute('/pages/shops/index?keyword=%E9%A5%AD&page=2')).toBe(
      '/pages/shops/index?keyword=%E9%A5%AD&page=2',
    )
    expect(isValidReturnTo(PAGE_PATHS.shopDetail)).toBe(true)
  })
})

describe('来路规范化:校验与回跳用同一份去空白值', () => {
  it('前后带空白的来路 → 规范化后落到对应页面,URL 不含首尾空白', () => {
    const landing = resolvePostLoginRoute('  /pages/mine/index  ')

    expect(landing).toBe(PAGE_PATHS.mine)
    expect(landing).not.toMatch(/^\s|\s$/)
    expect(isValidReturnTo('  /pages/mine/index  ')).toBe(true)
  })

  it('前后带制表符与换行的来路 → 规范化后保留契约 query,URL 不含首尾空白', () => {
    const landing = resolvePostLoginRoute('\t/pages/shop/detail?merchantId=M1\n')

    expect(landing).toBe('/pages/shop/detail?merchantId=M1')
    expect(landing).not.toMatch(/^\s|\s$/)
    expect(parseHref(landing).query.merchantId).toBe('M1')
  })

  it('规范化后仍走同一套白名单校验:带空白的外链依旧判无效 → 落首页', () => {
    expect(isValidReturnTo('  https://evil.com  ')).toBe(false)
    expect(resolvePostLoginRoute('  https://evil.com  ')).toBe(HOME_ROUTE)
  })

  it('守卫记录到登录页的来路已是规范化值(页面无须再自行 trim)', () => {
    const loginUrl = buildLoginUrl('\t/pages/rankings/index?type=PERSON\n')
    const recorded = readRecordedReturnTo(loginUrl)

    expect(recorded).toBe('/pages/rankings/index?type=PERSON')
    expect(recorded).not.toMatch(/^\s|\s$/)
    expect(resolvePostLoginRoute(recorded)).toBe('/pages/rankings/index?type=PERSON')
  })
})

describe('运行期登录跳转(W106)', () => {
  let reLaunch: ReturnType<typeof vi.fn>

  beforeEach(() => {
    resetNavigationStateForTest()
    reLaunch = vi.fn(() => Promise.resolve())
    setRuntimeForTest({
      reLaunch,
      getCurrentPages: () => [{ route: 'pages/mine/index', options: {} }],
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    resetNavigationStateForTest()
    resetRuntimeForTest()
  })

  it('reLaunchTo 的 Promise 拒绝被 catch 并记录失败,不外抛', async () => {
    const failure = { errMsg: 'reLaunch:fail' }
    reLaunch.mockReturnValue(Promise.reject(failure))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    expect(() => reLaunchTo(LOGIN_ROUTE)).not.toThrow()
    await Promise.resolve()
    await Promise.resolve()

    expect(reLaunch).toHaveBeenCalledWith({ url: LOGIN_ROUTE })
    expect(warn).toHaveBeenCalledTimes(1)
    expect(String(warn.mock.calls[0]?.[0])).toContain('[miniprogram-navigation]')
    expect(warn.mock.calls[0]?.[1]).toBe(failure)
  })

  it('页面守卫与 session 失效处理并发引导登录时只发起一次跳转', () => {
    // 守卫先带上来路,随后的会话失效引导应被同一登录去重时间窗拦下
    redirectToLoginWithReturn()
    redirectToLogin()

    expect(reLaunch).toHaveBeenCalledTimes(1)
    expect(reLaunch).toHaveBeenCalledWith({
      url: buildLoginUrl(PAGE_PATHS.mine),
    })
  })
})
