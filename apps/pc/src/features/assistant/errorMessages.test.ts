/**
 * 错误映射单测(openspec/changes/add-assistant-dock tasks 5.5、design.md D7)。
 *
 * 参数化覆盖五类:2001 未登录、2004 限流、4003 模型不可用、5000 服务异常、网络/断流;
 * 并对每条断言文案里**不出现**原始业务码、上游 message 与堆栈(D7 的界面红线)。
 */
import { describe, expect, it } from 'vitest'
import { ApiError } from '@minsheng/api-client'
import type { ApiErrorKind } from '@minsheng/api-client'
import { HUMAN_ENTRY_LABEL, isRetryable, toUiError } from './errorMessages'

/** 造一个带业务码的 ApiError(与 `request()` 抛出的形态一致) */
function apiError(
  code: number,
  kind: ApiErrorKind,
  message = '内部依赖失败 at http://assist.internal:8000',
): ApiError {
  return new ApiError(message, { kind, code, status: 200, traceId: 'trace_1' })
}

describe('toUiError · 五类业务码', () => {
  it('2001 → unauthenticated(跳登录)', () => {
    const error = toUiError(apiError(2001, 'unauthenticated'))

    expect(error.kind).toBe('unauthenticated')
    expect(error.message).toContain('登录')
    expect(error.message).not.toContain('2001')
  })

  it('2004 → rate-limit(限流等待提示)', () => {
    const error = toUiError(apiError(2004, 'rate-limited'))

    expect(error.kind).toBe('rate-limit')
    expect(error.message).toContain('频繁')
    expect(error.message).not.toContain('2004')
    // 限流不提供重试按钮,避免用户立刻再撞一次限流
    expect(isRetryable(error)).toBe(false)
  })

  it('4003 → ai-unavailable,带 G-01 人工入口', () => {
    const error = toUiError(apiError(4003, 'business'))

    expect(error.kind).toBe('ai-unavailable')
    expect(error.humanEntry).toBe('G-01 热线/工单')
    expect(error.humanEntry).toBe(HUMAN_ENTRY_LABEL)
    expect(error.message).toContain('常见问题')
    expect(error.message).not.toContain('4003')
    // 模型不可用属于可恢复失败:允许重试
    expect(isRetryable(error)).toBe(true)
    // FAQ 建议键未在文档登记,本组不自拟
    expect(error.faqKeys).toBeUndefined()
  })

  it('5000 → network(重试)', () => {
    const error = toUiError(apiError(5000, 'business'))

    expect(error.kind).toBe('network')
    expect(error.message).toContain('网络')
    expect(error.message).not.toContain('5000')
    expect(isRetryable(error)).toBe(true)
  })

  it('网络 / 超时 / 断流 → network(重试)', () => {
    for (const kind of ['network', 'timeout', 'http'] as const) {
      const error = toUiError(new ApiError('fetch failed: ECONNRESET', { kind }))
      expect(error.kind, kind).toBe('network')
      expect(error.message, kind).not.toContain('ECONNRESET')
      expect(isRetryable(error), kind).toBe(true)
    }
  })

  it('其余业务错误 → generic(通用失败文案,仍可重试)', () => {
    const error = toUiError(apiError(4001, 'business', '参数校验失败: session_id 非法'))

    expect(error.kind).toBe('generic')
    expect(error.message).not.toContain('4001')
    expect(error.message).not.toContain('session_id')
    expect(isRetryable(error)).toBe(true)
  })

  it('任何输出都不含上游 message / 堆栈 / 内部地址', () => {
    const cases: unknown[] = [
      apiError(2001, 'unauthenticated'),
      apiError(2004, 'rate-limited'),
      apiError(4003, 'business'),
      apiError(5000, 'business'),
      new ApiError('connect ECONNREFUSED 10.0.0.7:8000', { kind: 'network' }),
      new TypeError('Failed to fetch'),
      'string thrown',
      undefined,
    ]

    for (const value of cases) {
      const error = toUiError(value)
      expect(error.message).not.toMatch(/\b\d{4}\b/)
      expect(error.message).not.toMatch(/Error|at .*\.ts|ECONN|internal/)
      expect(error.message.length).toBeGreaterThan(0)
    }
  })

  it('非 ApiError 一律 generic,不读取其 message', () => {
    expect(toUiError(new Error('stack line at foo.ts:12'))).toEqual({
      kind: 'generic',
      message: '助手暂时无法回答,请稍后重试。',
    })
  })
})