import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { request, setTransportAdapter } from './request'
import type { TransportAdapterConfig } from './transport'

/**
 * 幂等键与请求层的接线(openspec/changes/add-frontend-utils tasks 3.3、design.md D7)。
 *
 * 口径:契约声明 `Idempotency-Key` 的 8 个写接口,键必须由意图层给出;传输层不得生成兜底键,
 * 否则每次重试都会换新键,资金类操作会变成第二笔。开发态缺键直接失败,生产态不带键交给后端 1001。
 *
 * 本用例只验证「接线」,不重复 idempotency.test.ts 的键形态/指纹/分类逻辑。
 */

interface RecordedCall {
  url: string
  method: string
  headers: Record<string, unknown>
}

let calls: RecordedCall[] = []

const testAdapter = async (config: TransportAdapterConfig): Promise<{ status: number; data: unknown }> => {
  calls.push({
    url: config.url,
    method: config.method,
    headers: config.headers as unknown as Record<string, unknown>,
  })
  return {
    status: 200,
    data: JSON.stringify({ code: 0, message: 'ok', data: {} }),
  }
}

/** 头名大小写不敏感读取(axios 会把头规范化) */
const headerOf = (name: string): string | undefined => {
  const headers = calls.at(-1)?.headers ?? {}
  const key = Object.keys(headers).find((item) => item.toLowerCase() === name.toLowerCase())
  return key === undefined ? undefined : String(headers[key])
}

beforeEach(() => {
  calls = []
  setTransportAdapter(testAdapter)
})

afterEach(() => {
  setTransportAdapter(null)
})

describe('request · 幂等键接线(D7)', () => {
  it('契约要求的写接口缺意图键:开发态直接失败,且不发出请求', async () => {
    await expect(request('/acc/wallet/bind', { method: 'POST', body: {} })).rejects.toThrow(
      /Idempotency-Key/,
    )
    expect(calls).toHaveLength(0)
  })

  it('契约要求的写接口带显式键:原样透传,不替换', async () => {
    await request('/acc/wallet/bind', {
      method: 'POST',
      body: { channel: 'ALIPAY' },
      idempotencyKey: 'acc.bind:7f3a2b1c-9d8e-4f0a-8b7c-6d5e4f3a2b1c',
    })

    expect(headerOf('Idempotency-Key')).toBe('acc.bind:7f3a2b1c-9d8e-4f0a-8b7c-6d5e4f3a2b1c')
  })

  it('PUT 动态路径同样命中契约表:缺键失败', async () => {
    await expect(
      request('/acc/wallet/bindings/bnd_1001', { method: 'PUT', body: {} }),
    ).rejects.toThrow(/Idempotency-Key/)
    expect(calls).toHaveLength(0)
  })

  it('表外写接口仍按缺省生成键,长度不超过契约上限', async () => {
    await request('/gateway/routes', { method: 'POST', body: {} })

    const key = headerOf('Idempotency-Key')
    expect(key).toBeDefined()
    expect((key as string).length).toBeLessThanOrEqual(64)
  })
})
