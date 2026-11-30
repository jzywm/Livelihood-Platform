import { describe, expect, it } from 'vitest'
import { ApiError } from '@minsheng/api-client'
import type { ApiErrorInit } from '@minsheng/api-client'
import {
  describeRequestError,
  RATE_LIMITED_MESSAGE,
  UNAUTHENTICATED_MESSAGE,
} from './errors'

const apiError = (message: string, init: ApiErrorInit): ApiError => new ApiError(message, init)

describe('请求错误文案映射', () => {
  it('401 + 2001 归为未认证,呈现「重新登录」动作', () => {
    const copy = describeRequestError(
      apiError('未认证', { kind: 'unauthenticated', code: 2001, status: 401 }),
    )

    expect(copy.kind).toBe('unauthenticated')
    expect(copy.message).toBe(UNAUTHENTICATED_MESSAGE)
    expect(copy.message).toContain('重新登录')
    expect(copy.action).toBe('重新登录')
  })

  it('429 + 2004 归为限流,呈现「操作过于频繁，请稍后再试」', () => {
    const copy = describeRequestError(
      apiError('限流', { kind: 'rate-limited', code: 2004, status: 429 }),
    )

    expect(copy.kind).toBe('rate-limited')
    expect(copy.message).toBe(RATE_LIMITED_MESSAGE)
    expect(copy.message).toBe('操作过于频繁，请稍后再试')
    expect(copy.action).toBeNull()
  })

  it('未认证与限流的文案互不相等', () => {
    const unauthenticated = describeRequestError(
      apiError('未认证', { kind: 'unauthenticated', code: 2001 }),
    )
    const rateLimited = describeRequestError(
      apiError('限流', { kind: 'rate-limited', code: 2004 }),
    )

    expect(unauthenticated.message).not.toBe(rateLimited.message)
  })

  it('2002 无权限沿用服务端文案,不改写', () => {
    const copy = describeRequestError(
      apiError('无权访问该店铺', { kind: 'forbidden', code: 2002, status: 403 }),
    )

    expect(copy.kind).toBe('forbidden')
    expect(copy.message).toBe('无权访问该店铺')
  })

  it('HTTP 与传输类错误沿用既有请求层文案', () => {
    expect(describeRequestError(apiError('请求失败(HTTP 500)', { kind: 'http', status: 500 })).message).toBe(
      '请求失败(HTTP 500)',
    )
    expect(
      describeRequestError(apiError('网络异常,请检查网络后重试', { kind: 'network' })).message,
    ).toBe('网络异常,请检查网络后重试')
    expect(
      describeRequestError(apiError('请求超时,请稍后重试', { kind: 'timeout' })).message,
    ).toBe('请求超时,请稍后重试')
  })

  it('其余业务错误沿用服务端 message', () => {
    const copy = describeRequestError(apiError('店铺不存在', { kind: 'business', code: 3006, status: 404 }))

    expect(copy.kind).toBe('business')
    expect(copy.message).toBe('店铺不存在')
  })

  it('非 ApiError 的意外异常走兜底文案', () => {
    const copy = describeRequestError(new Error('boom'))

    expect(copy.kind).toBe('business')
    expect(copy.action).toBe('重试')
    expect(copy.message).not.toContain('boom')
  })
})
