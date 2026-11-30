/**
 * 会话钩子(request 层对外的注入点,design.md D6)。
 *
 * 本组只做「一次性重试管道」的接线,不实现会话本身:
 * - `getAccessToken` → 注入 `@minsheng/api-client` 的 `setAuthTokenProvider`,请求头由既有请求层拼;
 * - `refreshToken`   → 供传输适配器的换发槽调用(见 `transport.ts` 说明),成功返回新访问令牌,
 *                      失败返回 null / false(与 `@minsheng/api-client` 既有换发语义一致);
 * - `onUnauthorized` → 注入 `setSessionExpiredHandler`,只在换发被拒时调用,由 1.3 / 1.5 组负责
 *                      清理本地会话并引导登录。
 *
 * 令牌只在内存与本地存储之间流转,不写任何日志(DEVELOPMENT_CONSTRAINTS §6)。
 */

import { setAuthTokenProvider, setSessionExpiredHandler } from '@minsheng/api-client'
import type { AuthTokenProvider } from '@minsheng/api-client'

/** 刷新令牌换发:成功返回新访问令牌,失败返回 null / false / undefined */
export type RefreshAccessToken = () =>
  | string
  | null
  | false
  | undefined
  | Promise<string | null | false | undefined>

/** 会话失效回调:换发被拒时调用一次 */
export type UnauthorizedHandler = () => void

/** 传 null 表示清空该项;传 undefined(或不传)表示保持原值,便于 1.3 / 1.5 分步接线 */
export interface SessionHooks {
  readonly getAccessToken?: AuthTokenProvider | null
  readonly refreshToken?: RefreshAccessToken | null
  readonly onUnauthorized?: UnauthorizedHandler | null
}

interface ResolvedSessionHooks {
  getAccessToken: AuthTokenProvider | null
  refreshToken: RefreshAccessToken | null
  onUnauthorized: UnauthorizedHandler | null
}

const hooks: ResolvedSessionHooks = {
  getAccessToken: null,
  refreshToken: null,
  onUnauthorized: null,
}

/** 把当前钩子接到 `@minsheng/api-client` 的两个既有注入点上 */
const installApiClientHooks = (): void => {
  setAuthTokenProvider(async () => {
    const provider = hooks.getAccessToken
    if (provider === null) return null
    try {
      return await provider()
    } catch {
      // 令牌源故障按「无令牌」处理,不让它直接打断请求
      return null
    }
  })

  // 既有请求层只在「换发被拒」时通知会话失效,与本层的 onUnauthorized 语义一一对应
  setSessionExpiredHandler(() => {
    hooks.onUnauthorized?.()
  })
}

/**
 * 配置会话钩子。三项都可分步注入:未提供的保持原值,传 null 清空。
 */
export const configureSessionHooks = (next: SessionHooks): void => {
  if (next.getAccessToken !== undefined) hooks.getAccessToken = next.getAccessToken
  if (next.refreshToken !== undefined) hooks.refreshToken = next.refreshToken
  if (next.onUnauthorized !== undefined) hooks.onUnauthorized = next.onUnauthorized
  installApiClientHooks()
}

/**
 * 换发槽的取令牌入口:供传输适配器调用。
 * 未注入 refreshToken、抛异常、返回非字符串或空串,一律归一成「换发失败」。
 */
export const resolveRefreshedAccessToken = async (): Promise<string | null> => {
  const refreshToken = hooks.refreshToken
  if (refreshToken === null) return null
  try {
    const token = await refreshToken()
    return typeof token === 'string' && token !== '' ? token : null
  } catch {
    return null
  }
}
