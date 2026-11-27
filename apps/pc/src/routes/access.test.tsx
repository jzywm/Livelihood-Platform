/**
 * 路由级跨端与越权拦截集成测试（tasks 3.5、4.3；路由面按 refactor-pc-route-scope 任务 2.3 重取）。
 *
 * 判据来源：
 * - spec「角色判定基于角色集合，一人多角色可跨场景」：判定以角色集合为输入求交集，
 *   一人多角色 MUST 可同时进入各自场景，MUST NOT 因已持有其他角色而被拒；
 * - spec「无权限态与数据级越权分层，不得互相替代」（`06:39`、design.md D7）：
 *   路由级拒绝 MUST 呈现明确无权限态并提供表达，MUST NOT 呈现空白，MUST NOT 按有权限渲染；
 * - spec「非 PC 承载路径呈现承载说明」（refactor-pc-route-scope）：
 *   已登记的非 PC 承载路径不挂路由，直达 MUST 呈现承载说明，MUST NOT 呈现无权限态或页面本体；
 * - spec「助手跳转白名单由注册表派生并按当前用户权限动态过滤」（IA:374）：
 *   白名单 = PC 主线 ∩ 已标注可跳 ∩ 当前用户可进入；无权限目标 MUST 被过滤出可跳集合，
 *   技术底座与非 PC 承载条目 MUST NOT 进白名单。
 *
 * 路由面口径（任务 2.3 裁决）：角色守卫只对**真实挂载**的 16 条可路由路径成立，故「该拒的拒、
 * 该放的放」一律取可路由路径（`/workspace`、`/manage/products`、`/supervise/funds`）。
 * `/manage/payroll`（M-10）与 `/supervise/tickets`（R-12）已属非 PC 承载，不再经过守卫，
 * 旧断言改写为「直达呈现承载说明、不渲染页面本体与布局壳」。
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
import { CONSUMER_HOME_PATH, LOGIN_PATH, WORKSPACE_PATH } from './paths'
import { outOfScopeRoute } from './registry'
import { AppRoutes } from './router'

/**
 * 手工输入地址（IA §3 原文，用字面量而非注册表取值——本组用例模拟的正是「用户在地址栏敲一条路径」，
 * 注册表若漂移，字面量仍代表 IA 原文，测试即红）：
 * - `:249` M-10 工资代付 `/manage/payroll`、`:295` R-12 工单分派/升级 `/supervise/tickets`：
 *   两条现属「非 PC 承载」，直达只给承载说明；
 * - `:251` M-22 商品上架管理 `/manage/products`、`:288` R-11 资金流水审计 `/supervise/funds`：
 *   两条是 PC 主线且真实挂载，用来验证角色守卫（该拒的拒、白名单按可进入过滤）。
 */
const PAYROLL_PATH = '/manage/payroll'
const TICKETS_PATH = '/supervise/tickets'
const PRODUCTS_PATH = '/manage/products'
const FUNDS_PATH = '/supervise/funds'

/**
 * G-08 画像管理（IA:186、注册表 registry.ts:186 的 `path`）：同样用字面量，模拟用户在地址栏敲地址。
 * 页面本体（`data-testid="profile-page"`）与五分区由 ProfilePage 提供，本文件只判「进不进得来」。
 */
const PROFILE_PATH = '/me/profile'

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

/**
 * 非 PC 承载路径的判据（refactor-pc-route-scope 任务 2.3、spec「非 PC 承载路径呈现承载说明」）：
 * 直达 MUST 呈现承载说明与返回入口，MUST NOT 渲染页面本体（含唯一占位）、
 * MUST NOT 渲染曾经所属的角色布局壳，也 MUST NOT 呈现「无权限」或「页面不存在」——
 * 后两种语义分别属于守卫拒绝与完全未登记，不能被承载说明顶替或同时出现。
 */
async function expectOutOfScopeNotice(item: {
  readonly path: string
  readonly pageId: string
  readonly name: string
  /** 曾经所属的角色布局 heading 前缀（MUST NOT 渲染）；根命名空间路径不传 */
  readonly foreignLayout?: string
}) {
  // 前置事实：命中的正是注册表里这条「非 PC 承载」条目，而不是别的兜底
  expect(outOfScopeRoute(item.path)?.pageId).toBe(item.pageId)

  expect(await screen.findByTestId('out-of-scope-notice', {}, LAZY_TIMEOUT)).toBeTruthy()
  // 承载说明：标题 + 正文（逐字带上条目名与「不在 PC 交付面内」）+ 返回工作台入口
  expect(screen.getByRole('heading', { name: '该能力由小程序端承载' })).toBeTruthy()
  expect(
    screen.getByText(`${item.name} 不在 PC 交付面内，请在微信小程序中使用`),
  ).toBeTruthy()
  const back = screen.getByRole('link', { name: '返回工作台' })
  expect(back.getAttribute('href')).toBe('/')

  // 页面本体不得漏出：既无唯一占位，也无「页面编号 页面名」标题；布局壳同样不得为未挂载路由启动。
  // 注意正文里本来就会带上条目名（承载说明逐字引用），故这里只断言「页面编号」与页面标题缺席，
  // 不把条目名当禁区——那是承载说明的必要内容。
  expect(screen.queryByTestId('page-placeholder')).toBeNull()
  expect(screen.queryByRole('heading', { name: `${item.pageId} ${item.name}` })).toBeNull()
  expect(screen.queryByRole('heading', { name: item.name })).toBeNull()
  expect(screen.queryAllByText(containing(item.pageId))).toHaveLength(0)
  if (item.foreignLayout !== undefined) {
    expect(screen.queryByRole('heading', { name: `${item.foreignLayout}布局` })).toBeNull()
  }
  // 与守卫拒绝、完全未登记两种状态互斥
  expect(screen.queryByRole('heading', { name: '无权限' })).toBeNull()
  expect(screen.queryByRole('heading', { name: '页面不存在' })).toBeNull()
  // 停在原地址给说明，不被重定向
  expect(currentPath()).toBe(item.path)
}

describe('非 PC 承载路径直达：呈现承载说明，不渲染页面本体与布局壳（tasks 2.3）', () => {
  it('仅 REGULATOR 直达 /manage/payroll（M-10，非 PC 承载）→ 承载说明，不渲染 M-10 与经营布局', async () => {
    loginAs([Role.REGULATOR], Role.REGULATOR)

    renderAt(PAYROLL_PATH)

    // 旧断言是「无权限态」；该路径已不挂路由，守卫不再参与，语义改为承载说明
    await expectOutOfScopeNotice({
      path: PAYROLL_PATH,
      pageId: 'M-10',
      name: '工资代付',
      foreignLayout: '经营工作台',
    })
  })

  it('仅 MERCHANT 直达 /supervise/tickets（R-12，非 PC 承载）→ 承载说明，不渲染 R-12 与监管布局', async () => {
    loginAs([Role.MERCHANT], Role.MERCHANT)

    renderAt(TICKETS_PATH)

    await expectOutOfScopeNotice({
      path: TICKETS_PATH,
      pageId: 'R-12',
      name: '工单分派/升级',
      foreignLayout: '监管工作台',
    })
  })
})

describe('路由级拒绝呈现明确无权限态，且不渲染目标页面（tasks 3.5）', () => {
  it('仅 REGULATOR 访问 /manage/products → 无权限态，不渲染 M-22 商品上架管理', async () => {
    loginAs([Role.REGULATOR], Role.REGULATOR)

    renderAt(PRODUCTS_PATH)

    await expectForbidden()
    // 经营域对监管角色无交集：目标页 MUST NOT 渲染（既无占位、也无 M-22 的编号/页面名）
    expect(screen.queryByRole('heading', { name: '经营工作台布局' })).toBeNull()
    expectPageNotRendered('M-22', '商品上架管理')
    // 停在原地址呈现无权限态，不重定向成别的内容
    expect(currentPath()).toBe(PRODUCTS_PATH)
  })

  it('仅 MERCHANT 访问 /supervise/funds → 无权限态，不渲染 R-11 资金流水审计', async () => {
    loginAs([Role.MERCHANT], Role.MERCHANT)

    renderAt(FUNDS_PATH)

    await expectForbidden()
    expect(screen.queryByRole('heading', { name: '监管工作台布局' })).toBeNull()
    expectPageNotRendered('R-11', '资金流水审计')
    expect(currentPath()).toBe(FUNDS_PATH)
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

  it('多角色 [CONSUMER, MERCHANT] 访问 /workspace → 经营布局 + M-01 页面本体，不出现无权限', async () => {
    loginAs([Role.CONSUMER, Role.MERCHANT], Role.MERCHANT)

    renderAt(WORKSPACE_PATH)

    // 已持有消费端角色不构成对经营场景的拒绝（spec「角色判定基于角色集合」）
    expect(
      await screen.findByRole('heading', { name: '经营工作台布局' }, LAZY_TIMEOUT),
    ).toBeTruthy()
    // M-01 已接入页面本体（add-manage-backoffice-pages 任务 7.1），不再渲染统一占位：
    // 页面 h1 为「经营工作台」，根节点 testId 由 ManageDashboardPage 的 PageLayout 固定
    expect(
      await screen.findByRole('heading', { name: '经营工作台' }, LAZY_TIMEOUT),
    ).toBeTruthy()
    expect(await screen.findByTestId('manage-dashboard-page', {}, LAZY_TIMEOUT)).toBeTruthy()
    expect(screen.queryByTestId('page-placeholder')).toBeNull()
    expect(screen.queryByRole('heading', { name: '无权限' })).toBeNull()
    expect(currentPath()).toBe(WORKSPACE_PATH)
  }, 20_000)
})

/**
 * G-08 页面准入（openspec 变更 add-profile-management-page 任务 1.2；design.md D1「消费端归属」、
 * D8「消费端角色 + 网关 JWT：未登录引导登录、非消费端角色无权限并给返回入口」）。
 *
 * 本组不新写守卫：G-08 与既有消费端条目同挂根命名空间（`router.tsx`），判定全部交给
 * `RequireAuth`。因此三条用例分别锁住守卫的三个出口，并用「页面本体不在场」证明拒绝时确实没渲染内容：
 * - 非消费端角色 → 无权限态（`ForbiddenPage`）+ 返回首页出口；
 * - 未登录 → 守卫现状是 `Navigate` 到登录页并保留来路（spec「未登录被引导登录」的落点即登录入口）；
 * - 消费端角色 → 放行，渲染 `profile-page`。
 *
 * 与 router.test 的分工：那边按「每条可路由条目一个断言」验注册表驱动，本文件验越权语义；
 * 故这里只取直达行为，不重抄注册表清单。
 */
describe('G-08 画像管理页准入：非消费端拒绝、未登录引导登录、消费端放行（任务 1.2）', () => {
  it('仅 MERCHANT 直达 /me/profile → 无权限态 + 返回首页，且不渲染画像页本体与占位', async () => {
    loginAs([Role.MERCHANT], Role.MERCHANT)

    renderAt(PROFILE_PATH)

    // 无权限态：heading + region「无权限态」+ 返回首页链接（文本与 href 由 expectForbidden 一并断言）
    await expectForbidden()
    // 拒绝必须发生在页面渲染之前：画像页根节点与统一占位都不得漏出
    expect(screen.queryByTestId('profile-page')).toBeNull()
    expect(screen.queryByTestId('page-placeholder')).toBeNull()
    // 也不得把「无权限」误呈现成「非 PC 承载」或「页面不存在」——三种落空语义互斥
    expect(screen.queryByTestId('out-of-scope-notice')).toBeNull()
    expect(screen.queryByRole('heading', { name: '页面不存在' })).toBeNull()
    // 停在原地址呈现无权限态，不重定向成别的内容
    expect(currentPath()).toBe(PROFILE_PATH)
  }, 20_000)

  it('未登录直达 /me/profile → 被引导到登录页，画像页本体不渲染', async () => {
    // 不注入会话：RequireAuth 的 `authenticated=false` 分支先于角色判定，一律跳登录
    clearSession()

    renderAt(PROFILE_PATH)

    // 登录入口即 G-01 登录页（`LOGIN_PATH`，与守卫同一常量口径），懒加载 chunk 给足窗口
    expect(
      await screen.findByRole('heading', { name: '登录 / 注册' }, LAZY_TIMEOUT),
    ).toBeTruthy()
    expect(currentPath()).toBe(LOGIN_PATH)
    // 页面本体不得在登录页背后渲染，也不得呈现「无权限」（那是已登录但角色不符的语义）
    expect(screen.queryByTestId('profile-page')).toBeNull()
    expect(screen.queryByRole('heading', { name: '无权限' })).toBeNull()
  }, 20_000)

  it('仅 CONSUMER 直达 /me/profile → 渲染画像页本体，不出现无权限', async () => {
    loginAs([Role.CONSUMER], Role.CONSUMER)

    renderAt(PROFILE_PATH)

    // 正向放行：页面根节点由 ProfilePage 的 PageLayout 固定（与 router.test 的地标同源）
    expect(await screen.findByTestId('profile-page', {}, LAZY_TIMEOUT)).toBeTruthy()
    expect(screen.queryByRole('heading', { name: '无权限' })).toBeNull()
    // 页面已实现，不得回落到统一占位，也不得被当成非 PC 承载
    expect(screen.queryByTestId('page-placeholder')).toBeNull()
    expect(screen.queryByTestId('out-of-scope-notice')).toBeNull()
    expect(currentPath()).toBe(PROFILE_PATH)
  }, 20_000)
})

describe('白名单过滤后手工输入 URL 直达仍被守卫拦截（tasks 4.3）', () => {
  it('仅 CONSUMER 手工输入 /manage/products 直达 → 无权限态，且白名单对消费角色为空', async () => {
    loginAs([Role.CONSUMER], Role.CONSUMER)

    renderAt(PRODUCTS_PATH)

    // 集成面：白名单过滤后仍被手工输入 URL 直达，守卫必须给无权限态且不渲染目标页
    await expectForbidden()
    expectPageNotRendered('M-22', '商品上架管理')
    expect(currentPath()).toBe(PRODUCTS_PATH)

    // 数据面：同一条结论在助手白名单侧成立——无权限的目标不进可跳集合（IA:374）
    expect(isAssistantTarget(PRODUCTS_PATH, [Role.CONSUMER])).toBe(false)
    // 白名单 = PC 主线 ∩ 可进入：消费角色进不了经营 / 监管域，一条都不在
    const pageIds = assistantTargets([Role.CONSUMER]).map((entry) => entry.pageId)
    expect(pageIds).toEqual([])
  })

  it('白名单内但无权限的目标被过滤：/manage/products 对 REGULATOR 不是助手目标', () => {
    // M-22 是 PC 主线且标注可跳（IA:251），但 MANAGE 域只放行商户/供应商；
    // 白名单是「标注可跳」∩「当前用户可进」，故对商户成立、对监管角色不成立。
    expect(isAssistantTarget(PRODUCTS_PATH, [Role.MERCHANT])).toBe(true)
    expect(isAssistantTarget(PRODUCTS_PATH, [Role.REGULATOR])).toBe(false)

    // M-10 已改为非 PC 承载：即使它曾在 IA:249 标注「白名单可跳」，也不得再进可跳集合
    expect(isAssistantTarget(PAYROLL_PATH, [Role.MERCHANT])).toBe(false)

    // spec「助手白名单限定在 PC 主线内」：底座（S-01 / S-02）与非 PC 承载条目一律不出现
    const merchantTargets = assistantTargets([Role.MERCHANT])
    expect(
      merchantTargets.every((entry) => entry.delivery === 'in-scope' && entry.path !== null),
    ).toBe(true)
    const pageIds = merchantTargets.map((entry) => entry.pageId)
    for (const pageId of ['S-01', 'S-02', 'M-10', 'R-05', 'R-12', 'O-01']) {
      expect(pageIds).not.toContain(pageId)
    }
  })
})