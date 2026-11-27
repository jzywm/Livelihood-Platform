/**
 * 监管工作台下钻端到端用例 —— openspec 变更 `add-supervise-workbench-page` · 任务 3.1 / 3.4;
 * spec Requirement「下钻保留筛选条件」的两个 Scenario(从证照临期卡下钻 / 从待对账卡下钻),
 * 以及 `/supervise` 不再由占位承接的入口判据(design.md D4 / D5)。
 *
 * 为什么单独一个文件(父 agent Ruling M):要证明的不是「链接 href 写对了」,而是
 * **点了链接地址栏真的变了、落地页真的按地址栏参数筛选并发出带该参数的请求**。故本用例:
 * - 用 `AppRoutes`(真实注册表 → 真实路由树)装配,不手写 `<Route>`,也不 mock `useNavigate`;
 * - 从 `/supervise` 的真实页面本体上点卡片里的 `Link`(不直接 `router.navigate`、不读 href 了事);
 * - 每条下钻断言三段证据:① 地址栏 `pathname` + `search` ② 落地页筛选控件初值 ③ 落地页列表请求参数;
 * - 取数走 `@minsheng/api-client` 的 `setTransportAdapter` 内存传输(与四个监管页单测同一注入点):
 *   页面 → 查询层 → 端点函数 → `request()` 全部是真实实现,只有网络在内存里应答,
 *   既不起 Service Worker 也不触网,「列表请求带筛选」因而是页面真实行为而不是替身造出来的。
 *
 * 会话口径与 `acceptance.test.tsx` 一致:shared 的 `setSession` 只写内存态,守卫订阅的是
 * `sessionStore`,故外部写入后 `syncFromAuth()` 对齐一次。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { Role, clearSession, setSession } from '@minsheng/shared'
import type { Role as RoleType } from '@minsheng/shared'
import { setTransportAdapter } from '@minsheng/api-client'
import { createQueryClient } from '../query/client'
import { useSessionStore } from '../stores/sessionStore'
import { AppRoutes } from './router'

/** 页面 / 布局 / 取数的等待预算:真实路由 + 懒加载 chunk + 查询首帧,与既有页面用例同档 */
const WAIT_TIMEOUT = 15_000
/** 单元素查找预算:下钻要等落地页懒加载 chunk 解析 */
const FIND_OPTIONS = { timeout: WAIT_TIMEOUT } as const
/** 用例级预算:每条要渲染一次工作台、点一次下钻、等一次落地页取数 */
const IT_TIMEOUT = 60_000

/** 全部请求 URL(按发生顺序):用于断言落地页列表请求真的带上筛选参数 */
const REQUESTS: string[] = []

/** 响应信封(`services/_common/openapi.yaml` 的 Envelope) */
function envelope(data: unknown, code = 0) {
  return { code, message: code === 0 ? 'ok' : '业务失败', data }
}

/**
 * 内存传输:四个端点各给一份带 `total` 的分页响应。
 *
 * 工作台四卡与四个落地页共用同一批端点(design.md D3:不新增统计端点),此处按请求参数
 * 给出对应总数,使「卡片口径 = 落地页初始筛选」在数据上也对得上:
 * - CRED-3:`certStatus=EXPIRING` 时 total=1,其余按全量 4;
 * - ACC-17:`reconcileStatus=PENDING` 时 total=5,其余按全量 8;
 * - CRED-2 / CRED-14:与核验无关,给固定总数即可(受信主体 9、榜单条目 12)。
 * 列表一律给空数组:本用例只验筛选口径,不验表格列渲染(列渲染由各页既有用例覆盖)。
 */
function installTransport(): void {
  setTransportAdapter(async (config) => {
    REQUESTS.push(config.url)
    const url = new URL(config.url, 'http://localhost')
    const page = (total: number) => ({
      list: [],
      total,
      page: Number(url.searchParams.get('page') ?? '1'),
      pageSize: Number(url.searchParams.get('pageSize') ?? '20'),
    })

    switch (url.pathname) {
      case '/cred/merchants/audit':
        return {
          status: 200,
          data: envelope(page(url.searchParams.get('certStatus') === 'EXPIRING' ? 1 : 4)),
        }
      case '/cred/merchants':
        return { status: 200, data: envelope(page(9)) }
      case '/acc/funds/audit':
        return {
          status: 200,
          data: envelope(
            page(url.searchParams.get('reconcileStatus') === 'PENDING' ? 5 : 8),
          ),
        }
      case '/cred/redblack':
        return { status: 200, data: envelope(page(12)) }
      default:
        // 与本用例无关的端点照样回成功信封,不让旁路请求把页面带进错误态
        return { status: 200, data: envelope(null) }
    }
  })
}

/** 把当前地址(路径 + 查询串)暴露给断言(声明式路由下没有 router.state 可读) */
function LocationProbe() {
  const location = useLocation()
  return <p data-testid="location">{`${location.pathname}${location.search}`}</p>
}

/** 当前地址:`/supervise/archives?certStatus=EXPIRING` 形式 */
function currentPath(): string | null {
  return screen.getByTestId('location').textContent
}

/** 以真实路由树从指定地址进入 */
function renderAt(path: string) {
  render(
    <QueryClientProvider client={createQueryClient({ retry: 0 })}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
        <LocationProbe />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

/**
 * 注入会话:shared 的 `setSession` 只写内存态、不通知 zustand 镜像,
 * 守卫订阅的是 `sessionStore`,故外部写入后按既有口径 `syncFromAuth` 对齐一次。
 */
function loginAs(role: RoleType) {
  setSession({ token: 'jwt-token', roles: [role], primaryRole: role })
  useSessionStore.getState().syncFromAuth()
}

/** 监管布局首屏判据:ScopeShell 的 h2 逐字为「监管工作台布局」 */
async function expectSuperviseLayout(): Promise<void> {
  expect(
    await screen.findByRole('heading', { name: '监管工作台布局' }, FIND_OPTIONS),
  ).toBeTruthy()
}

/** 等某张入口卡进入成功态(有下钻链接)并返回卡片根节点 */
async function waitForCard(key: string): Promise<HTMLElement> {
  const card = await screen.findByTestId(`supervise-workbench-metric-${key}`, {}, FIND_OPTIONS)
  await waitFor(() => expect(card.dataset.state).toBe('success'), { timeout: WAIT_TIMEOUT })
  return card
}

/** 最后一次命中某路径的请求参数(按发生顺序取最后一条) */
function lastListParams(pathname: string): URLSearchParams | undefined {
  const matched = REQUESTS.map((url) => new URL(url, 'http://localhost')).filter(
    (url) => url.pathname === pathname,
  )
  return matched[matched.length - 1]?.searchParams
}

beforeEach(() => {
  installTransport()
})

afterEach(() => {
  cleanup()
  // logout 同时清 shared auth 与 store 镜像(角色集合 / 主角色 / 角色加载态)
  useSessionStore.getState().logout()
  clearSession()
  REQUESTS.length = 0
  setTransportAdapter(null)
})

describe('R-01 直达页面本体（add-supervise-workbench-page 任务 3.1）', () => {
  it('REGULATOR 直达 /supervise 渲染页面本体：h1「监管工作台」，不出现占位页与「里程碑」文案', async () => {
    loginAs(Role.REGULATOR)

    renderAt('/supervise')

    await expectSuperviseLayout()
    // 页面本体:页面根 testId + 唯一 h1(逐字「监管工作台」,不是「R-01 监管工作台」占位标题)
    expect(await screen.findByTestId('supervise-workbench-page', {}, FIND_OPTIONS)).toBeTruthy()
    expect(await screen.findByRole('heading', { name: '监管工作台' }, FIND_OPTIONS)).toBeTruthy()
    // 占位页与其独有文案都不得出现(任务 3.1 的验收判据)
    expect(screen.queryByTestId('page-placeholder')).toBeNull()
    expect(screen.queryByText(/里程碑/)).toBeNull()
    // 直达不被重定向
    expect(currentPath()).toBe('/supervise')
  }, IT_TIMEOUT)
})

describe('下钻保留筛选条件（spec Requirement「下钻保留筛选条件」的两个 Scenario）', () => {
  it('点击「证照临期」→ /supervise/archives?certStatus=EXPIRING，落地页下拉与列表请求都是 EXPIRING', async () => {
    loginAs(Role.REGULATOR)

    renderAt('/supervise')

    const card = await waitForCard('certExpiring')
    // 清空工作台自身四路计数请求的记录,之后只观察落地页发出的列表请求
    REQUESTS.length = 0
    // 点卡片里的真实下钻链接:不是直接改地址,也不 mock useNavigate
    fireEvent.click(within(card).getByRole('link'))

    // ① 地址栏:pathname 与 search 都要对(只看 href 字符串无法发现跳转坏掉)
    await waitFor(
      () => expect(currentPath()).toBe('/supervise/archives?certStatus=EXPIRING'),
      { timeout: WAIT_TIMEOUT },
    )

    // ② 落地页按地址栏参数给初始筛选:下拉选中 EXPIRING,而不是落到全量列表
    expect(await screen.findByTestId('supervise-archives-page', {}, FIND_OPTIONS)).toBeTruthy()
    const certStatusSelect = screen.getByRole('combobox', {
      name: '证照状态',
    }) as HTMLSelectElement
    expect(certStatusSelect.value).toBe('EXPIRING')

    // ③ 首屏列表请求真的带上该参数(漏读地址栏或写死常量都会在这条上暴露)
    await waitFor(
      () =>
        expect(lastListParams('/cred/merchants/audit')?.get('certStatus')).toBe('EXPIRING'),
      { timeout: WAIT_TIMEOUT },
    )
  }, IT_TIMEOUT)

  it('点击「资金待对账」→ /supervise/funds?reconcileStatus=PENDING，落地页下拉与列表请求都是 PENDING', async () => {
    loginAs(Role.REGULATOR)

    renderAt('/supervise')

    const card = await waitForCard('fundsPending')
    REQUESTS.length = 0
    fireEvent.click(within(card).getByRole('link'))

    // ① 地址栏
    await waitFor(
      () => expect(currentPath()).toBe('/supervise/funds?reconcileStatus=PENDING'),
      { timeout: WAIT_TIMEOUT },
    )

    // ② 落地页的对账状态初值 = 卡片参数
    expect(await screen.findByTestId('supervise-funds-page', {}, FIND_OPTIONS)).toBeTruthy()
    const reconcileStatusSelect = screen.getByRole('combobox', {
      name: '对账状态',
    }) as HTMLSelectElement
    expect(reconcileStatusSelect.value).toBe('PENDING')

    // ③ 首屏列表请求带上同一参数
    await waitFor(
      () =>
        expect(lastListParams('/acc/funds/audit')?.get('reconcileStatus')).toBe('PENDING'),
      { timeout: WAIT_TIMEOUT },
    )
  }, IT_TIMEOUT)
})