import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@minsheng/api-client'
import {
  configureSessionHooks,
  describeRequestError,
  installMiniProgramTransport,
  request,
  setRequestLogger,
} from './index'
import type { RequestLogEntry } from './logger'
import { installFakeUni, uninstallFakeUni } from './test-utils/fake-uni'

/** 收集请求失败对象,避免每个用例重复写 catch 样板 */
const captureApiError = async (run: () => Promise<unknown>): Promise<ApiError> => {
  try {
    await run()
  } catch (error) {
    if (error instanceof ApiError) return error
    throw error
  }
  throw new Error('期望请求失败,但成功了')
}

/** 成功信封(业务码 0) */
const successEnvelope = (data: unknown, traceId = 'trace-ok') => ({
  statusCode: 200,
  data: { code: 0, message: 'ok', data, traceId },
})

beforeEach(() => {
  // 静音默认日志,再用例按需注入 spy
  setRequestLogger(() => {})
  configureSessionHooks({ getAccessToken: null, refreshToken: null, onUnauthorized: null })
  installMiniProgramTransport()
})

afterEach(() => {
  uninstallFakeUni()
  setRequestLogger(null)
  configureSessionHooks({ getAccessToken: null, refreshToken: null, onUnauthorized: null })
})

describe('统一请求出口:鉴权与链路标识', () => {
  it('已登录时请求头带 Authorization,并由适配器写进 uni.request 的 header', async () => {
    configureSessionHooks({ getAccessToken: () => 'access-token-1' })
    const fake = installFakeUni(() => successEnvelope({ items: [] }))

    const data = await request<{ items: unknown[] }>('/cred/redblack')

    expect(data).toEqual({ items: [] })
    expect(fake.calls).toHaveLength(1)
    expect(fake.calls[0]?.header.Authorization).toBe('Bearer access-token-1')
    expect(fake.calls[0]?.url).toBe('/cred/redblack')
  })

  it('未登录时请求头不带 Authorization', async () => {
    const fake = installFakeUni(() => successEnvelope({ items: [] }))

    await request('/cred/redblack')

    expect(fake.calls[0]?.header.Authorization).toBeUndefined()
  })

  it('响应信封 traceId 交给日志出口,且日志中不含访问令牌', async () => {
    const logged: RequestLogEntry[] = []
    setRequestLogger((entry) => logged.push(entry))
    configureSessionHooks({ getAccessToken: () => 'secret-access-token' })
    installFakeUni(() => successEnvelope({ id: 1 }, 'trace-xyz'))

    await request('/prod/items/1')

    expect(logged).toEqual([{ path: '/prod/items/1', status: 200, traceId: 'trace-xyz' }])
    expect(JSON.stringify(logged)).not.toContain('secret-access-token')
  })
})

describe('统一请求出口:错误归一', () => {
  it('HTTP 200 + 业务码非成功:归一为既有业务错误,码与文案来自信封', async () => {
    installFakeUni(() => ({
      statusCode: 200,
      data: { code: 2002, message: '无权访问该店铺', traceId: 'trace-biz' },
    }))

    const error = await captureApiError(() => request('/cred/redblack'))

    expect(error).toBeInstanceOf(ApiError)
    expect(error.kind).toBe('forbidden')
    expect(error.code).toBe(2002)
    expect(error.status).toBe(200)
    expect(error.message).toBe('无权访问该店铺')
    expect(error.traceId).toBe('trace-biz')
  })

  it('HTTP 500 归一为 HTTP 类错误,文案可读且带状态码', async () => {
    installFakeUni(() => ({ statusCode: 500, data: '<html>oops</html>' }))

    const error = await captureApiError(() => request('/cred/redblack'))

    expect(error).toBeInstanceOf(ApiError)
    expect(error.kind).toBe('http')
    expect(error.status).toBe(500)
    expect(error.message).toBe('请求失败(HTTP 500)')
  })

  it('403 + 2002 归一为无权限错误,并保留 HTTP 状态', async () => {
    installFakeUni(() => ({
      statusCode: 403,
      data: { code: 2002, message: '无权访问该店铺', traceId: 'trace-403' },
    }))

    const error = await captureApiError(() => request('/cred/redblack'))

    expect(error.kind).toBe('forbidden')
    expect(error.code).toBe(2002)
    expect(error.status).toBe(403)
  })

  it('网络失败归一为网络类错误,与业务错误可区分', async () => {
    installFakeUni(() => ({ fail: 'request:fail' }))

    const error = await captureApiError(() => request('/cred/redblack'))

    expect(error).toBeInstanceOf(ApiError)
    expect(error.kind).toBe('network')
    expect(error.kind).not.toBe('business')
    expect(error.code).toBeUndefined()
  })
})

describe('统一请求出口:未认证与限流文案分流', () => {
  it('401 + 2001 与 429 + 2004 呈现不同文案,各自命中语义', async () => {
    installFakeUni(() => ({
      statusCode: 401,
      data: { code: 2001, message: '未认证', traceId: 'trace-401' },
    }))
    const unauthenticated = describeRequestError(
      await captureApiError(() => request('/prod/items/1')),
    )

    installFakeUni(() => ({
      statusCode: 429,
      data: { code: 2004, message: '限流', traceId: 'trace-429' },
    }))
    const rateLimited = describeRequestError(await captureApiError(() => request('/prod/items/1')))

    expect(unauthenticated.message).not.toBe(rateLimited.message)
    expect(unauthenticated.message).toContain('重新登录')
    expect(rateLimited.message).toContain('操作过于频繁')
    expect(rateLimited.message).toContain('请稍后再试')
    expect(unauthenticated.kind).toBe('unauthenticated')
    expect(rateLimited.kind).toBe('rate-limited')
  })
})

describe('统一请求出口:静默换发一次', () => {
  it('401 + 2001 时先换发,成功后用新令牌重试一次,总共只发两次请求', async () => {
    const refreshToken = vi.fn(async () => 'new-token')
    const onUnauthorized = vi.fn()
    configureSessionHooks({
      getAccessToken: () => 'old-token',
      refreshToken,
      onUnauthorized,
    })
    const fake = installFakeUni((_call, attempt) =>
      attempt === 0
        ? { statusCode: 401, data: { code: 2001, message: '访问令牌过期', traceId: 'trace-old' } }
        : successEnvelope({ id: 1 }, 'trace-new'),
    )

    const data = await request<{ id: number }>('/prod/items/1')

    expect(data).toEqual({ id: 1 })
    expect(refreshToken).toHaveBeenCalledTimes(1)
    expect(onUnauthorized).not.toHaveBeenCalled()
    // 两次:原请求 + 重试;浏览器换发端点不会真实下发
    expect(fake.calls).toHaveLength(2)
    expect(fake.calls[0]?.header.Authorization).toBe('Bearer old-token')
    expect(fake.calls[1]?.header.Authorization).toBe('Bearer new-token')
  })

  it('换发返回 false 时调 onUnauthorized 且不重试', async () => {
    const refreshToken = vi.fn(() => false as const)
    const onUnauthorized = vi.fn()
    configureSessionHooks({
      getAccessToken: () => 'old-token',
      refreshToken,
      onUnauthorized,
    })
    const fake = installFakeUni(() => ({
      statusCode: 401,
      data: { code: 2001, message: '访问令牌过期' },
    }))

    const error = await captureApiError(() => request('/prod/items/1'))

    expect(error.kind).toBe('unauthenticated')
    expect(refreshToken).toHaveBeenCalledTimes(1)
    expect(onUnauthorized).toHaveBeenCalledTimes(1)
    expect(fake.calls).toHaveLength(1)
  })

  it('未注入 refreshToken 时直接调 onUnauthorized,不发第二次请求', async () => {
    const onUnauthorized = vi.fn()
    configureSessionHooks({ getAccessToken: () => 'old-token', onUnauthorized })
    const fake = installFakeUni(() => ({
      statusCode: 401,
      data: { code: 2001, message: '访问令牌过期' },
    }))

    await captureApiError(() => request('/prod/items/1'))

    expect(onUnauthorized).toHaveBeenCalledTimes(1)
    expect(fake.calls).toHaveLength(1)
  })

  it('鉴权端点自身的 401 不触发换发,避免递归', async () => {
    const refreshToken = vi.fn(async () => 'new-token')
    configureSessionHooks({ getAccessToken: () => 'old-token', refreshToken })
    const fake = installFakeUni(() => ({
      statusCode: 401,
      data: { code: 2001, message: '登录失败' },
    }))

    const error = await captureApiError(() => request('/acc/auth/miniprogram/login'))

    expect(error.kind).toBe('unauthenticated')
    expect(refreshToken).not.toHaveBeenCalled()
    expect(fake.calls).toHaveLength(1)
  })
})
