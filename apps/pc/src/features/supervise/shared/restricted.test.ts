/**
 * 受限判定与描述的单元用例(openspec 变更 add-supervise-pages · 任务 5.1)。
 *
 * 覆盖父 agent Ruling 1 / Ruling 2 与 Ruling 4 的口径:
 * - 受限唯一判据是 `ApiError.kind === 'forbidden'`(HTTP 状态 / business / http 都不算);
 * - forbidden 带与不带 traceId 两态;非 forbidden / 非 Error 给稳定兜底且不抛错;
 * - `describeRestrictionState` 能从请求态的 forbidden 分支恢复服务端原因。
 */
import { describe, expect, it } from 'vitest'
import { ApiError } from '@minsheng/api-client'
import type { ApiErrorKind } from '@minsheng/api-client'
import {
  RESTRICTION_FALLBACK_REASON,
  describeRestriction,
  describeRestrictionState,
  isRestricted,
} from './restricted'

/** 构造 forbidden:HTTP 403 + 业务码 2002,与 `request.test.ts` 的实际形状一致 */
function forbidden(traceId?: string): ApiError {
  return new ApiError('无权查看该数据', { kind: 'forbidden', code: 2002, status: 403, traceId })
}

describe('isRestricted:唯一判据是 ApiError.kind === forbidden', () => {
  it('forbidden 的 ApiError 判为受限', () => {
    expect(isRestricted(forbidden('trace-1'))).toBe(true)
  })

  it('其余 kind 一律不算受限(含 http 403 / business 2002 之外的业务码)', () => {
    const kinds: readonly ApiErrorKind[] = [
      'network',
      'timeout',
      'http',
      'unauthenticated',
      'business',
      'mfa-required',
      'rate-limited',
      'idempotency-conflict',
    ]
    for (const kind of kinds) {
      // 即便 HTTP 状态写 403,只要 kind 不是 forbidden 就不算受限
      expect(isRestricted(new ApiError('失败', { kind, status: 403 }))).toBe(false)
    }
  })

  it('普通 Error / 伪造的 forbidden 字面量 / 非 Error 值都不算受限,且不抛错', () => {
    const values: readonly unknown[] = [
      new Error('无权查看'),
      // 只有形状像 forbidden、并不是 ApiError 实例的值:仍不算受限(Ruling 1 的 instanceof)
      { kind: 'forbidden', message: '伪造', traceId: 'trace-x' },
      null,
      undefined,
      'forbidden',
      403,
      Object.create(null),
    ]
    for (const value of values) {
      expect(() => isRestricted(value)).not.toThrow()
      expect(isRestricted(value)).toBe(false)
    }
  })
})

describe('describeRestriction:原因与 traceId / code 透传', () => {
  it('forbidden 带 traceId 与 code:原因取 message,traceId / code 原值透传', () => {
    expect(describeRestriction(forbidden('trace-cred-403'))).toEqual({
      reason: '无权查看该数据',
      traceId: 'trace-cred-403',
      code: 2002,
    })
  })

  it('forbidden 不带 traceId:不补空串,traceId 为 undefined,原因仍可见', () => {
    const description = describeRestriction(forbidden(undefined))
    expect(description.reason).toBe('无权查看该数据')
    expect(description.traceId).toBeUndefined()
    expect(description.code).toBe(2002)
  })

  it('非 forbidden(如 http / business)走稳定兜底原因,不带 traceId / code', () => {
    for (const error of [
      new ApiError('服务不可用', { kind: 'http', status: 503, traceId: 'trace-503' }),
      new ApiError('业务失败', { kind: 'business', code: 5000, traceId: 'trace-5000' }),
    ]) {
      const description = describeRestriction(error)
      expect(description.reason).toBe(RESTRICTION_FALLBACK_REASON)
      expect(description.traceId).toBeUndefined()
      expect(description.code).toBeUndefined()
    }
  })

  it('非 Error 与异常输入(字符串 / null / 原型污染对象)不抛错,给稳定兜底', () => {
    const hostile = JSON.parse('{"__proto__":{"polluted":true}}') as Record<string, unknown>
    const values: readonly unknown[] = [undefined, null, 'boom', 0, false, hostile, Object.create(null)]

    for (const value of values) {
      let description: ReturnType<typeof describeRestriction> | undefined
      expect(() => {
        description = describeRestriction(value)
      }).not.toThrow()
      expect(description?.reason).toBe(RESTRICTION_FALLBACK_REASON)
      expect(description?.traceId).toBeUndefined()
      expect(description?.code).toBeUndefined()
    }

    // 恶意输入没有污染原型
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined()
  })

  it('forbidden 的 message 为空串时仍给稳定兜底原因,不留空白', () => {
    const description = describeRestriction(
      new ApiError('   ', { kind: 'forbidden', code: 2002, traceId: 'trace-blank' }),
    )
    expect(description.reason).toBe(RESTRICTION_FALLBACK_REASON)
    expect(description.traceId).toBe('trace-blank')
  })
})

describe('describeRestrictionState:从请求态的 forbidden 分支恢复可追溯信息', () => {
  it('原始错误是 forbidden 时优先取原始错误的 traceId,原因取 message', () => {
    expect(describeRestrictionState('请求态里的原因', forbidden('trace-state-1'))).toEqual({
      reason: '无权查看该数据',
      traceId: 'trace-state-1',
      code: 2002,
    })
  })

  it('拿不到原始错误时用请求态的 message 作原因,traceId 为 undefined', () => {
    expect(describeRestrictionState('当前账号无权访问资金流水')).toEqual({
      reason: '当前账号无权访问资金流水',
    })
  })

  it('请求态 message 为空且无原始错误时给稳定兜底,不抛错', () => {
    expect(describeRestrictionState('', undefined).reason).toBe(RESTRICTION_FALLBACK_REASON)
  })
})