import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from './error'
import {
  API_CODE_SUCCESS,
  DEFAULT_TIMEOUT_MS,
  mapCodeToKind,
  renewSession,
  request,
  resolveApiConfig,
  setAuthTokenProvider,
  setSessionExpiredHandler,
  setTransportAdapter,
} from './request'
import type { TransportAdapterConfig } from './transport'

/**
 * 传输层已从 fetch 换成 axios(design.md D1):用例不再桩 `globalThis.fetch`,
 * 而是向 `setTransportAdapter` 注入内存适配器——测的仍是本包的拼装与解释逻辑,
 * 不测 axios 自身;适配器按 axios 的契约(超时 → `ECONNABORTED`、取消 → `ERR_CANCELED`)
 * 给出与真实 xhr 适配器一致的错误码。
 */

interface RecordedCall {
  url: string
  method?: string
  headers: Record<string, unknown>
  data?: string
  timeout?: number
  signal?: AbortSignal
  withCredentials?: boolean
}

type AdapterResult = { status: number; data: unknown }
type Responder = (call: RecordedCall) => AdapterResult | Promise<AdapterResult>

let calls: RecordedCall[] = []
let respond: Responder = () => ({ status: 200, data: envelope(API_CODE_SUCCESS, {}) })

/** 注入的适配器:记录调用后交给当前用例的响应器 */
const testAdapter = async (config: TransportAdapterConfig): Promise<AdapterResult> => {
  const call: RecordedCall = {
    url: config.url,
    method: config.method,
    headers: config.headers as unknown as Record<string, unknown>,
    data: config.data,
    timeout: config.timeout,
    signal: config.signal,
    withCredentials: config.withCredentials,
  }
  calls.push(call)
  return respond(call)
}

/** 头名大小写不敏感读取(axios 会把头规范化) */
const headerOf = (name: string, call: RecordedCall | undefined = calls.at(-1)): string | undefined => {
  if (call === undefined) return undefined
  const key = Object.keys(call.headers).find((item) => item.toLowerCase() === name.toLowerCase())
  return key === undefined ? undefined : String(call.headers[key])
}

const lastCall = (): RecordedCall => calls.at(-1) as RecordedCall
const calledUrl = (): string => lastCall().url

const envelope = (code: number, data: unknown = null, extra: Record<string, unknown> = {}): string =>
  JSON.stringify({ code, message: code === 0 ? 'ok' : '业务失败', data, ...extra })

/** 模拟真实适配器的超时与取消语义:到点拒 `ECONNABORTED`,signal 中止拒 `ERR_CANCELED` */
const hangingResponder: Responder = (call) =>
  new Promise<AdapterResult>((_resolve, reject) => {
    const timer = setTimeout(() => {
      reject(
        Object.assign(new Error(`timeout of ${call.timeout}ms exceeded`), { code: 'ECONNABORTED' }),
      )
    }, call.timeout ?? DEFAULT_TIMEOUT_MS)

    call.signal?.addEventListener('abort', () => {
      clearTimeout(timer)
      reject(Object.assign(new Error('canceled'), { code: 'ERR_CANCELED' }))
    })
  })

beforeEach(() => {
  calls = []
  respond = () => ({ status: 200, data: envelope(API_CODE_SUCCESS, {}) })
  setTransportAdapter(testAdapter)
  setAuthTokenProvider(() => null)
  setSessionExpiredHandler(() => {})
})

afterEach(() => {
  setTransportAdapter(null)
  setAuthTokenProvider(() => null)
  setSessionExpiredHandler(() => {})
  vi.useRealTimers()
})

describe('resolveApiConfig · 环境变量解析', () => {
  it('base URL 去尾斜杠;超时取 VITE_API_TIMEOUT_MS', () => {
    expect(
      resolveApiConfig({ VITE_API_BASE_URL: 'https://gw.example/api/', VITE_API_TIMEOUT_MS: '3000' }),
    ).toEqual({ baseUrl: 'https://gw.example/api', timeoutMs: 3000 })
  })

  it('未配置 base URL 时为空串(走同源相对路径),无尾斜杠时原样保留', () => {
    expect(resolveApiConfig(undefined)).toEqual({ baseUrl: '', timeoutMs: DEFAULT_TIMEOUT_MS })
    expect(resolveApiConfig({ VITE_API_BASE_URL: 'https://gw.example/api' })).toEqual({
      baseUrl: 'https://gw.example/api',
      timeoutMs: DEFAULT_TIMEOUT_MS,
    })
  })

  it('超时为空串 / 非法值 / 非正数时回退 DEFAULT_TIMEOUT_MS', () => {
    for (const raw of ['', '   ', 'abc', '-5', '0']) {
      expect(resolveApiConfig({ VITE_API_TIMEOUT_MS: raw }).timeoutMs).toBe(DEFAULT_TIMEOUT_MS)
    }
  })
})

describe('request · 基础拼装', () => {
  it('GET 拼接路径与默认头,未注入令牌时不带 Authorization', async () => {
    respond = () => ({ status: 200, data: envelope(API_CODE_SUCCESS, { status: 'UP' }) })

    await expect(request<{ status: string }>('/gateway/health')).resolves.toEqual({ status: 'UP' })

    expect(calledUrl()).toBe('/gateway/health')
    // axios 会把方法名规范化成小写,断言按大小写无关比较(语义仍是 GET)
    expect(String(lastCall().method).toUpperCase()).toBe('GET')
    expect(headerOf('Authorization')).toBeUndefined()
    expect(headerOf('Accept')).toBe('application/json')
  })

  it('注入令牌后带 Bearer 鉴权头;POST body 序列化并带 Content-Type', async () => {
    setAuthTokenProvider(() => 'tk-123')
    respond = () => ({ status: 200, data: envelope(API_CODE_SUCCESS, {}) })

    await request('/gateway/routes', { method: 'POST', body: { id: 1 } })

    expect(headerOf('Authorization')).toBe('Bearer tk-123')
    expect(headerOf('Content-Type')).toBe('application/json')
    expect(lastCall().data).toBe('{"id":1}')
  })

  it('令牌为空字符串或 provider 抛异常时都不带鉴权头', async () => {
    setAuthTokenProvider(() => '')
    await request('/gateway/health')
    expect(headerOf('Authorization')).toBeUndefined()

    setAuthTokenProvider(() => {
      throw new Error('令牌源不可用')
    })
    await request('/gateway/health')
    expect(headerOf('Authorization')).toBeUndefined()
  })

  it('query 跳过 null/undefined,全空时不追加问号', async () => {
    await request('/gateway/routes', { query: { id: 1, weight: undefined, name: null } })
    expect(calledUrl()).toBe('/gateway/routes?id=1')

    await request('/gateway/routes', { query: { weight: undefined } })
    expect(calledUrl()).toBe('/gateway/routes')

    await request('/gateway/routes')
    expect(calledUrl()).toBe('/gateway/routes')
  })

  it('URLSearchParams 不可用时 query 序列化结果仍与正常环境一致(含中文/空格/斜杠/数组/对象)', async () => {
    const query = {
      keyword: '米饭 1/2',
      empty: '',
      flag: false,
      zero: 0,
      skip: undefined,
      missing: null,
      tags: ['a', 'b'],
      meta: { k: 'v' },
    } as unknown as Record<string, string | number | boolean | null | undefined>
    const expectedUrl =
      '/gateway/routes?keyword=%E7%B1%B3%E9%A5%AD+1%2F2&empty=&flag=false&zero=0&tags=a%2Cb&meta=%5Bobject+Object%5D'

    await request('/gateway/routes', { query })
    expect(calledUrl()).toBe(expectedUrl)

    const globalWithURLSearchParams = globalThis as unknown as { URLSearchParams?: unknown }
    const originalURLSearchParams = globalWithURLSearchParams.URLSearchParams
    try {
      globalWithURLSearchParams.URLSearchParams = undefined
      await request('/gateway/routes', { query })
      expect(calledUrl()).toBe(expectedUrl)
    } finally {
      globalWithURLSearchParams.URLSearchParams = originalURLSearchParams
    }
  })

  it('超时缺省取 DEFAULT_TIMEOUT_MS,可按请求覆盖', async () => {
    await request('/gateway/health')
    expect(lastCall().timeout).toBe(DEFAULT_TIMEOUT_MS)

    await request('/gateway/health', { timeoutMs: 3000 })
    expect(lastCall().timeout).toBe(3000)
  })
})

describe('request · 链路标识与幂等键', () => {
  it('每个请求自动带符合契约格式的 X-Request-Id,并可被调用方覆盖', async () => {
    await request('/gateway/health')

    const generated = headerOf('X-Request-Id')
    expect(generated).toMatch(/^[A-Za-z0-9._-]+$/)
    expect((generated as string).length).toBeLessThanOrEqual(64)

    await request('/gateway/health')
    expect(headerOf('X-Request-Id')).not.toBe(generated)

    await request('/gateway/health', { headers: { 'X-Request-Id': 'caller-supplied-id' } })
    expect(headerOf('X-Request-Id')).toBe('caller-supplied-id')
  })

  it('业务失败时 ApiError.traceId 取响应信封的 traceId', async () => {
    respond = () => ({ status: 200, data: envelope(5000, null, { traceId: 'trace-abc' }) })

    const error = (await request('/gateway/health').catch((caught: unknown) => caught)) as ApiError

    expect(error).toBeInstanceOf(ApiError)
    expect(error.traceId).toBe('trace-abc')
    expect(headerOf('X-Request-Id')).toMatch(/^[A-Za-z0-9._-]+$/)
  })

  it('写操作自动带 Idempotency-Key(≤64),读操作不带,调用方可显式指定', async () => {
    await request('/gateway/routes', { method: 'POST', body: { id: 1 } })
    const first = headerOf('Idempotency-Key') as string
    expect(first).toMatch(/^[A-Za-z0-9._-]+$/)
    expect(first.length).toBeLessThanOrEqual(64)

    await request('/gateway/routes', { method: 'POST', body: { id: 1 } })
    expect(headerOf('Idempotency-Key')).not.toBe(first)

    await request('/gateway/health')
    expect(headerOf('Idempotency-Key')).toBeUndefined()

    await request('/gateway/routes', { method: 'POST', body: {}, idempotencyKey: 'fixed-key-1' })
    expect(headerOf('Idempotency-Key')).toBe('fixed-key-1')
  })
})

describe('request · 业务码映射', () => {
  it('mapCodeToKind:2001 / 2002 / 2003 / 2004 / 3008 各归其类,其余为业务错误', () => {
    expect(mapCodeToKind(2001)).toBe('unauthenticated')
    expect(mapCodeToKind(2002)).toBe('forbidden')
    expect(mapCodeToKind(2003)).toBe('mfa-required')
    expect(mapCodeToKind(2004)).toBe('rate-limited')
    expect(mapCodeToKind(3008)).toBe('idempotency-conflict')
    expect(mapCodeToKind(5000)).toBe('business')
    expect(mapCodeToKind(1001)).toBe('business')
  })

  it('包络 code=2001 映射为 unauthenticated', async () => {
    respond = () => ({ status: 200, data: envelope(2001) })

    await expect(request('/gateway/health')).rejects.toMatchObject({
      name: 'ApiError',
      kind: 'unauthenticated',
      code: 2001,
      status: 200,
    })
  })

  it('包络 code=2002 映射为 forbidden 并保留 traceId', async () => {
    respond = () => ({ status: 403, data: envelope(2002, null, { traceId: 'trace-1' }) })

    const error = await request('/gateway/health').catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ kind: 'forbidden', code: 2002, traceId: 'trace-1' })
  })

  it('包络 code=5000 映射为 business', async () => {
    respond = () => ({ status: 200, data: envelope(5000) })

    await expect(request('/gateway/health')).rejects.toMatchObject({
      kind: 'business',
      code: 5000,
      message: '业务失败',
    })
  })

  it('包络 code=0 但 HTTP 非 2xx 时归为 http 错误', async () => {
    respond = () => ({ status: 500, data: envelope(API_CODE_SUCCESS, null) })

    await expect(request('/gateway/health')).rejects.toMatchObject({ kind: 'http', status: 500 })
  })

  it('429 + 2004 与 503 + 5003 仍按信封判定业务码(HTTP 状态不抢先)', async () => {
    respond = () => ({ status: 429, data: envelope(2004, null, { traceId: 't-429' }) })
    await expect(request('/gateway/health')).rejects.toMatchObject({
      kind: 'rate-limited',
      code: 2004,
      status: 429,
      traceId: 't-429',
    })

    respond = () => ({ status: 503, data: envelope(5003) })
    await expect(request('/gateway/health')).rejects.toMatchObject({
      kind: 'business',
      code: 5003,
      status: 503,
    })
  })

  it('2003 需二次鉴权、3008 幂等冲突各自成类,且 3008 不触发重放', async () => {
    respond = () => ({ status: 200, data: envelope(2003) })
    await expect(request('/gateway/health')).rejects.toMatchObject({
      kind: 'mfa-required',
      code: 2003,
    })

    calls = []
    respond = () => ({ status: 200, data: envelope(3008) })
    await expect(request('/gateway/routes', { method: 'POST', body: {} })).rejects.toMatchObject({
      kind: 'idempotency-conflict',
      code: 3008,
    })
    expect(calls).toHaveLength(1)
  })
})

describe('request · 非包络响应', () => {
  it('非包络且 HTTP 非 2xx 时归为 http 错误', async () => {
    respond = () => ({ status: 503, data: JSON.stringify({ status: 'DOWN' }) })

    await expect(request('/gateway/health')).rejects.toMatchObject({ kind: 'http', status: 503 })
  })

  it('非包络的 2xx 响应直接返回原始响应体(网关运维接口不套包络)', async () => {
    respond = () => ({ status: 200, data: { status: 'UP', redis: 'up' } })

    await expect(request<{ status: string }>('/gateway/health')).resolves.toEqual({
      status: 'UP',
      redis: 'up',
    })
  })

  it('204 / 非法 JSON / JSON null 都不视为包络', async () => {
    respond = () => ({ status: 204, data: '' })
    await expect(request('/gateway/health')).resolves.toBeUndefined()

    respond = () => ({ status: 200, data: '   ' })
    await expect(request('/gateway/health')).resolves.toBeUndefined()

    respond = () => ({ status: 200, data: '<html>oops</html>' })
    await expect(request('/gateway/health')).resolves.toBeUndefined()

    respond = () => ({ status: 200, data: 'null' })
    await expect(request('/gateway/health')).resolves.toBeNull()

    respond = () => ({ status: 200, data: JSON.stringify({ code: 'not-a-number' }) })
    await expect(request('/gateway/health')).resolves.toEqual({ code: 'not-a-number' })
  })
})

describe('request · 超时、取消与网络异常', () => {
  it('缺省超时到点后按 timeout 报错,并清理定时器', async () => {
    vi.useFakeTimers()
    respond = hangingResponder

    const pending = request('/gateway/health')
    const assertion = expect(pending).rejects.toMatchObject({ kind: 'timeout' })
    await vi.advanceTimersByTimeAsync(DEFAULT_TIMEOUT_MS)
    await assertion

    expect(vi.getTimerCount()).toBe(0)
  })

  it('options.timeoutMs 覆盖缺省超时', async () => {
    vi.useFakeTimers()
    respond = hangingResponder

    const pending = request('/gateway/health', { timeoutMs: 3000 })
    const assertion = expect(pending).rejects.toMatchObject({ kind: 'timeout' })

    await vi.advanceTimersByTimeAsync(2999)
    await Promise.resolve()
    await vi.advanceTimersByTimeAsync(1)
    await assertion
  })

  it('适配器抛异常时归为 network 错误', async () => {
    respond = () => {
      throw new TypeError('Failed to fetch')
    }

    await expect(request('/gateway/health')).rejects.toMatchObject({
      kind: 'network',
      message: '网络异常,请检查网络后重试',
    })
  })

  it('外部 signal 取消时归为 network 错误并保留原因', async () => {
    const outer = new AbortController()
    respond = hangingResponder

    const pending = request('/gateway/health', { signal: outer.signal })
    const assertion = expect(pending).rejects.toMatchObject({
      kind: 'network',
      message: '请求已取消',
    })
    outer.abort()
    await assertion

    expect(outer.signal.aborted).toBe(true)
  })
})

describe('request · 令牌换发单飞', () => {
  /** 未换发前一律 2001;换发端点返回新令牌;带新令牌的重放一律成功 */
  const refreshAwareResponder =
    (state: { refresh: number }): Responder =>
    (call) => {
      if (call.url.endsWith('/acc/auth/refresh')) {
        state.refresh += 1
        return { status: 200, data: envelope(API_CODE_SUCCESS, { accessToken: 'tk-new' }) }
      }
      return headerOf('Authorization', call) === 'Bearer tk-new'
        ? { status: 200, data: envelope(API_CODE_SUCCESS, { ok: true }) }
        : { status: 200, data: envelope(2001) }
    }

  it('并发 3 个 401 只换发一次,三者都用新令牌重放成功且复用同一幂等键', async () => {
    const state = { refresh: 0 }
    respond = refreshAwareResponder(state)

    const results = await Promise.all([
      request('/acc/wallet/flows', { method: 'POST', body: { a: 1 }, idempotencyKey: 'key-1' }),
      request('/acc/wallet/flows', { method: 'POST', body: { a: 1 }, idempotencyKey: 'key-1' }),
      request('/acc/wallet/flows', { method: 'POST', body: { a: 1 }, idempotencyKey: 'key-1' }),
    ])

    expect(state.refresh).toBe(1)
    expect(results).toEqual([{ ok: true }, { ok: true }, { ok: true }])

    const replays = calls.filter((call) => headerOf('Authorization', call) === 'Bearer tk-new')
    expect(replays).toHaveLength(3)
    for (const replay of replays) {
      expect(headerOf('Idempotency-Key', replay)).toBe('key-1')
    }

    const refreshCall = calls.find((call) => call.url.endsWith('/acc/auth/refresh'))
    expect(refreshCall?.withCredentials).toBe(true)
  })

  it('换发被拒时通知会话失效,不循环重试', async () => {
    const expired = vi.fn()
    setSessionExpiredHandler(expired)
    respond = () => ({ status: 200, data: envelope(2001) })

    await expect(request('/acc/wallet/flows')).rejects.toMatchObject({ kind: 'unauthenticated' })

    expect(expired).toHaveBeenCalledTimes(1)
    // 1 次原请求 + 1 次换发;不再有第二次原请求
    expect(calls).toHaveLength(2)
    expect(calls[1].url.endsWith('/acc/auth/refresh')).toBe(true)
  })

  it('/acc/auth/* 自身不触发换发(登录失败不应换发)', async () => {
    respond = () => ({ status: 200, data: envelope(2001) })

    await expect(request('/acc/auth/login', { method: 'POST', body: {} })).rejects.toMatchObject({
      kind: 'unauthenticated',
    })

    expect(calls).toHaveLength(1)
  })
})

describe('renewSession · 启动期主动换发', () => {
  const refreshReturnsToken: Responder = (call) =>
    call.url.endsWith('/acc/auth/refresh')
      ? {
          status: 200,
          data: envelope(API_CODE_SUCCESS, {
            accessToken: 'tk-start',
            expiresIn: 900,
            accountId: 'acc_1001',
            role: 'MERCHANT',
          }),
        }
      : headerOf('Authorization', call) === 'Bearer tk-start'
        ? { status: 200, data: envelope(API_CODE_SUCCESS, { ok: true }) }
        : { status: 200, data: envelope(2001) }

  it('换发成功返回 renewed 与会话材料,并让后续请求直接带上新令牌', async () => {
    respond = refreshReturnsToken

    const result = await renewSession()
    expect(result.outcome).toBe('renewed')
    expect(result.session).toEqual({
      accessToken: 'tk-start',
      expiresIn: 900,
      accountId: 'acc_1001',
      role: 'MERCHANT',
    })

    await request('/acc/profile/me')
    expect(headerOf('Authorization')).toBe('Bearer tk-start')
  })

  it('凭据被拒(401 + 2001)返回 rejected:不抛异常、不通知会话失效', async () => {
    const expired = vi.fn()
    setSessionExpiredHandler(expired)
    respond = () => ({ status: 401, data: envelope(2001) })

    await expect(renewSession()).resolves.toEqual({ outcome: 'rejected', session: null })

    expect(calls).toHaveLength(1)
    expect(expired).not.toHaveBeenCalled()
  })

  it('传输异常返回 error,与「凭据被拒」可区分', async () => {
    respond = () => {
      throw new TypeError('Failed to fetch')
    }

    await expect(renewSession()).resolves.toEqual({ outcome: 'error', session: null })
  })

  it('超时取传入值,未传时回落到配置值', async () => {
    respond = refreshReturnsToken

    await renewSession({ timeoutMs: 3000 })
    expect(lastCall().url.endsWith('/acc/auth/refresh')).toBe(true)
    expect(lastCall().timeout).toBe(3000)

    await renewSession()
    expect(lastCall().timeout).toBe(DEFAULT_TIMEOUT_MS)
  })

  it('与业务请求的 401 换发并发时只发一次,两条路径拿到同一结论', async () => {
    let release = (): void => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    let refreshCount = 0

    respond = async (call) => {
      if (call.url.endsWith('/acc/auth/refresh')) {
        refreshCount += 1
        await gate
        return { status: 200, data: envelope(API_CODE_SUCCESS, { accessToken: 'tk-new' }) }
      }
      return headerOf('Authorization', call) === 'Bearer tk-new'
        ? { status: 200, data: envelope(API_CODE_SUCCESS, { ok: true }) }
        : { status: 200, data: envelope(2001) }
    }

    const startup = renewSession()
    const business = request<{ ok: boolean }>('/acc/profile/me')
    // 让业务请求先撞上 2001 并入在途换发,再放行换发响应
    await new Promise((resolve) => setTimeout(resolve, 10))
    release()

    await expect(startup).resolves.toMatchObject({ outcome: 'renewed', session: { accessToken: 'tk-new' } })
    await expect(business).resolves.toEqual({ ok: true })
    expect(refreshCount).toBe(1)
  })
})
