/**
 * 登录守卫与来路回退(任务 1.5;spec「访问守卫与来路回退」)。
 *
 * 三条语义(与 PC 端 consumer-home 一致,见 docs/01 §2.3):
 * - 未登录访问任一 tab 或受保护页面 → 重定向登录页;
 * - 来路 MUST 由**守卫**记录,页面不得自行拼接:记录形式是登录页 URL 上的 `redirect` 参数,
 *   值是该目标页的完整路径 + query(编码后只出现一次,不会二次编码);
 * - 登录成功后回到该来路;来路缺失或非法(外链、未注册页面、登录页自身、契约外参数名)时落首页。
 *
 * 守卫判定是纯函数(`createAuthGuard` / `resolvePostLoginRoute`),运行期接线在文件末尾:
 * `redirectToLoginWithReturn`(交给 `installSession` 做会话失效引导)与
 * `installRouteGuard`(挂 `uni.addInterceptor`,再叠加各页 onLoad/onShow 的兜底守卫)。
 */

import { tryRuntime } from '../runtime/uni'
import { relaunchPage } from '../runtime/navigation'
import { readSession } from '../session'
import {
  HOME_ROUTE,
  LOGIN_ROUTE,
  buildPageUrl,
  findRoute,
  normalizePath,
  requiresAuth,
} from './routes'
import type { QueryInput } from './routes'

/** 登录页记录来路的 query 参数名(守卫写入、登录页读取,不是后端契约参数) */
export const LOGIN_REDIRECT_PARAM = 'redirect'

/** 守卫判定的目标:路径 + query(由调用方从 URL 或 `onLoad` 参数得到) */
export interface RouteTarget {
  readonly path: string
  readonly query?: QueryInput
}

/** 守卫结论:`allow` 放行到 `url`;`redirect` 已跳登录页,`redirect` 字段即被记录的来路 */
export interface GuardDecision {
  readonly action: 'allow' | 'redirect'
  readonly url: string
  readonly redirect: string | null
}

/** 守卫依赖:会话判定与跳转实现都可注入,便于单测不起浏览器 */
export interface AuthGuardDeps {
  readonly hasSession: () => boolean
  readonly navigate: (url: string) => void
}

/** 守卫函数签名 */
export type AuthGuard = (target: RouteTarget) => GuardDecision

/** 拆开 URL:路径按 `normalizePath` 归一,query 键值解码;编码非法时 `malformed` 为真 */
export interface ParsedHref {
  readonly path: string
  readonly query: Readonly<Record<string, string>>
  readonly malformed: boolean
}

const tryDecode = (text: string): string | null => {
  try {
    return decodeURIComponent(text)
  } catch {
    return null
  }
}

/** 解析页面 URL(可带 query 与 hash);hash 部分忽略 */
export const parseHref = (href: string): ParsedHref => {
  const withoutHash = href.split('#')[0] ?? ''
  const index = withoutHash.indexOf('?')
  const path = normalizePath(index < 0 ? withoutHash : withoutHash.slice(0, index))
  const query: Record<string, string> = {}
  let malformed = false
  if (index >= 0) {
    for (const pair of withoutHash.slice(index + 1).split('&')) {
      if (pair === '') continue
      const equals = pair.indexOf('=')
      const rawKey = equals < 0 ? pair : pair.slice(0, equals)
      const rawValue = equals < 0 ? '' : pair.slice(equals + 1)
      const key = tryDecode(rawKey)
      const value = tryDecode(rawValue)
      if (key === null || value === null) {
        malformed = true
        continue
      }
      query[key] = value
    }
  }
  return { path, query, malformed }
}

/**
 * 来路规范化:去掉首尾空白;非字符串与纯空白一律视为「无来路」。
 * 守卫只保留这一份规范化后的值,后续校验与回跳都读它,不再回读原始参数
 * (否则带首尾空白的 crafted 值能过校验,却落成带空格的死链)。
 */
const normalizeReturnTo = (candidate: string | null | undefined): string | null => {
  if (typeof candidate !== 'string') return null
  const trimmed = candidate.trim()
  return trimmed === '' ? null : trimmed
}

/**
 * 白名单校验:入参 MUST 是已规范化的来路(不含首尾空白)。
 * 规则同前:本端已注册的 `/pages/` 路径(不含登录页自身),
 * query 参数名必须落在该路由登记的契约名内,且编码不得损坏。
 */
const passesReturnToWhitelist = (normalized: string): boolean => {
  if (!normalized.startsWith('/pages/')) return false
  const parsed = parseHref(normalized)
  if (parsed.malformed) return false
  const route = findRoute(parsed.path)
  if (route === undefined || route.path === LOGIN_ROUTE) return false
  return Object.keys(parsed.query).every((key) => route.queryParams.includes(key))
}

/** 规范化 + 白名单一次判定:有效时返回唯一保留的那份规范化来路,否则 `null` */
const validReturnTo = (candidate: string | null | undefined): string | null => {
  const normalized = normalizeReturnTo(candidate)
  if (normalized === null) return null
  return passesReturnToWhitelist(normalized) ? normalized : null
}

/** 来路是否有效(与 `resolvePostLoginRoute` 共用同一份规范化值,判定结论一致) */
export const isValidReturnTo = (candidate: string | null | undefined): candidate is string =>
  validReturnTo(candidate) !== null

/**
 * 登录成功后的落点:有效来路 → 该来路(规范化编码后原样返回);否则 → 首页。
 * 这是 spec「登录后回到原目标」「无有效来路时落首页」两条 Scenario 的唯一判定点。
 */
export const resolvePostLoginRoute = (recorded: string | null | undefined): string => {
  const target = validReturnTo(recorded)
  if (target === null) return HOME_ROUTE
  const parsed = parseHref(target)
  return buildPageUrl(parsed.path, parsed.query)
}

/** 拼登录页 URL:有有效来路才带 `redirect`;无来路就是裸登录页(登录后落首页) */
export const buildLoginUrl = (returnTo?: string | null): string => {
  if (validReturnTo(returnTo) === null) return LOGIN_ROUTE
  return buildPageUrl(LOGIN_ROUTE, { [LOGIN_REDIRECT_PARAM]: resolvePostLoginRoute(returnTo) })
}

/** 从登录页 URL(或任意带 `redirect` 的 URL)读取被守卫记录的来路 */
export const readRecordedReturnTo = (loginUrl: string): string | null => {
  const value = parseHref(loginUrl).query[LOGIN_REDIRECT_PARAM]
  return value === undefined || value === '' ? null : value
}

/**
 * 从 `onLoad` 收到的 query 对象读取被守卫记录的来路(登录页用)。
 *
 * 部分基础库/端收到的是外层仍编码的 `redirect`(如 `%2Fpages%2Fmine%2Findex`),
 * 这里容错解码一次;已是 `/pages/...` 的解码值原样保留,避免把其 query 中的
 * `%E9...`/`%26` 再解一层。非法百分号编码不抛异常、保留原值,交由白名单判无效。
 */
export const readReturnToFromQuery = (query: QueryInput = {}): string | null => {
  const value = query[LOGIN_REDIRECT_PARAM]
  if (typeof value !== 'string' || value.trim() === '') return null
  if (value.trimStart().startsWith('/pages/')) return value
  return tryDecode(value) ?? value
}

/**
 * 构造守卫:受保护目标 + 无会话 → 跳登录页(来路 = 目标完整 URL,由守卫写入);
 * 其余情况放行。跳转动作经 `deps.navigate` 注入,单测用 spy 断言。
 */
export const createAuthGuard = (deps: AuthGuardDeps): AuthGuard => {
  return (target: RouteTarget): GuardDecision => {
    const url = buildPageUrl(target.path, target.query)
    if (!requiresAuth(target.path)) return { action: 'allow', url, redirect: null }
    if (deps.hasSession()) return { action: 'allow', url, redirect: null }
    const loginUrl = buildLoginUrl(url)
    deps.navigate(loginUrl)
    return { action: 'redirect', url: loginUrl, redirect: url }
  }
}

/** 当前是否有会话(四枚键齐全,口径见 `src/session`) */
export const hasSession = (): boolean => readSession() !== null

/** 小程序运行时里守卫用到的能力;只取最小集合,便于单测替换 */
interface GuardRuntimePage {
  readonly route?: string
  readonly options?: Record<string, unknown>
  readonly $page?: { readonly options?: Record<string, unknown> }
}

interface NavigationArgs {
  url?: string
}

interface GuardRuntime {
  readonly getCurrentPages?: () => readonly GuardRuntimePage[]
  readonly addInterceptor?: (api: string, options: { invoke: (args: NavigationArgs) => boolean }) => void
}

const readRuntime = (): GuardRuntime | null => tryRuntime<GuardRuntime>('router/guard')

/** 跳转页面(运行期只有一个实现:清空页面栈后落到目标;W106 统一走导航出口) */
export const reLaunchTo = (url: string): void => {
  // 同步抛错 / Promise 拒绝由导航出口记录;失败不改写守卫结论,下次进入受保护页会再次引导
  relaunchPage(url)
}

/** 当前页面的目标(路径 + query);页面栈不可用时退化为首页 */
export const currentRouteTarget = (): RouteTarget => {
  const pages = readRuntime()?.getCurrentPages?.() ?? []
  const page = pages[pages.length - 1]
  if (page === undefined) return { path: HOME_ROUTE }
  const route = page.route ?? ''
  if (route === '') return { path: HOME_ROUTE }
  const options = page.options ?? page.$page?.options ?? {}
  return { path: route.startsWith('/') ? route : `/${route}`, query: options }
}

/** 会话失效时的引导登录入口(交给 `installSession({ redirectToLogin })`):带上来路 */
export const redirectToLoginWithReturn = (): void => {
  const target = currentRouteTarget()
  reLaunchTo(buildLoginUrl(buildPageUrl(target.path, target.query)))
}

/** 页面级守卫:各页在 onLoad / onShow 调一次(直接打开 URL 或切 tab 都覆盖) */
export const guardCurrentRoute = (target: RouteTarget): GuardDecision =>
  createAuthGuard({ hasSession, navigate: reLaunchTo })(target)

/** 会被守卫拦截的导航 API;`reLaunch` 也挂上(守卫自己跳登录页时目标不被判受保护,不会递归) */
const NAVIGATION_APIS = ['navigateTo', 'redirectTo', 'switchTab', 'reLaunch'] as const

let routeGuardInstalled = false

/**
 * 运行期接线:挂导航拦截器,把「未登录点 tab / 跳转」在发出前拦下并记录来路。
 * 平台不支持拦截器时静默跳过,各页的 onLoad / onShow 守卫仍会生效。
 */
export const installRouteGuard = (): void => {
  if (routeGuardInstalled) return
  const addInterceptor = readRuntime()?.addInterceptor
  if (addInterceptor === undefined) return
  const guard = createAuthGuard({ hasSession, navigate: reLaunchTo })
  for (const api of NAVIGATION_APIS) {
    try {
      addInterceptor(api, {
        invoke: (args: NavigationArgs): boolean => {
          const url = args.url
          if (typeof url !== 'string' || url === '') return true
          const decision = guard(parseHref(url))
          if (decision.action === 'allow') {
            args.url = decision.url
            return true
          }
          return false
        },
      })
    } catch {
      // 单个 API 不可拦截不影响其它入口
    }
  }
  routeGuardInstalled = true
}
