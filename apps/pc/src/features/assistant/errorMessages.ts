/**
 * 错误映射:把上游失败折成「用户能行动」的界面状态(openspec/changes/add-assistant-dock
 * tasks 5.5、design.md D7)。
 *
 * 口径(D7 原文):
 * - `2001` 跳登录;`2004` 限流等待;`4003` FAQ 建议 + G-01 人工入口;
 * - `5000` / 网络 / 断流给重试;其余业务错误给通用失败文案;
 * - 界面 MUST NOT 展示原始 code、堆栈或上游地址。
 *
 * 因此本模块只输出**固定文案**,绝不把 `error.message`(上游原文,可能含依赖名与内部地址)
 * 透传给界面;排障信息留在控制台日志与 traceId(链路层由 `@minsheng/api-client` 负责)。
 */
import { ApiError } from '@minsheng/api-client'
import type { UiError } from './types'

/** 4003 的人工入口标签(D7 固定为 G-01,不自拟别的入口) */
export const HUMAN_ENTRY_LABEL = 'G-01 热线/工单'

const UNAUTHENTICATED_MESSAGE = '登录已过期,请重新登录。'
const RATE_LIMIT_MESSAGE = '请求过于频繁,请稍后重试。'
const AI_UNAVAILABLE_MESSAGE = 'AI 助手暂时不可用,可先查看常见问题,或通过 G-01 联系人工。'
const NETWORK_MESSAGE = '网络连接不稳定,请检查网络后重试。'
const GENERIC_MESSAGE = '助手暂时无法回答,请稍后重试。'

/** 4003 的 FAQ 建议键:知识库口径未在文档中登记,故只给建议文案、不编造键名(G5 接入时补) */
const AI_UNAVAILABLE_FAQ_KEYS: string[] | undefined = undefined

/**
 * 把任何失败形态折成 `UiError`。
 *
 * 判定顺序(与网关业务码分段一致,`packages/api-client/src/request.ts#mapCodeToKind`):
 * 1. 业务码优先——`2001` / `2004` / `4003` / `5000` 是契约里已定义的四类降级语义;
 * 2. 无业务码时按 `ApiError.kind`:`unauthenticated` / `rate-limited` 同上一类;
 *    `network` / `timeout` / `http` 归「重试」桶;其余归通用失败;
 * 3. 非 `ApiError`(含 `TypeError` 断流、任意抛出值)一律通用失败——不读取其 `message`,
 *    避免把上游堆栈带进界面。
 */
export function toUiError(error: unknown): UiError {
  if (!(error instanceof ApiError)) {
    return { kind: 'generic', message: GENERIC_MESSAGE }
  }

  if (error.code === 2001 || error.kind === 'unauthenticated') {
    return { kind: 'unauthenticated', message: UNAUTHENTICATED_MESSAGE }
  }

  if (error.code === 2004 || error.kind === 'rate-limited') {
    return { kind: 'rate-limit', message: RATE_LIMIT_MESSAGE }
  }

  if (error.code === 4003) {
    return {
      kind: 'ai-unavailable',
      message: AI_UNAVAILABLE_MESSAGE,
      ...(AI_UNAVAILABLE_FAQ_KEYS === undefined ? {} : { faqKeys: AI_UNAVAILABLE_FAQ_KEYS }),
      humanEntry: HUMAN_ENTRY_LABEL,
    }
  }

  if (error.code === 5000) {
    return { kind: 'network', message: NETWORK_MESSAGE }
  }

  if (error.kind === 'network' || error.kind === 'timeout' || error.kind === 'http') {
    return { kind: 'network', message: NETWORK_MESSAGE }
  }

  return { kind: 'generic', message: GENERIC_MESSAGE }
}

/** 该错误是否提供「重试」操作(spec「错误状态提供可聚焦的重试或关闭操作」) */
export function isRetryable(error: UiError): boolean {
  return error.kind === 'network' || error.kind === 'generic' || error.kind === 'ai-unavailable'
}