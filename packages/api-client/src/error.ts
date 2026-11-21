/**
 * 错误模型(与传输实现无关)。
 *
 * 单独成文件的原因:应用根(`apps/pc/src/query/client.ts`)运行时只需要 `ApiError` 这一个类
 * 来做 `instanceof` 判定,若它定义在 `request.ts` 里,打包器就会把整个请求模块(含传输层)
 * 带进首屏入口 chunk,直接破 `apps/docs/05` §8.1 的字节基线。错误模型是纯数据 + 一个类,
 * 拆出来后入口只付这几十字节,`request.ts` 留在按需加载的 chunk 里。
 */

/**
 * 错误分类。六个基础类之外补三条契约里已定义的业务语义:
 * - `mfa-required`        2003 敏感操作需二次鉴权
 * - `rate-limited`        2004 限流(HTTP 429 与业务码必须同时出现)
 * - `idempotency-conflict` 3008 幂等键冲突(禁止重试)
 * 仍然只有这一套错误类型,不另造平行结构。
 */
export type ApiErrorKind =
  | 'network'
  | 'timeout'
  | 'http'
  | 'unauthenticated'
  | 'forbidden'
  | 'business'
  | 'mfa-required'
  | 'rate-limited'
  | 'idempotency-conflict'

export interface ApiErrorInit {
  kind: ApiErrorKind
  code?: number
  status?: number
  traceId?: string
  cause?: unknown
}

/** 结构化错误:页面按 kind 决定展示错误态还是无权限态 */
export class ApiError extends Error {
  readonly kind: ApiErrorKind
  readonly code?: number
  readonly status?: number
  readonly traceId?: string
  readonly cause?: unknown

  constructor(message: string, init: ApiErrorInit) {
    super(message)
    this.name = 'ApiError'
    this.kind = init.kind
    this.code = init.code
    this.status = init.status
    this.traceId = init.traceId
    this.cause = init.cause
  }
}

/** 统一响应信封(services/_common/openapi.yaml#/components/schemas/Envelope) */
export interface ApiEnvelope<T> {
  code: number
  message: string
  data?: T
  traceId?: string
  timestamp?: string
}
