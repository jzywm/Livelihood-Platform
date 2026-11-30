import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { configureSessionHooks, resolveRefreshedAccessToken } from './session-hooks'
import { installMiniProgramTransport, request, setRequestLogger } from './index'
import { installFakeUni, uninstallFakeUni } from './test-utils/fake-uni'

beforeEach(() => {
  setRequestLogger(() => {})
  configureSessionHooks({ getAccessToken: null, refreshToken: null, onUnauthorized: null })
  installMiniProgramTransport()
})

afterEach(() => {
  uninstallFakeUni()
  setRequestLogger(null)
  configureSessionHooks({ getAccessToken: null, refreshToken: null, onUnauthorized: null })
})

describe('会话钩子接线', () => {
  it('未注入 refreshToken 时换发入口返回 null', async () => {
    await expect(resolveRefreshedAccessToken()).resolves.toBeNull()
  })

  it('refreshToken 返回有效令牌时被采用', async () => {
    configureSessionHooks({ refreshToken: async () => 'new-token' })

    await expect(resolveRefreshedAccessToken()).resolves.toBe('new-token')
  })

  it('refreshToken 返回 false / null / 空串或抛异常时一律归一为换发失败', async () => {
    configureSessionHooks({ refreshToken: () => false })
    await expect(resolveRefreshedAccessToken()).resolves.toBeNull()

    configureSessionHooks({ refreshToken: () => null })
    await expect(resolveRefreshedAccessToken()).resolves.toBeNull()

    configureSessionHooks({ refreshToken: () => '' })
    await expect(resolveRefreshedAccessToken()).resolves.toBeNull()

    configureSessionHooks({
      refreshToken: () => {
        throw new Error('刷新令牌已失效')
      },
    })
    await expect(resolveRefreshedAccessToken()).resolves.toBeNull()
  })

  it('分步注入时未提供的钩子保持原值', async () => {
    configureSessionHooks({ refreshToken: async () => 'kept-token' })
    configureSessionHooks({ onUnauthorized: () => {} })

    await expect(resolveRefreshedAccessToken()).resolves.toBe('kept-token')
  })

  it('访问令牌来源抛异常时按无令牌处理,请求照发', async () => {
    configureSessionHooks({
      getAccessToken: () => {
        throw new Error('本地存储读取失败')
      },
    })
    const fake = installFakeUni(() => ({
      statusCode: 200,
      data: { code: 0, message: 'ok', data: { id: 1 }, traceId: 'trace-1' },
    }))

    await request('/prod/items/1')

    expect(fake.calls).toHaveLength(1)
    expect(fake.calls[0]?.header.Authorization).toBeUndefined()
  })
})
