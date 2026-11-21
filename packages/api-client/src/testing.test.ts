import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from './error'
import {
  FIXED_ENVELOPE_TIMESTAMP,
  fixedClock,
  fixedRandom,
  jsonResponse,
  makeApiError,
  makeEnvelope,
  makePage,
  stubTransport,
} from './testing'

const UUID_V4_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

/** 真实网络替身:任何一次真实 fetch 调用都会被记录(用于断言桩不落到网络) */
const realFetch = vi.fn()

beforeEach(() => {
  realFetch.mockReset()
  vi.stubGlobal('fetch', realFetch)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('makeEnvelope · 统一响应信封', () => {
  it('缺省 code 0 / message ok / 固定时间戳', () => {
    expect(makeEnvelope({ id: 1 })).toEqual({
      code: 0,
      message: 'ok',
      timestamp: FIXED_ENVELOPE_TIMESTAMP,
      data: { id: 1 },
    })
  })

  it('overrides 覆盖业务码与链路标识', () => {
    const envelope = makeEnvelope(null, { code: 5003, message: '网关暂不可用', traceId: 'trace-1' })
    expect(envelope.code).toBe(5003)
    expect(envelope.message).toBe('网关暂不可用')
    expect(envelope.traceId).toBe('trace-1')
    expect(envelope.data).toBeNull()
  })
})

describe('makePage · 分页结果', () => {
  it('total 缺省取列表长度,页码从 1 起,每页 20 条', () => {
    expect(makePage([{ id: 1 }, { id: 2 }])).toEqual({
      list: [{ id: 1 }, { id: 2 }],
      total: 2,
      page: 1,
      pageSize: 20,
    })
  })

  it('overrides 覆盖 total 与页码', () => {
    const page = makePage(['a'], { total: 120, page: 3, pageSize: 50 })
    expect(page.total).toBe(120)
    expect(page.page).toBe(3)
    expect(page.pageSize).toBe(50)
  })

  it('入参列表被复制,后续修改不污染已构造结果', () => {
    const list = ['a', 'b']
    const page = makePage(list)
    list.push('c')
    expect(page.list).toEqual(['a', 'b'])
    expect(page.total).toBe(2)
  })
})

describe('makeApiError · 结构化错误', () => {
  it('按 kind 给出缺省文案,并保留 kind 与 traceId', () => {
    const error = makeApiError('timeout', { traceId: 'trace-9' })
    expect(error).toBeInstanceOf(ApiError)
    expect(error.name).toBe('ApiError')
    expect(error.kind).toBe('timeout')
    expect(error.traceId).toBe('trace-9')
    expect(error.message).toContain('超时')
  })

  it('覆盖业务码与 HTTP 状态', () => {
    const error = makeApiError('business', { code: 3008, status: 200, message: '处理中' })
    expect(error.code).toBe(3008)
    expect(error.status).toBe(200)
    expect(error.message).toBe('处理中')
  })

  it('六种 kind 都能构造', () => {
    const kinds = ['network', 'timeout', 'http', 'unauthenticated', 'forbidden', 'business'] as const
    for (const kind of kinds) {
      expect(makeApiError(kind).kind).toBe(kind)
    }
  })
})

describe('fixedClock · 可注入时钟', () => {
  it('两次读取同一时间点,iso 稳定', () => {
    const clock = fixedClock('2026-01-15T10:30:00Z')
    expect(clock.iso()).toBe('2026-01-15T10:30:00.000Z')
    expect(clock.now().getTime()).toBe(clock.now().getTime())
    expect(clock.iso()).toBe(clock.iso())
  })

  it('返回值是新副本,调用方修改不影响后续读取', () => {
    const clock = fixedClock('2026-01-15T10:30:00Z')
    const first = clock.now()
    first.setUTCFullYear(2030)
    expect(clock.now().toISOString()).toBe('2026-01-15T10:30:00.000Z')
  })

  it('非法 ISO 直接抛错,用例不会静默跑在 Invalid Date 上', () => {
    expect(() => fixedClock('not-a-date')).toThrow(/非法时间/)
  })
})

describe('fixedRandom · 可注入随机源', () => {
  it('同 seed 两次得到相同 next 序列与相同 UUID 序列', () => {
    const first = fixedRandom(42)
    const second = fixedRandom(42)
    for (let index = 0; index < 3; index += 1) {
      expect(first.next()).toBe(second.next())
    }
    expect([first.uuid(), first.uuid()]).toEqual([second.uuid(), second.uuid()])
  })

  it('不同 seed 产生不同 UUID', () => {
    expect(fixedRandom(1).uuid()).not.toBe(fixedRandom(2).uuid())
  })

  it('UUID 符合 v4 形态且每次不同', () => {
    const random = fixedRandom(7)
    const first = random.uuid()
    const second = random.uuid()
    expect(first).toMatch(UUID_V4_PATTERN)
    expect(second).toMatch(UUID_V4_PATTERN)
    expect(first).not.toBe(second)
  })

  it('next() 落在 [0, 1)', () => {
    const random = fixedRandom(3)
    for (let index = 0; index < 20; index += 1) {
      const value = random.next()
      expect(value).toBeGreaterThanOrEqual(0)
      expect(value).toBeLessThan(1)
    }
  })
})

describe('stubTransport · 传输桩', () => {
  it('记录调用并交给 handler,不触碰真实 fetch', async () => {
    const transport = stubTransport((call) => jsonResponse({ code: 0, message: 'ok', data: call.url }))
    const response = await transport.fetch('/gateway/health', { method: 'GET' })

    expect(response.status).toBe(200)
    expect(transport.calls).toEqual([{ url: '/gateway/health', init: { method: 'GET' } }])
    expect(transport.lastCall()?.url).toBe('/gateway/health')
    expect(realFetch).not.toHaveBeenCalled()
  })

  it('网络失败由 handler 抛出,不发起真实请求', async () => {
    const transport = stubTransport(() => {
      throw new TypeError('network down')
    })

    await expect(transport.fetch('/acc/wallet/bind', { method: 'POST' })).rejects.toThrow(
      'network down',
    )
    expect(transport.calls).toHaveLength(1)
    expect(realFetch).not.toHaveBeenCalled()
  })

  it('handler 异步失败同样只走桩', async () => {
    const transport = stubTransport(async () => {
      throw new Error('timeout')
    })

    await expect(transport.fetch('/acc/wallet/bind')).rejects.toThrow('timeout')
    expect(realFetch).not.toHaveBeenCalled()
  })

  it('jsonResponse 输出可解析的 JSON 包络', async () => {
    const response = jsonResponse({ code: 3008, message: '处理中' }, 200)
    await expect(response.json()).resolves.toEqual({ code: 3008, message: '处理中' })
  })
})

describe('工厂组合 · 同一用例连续运行两次结果一致', () => {
  const run = (): { key: string; at: string; expiresAt: string } => {
    const clock = fixedClock('2026-01-15T10:30:00Z')
    const random = fixedRandom(2026)
    const ttlMs = 24 * 60 * 60 * 1000
    return {
      key: `wallet-bind:${random.uuid()}`,
      at: clock.iso(),
      // 用 Date 的毫秒加法模拟 TTL 计算,断言两次运行完全一致
      expiresAt: new Date(clock.now().getTime() + ttlMs).toISOString(),
    }
  }

  it('键、时间、有效期断言稳定', () => {
    expect(run()).toEqual(run())
  })

  it('键前缀与长度符合契约(≤ 57)', () => {
    const { key } = run()
    expect(key.startsWith('wallet-bind:')).toBe(true)
    expect(key.length).toBeLessThanOrEqual(57)
  })
})
