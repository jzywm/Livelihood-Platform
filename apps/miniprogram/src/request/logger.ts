/**
 * 请求层日志出口。
 *
 * 只允许出现三个字段:路径、状态码、响应信封里的 `traceId`(spec「令牌与 traceId 一并注入」)。
 * 访问令牌、刷新令牌、请求头、请求体、响应体一律不进日志(DEVELOPMENT_CONSTRAINTS §6 敏感信息红线),
 * 所以入口只收结构化条目,由调用方在这里拼串——不给「顺手多传一个字段」留口子。
 *
 * 注入点:`setRequestLogger`,单测可换成 spy;生产默认走 `console.info`。
 */

/** 一条响应日志:字段集合即白名单,新增字段前先确认它不敏感 */
export interface RequestLogEntry {
  /** 去掉协议、主机与查询串后的路径 */
  readonly path: string
  /** HTTP 状态码;uni 未拿到响应时不会产生本条日志 */
  readonly status: number
  /** 响应信封的 `traceId`;信封缺失或字段为空时为 null */
  readonly traceId: string | null
}

export type RequestLogger = (entry: RequestLogEntry) => void

const defaultLogger: RequestLogger = (entry) => {
  const suffix = entry.traceId === null ? '' : ` ${entry.traceId}`
  console.info(`[miniprogram-request] ${entry.path} ${entry.status}${suffix}`)
}

let currentLogger: RequestLogger = defaultLogger

/** 替换日志出口;传 null 恢复默认实现 */
export const setRequestLogger = (logger: RequestLogger | null): void => {
  currentLogger = logger ?? defaultLogger
}

/** 写一条响应日志;调用方只准传白名单字段 */
export const logRequest = (entry: RequestLogEntry): void => {
  currentLogger(entry)
}
