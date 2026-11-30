/**
 * 小程序统一请求出口(spec「统一请求出口与鉴权注入」,design.md D2)。
 *
 * 页面只准从这里取数,MUST NOT 直接调用 `uni.request` / `wx.request`:
 * - `installMiniProgramTransport()` 把 `uni.request` 适配器注入 `@minsheng/api-client` 的
 *   `setTransportAdapter`(应用启动时调用一次,1.5 组接线);
 * - `request()` 是统一出口,信封拆解、业务码映射、`X-Request-Id`、幂等键、`401 + 2001` 的
 *   「静默换发一次 + 重放一次」全部沿用 `@minsheng/api-client` 既有实现,本层不复制一套;
 * - `configureSessionHooks()` 是会话钩子的唯一注入口(签名见 `session-hooks.ts`);
 * - `describeRequestError()` 给出页面文案,未认证与限流两条文案必须不同;
 * - `setRequestLogger()` 是日志/埋点的注入点,日志字段只有路径、状态码、`traceId`。
 */

import { request as apiRequest, setTransportAdapter } from '@minsheng/api-client'
import type { ApiPath, RequestOptions } from '@minsheng/api-client'
import { createUniTransportAdapter } from './transport'
import { resolveRefreshedAccessToken } from './session-hooks'

/**
 * 注入小程序传输适配器。须在首次请求前调用一次(重复调用等价于重新注入)。
 *
 * 适配器会把浏览器换发端点接到 `configureSessionHooks` 的 `refreshToken` 上,
 * 因此 `401 + 2001` 的重试不会真的下发 `/acc/auth/refresh`。
 */
export const installMiniProgramTransport = (): void => {
  setTransportAdapter(
    createUniTransportAdapter({ refreshAccessToken: resolveRefreshedAccessToken }),
  )
}

/** 统一请求出口:成功返回业务数据,失败抛 `@minsheng/api-client` 的 `ApiError` */
export const request = <T>(path: string | ApiPath, options: RequestOptions = {}): Promise<T> =>
  apiRequest<T>(path, options)

export { configureSessionHooks } from './session-hooks'
export type { ApiPath, RequestOptions } from '@minsheng/api-client'
export type { RefreshAccessToken, SessionHooks, UnauthorizedHandler } from './session-hooks'
export { describeRequestError, RATE_LIMITED_MESSAGE, UNAUTHENTICATED_MESSAGE } from './errors'
export type { RequestErrorCopy } from './errors'
export { setRequestLogger } from './logger'
export type { RequestLogEntry, RequestLogger } from './logger'
