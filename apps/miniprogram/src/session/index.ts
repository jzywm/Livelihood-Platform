/**
 * 小程序会话态(openspec 任务 1.3;spec「会话与静默换发」;design.md D6;口径 P-32)。
 *
 * 职责边界:
 * - 只负责「令牌的本地状态 + 小程序换发端点的调用 + 会话失效后的清理与引导登录」;
 * - 「401 + 2001 → 换发一次 → 成功重放一次 / 失败通知会话失效」的管道在 `../request`
 *   (`@minsheng/api-client` 既有实现),本模块不写第二套重试,只给 `configureSessionHooks`
 *   注入三个真实实现(`createSessionHooks` / `installSession`);
 * - 生产接线(应用启动时调一次 `installSession()`):
 *     登录写入 → `saveSession(ClientSessionView)` 落两枚令牌与过期时间,
 *                 并把 `ClientSessionView.role` 回填到 `@minsheng/shared` 的内存会话
 *                 (`setPrimaryRole`,P-08 经营入口的显隐判据);
 *     登出清理 → `clearSession()` 删四枚键、清空 shared 的角色槽,并让请求层丢弃内存里的换发令牌缓存;
 *     静默换发 → `refreshToken` 钩子经 `POST /acc/auth/miniprogram/refresh` 以请求体传刷新令牌,
 *                 成功后调用 `saveSession` 用新值覆盖旧值并返回新访问令牌,失败按口径清理会话。
 *
 * 令牌只经 `uni.setStorageSync` / `getStorageSync` / `removeStorageSync` 落本机,
 * 键名见 `SESSION_STORAGE_KEYS`;本模块不写任何日志/埋点,令牌明文不得出现在日志里
 * (DEVELOPMENT_CONSTRAINTS §6 与 spec「刷新令牌不落日志」)。
 */

import { ApiError } from '@minsheng/api-client'
import type { AuthTokenProvider, acc } from '@minsheng/api-client'
import {
  clearSession as clearSharedSession,
  isRole,
  setPrimaryRole,
  setRoles,
} from '@minsheng/shared'
import { configureSessionHooks, request } from '../request'
import type { RefreshAccessToken, UnauthorizedHandler } from '../request'

/** 登录成功响应体(口径 P-32:access 900 秒、refresh 7 天,刷新令牌经响应体下发) */
export type ClientSessionView = acc.components['schemas']['ClientSessionView']

/** 小程序换发端点(口径 P-32;刷新令牌经请求体传递,不在 Cookie/查询串里) */
export const MINIPROGRAM_REFRESH_PATH = '/acc/auth/miniprogram/refresh'

/** 登录页路由(design.md / 1.5 组交付;本组只引用路径常量,不创建页面) */
export const LOGIN_ROUTE = '/pages/login/index'

/**
 * 本地存储键名(只落在 `uni` 本地存储)。
 * 四枚键同生同灭:`saveSession` 全写,`clearSession` 全删。
 */
export const SESSION_STORAGE_KEYS = {
  accessToken: 'msz.miniprogram.session.access-token',
  refreshToken: 'msz.miniprogram.session.refresh-token',
  accessExpiresAt: 'msz.miniprogram.session.access-expires-at',
  refreshExpiresAt: 'msz.miniprogram.session.refresh-expires-at',
} as const

/** 本机会话态:令牌 + 两个绝对过期时刻(毫秒时间戳) */
export interface MiniProgramSession {
  readonly accessToken: string
  readonly refreshToken: string
  readonly accessExpiresAt: number
  readonly refreshExpiresAt: number
}

/**
 * 换发请求实现:默认真实走统一请求层,单测可注入假函数。
 * 返回体形状即 `ClientSessionView`(新 access + 新 refresh,轮换语义见 P-32)。
 */
export type SessionRequest = (
  path: string,
  options: { readonly method: 'POST'; readonly body: { readonly refreshToken: string } },
) => Promise<ClientSessionView>

/** 小程序运行时里本模块用到的能力;只取最小集合,避免把 @dcloudio/types 带进单测 */
interface MiniProgramSessionRuntime {
  readonly setStorageSync?: (key: string, data: unknown) => void
  readonly getStorageSync?: (key: string) => unknown
  readonly removeStorageSync?: (key: string) => void
  readonly reLaunch?: (options: { url: string }) => void
}

const readRuntime = (): MiniProgramSessionRuntime | null => {
  const runtime = (globalThis as unknown as { uni?: MiniProgramSessionRuntime }).uni
  return runtime ?? null
}

const writeStorage = (key: string, value: unknown): void => {
  const write = readRuntime()?.setStorageSync
  if (write === undefined) throw new Error('小程序本地存储不可用,会话未保存')
  write(key, value)
}

const readStorage = (key: string): unknown => {
  const read = readRuntime()?.getStorageSync
  if (read === undefined) return undefined
  try {
    return read(key)
  } catch {
    return undefined
  }
}

const removeStorage = (key: string): void => {
  const remove = readRuntime()?.removeStorageSync
  if (remove === undefined) return
  try {
    remove(key)
  } catch {
    // 清理失败不阻断引导登录:存储异常不应把用户卡在原页
  }
}

/**
 * 令牌最小形态校验：只挡「存储被写坏」的情况，不解析令牌本身（本端不解析 JWT）。
 *
 * 存储里的令牌可能被别的版本/调试代码写成 `null`、`undefined`、`"\"abc\""`、`{bad json`
 * 这类字面量文本；若照单全收，请求头会拼出 `Bearer null` 发出去，服务端只能回 401。
 * 因此下列形态一律视为「无令牌」（不做结构校验，合法令牌原样返回）：
 * 非字符串 / 空串 / 前后带空白 / 字面量 null 与 undefined / 被引号包住 / JSON 残片（`{`、`[` 开头）/ 含空白。
 */
const isTokenLike = (value: unknown): value is string => {
  if (typeof value !== 'string') return false
  const token = value.trim()
  if (token === '' || token !== value) return false
  const lowered = token.toLowerCase()
  if (lowered === 'null' || lowered === 'undefined') return false
  const first = token.charAt(0)
  const last = token.charAt(token.length - 1)
  // 前后带引号：JSON.stringify 后的残留 `"abc"`，去掉引号后才是令牌
  if (first === '"' || first === "'" || last === '"' || last === "'") return false
  // `{` / `[` 开头是对象/数组被字符串化后的残片，例如 `{bad json`
  if (first === '{' || first === '[') return false
  return !/\s/.test(token)
}

/** 读取令牌键：形态不合法时按「无令牌」处理，绝不把坏值当令牌交给请求层 */
const readTokenStorage = (key: string): string | null => {
  const value = readStorage(key)
  return isTokenLike(value) ? value : null
}

const readNumberStorage = (key: string): number | null => {
  const value = readStorage(key)
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/** 读取完整会话;四枚键缺一即视为「无会话」(登录/换发总是四枚同写) */
export const readSession = (): MiniProgramSession | null => {
  const accessToken = readTokenStorage(SESSION_STORAGE_KEYS.accessToken)
  const refreshToken = readTokenStorage(SESSION_STORAGE_KEYS.refreshToken)
  const accessExpiresAt = readNumberStorage(SESSION_STORAGE_KEYS.accessExpiresAt)
  const refreshExpiresAt = readNumberStorage(SESSION_STORAGE_KEYS.refreshExpiresAt)
  if (
    accessToken === null ||
    refreshToken === null ||
    accessExpiresAt === null ||
    refreshExpiresAt === null
  ) {
    return null
  }
  return { accessToken, refreshToken, accessExpiresAt, refreshExpiresAt }
}

/**
 * 访问令牌来源:只读本地存储,不判断是否过期。
 * 过期由服务端 `401 + 2001` 判定并触发请求层的静默换发——本地时钟偏差不参与鉴权决策。
 * 存储值形态不合法(`null` / `undefined` / 带引号 / JSON 残片等,见 `isTokenLike`)时按无会话返回 null。
 */
export const getAccessToken: AuthTokenProvider = () =>
  readTokenStorage(SESSION_STORAGE_KEYS.accessToken)

const readRefreshToken = (): string | null =>
  readTokenStorage(SESSION_STORAGE_KEYS.refreshToken)

/**
 * 令牌来源变化后同步一次 provider:请求层会把「换发得到的新短令牌」缓存在模块内存里,
 * 登录/登出后必须让它作废,否则新会话会继续带着上一会话换发出来的令牌。
 * 只覆盖 `getAccessToken`,其余两个钩子保持已注入的实现。
 */
const syncTokenProvider = (): void => {
  configureSessionHooks({ getAccessToken })
}

/**
 * 把登录 / 换发响应里的角色回填到 `@minsheng/shared` 的内存会话(openspec 任务 4.9)。
 *
 * 「我的」页的经营入口(P-08)只经 `getPrimaryRole()` 读角色,本端是它唯一的写入点:
 * - 合法角色 → `setPrimaryRole(role)`,shared 会把主角色并入角色集合(其既有不变量);
 * - 缺失 / 非法(`null`、空串、契约外字符串、非字符串)→ 主角色与角色集合一并清空,
 *   **不猜默认角色**;入口据此 fail-closed(不显示、不跳转),符合 spec「不可进入的入口不可点」;
 * - 先撤后写:角色集合以本次响应为准,不残留上一会话 / 上一次换发的角色。
 */
const applySessionRole = (role: unknown): void => {
  setPrimaryRole(null)
  setRoles([])
  if (isRole(role)) setPrimaryRole(role)
}

/**
 * 登录成功后写入会话(两枚令牌 + 两个过期时刻),并回填会话角色。
 * `now` 仅用于单测,生产默认取当前时间。
 */
export const saveSession = (
  view: ClientSessionView,
  now: number = Date.now(),
): MiniProgramSession => {
  const session: MiniProgramSession = {
    accessToken: view.accessToken,
    refreshToken: view.refreshToken,
    accessExpiresAt: now + view.expiresIn * 1000,
    refreshExpiresAt: now + view.refreshExpiresIn * 1000,
  }
  writeStorage(SESSION_STORAGE_KEYS.accessToken, session.accessToken)
  writeStorage(SESSION_STORAGE_KEYS.refreshToken, session.refreshToken)
  writeStorage(SESSION_STORAGE_KEYS.accessExpiresAt, session.accessExpiresAt)
  writeStorage(SESSION_STORAGE_KEYS.refreshExpiresAt, session.refreshExpiresAt)
  applySessionRole(view.role)
  syncTokenProvider()
  return session
}

/** 登出 / 会话失效:删除四枚键、清空 shared 的角色槽,并让请求层丢弃换发令牌缓存 */
export const clearSession = (): void => {
  removeStorage(SESSION_STORAGE_KEYS.accessToken)
  removeStorage(SESSION_STORAGE_KEYS.refreshToken)
  removeStorage(SESSION_STORAGE_KEYS.accessExpiresAt)
  removeStorage(SESSION_STORAGE_KEYS.refreshExpiresAt)
  // 令牌与角色同生同灭:shared 的 clearSession 一并清空令牌 / 角色集合 / 主角色 / 过期时刻,
  // 只清令牌会留下上一会话的角色,让 P-08 入口在登出后仍可见
  clearSharedSession()
  syncTokenProvider()
}

/** 跳转登录页:用 `reLaunch` 清空页面栈,避免用户返回已失效的受保护页 */
export const redirectToLogin = (): void => {
  const relaunch = readRuntime()?.reLaunch
  if (relaunch === undefined) return
  try {
    relaunch({ url: LOGIN_ROUTE })
  } catch {
    // 跳转失败仍已完成会话清理;守卫会在下次进入受保护页时再次引导
  }
}

/** 换发被拒的判据:业务码 2001 / HTTP 401 / 未认证语义,三者任一即视为刷新令牌失效 */
const isRefreshRejected = (error: unknown): boolean =>
  error instanceof ApiError &&
  (error.kind === 'unauthenticated' || error.code === 2001 || error.status === 401)

/** 换发响应必须同时带两枚非空令牌,否则按失败处理(不落半套凭据) */
const hasSessionTokens = (value: unknown): value is ClientSessionView => {
  if (typeof value !== 'object' || value === null) return false
  const { accessToken, refreshToken } = value as { accessToken?: unknown; refreshToken?: unknown }
  return (
    typeof accessToken === 'string' &&
    accessToken !== '' &&
    typeof refreshToken === 'string' &&
    refreshToken !== ''
  )
}

/**
 * 构造 `refreshToken` 钩子的生产实现(可注入请求函数以便单测)。
 *
 * 行为:
 * 1. 无刷新令牌 → 直接返回 null(管道会走「换发失败」分支);
 * 2. 以请求体 `{ refreshToken }` 调 `POST /acc/auth/miniprogram/refresh`;
 * 3. 成功 → `saveSession` 用新值覆盖旧值(轮换),返回新访问令牌;
 * 4. 被拒(2001/401)→ 清空本地会话并返回 null;其它失败只返回 null,
 *    由请求层的 `onUnauthorized` 统一清理与引导登录。
 */
export const createRefreshAccessToken = (options: {
  readonly request: SessionRequest
}): RefreshAccessToken => {
  return async () => {
    const refreshToken = readRefreshToken()
    if (refreshToken === null) return null
    try {
      const session = await options.request(MINIPROGRAM_REFRESH_PATH, {
        method: 'POST',
        body: { refreshToken },
      })
      if (!hasSessionTokens(session)) {
        clearSession()
        return null
      }
      saveSession(session)
      return session.accessToken
    } catch (error) {
      if (isRefreshRejected(error)) clearSession()
      return null
    }
  }
}

/**
 * 构造 `onUnauthorized` 钩子:清理本地会话后跳登录页。
 * 换发被拒时由请求层调用一次(见 `packages/api-client` 的 `setSessionExpiredHandler`)。
 */
export const createUnauthorizedHandler =
  (navigate: () => void): UnauthorizedHandler =>
  () => {
    clearSession()
    navigate()
  }

/** 默认会话失效处理:清理 + 跳登录页 */
export const handleUnauthorized: UnauthorizedHandler = createUnauthorizedHandler(redirectToLogin)

/** `installSession` / `createSessionHooks` 的接线参数 */
export interface InstallSessionOptions {
  /** 换发请求实现;单测注入假函数,缺省走统一请求层 */
  readonly request?: SessionRequest
  /** 登录页跳转实现;单测注入 spy,缺省 `uni.reLaunch(LOGIN_ROUTE)` */
  readonly redirectToLogin?: () => void
}

/** 一组可直接交给 `configureSessionHooks` 的完整实现 */
export interface SessionHookSet {
  readonly getAccessToken: AuthTokenProvider
  readonly refreshToken: RefreshAccessToken
  readonly onUnauthorized: UnauthorizedHandler
}

/** 构造三个会话钩子的真实实现(不落库,便于 1.5 组或单测按需注入) */
export const createSessionHooks = (
  options: InstallSessionOptions = {},
): SessionHookSet => ({
  getAccessToken,
  refreshToken: createRefreshAccessToken({ request: options.request ?? request }),
  onUnauthorized: createUnauthorizedHandler(options.redirectToLogin ?? redirectToLogin),
})

/**
 * 生产接线:应用启动时调用一次,把会话实现交给请求层的唯一注入口。
 * 登录、登出、换发三处都复用本模块的 `saveSession` / `clearSession` / `refreshToken`,
 * 请求层不再需要知道令牌存在哪里。
 */
export const installSession = (options: InstallSessionOptions = {}): void => {
  configureSessionHooks(createSessionHooks(options))
}
