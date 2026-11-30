import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TransportError } from '@minsheng/api-client/src/transport'
import type { TransportAdapterConfig } from '@minsheng/api-client/src/transport'
import { createUniTransportAdapter } from './transport'
import { installFakeUni, uninstallFakeUni } from './test-utils/fake-uni'
import { setRequestLogger } from './logger'
import type { RequestLogEntry } from './logger'

/** 一次典型业务请求的适配器入参(`request.ts` 拼好的形态) */
const baseConfig = (overrides: Partial<TransportAdapterConfig> = {}): TransportAdapterConfig => ({
  url: 'https://gateway.example.com/api/cred/redblack?type=red&listType=shop',
  method: 'GET',
  headers: { Accept: 'application/json', Authorization: 'Bearer access-token-1' },
  timeout: 15000,
  ...overrides,
})

/** 取传输层失败对象,避免每个用例重复写 catch 样板 */
const captureTransportError = async (run: Promise<unknown>): Promise<TransportError> => {
  try {
    await run
  } catch (error) {
    if (error instanceof TransportError) return error
    throw error
  }
  throw new Error('期望传输失败,但请求成功了')
}

beforeEach(() => {
  // 静音默认日志,仅「记录响应日志」用例注入自己的 spy
  setRequestLogger(() => {})
})

afterEach(() => {
  uninstallFakeUni()
  setRequestLogger(null)
})

describe('小程序传输适配器', () => {
  it('把 URL、方法、头、请求体与超时原样交给 uni.request,并回传状态与响应体', async () => {
    const fake = installFakeUni(() => ({
      statusCode: 200,
      data: { code: 0, message: 'ok', data: { items: [] }, traceId: 'trace-1' },
    }))
    const adapter = createUniTransportAdapter()

    const result = await adapter(baseConfig({ method: 'post', data: '{"keyword":"店"}' }))

    expect(fake.calls).toHaveLength(1)
    expect(fake.calls[0]?.url).toBe(
      'https://gateway.example.com/api/cred/redblack?type=red&listType=shop',
    )
    expect(fake.calls[0]?.method).toBe('POST')
    expect(fake.calls[0]?.header.Authorization).toBe('Bearer access-token-1')
    expect(fake.calls[0]?.data).toBe('{"keyword":"店"}')
    expect(fake.calls[0]?.timeout).toBe(15000)
    expect(result).toEqual({
      status: 200,
      data: { code: 0, message: 'ok', data: { items: [] }, traceId: 'trace-1' },
    })
  })

  it('非 2xx 不在传输层归一成错误,原样交给既有信封解析', async () => {
    const fake = installFakeUni(() => ({
      statusCode: 403,
      data: { code: 2002, message: '无权访问该店铺', traceId: 'trace-403' },
    }))
    const adapter = createUniTransportAdapter()

    const result = await adapter(baseConfig())

    expect(fake.calls).toHaveLength(1)
    expect(result.status).toBe(403)
    expect(result.data).toEqual({ code: 2002, message: '无权访问该店铺', traceId: 'trace-403' })
  })

  it('响应体为 JSON 文本时按信封解析,无法解析的文本按无响应体处理', async () => {
    const adapter = createUniTransportAdapter()

    installFakeUni(() => ({
      statusCode: 200,
      data: '{"code":0,"message":"ok","data":{}}',
    }))
    const parsed = await adapter(baseConfig())
    expect(parsed.data).toEqual({ code: 0, message: 'ok', data: {} })

    installFakeUni(() => ({ statusCode: 500, data: '<html>oops</html>' }))
    const unparsed = await adapter(baseConfig())
    expect(unparsed.status).toBe(500)
    expect(unparsed.data).toBeUndefined()
  })

  it('fail 回调归一为 network 类传输错误', async () => {
    installFakeUni(() => ({ fail: 'request:fail' }))
    const adapter = createUniTransportAdapter()

    const error = await captureTransportError(adapter(baseConfig()))

    expect(error.kind).toBe('network')
  })

  it('errMsg 含 timeout 时归一为 timeout,与普通网络失败可区分', async () => {
    installFakeUni(() => ({ fail: 'request:fail timeout' }))
    const adapter = createUniTransportAdapter()

    const error = await captureTransportError(adapter(baseConfig()))

    expect(error.kind).toBe('timeout')
  })

  it('取消信号触发时归一为 cancelled,并中止在途请求', async () => {
    const fake = installFakeUni(() => ({ statusCode: 200, data: { code: 0 } }))
    const adapter = createUniTransportAdapter()
    const controller = new AbortController()

    const pending = adapter(baseConfig({ signal: controller.signal }))
    controller.abort()

    const error = await captureTransportError(pending)
    expect(error.kind).toBe('cancelled')
    expect(fake.calls).toHaveLength(1)
  })

  it('记录响应日志:只含路径、状态码与信封 traceId', async () => {
    const entries: RequestLogEntry[] = []
    setRequestLogger((entry) => entries.push(entry))
    installFakeUni(() => ({
      statusCode: 200,
      data: { code: 0, message: 'ok', data: {}, traceId: 'trace-abc' },
    }))
    const adapter = createUniTransportAdapter()

    await adapter(baseConfig())

    expect(entries).toHaveLength(1)
    expect(entries[0]).toEqual({ path: '/api/cred/redblack', status: 200, traceId: 'trace-abc' })
    expect(Object.keys(entries[0] ?? {})).toEqual(['path', 'status', 'traceId'])
    expect(JSON.stringify(entries)).not.toContain('access-token-1')
  })

  it('默认日志实现只输出路径、状态码与 traceId,不输出令牌', async () => {
    setRequestLogger(null)
    const info = vi.spyOn(console, 'info').mockImplementation(() => {})
    installFakeUni(() => ({
      statusCode: 200,
      data: { code: 0, message: 'ok', data: {}, traceId: 'trace-default' },
    }))

    let printed = ''
    try {
      await createUniTransportAdapter()(baseConfig())
      printed = info.mock.calls.flat().join(' ')
    } finally {
      info.mockRestore()
    }

    expect(printed).toContain('/api/cred/redblack')
    expect(printed).toContain('200')
    expect(printed).toContain('trace-default')
    expect(printed).not.toContain('access-token-1')
  })

  it('浏览器换发端点不真实下发,改由换发钩子返回新令牌', async () => {
    const fake = installFakeUni(() => ({ statusCode: 500, data: { code: 0 } }))
    const adapter = createUniTransportAdapter({ refreshAccessToken: async () => 'new-token' })

    const result = await adapter(
      baseConfig({ url: 'https://gateway.example.com/api/acc/auth/refresh', method: 'POST' }),
    )

    expect(fake.calls).toHaveLength(0)
    expect(result).toEqual({ status: 200, data: { code: 0, message: 'ok', data: { accessToken: 'new-token' } } })
  })

  it('换发钩子缺失或返回 null 时回业务码 2001 的失败信封', async () => {
    const fake = installFakeUni(() => ({ statusCode: 500, data: { code: 0 } }))
    const refreshUrl = 'https://gateway.example.com/api/acc/auth/refresh'

    const missing = await createUniTransportAdapter()(baseConfig({ url: refreshUrl, method: 'POST' }))
    expect((missing.data as { code: number }).code).toBe(2001)

    const rejected = await createUniTransportAdapter({ refreshAccessToken: async () => null })(
      baseConfig({ url: refreshUrl, method: 'POST' }),
    )
    expect((rejected.data as { code: number }).code).toBe(2001)
    expect(fake.calls).toHaveLength(0)
  })

  it('小程序换发端点与浏览器换发端点同名前缀时不误判', async () => {
    const fake = installFakeUni(() => ({ statusCode: 200, data: { code: 0, message: 'ok' } }))
    const adapter = createUniTransportAdapter({ refreshAccessToken: async () => 'new-token' })

    await adapter(
      baseConfig({
        url: 'https://gateway.example.com/api/acc/auth/miniprogram/refresh',
        method: 'POST',
      }),
    )

    expect(fake.calls).toHaveLength(1)
  })

  it('运行时未注入 uni 时按网络类传输失败处理', async () => {
    uninstallFakeUni()
    const adapter = createUniTransportAdapter()

    const error = await captureTransportError(adapter(baseConfig()))

    expect(error.kind).toBe('network')
  })

  it('发出前信号已取消时不调用 uni.request', async () => {
    const fake = installFakeUni(() => ({ statusCode: 200, data: { code: 0 } }))
    const controller = new AbortController()
    controller.abort()

    const error = await captureTransportError(
      createUniTransportAdapter()(baseConfig({ signal: controller.signal })),
    )

    expect(error.kind).toBe('cancelled')
    expect(fake.calls).toHaveLength(0)
  })
})
