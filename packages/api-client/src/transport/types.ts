/**
 * 传输层契约(design.md D1)。
 *
 * 这一层只回答「怎么把一个 HTTP 请求发出去、失败算哪一类」;
 * 信封解包、业务码映射、鉴权头、幂等键、单飞换发一律留在 `request.ts`,
 * 这样替换传输实现不需要改调用方,也不需要改测试断言。
 */

/** 传输层入参:URL 已拼装完成,请求体已序列化为 JSON 文本 */
export interface TransportRequest {
  readonly url: string
  readonly method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  readonly headers: Readonly<Record<string, string>>
  /** 已序列化的 JSON 文本;`undefined` 表示无请求体 */
  readonly body?: string
  readonly timeoutMs: number
  readonly signal?: AbortSignal
  /** 仅会话换发使用:让浏览器携带 HttpOnly Cookie(长令牌只走 Cookie) */
  readonly withCredentials?: boolean
}

export interface TransportResult {
  readonly status: number
  /** 已解析的响应体;空响应体与无法解析的文本都是 `undefined`(与既有 readJson 口径一致) */
  readonly body: unknown
}

export type TransportErrorKind = 'timeout' | 'cancelled' | 'network'

/** 传输层错误:只表达「传输为什么失败」,页面可见文案由 `request.ts` 决定 */
export class TransportError extends Error {
  readonly kind: TransportErrorKind
  readonly cause?: unknown

  constructor(kind: TransportErrorKind, cause?: unknown) {
    super(`transport failed: ${kind}`)
    this.name = 'TransportError'
    this.kind = kind
    this.cause = cause
  }
}

/**
 * 可注入的适配器形态:字段与 axios 适配器实际用到的部分一致,
 * 测试与未来的小程序适配器只需实现这一层,不必依赖 axios 的具体类型。
 */
export interface TransportAdapterConfig {
  url: string
  method: string
  headers: Record<string, string>
  data?: string
  timeout?: number
  signal?: AbortSignal
  withCredentials?: boolean
}

export interface TransportAdapterResponse {
  status: number
  data: unknown
}

export type TransportAdapter = (config: TransportAdapterConfig) => Promise<TransportAdapterResponse>

export type Transport = (request: TransportRequest) => Promise<TransportResult>

export interface CreateTransportOptions {
  /** 注入适配器:测试用内存实现,生产用 axios 默认适配器 */
  readonly adapter?: TransportAdapter
}
