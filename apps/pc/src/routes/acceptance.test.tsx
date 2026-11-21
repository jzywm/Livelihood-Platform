/**
 * 四端验收:`refactor-multi-end-routing` 任务 6.1(四端可达与互不串)+ 6.2(多角色跨场景)。
 *
 * 判据来源:
 * - openspec/changes/refactor-multi-end-routing/tasks.md:39-40(6.1 / 6.2 原文);
 * - 同变更 specs/platform-frontend-routing/spec.md「路由按命名空间与端分层」「登录按主角色落地」
 *   「角色判定基于角色集合」「无权限态与数据级越权分层」四条的 Scenario;
 * - apps/docs/页面清单与信息架构.md:78(五个工作台入口页)、:332(场景切换仅多角色显示)、
 *   :341-346(侧边导航按角色动态显隐);
 * - design.md D1(入口页 `/workspace` 与能力页 `/manage/*` 并存)、D3(角色集合 + primaryRole)、
 *   D5(落地用 `ROLE_HOME_ROUTE`,经营端落 `/workspace` 而不是 `/manage`)。
 *
 * 本文件是**端到端的路由验收**,与 router.test.tsx 的分工:
 * - router.test 按「每条路由一个断言」验证注册表驱动的树;本文件按**端 × 账号**走查,
 *   逐端「入口页 + 至少 2 条深层子路由」一次走完,并把「跨端直接访问落无权限态」与
 *   「多角色无刷新跨场景」一并锁住(这两条是 6.1 / 6.2 的验收点,router.test 未覆盖)。
 * - 证据口径:每条用例都断言三件事——① 布局 heading(消费端无 ScopeShell,改判 RootLayout
 *   外壳)② 页面判据(已实现页取页面本体 h1,未实现页取唯一占位里的「页面编号 页面名」)
 *   ③ 地址不变且不出现「无权限」「页面不存在」。
 *
 * 路由级验收要把页面真的跑起来(enable-shared-pages design.md D3):本文件自带一个 `msw/node`
 * 的 server 承接 `/cred`、`/civic` 等联调端点,页面不再靠「真实网络失败后进错误态」蒙混过关。
 * server 只属于本文件,**不放进全局 `vitest.setup.ts`**,也不与其他测试文件共享实例;
 * `onUnhandledRequest: 'bypass'` 让 auth / health 一类未注册端点照旧放过,不把用例判死。
 *
 * 场景切换的判据(IA:332,2026-11-17 W4 验收整改):`scopeOptionsForRole` 对**单角色恒返回 1 项**
 * (顶栏 `scopes.length > 1` 才渲染切换器),只有多角色才出现「场景切换」。旧断言「单角色只有
 * 消费工作台一项」「单角色 MERCHANT 有 2 项」与 IA:332 相反,是把旧偏差当期望,已按新语义改正。
 *
 * 只做验收,不改生产代码:注册表、路由树、布局一律按现网实现断言(R3 裁决)。
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { setupServer } from 'msw/node'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { Role, clearSession, setSession } from '@minsheng/shared'
import type { Role as RoleType } from '@minsheng/shared'
import { scopeOptionsForRole } from '../layouts/RootLayout'
import { handlers } from '../mocks/handlers'
import { setMockScenario } from '../mocks/scenario'
import { createQueryClient } from '../query/client'
import { useSessionStore } from '../stores/sessionStore'
import { loginLandingRoute, ROUTE_REGISTRY } from './registry'
import { AppRoutes } from './router'

/**
 * 本文件的联调数据 server(design.md D3 的接法):
 * - **只属于本文件**:`setupServer(...handlers)` 在模块作用域构造,`beforeAll` 启动、`afterAll` 关闭;
 *   不进全局 `vitest.setup.ts`、不跨文件共享实例,其他用例的请求口径不受影响;
 * - `onUnhandledRequest: 'bypass'`:未被 handler 承接的端点(登录、健康检查等)照旧放过,
 *   不让它们把路由验收判死;
 * - 场景值复位在本文件的 `afterEach`(`setMockScenario(null)` 等价 success),
 *   避免某条用例切到 `slow` / `error` 后泄漏给下一条(场景口径见 `mocks/scenario.ts`)。
 */
const server = setupServer(...handlers)

beforeAll(() => {
  server.listen({ onUnhandledRequest: 'bypass' })
})

afterAll(() => {
  server.close()
})

/** 角色布局与页面组件都是懒加载 chunk,jsdom 下首次解析慢于 findBy 默认的 1s 窗口(并行负载实测超 5s) */
const LAZY_TIMEOUT = { timeout: 8000 }

/**
 * 首页 G-03 的懒加载链最重(集成 features/home 四模块 + react-query + 四态容器),
 * 全量并行跑测时首次按需转换实测超过 8s,故单独放宽到 15s(口径同 router.test 的 HOME_FIRST_LOAD_TIMEOUT)。
 */
const HOME_FIRST_LOAD_TIMEOUT = { timeout: 15_000 }

/** 把当前地址暴露给断言(声明式路由下没有 router.state 可读,写法沿 router.test 的 LocationProbe) */
function LocationProbe() {
  const location = useLocation()
  return <p data-testid="location">{location.pathname}</p>
}

function renderAt(path: string) {
  render(
    // 首页模块经 useRequestState 消费查询,测试侧补独立查询客户端(每次新实例,避免用例间共享缓存)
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

/**
 * 注入会话:shared 的 setSession 只写内存态、不通知 zustand 镜像,守卫订阅的是 sessionStore,
 * 故外部写入后按既有口径 syncFromAuth 对齐一次(与 router.test / RootLayout.test 同款)。
 * 角色模型是**集合**,`primaryRole` 单列传入,不按数组顺序猜(design.md D3)。
 */
function loginAs(roles: readonly RoleType[], primaryRole: RoleType) {
  setSession({ token: 'jwt-token', roles, primaryRole })
  useSessionStore.getState().syncFromAuth()
}

afterEach(() => {
  cleanup()
  // logout 同时清 shared auth 与 store 镜像(角色集合 / 主角色 / 角色加载态)
  useSessionStore.getState().logout()
  clearSession()
  // 联调场景复位(success):场景值存在 localStorage,不复位会跨用例泄漏成 slow / error
  setMockScenario(null)
})

/** 角色布局的首屏判据:ScopeShell 的 h2 逐字为「{能力域中文名}布局」 */
async function expectLayout(label: string) {
  expect(await screen.findByRole('heading', { name: `${label}布局` }, LAZY_TIMEOUT)).toBeTruthy()
}

/**
 * 消费端的外壳判据:根命名空间没有 ScopeShell(`/` 是 RootLayout 的 index),
 * 故外壳证据取 RootLayout 的顶栏与侧边导航各一次(外壳全应用只渲染一次)。
 */
async function expectRootShell() {
  expect(await screen.findByRole('navigation', { name: '侧边导航' }, LAZY_TIMEOUT)).toBeTruthy()
  // 顶栏唯一性按 AppHeader 的稳定测试标识断言:消费端首页的 PageContainer 也渲染一个
  // 语义化 `<header>`(同样命中 banner 角色),用 role 计数会把页面级 header 误当成第二个顶栏。
  expect(screen.getAllByTestId('app-header')).toHaveLength(1)
  expect(screen.getAllByRole('navigation', { name: '侧边导航' })).toHaveLength(1)
}

/** 一条「端 × 路由」的走查样例 */
interface ReachCase {
  /** 直达路径:注册表登记值(动态段给示例值) */
  readonly path: string
  /** 所属布局的 heading 前缀;`null` = 消费端根命名空间,改判 RootLayout 外壳 */
  readonly layout: string | null
  /** 页面判据:已实现页为页面本体标题,未实现页为 PagePlaceholder 的 `页面编号 页面名` */
  readonly pageHeading: string
  /** 该页有独立页面组件(不渲染占位) */
  readonly implemented?: boolean
  /** 取数页须走成功态(拿到联调数据):等成功态证据,并断言不出现「对象不存在」文案 */
  readonly expectLoaded?: boolean
  /** 数据态证据:断言只在拿到联调数据时才存在的节点(空列表 / 请求被 bypass 时必然不出现) */
  readonly expectData?: () => Promise<void>
  /** 首页懒加载链,判据窗口与用例级超时单独放宽 */
  readonly homeFirstLoad?: boolean
}

/**
 * 6.1 逐端走查:入口页 + 至少 2 条深层子路由,全部以该端主角色登录后直达。
 * 页面判据:已实现页取页面本体 h1(共享能力域三页见 `enable-shared-pages` design.md D2),
 * 未实现页仍取占位里的「页面编号 页面名」(与 `routes/registry.ts` 的 IA §3 原文逐字一致)。
 */
const CONSUMER_CASES: readonly ReachCase[] = [
  // G-03 首页(消费工作台·角色化落地)——已实现页,判据取页面本体 h1
  { path: '/', layout: null, pageHeading: '石家庄 · 民生甄选', implemented: true, homeFirstLoad: true },
  // S-01 商户搜索/列表(共享能力域,给消费端作首条深层子路由)——已实现页,判据取页面本体 h1「找好店」
  {
    path: '/shops',
    layout: null,
    pageHeading: '找好店',
    implemented: true,
    // 数据态证据:商户卡只在拿到列表数据时渲染(`MerchantGrid` 空列表返回 null),
    // 请求被 bypass 会落到错误态,这里等不到卡片 → 必红
    expectData: async () => {
      expect(
        (await screen.findAllByTestId('merchant-card', undefined, LAZY_TIMEOUT)).length,
      ).toBeGreaterThan(0)
    },
  },
  // S-02 一店一档档案公开页(共享能力域,`/shops/:id`):id 取联调数据列表的首个商户
  // (design.md Risks「S-02 用例用列表第一个 id,避免 404」),并要求详情走成功态
  {
    path: '/shops/mer_202601001',
    layout: null,
    pageHeading: '一店一档',
    implemented: true,
    expectLoaded: true,
  },
  // S-04 红黑榜公示(共享能力域)——已实现页,判据取页面本体 h1「红黑榜」
  {
    path: '/rankings',
    layout: null,
    pageHeading: '红黑榜',
    implemented: true,
    // 数据态证据:榜单条目(`ul > li`)只在拿到红黑榜数据时渲染,空榜渲染的是 emptyText;
    // 请求被 bypass 会落到错误态,这里等不到榜单区域 → 必红
    expectData: async () => {
      const list = await screen.findByTestId('rankings-rank-list', undefined, LAZY_TIMEOUT)
      expect(within(list).getAllByRole('listitem').length).toBeGreaterThan(0)
    },
  },
  // S-06 扫码验真/溯源结果页(共享能力域,带动态段;组件尚未接入,仍由唯一占位承接)
  { path: '/trace/T1', layout: null, pageHeading: 'S-06 扫码验真/溯源结果页' },
]

const MERCHANT_CASES: readonly ReachCase[] = [
  // M-01 经营工作台:入口页 /workspace,不是能力域前缀 /manage(design.md D1/D5)
  { path: '/workspace', layout: '经营工作台', pageHeading: 'M-01 经营工作台' },
  // M-10 工资代付
  { path: '/manage/payroll', layout: '经营工作台', pageHeading: 'M-10 工资代付' },
  // M-22 商品上架管理
  { path: '/manage/products', layout: '经营工作台', pageHeading: 'M-22 商品上架管理' },
]

const REGULATOR_CASES: readonly ReachCase[] = [
  // R-01 监管工作台(前缀 index)
  { path: '/supervise', layout: '监管工作台', pageHeading: 'R-01 监管工作台' },
  // R-12 工单分派/升级
  { path: '/supervise/tickets', layout: '监管工作台', pageHeading: 'R-12 工单分派/升级' },
  // R-11 资金流水审计
  { path: '/supervise/funds', layout: '监管工作台', pageHeading: 'R-11 资金流水审计' },
]

const OPERATOR_CASES: readonly ReachCase[] = [
  // O-01 配送运营工作台(前缀 index)
  { path: '/ops', layout: '运营工作台', pageHeading: 'O-01 配送运营工作台' },
  // O-02 配送订单管理
  { path: '/ops/delivery/orders', layout: '运营工作台', pageHeading: 'O-02 配送订单管理' },
  // O-03 配送调度看板
  { path: '/ops/delivery/dispatch', layout: '运营工作台', pageHeading: 'O-03 配送调度看板' },
]

/** 一条案例的完整断言:布局 → 页面 → 非无权限/非兜底 → 地址未变 */
async function expectReachable(item: ReachCase) {
  if (item.layout === null) {
    await expectRootShell()
  } else {
    await expectLayout(item.layout)
  }

  const headingWindow = item.homeFirstLoad === true ? HOME_FIRST_LOAD_TIMEOUT : LAZY_TIMEOUT
  expect(await screen.findByRole('heading', { name: item.pageHeading }, headingWindow)).toBeTruthy()

  // 有权限进入:不呈现无权限态(design.md D7:路由级拒绝是另一种语义)
  expect(screen.queryByRole('heading', { name: '无权限' })).toBeNull()
  // 命中自己的落点,不落到全站兜底页
  expect(screen.queryByRole('heading', { name: '页面不存在' })).toBeNull()
  if (item.implemented === true) {
    expect(screen.queryByTestId('page-placeholder')).toBeNull()
  } else {
    // 未交付页由唯一占位承接(design.md D8),仍保留所在布局与守卫
    expect(screen.getByTestId('page-placeholder')).toBeTruthy()
  }
  // 取数页须走成功态:先等只在档案成功态出现的证据,再断言没有「对象不存在」文案。
  // 只做负向断言不行——加载中也看不到该文案,等于没验到「拿到联调数据」。
  if (item.expectLoaded === true) {
    expect(await screen.findByTestId('shop-complaint-link', undefined, LAZY_TIMEOUT)).toBeTruthy()
    expect(screen.queryByText('商户不存在或已下架')).toBeNull()
  }
  // 数据态证据:只有真正拿到联调数据才会出现的节点(2.2「/shops 与 /rankings 能拿到联调数据」);
  // 页面 h1 由 PageLayout 的 title 渲染、与数据无关,单靠 h1 不能证明取数通道被 handler 承接
  if (item.expectData !== undefined) {
    await item.expectData()
  }
  // 直达不被重定向(经营入口 /workspace 尤其不能被弹到 /manage)
  expect(currentPath()).toBe(item.path)
}

/** 单端走查:同一角色登录,逐条直达入口页与深层子路由 */
function describeReach(
  title: string,
  roles: readonly RoleType[],
  primaryRole: RoleType,
  cases: readonly ReachCase[],
) {
  describe(title, () => {
    for (const item of cases) {
      it(`${primaryRole} 直达 ${item.path} 渲染 ${item.pageHeading}`, async () => {
        loginAs(roles, primaryRole)

        renderAt(item.path)

        await expectReachable(item)
      }, item.homeFirstLoad === true ? 25_000 : 20_000)
    }
  })
}

describeReach('6.1 消费端(CONSUMER):根命名空间可达', [Role.CONSUMER], Role.CONSUMER, CONSUMER_CASES)

describeReach('6.1 经营端(MERCHANT):/workspace 与 /manage/* 并存', [Role.MERCHANT], Role.MERCHANT, MERCHANT_CASES)
describeReach('6.1 监管端(REGULATOR):/supervise/* 可达', [Role.REGULATOR], Role.REGULATOR, REGULATOR_CASES)
describeReach('6.1 运营端(OPERATOR):/ops/* 可达', [Role.OPERATOR], Role.OPERATOR, OPERATOR_CASES)

/**
 * 6.1 命名空间分层本身的两条判据(spec「路由按命名空间与端分层」的 Scenario
 * 「URL 不暴露端名」与 IA:78 的五个工作台入口页):
 * 端只体现在布局与入口页,URL 里不出现 `consumer` / `merchant` / `supervision` 一类端名段。
 */
const FORBIDDEN_PATH_SEGMENTS = ['consumer', 'merchant', 'supervision'] as const

describe('6.1 命名空间分层:URL 不暴露端名、五个工作台入口页齐备', () => {
  it('注册表全部路径的段里不出现 consumer / merchant / supervision', () => {
    const offenders = ROUTE_REGISTRY.flatMap((entry) => {
      const path = entry.path
      if (path === null) return []
      const segments = path.split('/')
      return FORBIDDEN_PATH_SEGMENTS.some((segment) => segments.includes(segment))
        ? [`${entry.pageId} ${path}`]
        : []
    })

    expect(offenders).toEqual([])
  })

  it('五个场景工作台入口页都在注册表(IA:78):/、/workspace、/supervise、/ops、/rider', () => {
    const entryPaths = new Set(ROUTE_REGISTRY.flatMap((entry) => (entry.path === null ? [] : [entry.path])))

    for (const path of ['/', '/workspace', '/supervise', '/ops', '/rider']) {
      expect(entryPaths.has(path), `缺少工作台入口页 ${path}`).toBe(true)
    }
  })
})

/**
 * 6.1 跨端互不串:以 A 端角色直达 B 端前缀,一律落无权限态,且 MUST NOT 渲染 B 端布局与页面
 * (spec「无权限态与数据级越权分层」Scenario「路由级拒绝呈现明确状态」:不得是空白页)。
 *
 * 覆盖组合(6 条):CONSUMER→/supervise、CONSUMER→/ops、MERCHANT→/ops、REGULATOR→/workspace、
 * OPERATOR→/supervise、OPERATOR→/workspace。四条角色都在出发侧出现至少一次,运营端(OPERATOR)
 * 出发的两条是本轮补的(W4 验收非阻断 6.1:原用例只覆盖 3 对、且没有 OPERATOR 出发)。
 *
 * 无权限态还必须给出「返回首页」出口(spec「路由级拒绝呈现明确状态」:MUST 给出返回或求助入口)。
 * 该链接由另一组在 `pages/placeholders.tsx` 的 `ForbiddenPage` 增补(`data-testid="forbidden-back"`,
 * 目标由 `CONSUMER_HOME_PATH` 统一为 `/`),本组修改期间已落地,故这里同时断言:存在、可访问名称为
 * 「返回首页」、href 指向 `/`。**不点击它**,避免每条跨端用例都额外触发一次首页懒加载与取数。
 */
const CROSS_CASES: ReadonlyArray<{
  readonly path: string
  readonly role: RoleType
  /** 目标端布局 heading 前缀(MUST NOT 渲染) */
  readonly foreignLayout: string
  /** 目标端 index 页面 heading(MUST NOT 渲染) */
  readonly foreignPage: string
}> = [
  // 消费端角色 → 监管端前缀
  { path: '/supervise', role: Role.CONSUMER, foreignLayout: '监管工作台', foreignPage: 'R-01 监管工作台' },
  // 消费端角色 → 运营端前缀
  { path: '/ops', role: Role.CONSUMER, foreignLayout: '运营工作台', foreignPage: 'O-01 配送运营工作台' },
  // 经营端角色 → 运营端前缀
  { path: '/ops', role: Role.MERCHANT, foreignLayout: '运营工作台', foreignPage: 'O-01 配送运营工作台' },
  // 监管端角色 → 经营端入口页
  { path: '/workspace', role: Role.REGULATOR, foreignLayout: '经营工作台', foreignPage: 'M-01 经营工作台' },
  // 运营端角色 → 监管端前缀
  { path: '/supervise', role: Role.OPERATOR, foreignLayout: '监管工作台', foreignPage: 'R-01 监管工作台' },
  // 运营端角色 → 经营端入口页
  { path: '/workspace', role: Role.OPERATOR, foreignLayout: '经营工作台', foreignPage: 'M-01 经营工作台' },
]

describe('6.1 跨端直接访问一律落无权限态(互不串)', () => {
  for (const item of CROSS_CASES) {
    it(`${item.role} 直达 ${item.path} 呈现无权限态且不渲染${item.foreignLayout}布局`, async () => {
      loginAs([item.role], item.role)

      renderAt(item.path)

      expect(await screen.findByRole('heading', { name: '无权限' }, LAZY_TIMEOUT)).toBeTruthy()
      // 无权限态给出可理解文案,不是空白页(spec「路由级拒绝呈现明确状态」)
      expect(screen.getByText(/当前账号没有该工作台的权限/)).toBeTruthy()
      // 目标端的布局 MUST NOT 被渲染(守卫先于布局判定)
      expect(screen.queryByRole('heading', { name: `${item.foreignLayout}布局` })).toBeNull()
      // 目标端的页面本体同样不得漏出(守卫先于页面渲染,占位也不例外)
      expect(screen.queryByRole('heading', { name: item.foreignPage })).toBeNull()
      expect(screen.queryByTestId('page-placeholder')).toBeNull()
      // 无权限态必须给出返回出口:存在、可访问名称为「返回首页」、指向消费端根命名空间 `/`
      const back = screen.getByTestId('forbidden-back')
      expect(back.getAttribute('href')).toBe('/')
      expect(screen.getByRole('link', { name: '返回首页' })).toBeTruthy()
      // 地址保持不变:守卫渲染无权限态,不改写成别的落地页
      expect(currentPath()).toBe(item.path)
    }, 20_000)
  }
})

/**
 * 6.2 多角色跨场景:
 * - 登录后**按登录返回的角色**落地(`SessionView.role`,见 `LoginPage` 的 `loginLandingRoute`),
 *   本条以登录返回 MERCHANT 为例 → `/workspace`;
 * - 其余角色所属前缀可**无刷新**进入:先 `/workspace`,再从顶栏场景切换跳到 `/`(消费工作台),
 *   然后再切回 `/workspace`,全程同一文档、外壳只渲染一次(IA:332「场景切换仅多角色显示」)。
 *
 * 口径边界(必须连读):这里的「登录返回角色」指 ACC-06 `SessionView.role` 的**单值**;
 * `/acc/me` 的 `roles` / `primaryRole` 多角色契约受 tasks 7.1 阻塞(联调口径 `pending.md` P-15),
 * 前端只在 `features/home/useAccountProfile.ts` 预留读取位,**本文件用 `setSession` 注入角色集合**
 * 来验证路由语义,未做真实后端登录走查。
 */
describe('6.2 多角色跨场景(一人多角色,按登录返回的角色落地)', () => {
  it('[CONSUMER, MERCHANT] 登录返回角色=MERCHANT:/workspace 与 / 均可达且无需刷新', async () => {
    loginAs([Role.CONSUMER, Role.MERCHANT], Role.MERCHANT)

    renderAt('/workspace')

    // 落点 = 登录返回角色(MERCHANT)的落地路由 /workspace,渲染 M-01
    await expectReachable({ path: '/workspace', layout: '经营工作台', pageHeading: 'M-01 经营工作台' })

    // 多角色 → 顶栏出现场景切换(IA:332)
    const switcher = screen.getByRole('navigation', { name: '场景切换' })
    expect(within(switcher).getByRole('button', { name: '消费工作台' })).toBeTruthy()
    expect(within(switcher).getByRole('button', { name: '经营工作台' })).toBeTruthy()

    // 无刷新进入其余角色所属前缀:跳到消费工作台 `/`(同一文档内导航,不重新登录)
    fireEvent.click(within(switcher).getByRole('button', { name: '消费工作台' }))
    await waitFor(() => expect(currentPath()).toBe('/'), { timeout: 8000 })
    expect(
      await screen.findByRole('heading', { name: '石家庄 · 民生甄选' }, HOME_FIRST_LOAD_TIMEOUT),
    ).toBeTruthy()
    expect(screen.queryByRole('heading', { name: '无权限' })).toBeNull()

    // 再切回经营端:跨场景双向可达,且外壳(顶栏)始终只有一份 → 未整页重挂
    fireEvent.click(
      within(screen.getByRole('navigation', { name: '场景切换' })).getByRole('button', {
        name: '经营工作台',
      }),
    )
    await waitFor(() => expect(currentPath()).toBe('/workspace'), { timeout: 8000 })
    await expectLayout('经营工作台')
    expect(screen.getAllByRole('banner')).toHaveLength(1)
  }, 25_000)

  it('[CONSUMER] 单角色:场景切换项恒为 1 项,顶栏不渲染切换器(IA:332)', async () => {
    // 纯函数:消费端角色没有角色专属前缀(scopeOfRole 为 null),回落到消费工作台一项
    expect(scopeOptionsForRole([Role.CONSUMER])).toHaveLength(1)

    loginAs([Role.CONSUMER], Role.CONSUMER)

    renderAt('/')

    // 外壳已渲染(顶栏 + 侧边导航各一份)后再断言「场景切换」不在场
    await expectRootShell()
    expect(screen.queryByRole('navigation', { name: '场景切换' })).toBeNull()
  }, 25_000)

  it('[MERCHANT] 单角色:场景切换项恒为 1 项,顶栏不渲染切换器(IA:332)', async () => {
    // 纯函数:单角色只有自己场景一项(不是「消费工作台 + 经营工作台」两项,旧期望已删)
    expect(scopeOptionsForRole([Role.MERCHANT])).toHaveLength(1)

    loginAs([Role.MERCHANT], Role.MERCHANT)

    renderAt('/workspace')

    await expectLayout('经营工作台')
    expect(screen.queryByRole('navigation', { name: '场景切换' })).toBeNull()
  }, 20_000)

  it('[CONSUMER, MERCHANT] 多角色:场景切换项多于 1 项且顶栏渲染切换器(IA:332)', async () => {
    const options = scopeOptionsForRole([Role.CONSUMER, Role.MERCHANT])
    expect(options.length).toBeGreaterThan(1)
    expect(options).toEqual([
      { key: '/', label: '消费工作台' },
      { key: '/workspace', label: '经营工作台' },
    ])

    loginAs([Role.CONSUMER, Role.MERCHANT], Role.MERCHANT)

    renderAt('/workspace')

    await expectLayout('经营工作台')
    const switcher = await screen.findByRole('navigation', { name: '场景切换' }, LAZY_TIMEOUT)
    expect(within(switcher).getByRole('button', { name: '消费工作台' })).toBeTruthy()
    expect(within(switcher).getByRole('button', { name: '经营工作台' })).toBeTruthy()
  }, 20_000)

  it('登录落地由「登录返回角色 → 落地路由」单一映射决定(D5):经营端 /workspace、消费端 /', () => {
    // 登录回包的单值角色(SessionView.role)经 loginLandingRoute 落地
    expect(loginLandingRoute(Role.MERCHANT)).toBe('/workspace')
    expect(loginLandingRoute(Role.CONSUMER)).toBe('/')
    expect(loginLandingRoute(Role.REGULATOR)).toBe('/supervise')
    expect(loginLandingRoute(Role.OPERATOR)).toBe('/ops')
    // MUST NOT 用「角色 → 前缀」反推:经营端落地不是 /manage
    expect(loginLandingRoute(Role.MERCHANT)).not.toBe('/manage')
  })
})