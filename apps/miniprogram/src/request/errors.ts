/**
 * 错误文案映射:把 `@minsheng/api-client` 归一后的 `ApiError` 翻成页面可读的一条提示。
 *
 * 口径:
 * - 错误类型、业务码、HTTP 状态、`traceId` 全部来自 `@minsheng/api-client`,本文件不重造判据;
 * - 只有 spec 明确要求分流的两种情形改写文案:`401 + 2001`(未认证)与 `429 + 2004`(限流),
 *   两者 MUST 不同(spec「未认证与限流文案分流」);
 * - 其余情形沿用既有错误自带文案(服务端信封 message 或 `@minsheng/api-client` 的传输层文案),
 *   不自拟第二份业务码文案表——四态容器的文案由 `@minsheng/shared` 的 errorCopy 负责(1.4 组)。
 */

import { ApiError } from '@minsheng/api-client'
import type { ApiErrorKind } from '@minsheng/api-client'

/** 页面展示用的一条错误提示:主文案 + 可执行动作(无动作时为 null) */
export interface RequestErrorCopy {
  readonly kind: ApiErrorKind
  readonly message: string
  readonly action: string | null
}

/** 2001 未认证:spec 要求用户看到「重新登录」这一动作,而不是通用失败文案 */
export const UNAUTHENTICATED_MESSAGE = '登录已过期，请重新登录'

/** 2004 限流:spec 要求的原文为「操作过于频繁，请稍后再试」 */
export const RATE_LIMITED_MESSAGE = '操作过于频繁，请稍后再试'

/** 兜底文案:仅用于非 `ApiError` 的意外异常 */
const UNKNOWN_FAILURE_MESSAGE = '请求失败，请稍后重试'

/**
 * 把任意异常翻成页面文案。
 *
 * `403 + 2002` 与 `500` 等不在这里改写文案:它们的 message 已经由 `@minsheng/api-client`
 * 按服务端信封或 HTTP 状态给出,页面断言以该 message 为准。
 */
export const describeRequestError = (error: unknown): RequestErrorCopy => {
  if (!(error instanceof ApiError)) {
    return { kind: 'business', message: UNKNOWN_FAILURE_MESSAGE, action: '重试' }
  }
  if (error.kind === 'unauthenticated' || error.code === 2001) {
    return { kind: 'unauthenticated', message: UNAUTHENTICATED_MESSAGE, action: '重新登录' }
  }
  if (error.kind === 'rate-limited' || error.code === 2004) {
    return { kind: 'rate-limited', message: RATE_LIMITED_MESSAGE, action: null }
  }
  return { kind: error.kind, message: error.message, action: null }
}
