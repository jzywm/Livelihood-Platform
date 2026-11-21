/**
 * 路由级跨端与越权拦截集成测试（tasks 3.5、4.3）。
 *
 * 判据来源：
 * - spec「角色判定基于角色集合，一人多角色可跨场景」：判定以角色集合为输入求交集，
 *   一人多角色 MUST 可同时进入各自场景，MUST NOT 因已持有其他角色而被拒；
 * - spec「无权限态与数据级越权分层，不得互相替代」（`06:39`、design.md D7）：
 *   路由级拒绝 MUST 呈现明确无权限态并提供表达，MUST NOT 呈现空白，MUST NOT 按有权限渲染；
 * - spec「助手跳转白名单由注册表派生并按当前用户权限动态过滤」（IA:374）：
 *   无权限目标 MUST 被过滤出可跳集合，手工输入地址直达白名单外路由 MUST 由守卫拦截。
 *
 * 分层边界（design.md D7）：本文件只覆盖**路由级**判定。水平越权（L1 本人 / L2 授权 / L3 脱敏公示）
 * 由页面内数据级判定与服务端 2002 承担，前端不自行放行、也不把它表现成整页无权限态，
 * 故此处不断言数据级行为，只断言「守卫该拦的拦住了、该放行的放行了」。
 *
 * 写法沿 `router.test.tsx`：`MemoryRouter + AppRoutes + LocationProbe`，外层独立查询客户端；
 * 会话经 shared 的 `setSession` 写入后必须 `syncFromAuth` 同步 store 镜像（守卫按角色集合判定）。
 */
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { Role, clearSession, setSession } from '@minsheng/shared'
import { createQueryClient } from '../query/client'
import { useSessionStore } from '../stores/sessionStore'
import { assistantTargets, isAssistantTarget } from '../features/assistant/whitelist'
import { CONSUMER_HOME_PATH, WORKSPACE_PATH } from './paths'
import { AppRoutes } from './router'

/**
 * IA §3 定档的手工输入地址：`:249` M-10 工资代付 `/manage/payroll`、`:295` R-12 工单分派/升级
 * `/supervise/tickets`。此处用字面量而非注册表取值——本组用例模拟的正是「用户在地址栏敲一条路径」，
 * 注册表若漂移，字面量仍代表 IA 原文，测试即红。
 */
const PAYROLL_PATH = '/manage/payroll'
const TICKETS_PATH = '/supervise/tickets'

/** 角色布局是懒加载 chunk，jsdom 下首次解析慢于 `findBy*` 默认的 1s 窗口（沿 router.test 口径） */
const LAZY_TIMEOUT = { timeout: 8000 }

/**
 * 首页（G-03）的懒加载链比单个布局更长：全量并行跑测时首次按需转换实测超过 8s
 * （router.test.tsx:43-48 的既有记录），故首页断言单独放宽窗口，对应用例级超时写 25s。
 */
const HOME_FIRST_LOAD_TIMEOUT = { timeout: 15_000 }

afterEach(() => {
  cleanup()
  // logout 同时清 shared auth 与 store 镜像（角色集合 / 主角色 / 角色加载态）
  useSessionStore.getState().logout()
  clearSession()
})

/** 会话注入：shared auth 是事实源、store 只是镜像，故写完必须 syncFromAuth（沿 router.test 的 applySession） */
function loginAs(roles: readonly Role[], primaryRole: Role) {
  setSession({ token: 'jwt-token', roles, primaryRole })
  useSessionStore.getState().syncFromAuth()
}

/** 把当前地址暴露给断言（声明式路由下没有 router.state 可读） */
function LocationProbe() {
  const location = useLocation()
  return <p data-testid="location">{location.pathname}</p>
}

function renderAt(path: string) {
  render(
    // 首页模块经 useRequestState 消费查询，本测试直渲染 AppRoutes，故测试侧补独立查询客户端
    <QueryClientProvider client={createQueryClient({ retry: 0 })}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
        <LocationProbe />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

function currentPath(): string | null {
  return screen.getByTestId('location').textContent
}

/** 无权限态必须在场：路由级拒绝 MUST 呈现明确状态、MUST NOT 空白（spec、`06:39`） */
async function expectForbidden() {
  expect(await screen.findByRole('heading', { name: '无权限' }, LAZY_TIMEOUT)).toBeTruthy()
  // 无权限态是带可访问名称的独立区域（ForbiddenPage 的 aria-label），证明确实渲染了状态而非空白
  expect(screen.getByRole('region', { name: '无权限态' })).toBeTruthy()
  // spec 同时要求「MUST 给出返回或求助入口」：只断言状态在场不够，出口必须真的在且指向消费端根命名空间，
  // 防止「有链接但指向别处」或「只有文案不可点」也算通过。
  const back = screen.getByTestId('forbidden-back')
  expect(back).toBeTruthy()
  expect(back.textContent).toContain('返回首页')
  expect(back.getAttribute('href')).toBe('/')
}

/** 文本包含判定的正则：先转义页面名里的正则元字符，避免误匹配（写法同 whitelist.ts 的模板编译） */
function containing(text: string): RegExp {
  return new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'u')
}

/**
 * 目标页面「未渲染」的判据（R4）：只断言「无权限」在场不够——守卫若放行，
 * 统一占位页的标题必然是 `页面编号 页面名`，故同时断言占位不存在、页面编号与页面名都不在 DOM 文本里。
 */
function expectPageNotRendered(pageId: string, pageName: string) {
  expect(screen.queryByTestId('page-placeholder')).toBeNull()
  expect(screen.queryAllByText(containing(pageId))).toHaveLength(0)
  expect(screen.queryAllByText(containing(pageName))).toHaveLength(0)
}

describe('路由级拒绝呈现明确无权限态，且不渲染目标页面（tasks 3.5）', () => {
  it('仅 REGULATOR 访问 /manage/payroll → 无权限态，不渲染 M-10 工资代付', async () => {
    loginAs([Role.REGULATOR], Role.REGULATOR)

    renderAt(PAYROLL_PATH)

    await expectForbidden()
    // 经营域对监管角色无交集：目标页 MUST NOT 渲染（既无占位、也无 M-10 的编号/页面名）
    expectPageNotRendered('M-10', '工资代付')
    // 停在原地址呈现无权限态，不重定向成别的内容
    expect(currentPath()).toBe(PAYROLL_PATH)
  })

  it('仅 MERCHANT 访问 /supervise/tickets → 无权限态，不渲染 R-12 工单分派/升级', async () => {
    loginAs([Role.MERCHANT], Role.MERCHANT)

    renderAt(TICKETS_PATH)

    await expectForbidden()
    expectPageNotRendered('R-12', '工单分派/升级')
    expect(currentPath()).toBe(TICKETS_PATH)
  })

  it('仅 CONSUMER 访问 /workspace → 无权限态，不渲染 M-01 经营工作台', async () => {
    loginAs([Role.CONSUMER], Role.CONSUMER)

    renderAt(WORKSPACE_PATH)

    await expectForbidden()
    // 经营布局与 M-01 都不出现：无权限态是在布局之外给出的出口（design.md D7）
    expect(screen.queryByRole('heading', { name: '经营工作台布局' })).toBeNull()
    expectPageNotRendered('M-01', '经营工作台')
    expect(currentPath()).toBe(WORKSPACE_PATH)
  })
})

describe('一人多角色跨场景不被拦截（tasks 3.5）', () => {
  it('多角色 [CONSUMER, MERCHANT] 访问 / → 渲染 G-03 首页，不出现无权限', async () => {
    loginAs([Role.CONSUMER, Role.MERCHANT], Role.MERCHANT)

    renderAt(CONSUMER_HOME_PATH)

    expect(
      await screen.findByRole('heading', { name: '石家庄 · 民生甄选' }, HOME_FIRST_LOAD_TIMEOUT),
    ).toBeTruthy()
    expect(screen.queryByRole('heading', { name: '无权限' })).toBeNull()
    expect(currentPath()).toBe(CONSUMER_HOME_PATH)
  }, 25_000)

  it('多角色 [CONSUMER, MERCHANT] 访问 /workspace → 经营布局 + M-01 占位，不出现无权限', async () => {
    loginAs([Role.CONSUMER, Role.MERCHANT], Role.MERCHANT)

    renderAt(WORKSPACE_PATH)

    // 已持有消费端角色不构成对经营场景的拒绝（spec「角色判定基于角色集合」）
    expect(
      await screen.findByRole('heading', { name: '经营工作台布局' }, LAZY_TIMEOUT),
    ).toBeTruthy()
    expect(
      await screen.findByRole('heading', { name: 'M-01 经营工作台' }, LAZY_TIMEOUT),
    ).toBeTruthy()
    expect(screen.getByTestId('page-placeholder')).toBeTruthy()
    expect(screen.queryByRole('heading', { name: '无权限' })).toBeNull()
    expect(currentPath()).toBe(WORKSPACE_PATH)
  }, 20_000)
})

describe('白名单过滤后手工输入 URL 直达仍被守卫拦截（tasks 4.3）', () => {
  it('仅 CONSUMER 手工输入 /manage/payroll 直达 → 无权限态，且白名单不含 M-10/R-05/R-12/O-01', async () => {
    loginAs([Role.CONSUMER], Role.CONSUMER)

    renderAt(PAYROLL_PATH)

    // 集成面：白名单过滤后仍被手工输入 URL 直达，守卫必须给无权限态且不渲染目标页
    await expectForbidden()
    expectPageNotRendered('M-10', '工资代付')
    expect(currentPath()).toBe(PAYROLL_PATH)

    // 数据面：同一条结论在助手白名单侧成立——无权限的目标不进可跳集合（IA:374）
    expect(isAssistantTarget(PAYROLL_PATH, [Role.CONSUMER])).toBe(false)
    const pageIds = assistantTargets([Role.CONSUMER]).map((entry) => entry.pageId)
    expect(pageIds).not.toContain('M-10')
    expect(pageIds).not.toContain('R-05')
    expect(pageIds).not.toContain('R-12')
    expect(pageIds).not.toContain('O-01')
  })

  it('白名单内但无权限的目标被过滤：/manage/payroll 对 REGULATOR 不是助手目标', () => {
    // M-10 在注册表标注 assistantWhitelist（IA:249「白名单可跳」），但 MANAGE 域只放行商户/供应商；
    // 白名单是「标注可跳」∩「当前用户可进」，故对商户成立、对监管角色不成立。
    expect(isAssistantTarget(PAYROLL_PATH, [Role.MERCHANT])).toBe(true)
    expect(isAssistantTarget(PAYROLL_PATH, [Role.REGULATOR])).toBe(false)
  })
})