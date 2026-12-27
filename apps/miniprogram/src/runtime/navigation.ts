/**
 * 页面跳转统一出口（W106：修复 H5 登录跳转未处理 Promise 拒绝与并发重复跳转）。
 *
 * 背景：
 * - 宿主 `uni.reLaunch` 可能返回 Promise（H5 的 `@dcloudio/uni-h5` 即如此），
 *   只做同步 try/catch 包不住异步拒绝，会冒成 `unhandledrejection`；
 * - 未登录首页时多路 401 与页面守卫会并发引导登录，重复 `reLaunch` 既浪费
 *   captcha 请求，又让后到的跳转以 `reLaunch:fail` 被拒。
 *
 * 语义：
 * - 同步抛错与返回 Promise 的拒绝都统一经 `console.warn` 记录失败语义（只含目标
 *   页面路径，不含令牌等敏感信息），Promise 拒绝在本地 catch，绝不外泄为未处理拒绝；
 * - 登录页跳转（路径等于 `LOGIN_ROUTE`，忽略 query）在时间窗内只发起一次；
 *   其它页面跳转不去重，保持原有导航行为；
 * - 运行期能力缺失时静默返回，交由 `tryRuntime` 既有通道上报。
 */

import { LOGIN_ROUTE } from '../router/routes'
import { tryRuntime } from './uni'

/** 登录跳转去重时间窗（毫秒）：覆盖同一轮并发 401 与守卫触发 */
export const LOGIN_REDIRECT_DEDUPE_WINDOW_MS = 1000

/** 页面导航运行时最小能力集合 */
interface NavigationRuntime {
  readonly reLaunch?: (options: { url: string }) => unknown
}

/** 最近一次发起登录跳转的时刻（模块级：会话与路由守卫共享同一去重状态） */
let lastLoginRedirectAt: number | null = null

/** 取 URL 的页面路径部分（去掉 query 与 hash） */
const routePathOf = (url: string): string => {
  const withoutHash = url.split('#')[0] ?? ''
  const queryIndex = withoutHash.indexOf('?')
  return queryIndex < 0 ? withoutHash : withoutHash.slice(0, queryIndex)
}

/** 是否是可被 then 的返回值（兼容 thenable） */
const isPromiseLike = (value: unknown): value is PromiseLike<unknown> => {
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return false
  return typeof (value as { then?: unknown }).then === 'function'
}

/** 记录跳转失败语义；目标只输出页面 URL，不输出令牌或请求数据 */
const reportNavigationFailure = (url: string, error: unknown): void => {
  console.warn(`[miniprogram-navigation] 页面跳转失败（目标：${url}）`, error)
}

/**
 * 发起 `reLaunch` 跳转并吞掉返回 Promise 的拒绝。
 *
 * @returns 是否实际发起了跳转（去重命中或运行期不可用时为 false）。
 */
export const relaunchPage = (url: string): boolean => {
  const runtime = tryRuntime<NavigationRuntime>('runtime/navigation')
  const relaunch = runtime?.reLaunch
  if (relaunch === undefined) return false

  const isLoginRedirect = routePathOf(url) === LOGIN_ROUTE
  const now = Date.now()
  if (
    isLoginRedirect &&
    lastLoginRedirectAt !== null &&
    now >= lastLoginRedirectAt &&
    now - lastLoginRedirectAt < LOGIN_REDIRECT_DEDUPE_WINDOW_MS
  ) {
    return false
  }
  if (isLoginRedirect) lastLoginRedirectAt = now

  try {
    const result = relaunch({ url })
    if (isPromiseLike(result)) {
      // 同步挂 catch：即使宿主返回的 Promise 立即 reject，也不会变成未处理拒绝
      Promise.resolve(result).catch((error: unknown) => {
        reportNavigationFailure(url, error)
      })
    }
    return true
  } catch (error) {
    reportNavigationFailure(url, error)
    return false
  }
}

/** 单测复位：清空登录跳转去重状态，避免用例间串味 */
export const resetNavigationStateForTest = (): void => {
  lastLoginRedirectAt = null
}
