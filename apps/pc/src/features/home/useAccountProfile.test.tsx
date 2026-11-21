/**
 * useAccountProfile 单测(openspec 变更 add-frontend-home-page · 任务 3.1)。
 *
 * 覆盖验证口径:
 * - 单角色分支:role=CONSUMER → store.role / userId 被写、roleLoading 收口、角色落到 shared auth;
 * - 多角色分支:响应带 primaryRole / roles(P-15 待补字段,用类型断言注入)→ 以 primaryRole 为准,
 *   roles 只透出集合、不按数组顺序猜主角色;
 * - 请求失败:roleLoading 结束但不清空已有角色(守卫不永久等待,也不把可用角色抹掉);
 * - 脱敏字段:mobile / realName 原样透传,前端不二次加工;
 * - 401:会话清理与跳登录交既有请求层 / 守卫,本 hook 只收口 roleLoading。
 *
 * 依赖注入方式:`vi.mock('./data/account')` 替换取数函数(不必真实发请求),
 * 查询客户端每用例独立实例并关闭自动重试(照 DemoDataRegion.test.tsx 的风格)。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { ApiError, setTransportAdapter } from '@minsheng/api-client'
import { Role, getPrimaryRole, getRoles, isAuthenticated } from '@minsheng/shared'
import { createQueryClient } from '../../query/client'
import { useSessionStore } from '../../stores/sessionStore'
import { useAccountProfile, readAccountIdentity } from './useAccountProfile'
import type { UseAccountProfileResult } from './useAccountProfile'
import type { AccountProfile } from './data/account'

// 取数函数整体替换:本用例只验证 hook 的编排,不验证端点函数 / request()(由 api-client 自带用例覆盖)
vi.mock('./data/account', () => ({ fetchAccountProfile: vi.fn() }))

// 必须放在 vi.mock 之后:拿到的是被替换后的 mock 函数
import { fetchAccountProfile } from './data/account'

const loadAccount = vi.mocked(fetchAccountProfile)

/** 契约示例出参(docs/接口文档汇总.md ACC-09 成功示例),脱敏字段逐字保留 */
const SINGLE_ROLE_ACCOUNT: AccountProfile = {
  accountId: 'acc_6d5e4f3a2b1c',
  role: 'CONSUMER',
  realNameStatus: 'UNREALNAMED',
  walletStatus: 'ACTIVE',
  mobile: '138****8000',
  realName: '张*三',
  createdAt: '2026-01-15T10:30:00Z',
}

/**
 * 多角色分支:契约尚未补齐(P-15),故用类型断言注入 `roles` / `primaryRole` 扩展字段,
 * 模拟 ACC 契约升版后的响应形状;`role` 仍保留单值,验证 primaryRole 优先于 role。
 */
const MULTI_ROLE_ACCOUNT = {
  ...SINGLE_ROLE_ACCOUNT,
  role: 'CONSUMER',
  roles: ['MERCHANT', 'CONSUMER'],
  primaryRole: 'MERCHANT',
} as unknown as AccountProfile

/** 暴露最近一次 hook 返回值,供「不二次加工 / roles 读取位」断言 */
let latest: UseAccountProfileResult | null = null

function AccountProbe() {
  const result = useAccountProfile()
  latest = result
  return (
    <div>
      <p data-testid="state">{result.state.status}</p>
      <p data-testid="mobile">{result.account?.mobile ?? ''}</p>
      <p data-testid="real-name">{result.account?.realName ?? ''}</p>
      <p data-testid="roles">{result.identity.roles.join(',')}</p>
    </div>
  )
}

/** 每个用例独立查询客户端(关闭自动重试),避免缓存与重试计数跨用例串味 */
const renderProbe = () =>
  render(
    <QueryClientProvider client={createQueryClient({ retry: 0 })}>
      <AccountProbe />
    </QueryClientProvider>,
  )

beforeEach(() => {
  latest = null
  loadAccount.mockReset()
})

afterEach(() => {
  cleanup()
  // 还原注入的传输适配器,避免真实取数用例的桩影响后续断言
  setTransportAdapter(null)
  // logout 同时清 shared auth 与 store 镜像,天然完成用例间隔离
  useSessionStore.getState().logout()
})

describe('useAccountProfile · ACC-09 回填(任务 3.1)', () => {
  it('单角色:role=CONSUMER 时写入 store.role / userId,并结束 roleLoading', async () => {
    act(() => {
      useSessionStore.getState().login({ token: 'jwt-token' })
    })
    // 登录未同时给角色 → 守卫等待 /acc/me 回填
    expect(useSessionStore.getState().roleLoading).toBe(true)
    loadAccount.mockResolvedValue(SINGLE_ROLE_ACCOUNT)

    renderProbe()

    await waitFor(() => expect(useSessionStore.getState().roleLoading).toBe(false))
    expect(useSessionStore.getState().role).toBe(Role.CONSUMER)
    expect(useSessionStore.getState().userId).toBe('acc_6d5e4f3a2b1c')
    // 角色仍落在 shared auth(单一事实源),store 只是镜像
    expect(getRoles()).toEqual([Role.CONSUMER])
    expect(getPrimaryRole()).toBe(Role.CONSUMER)
    // 契约未补 roles 时,集合退化为单元素(读取位仍可用)
    expect(latest?.identity.roles).toEqual([Role.CONSUMER])
    expect(screen.getByTestId('state').textContent).toBe('success')
  })

  it('readAccountIdentity:primaryRole 非法时回落单值 role,roles 只透出集合', () => {
    const account = {
      ...SINGLE_ROLE_ACCOUNT,
      primaryRole: 'UNKNOWN_ROLE',
      roles: ['CONSUMER'],
    } as unknown as AccountProfile

    const identity = readAccountIdentity(account)

    expect(identity.primaryRole).toBeNull()
    expect(identity.role).toBe(Role.CONSUMER)
    expect(identity.roles).toEqual([Role.CONSUMER])
  })

  it('多角色:响应带 primaryRole / roles 时以 primaryRole 为准(不按 roles 顺序猜)', async () => {
    act(() => {
      useSessionStore.getState().login({ token: 'jwt-token' })
    })
    loadAccount.mockResolvedValue(MULTI_ROLE_ACCOUNT)

    renderProbe()

    await waitFor(() => expect(useSessionStore.getState().roleLoading).toBe(false))
    // roles 首位是 MERCHANT、role 单值是 CONSUMER,primaryRole 才是落值依据
    expect(useSessionStore.getState().role).toBe(Role.MERCHANT)
    expect(useSessionStore.getState().roles).toEqual([Role.MERCHANT, Role.CONSUMER])
    expect(getPrimaryRole()).toBe(Role.MERCHANT)
    expect(getRoles()).toEqual([Role.MERCHANT, Role.CONSUMER])
    // roles 读取位原样透出(供后续多角色场景切换使用),不参与主角色推断
    expect(screen.getByTestId('roles').textContent).toBe('MERCHANT,CONSUMER')
    expect(latest?.identity.primaryRole).toBe(Role.MERCHANT)
  })

  it('请求失败:roleLoading 结束且不清空已有角色(守卫不永久等待)', async () => {
    act(() => {
      useSessionStore.getState().login({
        token: 'jwt-token',
        roles: [Role.CONSUMER],
        primaryRole: Role.CONSUMER,
        userId: 'u-old',
      })
    })
    // 模拟「角色已回填,但账户详情重新取数中」的加载态
    act(() => {
      useSessionStore.getState().setRoleLoading(true)
    })
    loadAccount.mockRejectedValue(new ApiError('网络异常,请检查网络后重试', { kind: 'network' }))

    renderProbe()

    await waitFor(() => expect(useSessionStore.getState().roleLoading).toBe(false))
    expect(useSessionStore.getState().role).toBe(Role.CONSUMER)
    expect(getRoles()).toEqual([Role.CONSUMER])
    expect(getPrimaryRole()).toBe(Role.CONSUMER)
    expect(useSessionStore.getState().userId).toBe('u-old')
    expect(screen.getByTestId('state').textContent).toBe('error')
  })

  it('脱敏字段原样透传:mobile / realName 不被前端二次加工', async () => {
    loadAccount.mockResolvedValue(SINGLE_ROLE_ACCOUNT)

    renderProbe()

    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('success'))
    expect(screen.getByTestId('mobile').textContent).toBe('138****8000')
    expect(screen.getByTestId('real-name').textContent).toBe('张*三')
    // 透传的是同一份出参对象,未重新拼装 / 改写脱敏串
    expect(latest?.account).toBe(SINGLE_ROLE_ACCOUNT)
    expect(latest?.account?.mobile).toBe('138****8000')
    expect(latest?.account?.realName).toBe('张*三')
  })

  it('401 不在此重复处理:仅收口 roleLoading,会话与角色保留(交请求层 / 守卫跳登录)', async () => {
    act(() => {
      useSessionStore.getState().login({
        token: 'jwt-token',
        roles: [Role.CONSUMER],
        primaryRole: Role.CONSUMER,
      })
    })
    act(() => {
      useSessionStore.getState().setRoleLoading(true)
    })
    loadAccount.mockRejectedValue(
      new ApiError('未登录 / Token 失效', { kind: 'unauthenticated', code: 2001 }),
    )

    renderProbe()

    await waitFor(() => expect(useSessionStore.getState().roleLoading).toBe(false))
    // hook 不越权做登出 / 清角色;跳登录由既有请求层与路由守卫负责
    expect(isAuthenticated()).toBe(true)
    expect(useSessionStore.getState().role).toBe(Role.CONSUMER)
  })

  it('真实取数通道:fetchAccountProfile 经端点函数调 /acc/me,401 映射为 unauthenticated', async () => {
    // 本文件整体 mock 了 data/account;这里取真实实现,验证契约路径与 401 映射
    const { fetchAccountProfile: realFetchAccountProfile } =
      await vi.importActual<typeof import('./data/account')>('./data/account')

    const urls: string[] = []
    setTransportAdapter(async (config) => {
      urls.push(config.url)
      return {
        status: 200,
        data: JSON.stringify({ code: 0, message: 'ok', data: SINGLE_ROLE_ACCOUNT }),
      }
    })

    await expect(realFetchAccountProfile()).resolves.toEqual(SINGLE_ROLE_ACCOUNT)
    expect(urls[0]).toContain('/acc/me')

    // 401 + 业务码 2001:request() 归一为 unauthenticated(会话清理/跳登录由应用根负责)
    setTransportAdapter(async () => ({
      status: 401,
      data: JSON.stringify({ code: 2001, message: '未登录 / Token 失效' }),
    }))
    await expect(realFetchAccountProfile()).rejects.toMatchObject({
      kind: 'unauthenticated',
      code: 2001,
    })
  })
})