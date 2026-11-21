import { describe, expect, it } from 'vitest'
import { ApiError } from './error'
import { request } from './request'
import {
  fromError,
  toEmpty,
  toError,
  toForbidden,
  toLoading,
  toSuccess,
} from './state'

const businessError = new ApiError('业务失败', { kind: 'business', code: 5000 })
const forbiddenError = new ApiError('无权限访问该资源', { kind: 'forbidden', code: 2002 })

describe('RequestState 四态宿主', () => {
  it('toLoading 产出加载态', () => {
    expect(toLoading<number>()).toEqual({ status: 'loading' })
  })

  it('toEmpty 产出空态', () => {
    expect(toEmpty<number>()).toEqual({ status: 'empty' })
  })

  it('toSuccess 携带 data', () => {
    expect(toSuccess({ list: [1, 2] })).toEqual({ status: 'success', data: { list: [1, 2] } })
  })

  it('toForbidden 默认提示与自定义提示', () => {
    expect(toForbidden()).toEqual({ status: 'forbidden', message: '无权限访问该资源' })
    expect(toForbidden('仅监管角色可见')).toEqual({
      status: 'forbidden',
      message: '仅监管角色可见',
    })
  })

  it('toError 携带 ApiError 本体', () => {
    expect(toError(businessError)).toEqual({ status: 'error', error: businessError })
  })

  it('fromError:无权限归无权限态,其余归错误态', () => {
    expect(fromError(forbiddenError)).toEqual({
      status: 'forbidden',
      message: '无权限访问该资源',
    })
    expect(fromError(businessError)).toEqual({ status: 'error', error: businessError })
  })
})

describe('包入口汇总导出', () => {
  it('index 转发请求函数、错误类型与请求态工厂', async () => {
    const entry = await import('./index')

    expect(entry.request).toBe(request)
    expect(entry.ApiError).toBe(ApiError)
    expect(entry.toLoading).toBe(toLoading)
    expect(entry.toForbidden).toBe(toForbidden)
    expect(entry.API_CODE_SUCCESS).toBe(0)
  })
})
