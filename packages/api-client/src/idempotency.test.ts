import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  FINGERPRINT_VOLATILE_FIELDS,
  IDEMPOTENCY_KEY_HEADER,
  IDEMPOTENCY_KEY_MAX_LENGTH,
  IDEMPOTENT_WRITES,
  classifyOutcome,
  createIntentKeyState,
  fingerprint,
  matchIdempotentWrite,
  newIdempotencyKey,
  nextKeyState,
  restoreIntentKeyState,
  rotate,
} from './idempotency'

afterEach(() => {
  vi.unstubAllGlobals()
})

const FIXED_UUID = '123e4567-e89b-42d3-a456-426614174000'
const UUID_V4_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

describe('12 条幂等写接口表 · matchIdempotentWrite', () => {
  it('12 条表项全部命中，动态段按具体值回溯', () => {
    expect(IDEMPOTENT_WRITES).toHaveLength(12)

    for (const entry of IDEMPOTENT_WRITES) {
      const concrete = entry.pattern.replace(/\{[^/{}]+\}/g, 'binding-1')
      expect(matchIdempotentWrite(entry.method, concrete)).toBe(entry)
    }

    expect(matchIdempotentWrite('PUT', '/acc/wallet/bindings/B-9')).toBe(IDEMPOTENT_WRITES[1])
  })

  it('methods 大小写无关，路径的查询串、前导/末尾斜杠不影响命中', () => {
    expect(matchIdempotentWrite('post', '/acc/wallet/bind/')).toBe(IDEMPOTENT_WRITES[0])
    expect(matchIdempotentWrite('Put', 'acc/wallet/bindings/B-9?from=wallet#top')).toBe(
      IDEMPOTENT_WRITES[1],
    )
    expect(matchIdempotentWrite('POST', '/dash/coupons/claim?x=1')).toBe(IDEMPOTENT_WRITES[3])
  })

  it('表外路径、错误方法、动态段多一级都不命中', () => {
    expect(matchIdempotentWrite('GET', '/acc/wallet/bind')).toBeUndefined()
    expect(matchIdempotentWrite('POST', '/acc/wallet/bindings/B-9')).toBeUndefined()
    expect(matchIdempotentWrite('PUT', '/acc/wallet/bindings')).toBeUndefined()
    expect(matchIdempotentWrite('PUT', '/acc/wallet/bindings/a/b')).toBeUndefined()
    expect(matchIdempotentWrite('POST', '/acc/wallet/bind/extra')).toBeUndefined()
    expect(matchIdempotentWrite('POST', '/gateway/health')).toBeUndefined()
    expect(matchIdempotentWrite(undefined, '/acc/wallet/bind')).toBeUndefined()
    expect(matchIdempotentWrite('POST', undefined)).toBeUndefined()
  })

  it('slug 与契约表一一对应；bind 与 replace 共用 acc.bind', () => {
    expect(IDEMPOTENT_WRITES.map((entry) => entry.slug)).toEqual([
      'acc.bind',
      'acc.bind',
      'acc.reconcile',
      'dash.coupon',
      'settle.payroll',
      'settle.gig',
      'settle.freight',
      'trade.order',
      'trade.review',
      'trade.cancel',
      'trade.accept',
      'prod.seckill',
    ])
    expect(new Set(IDEMPOTENT_WRITES.map((entry) => entry.slug)).size).toBe(11)
  })
})

describe('newIdempotencyKey · 键形态与长度', () => {
  it('请求头常量与契约一致', () => {
    expect(IDEMPOTENCY_KEY_HEADER).toBe('Idempotency-Key')
  })

  it('键为 <slug>:<uuid v4>，12 条表项均不超过 57 字符', () => {
    for (const entry of IDEMPOTENT_WRITES) {
      const key = newIdempotencyKey(entry.slug, () => FIXED_UUID)
      expect(key).toBe(`${entry.slug}:${FIXED_UUID}`)
      expect(key.startsWith(`${entry.slug}:`)).toBe(true)
      expect(key.length).toBeLessThanOrEqual(IDEMPOTENCY_KEY_MAX_LENGTH)
      expect(key.length).toBeLessThanOrEqual(57)
      expect(key.length).toBeLessThanOrEqual(64)
    }
  })

  it('注入大写 UUID 时归一为小写，默认生成器产出 v4', () => {
    expect(newIdempotencyKey('acc.bind', () => FIXED_UUID.toUpperCase())).toBe(
      `acc.bind:${FIXED_UUID}`,
    )
    // 兼容 packages/api-client/src/testing.ts 的 fixedRandom() 形态
    expect(newIdempotencyKey('acc.bind', { uuid: () => FIXED_UUID })).toBe(
      `acc.bind:${FIXED_UUID}`,
    )

    const generated = newIdempotencyKey('trade.order')
    expect(generated).toMatch(/^trade\.order:/)
    expect(generated.slice('trade.order:'.length)).toMatch(UUID_V4_PATTERN)
    expect(generated.length).toBeLessThanOrEqual(57)
  })

  it('非安全上下文回退 crypto.getRandomValues 手搓 v4', () => {
    vi.stubGlobal('crypto', {
      getRandomValues: (bytes: Uint8Array): Uint8Array => {
        bytes.fill(0)
        return bytes
      },
    })

    const key = newIdempotencyKey('acc.bind')
    expect(key.slice('acc.bind:'.length)).toMatch(UUID_V4_PATTERN)
  })

  it('非法 slug、过长 slug、非 v4 的注入值直接抛错', () => {
    expect(() => newIdempotencyKey('')).toThrow(TypeError)
    expect(() => newIdempotencyKey('Acc Bind')).toThrow(TypeError)
    expect(() => newIdempotencyKey('acc:bind')).toThrow(TypeError)
    expect(() =>
      newIdempotencyKey('a'.repeat(21), () => FIXED_UUID),
    ).toThrow(RangeError)
    expect(() => newIdempotencyKey('acc.bind', () => 'not-a-uuid')).toThrow(TypeError)
  })
})

describe('fingerprint · 规范化序列化与不可逆短哈希', () => {
  it('对象键序无关，数组保序', () => {
    expect(fingerprint({ a: 1, b: 2 })).toBe(fingerprint({ b: 2, a: 1 }))
    expect(fingerprint([1, 2])).not.toBe(fingerprint([2, 1]))
    expect(fingerprint({ list: [{ a: 1, b: 2 }] })).toBe(
      fingerprint({ list: [{ b: 2, a: 1 }] }),
    )
  })

  it('剔除易变字段，且对任意层级生效', () => {
    const base = { amount: '100.00', form: { payee: 'u-1' } }
    const noisy = {
      amount: '100.00',
      captchaToken: 'captcha-1',
      form: {
        payee: 'u-1',
        smsCode: '123456',
        requestId: 'req-1',
        clientTime: '2026-01-01T00:00:00.000Z',
      },
    }

    expect(fingerprint(noisy)).toBe(fingerprint(base))
    for (const field of FINGERPRINT_VOLATILE_FIELDS) {
      expect(fingerprint({ ...base, [field]: 'volatile' })).toBe(fingerprint(base))
    }
  })

  it('金额变化改变指纹（改金额必须是新意图）', () => {
    expect(fingerprint({ amount: '100.00' })).not.toBe(fingerprint({ amount: '100.01' }))
  })

  it('输出为 16 位十六进制，不含请求明文', () => {
    const value = fingerprint({ amount: '3200.00', phone: '13800000000', note: '张三' })
    expect(value).toMatch(/^[0-9a-f]{16}$/)
    expect(value).not.toContain('3200')
    expect(value).not.toContain('13800000000')
    expect(value).not.toContain('张三')
  })

  it('undefined / 函数 / 符号 / 非有限数字的边界稳定', () => {
    expect(fingerprint(undefined)).toMatch(/^[0-9a-f]{16}$/)
    expect(fingerprint(undefined)).toBe(fingerprint(undefined))
    expect(fingerprint(null)).not.toBe(fingerprint(undefined))
    expect(fingerprint({ a: undefined, b: () => 1, c: Symbol('c') })).toBe(fingerprint({}))
    expect(fingerprint({ a: Number.NaN })).toBe(fingerprint({ a: null }))
    expect(fingerprint({ a: Number.POSITIVE_INFINITY })).toBe(fingerprint({ a: null }))
    expect(fingerprint({ a: -0 })).toBe(fingerprint({ a: 0 }))
    expect(fingerprint(10n)).toMatch(/^[0-9a-f]{16}$/)
  })

  it('日期按 ISO 串参与指纹，循环引用不抛错且稳定', () => {
    expect(fingerprint(new Date('2026-01-01T00:00:00.000Z'))).toBe(
      fingerprint('2026-01-01T00:00:00.000Z'),
    )

    const circular: Record<string, unknown> = { amount: '1.00' }
    circular.self = circular
    expect(() => fingerprint(circular)).not.toThrow()
    expect(fingerprint(circular)).toBe(fingerprint(circular))
  })
})

describe('classifyOutcome · 成功 / 明确失败 / 未知', () => {
  it('2xx 且 code 为 0（或未给 code）判成功', () => {
    expect(classifyOutcome({ status: 200, code: 0 })).toBe('success')
    expect(classifyOutcome({ status: 201, code: 0 })).toBe('success')
    expect(classifyOutcome({ code: 0 })).toBe('success')
    expect(classifyOutcome({ status: 200 })).toBe('success')
  })

  it('3008 / 5xx / 超时 / 网络 / 取消 / 0 状态码判未知', () => {
    expect(classifyOutcome({ status: 200, code: 3008 })).toBe('unknown')
    expect(classifyOutcome({ status: 503, code: 5002 })).toBe('unknown')
    expect(classifyOutcome({ status: 500 })).toBe('unknown')
    expect(classifyOutcome({ status: 0 })).toBe('unknown')
    expect(classifyOutcome({ status: 408 })).toBe('unknown')
    expect(classifyOutcome({ status: 499 })).toBe('unknown')

    for (const kind of [
      'timeout',
      'network',
      'offline',
      'cancelled',
      'canceled',
      'abort',
      'ECONNABORTED',
      'ETIMEDOUT',
      'ERR_CANCELED',
      'idempotency-conflict',
    ]) {
      expect(classifyOutcome({ kind })).toBe('unknown')
    }
  })

  it('其余非零业务码与 4xx 判明确失败', () => {
    expect(classifyOutcome({ status: 200, code: 5002 })).toBe('failed')
    expect(classifyOutcome({ code: 4002 })).toBe('failed')
    expect(classifyOutcome({ code: 2001 })).toBe('failed')
    expect(classifyOutcome({ status: 400, code: 1001 })).toBe('failed')
    expect(classifyOutcome({ status: 429, code: 2004 })).toBe('failed')
    expect(classifyOutcome({})).toBe('failed')
  })

  it('失败 kind 即使缺少 status/code 也不落到成功分支', () => {
    expect(classifyOutcome({ kind: 'business' })).toBe('failed')
    expect(classifyOutcome({ kind: 'forbidden' })).toBe('failed')
    expect(classifyOutcome({ kind: 'http', status: 200 })).toBe('failed')
    expect(classifyOutcome({ kind: 'success' })).toBe('success')
    expect(classifyOutcome({ status: 503, kind: 'http' })).toBe('unknown')
  })
})

describe('IntentKeyState · 内存键生命周期纯函数', () => {
  const makeGenerator = () => {
    let sequence = 0
    return (intent: string): string => {
      sequence += 1
      const tail = String(sequence).padStart(12, '0')
      return `${intent}:00000000-0000-4000-8000-${tail}`
    }
  }

  it('同指纹复用、指纹变化换键、rotate 主动轮换', () => {
    const generateKey = makeGenerator()
    const initial = createIntentKeyState('acc.bind', 'fp-1', { generateKey })

    expect(initial.key).toBe('acc.bind:00000000-0000-4000-8000-000000000001')
    expect(nextKeyState(initial, 'fp-1', { generateKey })).toBe(initial)

    const changed = nextKeyState(initial, 'fp-2', { generateKey })
    expect(changed.key).not.toBe(initial.key)
    expect(changed.fingerprint).toBe('fp-2')
    expect(changed.intent).toBe('acc.bind')

    const rotated = rotate(initial, { generateKey })
    expect(rotated.key).not.toBe(initial.key)
    expect(rotated.fingerprint).toBe(initial.fingerprint)
    expect(rotated.intent).toBe(initial.intent)
  })

  it('从持久化记录恢复时保留原键与指纹', () => {
    expect(restoreIntentKeyState('acc.bind', 'fp-1', 'acc.bind:stored-key')).toEqual({
      intent: 'acc.bind',
      fingerprint: 'fp-1',
      key: 'acc.bind:stored-key',
    })
  })
})
