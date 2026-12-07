/**
 * 端到端路由验收:`refactor-multi-end-routing` 任务 6.1(可达与互不串)+ 6.2(多角色跨场景),
 * 路由面已按 `refactor-pc-route-scope` 收敛(见下方「交付面收敛」段)。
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
 *   PC 承载端「入口页 + 至少 2 条深层子路由」一次走完,并把「跨端直接访问落无权限态」与
 *   「多角色无刷新跨场景」一并锁住(这两条是 6.1 / 6.2 的验收点,router.test 未覆盖);
 *   运营 / 骑手两端的入口已属非 PC 承载,由「页面不存在」用例组覆盖。
 * - 证据口径:每条用例都断言三件事——① 布局 heading(消费端无 ScopeShell,改判 RootLayout
 *   外壳)② 页面判据(已实现页优先取页面根节点 `data-testid`,不以易漂移的 h1 文案为唯一证据;
 *   未实现页取唯一占位里的「页面编号 页面名」)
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
 * - 交付面收敛(refactor-pc-route-scope 任务 2.3 → trim-pc-to-delivered-scope 任务 1.5,
 *   spec「非 PC 承载路径呈现承载说明」已 REMOVED):PC 只挂 16 条可路由(11 条有 path 的主线 +
 *   5 条底座),非 PC 承载的已登记路径不再渲染页面本体与角色布局;直达时与完全未登记的路径
 *   **同语义**落全站兜底「页面不存在」(承载说明分支挂开关关闭,design D7)。故本文件的逐端走查
 *   只把可路由路径当正例(`/trace/T1`、`/manage/payroll`、`/supervise/tickets`、`/ops*`、`/rider*`、
 *   `/orders` 一律移到「直达落『页面不存在』」用例组,断言 404 结果卡在场、页面本体/布局壳与
 *   已下线的承载说明都不在场);
 * 跨端互不串只取真实挂载的 `/workspace` 与 `/supervise` 当着落点。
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
import { loginLandingRoute, outOfScopeRoute, ROUTE_REGISTRY, routableRoutes } from './registry'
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
  // 登录落地用例还要读守卫写入的来路(state.from),故探针一并暴露它(仅新增节点,不改既有断言口径)
  const from = (location.state as { from?: unknown } | null)?.from
  return (
    <>
      <p data-testid="location">{`${location.pathname}${location.search}`}</p>
      <p data-testid="location-from">{typeof from === 'string' ? from : ''}</p>
    </>
  )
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

/**
 * 当前地址(路径 + 查询串)。
 *
 * 六条经营页的「直达」用例只用裸路径,故既有断言仍等价于「路径不变」;
 * 下钻用例要用查询串锁定 `?status=PAID`(任务 7.1 的端到端判据),因此探针带上 `location.search`。
 */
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
 * 顶栏唯一性(tasks 2.4 按新结构改写):顶栏根节点是 antd `Layout.Header`,标签仍是 `<header>`,
 * 对读屏仍是 **banner 地标**,故用 `getAllByRole('banner')` 计长度来真的验唯一,而不是只查存在。
 * 改造前页面级 `PageContainer` 也渲染过一个 `<header>`,据此曾退化为按 `data-testid="app-header"`
 * 计数;antd 外壳落地后页面层不再渲染 banner(`PageLayout` 的页头是 h1 区块),role 计数才成立。
 * `data-testid` 与 `ant-layout-header` 只作**补充锚点**:确认这唯一一个就是 AppHeader 的根节点,
 * 排除「恰好只有一个别的 header」的假阳性。
 */
function expectSingleHeader() {
  const banners = screen.getAllByRole('banner')
  expect(banners).toHaveLength(1)
  const header = banners[0]
  expect(header.getAttribute('data-testid')).toBe('app-header')
  expect(header.classList.contains('ant-layout-header')).toBe(true)
}

/**
 * 消费端的外壳判据:根命名空间没有 ScopeShell(`/` 是 RootLayout 的 index),
 * 故外壳证据取 RootLayout 的顶栏与侧边导航各一次(外壳全应用只渲染一次)。
 * 导航地标按可访问名称计数:整页 MUST 只有一份(spec「后台布局承载导航且地标不退化」)。
 */
async function expectRootShell() {
  expect(await screen.findByRole('navigation', { name: '侧边导航' }, LAZY_TIMEOUT)).toBeTruthy()
  expectSingleHeader()
  expect(screen.getAllByRole('navigation', { name: '侧边导航' })).toHaveLength(1)
}

/**
 * 场景切换器的判据(tasks 2.4 按新结构改写):新结构是顶栏内的**按钮组**——
 * `<nav aria-label="场景切换">` 里一排原生 `button`,不再是改造前的 `Dropdown`。故断言:
 * ① 切换器挂在唯一 banner(顶栏)内,即「顶栏渲染切换器」;
 * ② 项即按钮,按可访问名称逐项命中,且按钮数与场景数一致;
 * ③ 当前项带 `data-current="true"` 与 `aria-current="true"`,非当前项两者皆无。
 */
function expectScopeSwitcher(currentLabel: string, labels: readonly string[]) {
  const header = screen.getByRole('banner')
  const switcher = within(header).getByRole('navigation', { name: '场景切换' })
  const buttons = within(switcher).getAllByRole('button')
  expect(buttons.map((button) => button.textContent)).toEqual([...labels])
  for (const label of labels) {
    expect(within(switcher).getByRole('button', { name: label })).toBeTruthy()
  }
  const current = within(switcher).getByRole('button', { name: currentLabel })
  expect(current.getAttribute('data-current')).toBe('true')
  expect(current.getAttribute('aria-current')).toBe('true')
  for (const button of buttons) {
    if (button === current) continue
    expect(button.getAttribute('data-current')).toBeNull()
    expect(button.getAttribute('aria-current')).toBeNull()
  }
}

/** 切换器「当前项」的异步判据:跨场景跳转后等当前项标记落到目标按钮上 */
async function expectCurrentScope(label: string) {
  await waitFor(
    () =>
      expect(
        within(screen.getByRole('navigation', { name: '场景切换' }))
          .getByRole('button', { name: label })
          .getAttribute('data-current'),
      ).toBe('true'),
    { timeout: 8000 },
  )
}

/** 一条「端 × 路由」的走查样例 */
interface ReachCase {
  /** 直达路径:注册表登记值(动态段给示例值) */
  readonly path: string
  /** 所属布局的 heading 前缀;`null` = 消费端根命名空间,改判 RootLayout 外壳 */
  readonly layout: string | null
  /** 页面判据:已实现页为页面本体标题,未实现页为 PagePlaceholder 的 `页面编号 页面名` */
  readonly pageHeading: string
  /** 页面根节点稳定标识:已实现页用它证明「直达页面本体」,不以易漂移的 h1 文案为唯一证据 */
  readonly pageTestId?: string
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
  // G-08 画像管理（add-profile-management-page 任务 1.2 / design.md D9 路由验收）：
  // 已实现页不再落统一占位，判据取 ProfilePage 的根节点 `profile-page` 与页面本体 h1；
  // 本用例以纯 CONSUMER 直达，而「非消费端被拒 / 未登录引导登录」由 access.test 的 G-08 用例组覆盖。
  {
    path: '/me/profile',
    layout: null,
    pageHeading: '个人中心·画像管理（四权）',
    implemented: true,
    pageTestId: 'profile-page',
  },
  // S-06 扫码验真/溯源结果页(`/trace/T1`)已属「非 PC 承载」,不再进逐端走查的正例:
  // 它的新语义在下方 `OUT_OF_SCOPE_CASES` 里断言(直达落「页面不存在」,不渲染页面本体)。
]

/**
 * 六条经营端页面（add-manage-backoffice-pages 任务 7.1）：pageId 登记后直达页面本体，
 * 判据取页面自身 h1（页面名逐字取注册表/页面 PAGE_TITLE），并断言不再落统一占位。
 * `/workspace` 是经营入口页（M-01），不是能力域前缀 `/manage`（design.md D1/D5）。
 * 三条取数页再等只在成功数据下出现的表格节点，证明联调 handler 的注册顺序确实让
 * 经营页自己的样本先命中（订单页尤其：默认无筛选时必须能列出全部状态）。
 */
const MERCHANT_CASES: readonly ReachCase[] = [
  {
    path: '/workspace',
    layout: '经营工作台',
    pageHeading: '经营工作台',
    pageTestId: 'manage-dashboard-page',
    implemented: true,
    expectData: async () => {
      // 工作台页面根（指标卡网格）只在页面本体渲染时存在
      expect(await screen.findByTestId('manage-dashboard-page', {}, LAZY_TIMEOUT)).toBeTruthy()
    },
  },
  {
    path: '/manage/products',
    layout: '经营工作台',
    pageHeading: '商品上架管理',
    pageTestId: 'manage-products-page',
    implemented: true,
    expectData: async () => {
      // 商品表格只在 manage-products 的「我的商品」样本先命中时渲染
      expect(await screen.findByTestId('manage-products-table', {}, LAZY_TIMEOUT)).toBeTruthy()
    },
  },
  {
    path: '/manage/orders',
    layout: '经营工作台',
    pageHeading: '订单处理',
    pageTestId: 'manage-orders-page',
    implemented: true,
    expectData: async () => {
      // 默认无 status 筛选:订单表格必须存在,证明 manage-orders 的按状态/全量样本先命中
      expect(await screen.findByTestId('orders-table', {}, LAZY_TIMEOUT)).toBeTruthy()
    },
  },
  {
    path: '/manage/shop',
    layout: '经营工作台',
    pageHeading: '档案与价目表维护',
    pageTestId: 'manage-profile-page',
    implemented: true,
  },
  {
    path: '/manage/certificates',
    layout: '经营工作台',
    pageHeading: '证照上传 / OCR 预审',
    implemented: true,
  },
  {
    path: '/manage/seckill',
    layout: '经营工作台',
    pageHeading: '秒杀活动配置',
    pageTestId: 'manage-seckill-page',
    implemented: true,
    expectData: async () => {
      // 秒杀表格只在 PRD-6 活动列表样本先命中时渲染
      expect(await screen.findByTestId('seckill-table', {}, LAZY_TIMEOUT)).toBeTruthy()
    },
  },
]

const REGULATOR_CASES: readonly ReachCase[] = [
  // R-01 监管工作台(前缀 index;add-supervise-workbench-page 任务 3.1 起页面本体已交付,
  // 占位不再承接 `/supervise`)。判据同监管四页:页面根 testId 为主,h1 只作补充。
  {
    path: '/supervise',
    layout: '监管工作台',
    pageHeading: '监管工作台',
    pageTestId: 'supervise-workbench-page',
    implemented: true,
  },
  // 监管四页(add-supervise-pages 任务 5.2,G6):pageId 登记后直达页面本体。
  // 判据以页面根节点 testId 为主(见 `pageTestId` 注释),h1 只作补充,占位文案不得出现。
  {
    path: '/supervise/archives', // R-02 全量档案核验
    layout: '监管工作台',
    pageHeading: '全量档案核验',
    pageTestId: 'supervise-archives-page',
    implemented: true,
  },
  {
    path: '/supervise/funds', // R-11 资金流水审计(PC 主线)
    layout: '监管工作台',
    pageHeading: '资金流水审计',
    pageTestId: 'supervise-funds-page',
    implemented: true,
  },
  {
    path: '/supervise/credit', // R-04 信用总览(PC 主线;替换原 R-12 工单分派/升级,后者已属非 PC 承载)
    layout: '监管工作台',
    pageHeading: '信用总览',
    pageTestId: 'supervise-credit-page',
    implemented: true,
  },
  {
    path: '/supervise/rankings', // R-22 红黑榜公示查询(注册表 name 仍为「红黑榜管理」,父 agent 裁决 1)
    layout: '监管工作台',
    pageHeading: '红黑榜公示查询',
    pageTestId: 'supervise-rankings-page',
    implemented: true,
  },
]

/**
 * 曾可直达、现属「非 PC 承载」的走查样例(tasks 2.3 裁决;trim-pc-to-delivered-scope 任务 1.5 / R-8)。
 *
 * 这些条目仍在注册表里(路径与页面名不删),但不进路由树:直达与完全未登记的路径同语义,
 * 落全站兜底「页面不存在」(承载说明分支挂开关关闭,design D7),页面本体(含唯一占位)与
 * 所属角色布局壳都 MUST NOT 渲染。`foreignLayout` 是该路径曾经所在的布局,
 * 用来证明「不只页面没渲染,连布局都没为一条未挂载路由启动」。
 */
interface OutOfScopeCase {
  /** 直达路径:注册表登记值(动态段给示例值) */
  readonly path: string
  /** 注册表页面编号,用来确认命中的正是这条已登记条目 */
  readonly pageId: string
  /** 注册表页面名,用来确认页面本体(「页面编号 页面名」标题)确实没有渲染 */
  readonly name: string
  /** 曾经所属的角色布局 heading 前缀;`undefined` = 根命名空间(无角色布局) */
  readonly foreignLayout?: string
  /** 以该身份直达(角色仍是会话事实源,只是这类路径已不挂守卫) */
  readonly role: RoleType
}

const OUT_OF_SCOPE_CASES: readonly OutOfScopeCase[] = [
  // S-06 扫码验真/溯源结果页(动态模板 `/trace/:code` 的实例路径)
  { path: '/trace/T1', pageId: 'S-06', name: '扫码验真/溯源结果页', role: Role.CONSUMER },
  // S-21 我的订单(原逐端走查未单列,裁决点名补上)
  { path: '/orders', pageId: 'S-21', name: '我的订单（采购/消费）', role: Role.CONSUMER },
  // M-10 工资代付(经营域,曾是白名单页)
  {
    path: '/manage/payroll',
    pageId: 'M-10',
    name: '工资代付',
    foreignLayout: '经营工作台',
    role: Role.MERCHANT,
  },
  // R-12 工单分派/升级(监管域,曾是白名单页)
  {
    path: '/supervise/tickets',
    pageId: 'R-12',
    name: '工单分派/升级',
    foreignLayout: '监管工作台',
    role: Role.REGULATOR,
  },
  // O-01~O-03:运营端整棵树零可挂载条目,不挂载(不是空壳布局)
  {
    path: '/ops',
    pageId: 'O-01',
    name: '配送运营工作台',
    foreignLayout: '运营工作台',
    role: Role.OPERATOR,
  },
  {
    path: '/ops/delivery/orders',
    pageId: 'O-02',
    name: '配送订单管理',
    foreignLayout: '运营工作台',
    role: Role.OPERATOR,
  },
  {
    path: '/ops/delivery/dispatch',
    pageId: 'O-03',
    name: '配送调度看板',
    foreignLayout: '运营工作台',
    role: Role.OPERATOR,
  },
  // D-01 / D-03:骑手端整棵树同样零可挂载条目
  { path: '/rider', pageId: 'D-01', name: '骑手工作台', foreignLayout: '骑手工作台', role: Role.WORKER },
  {
    path: '/rider/profile',
    pageId: 'D-03',
    name: '车辆与资质',
    foreignLayout: '骑手工作台',
    role: Role.WORKER,
  },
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

  // 直达页面本体:页面根节点的稳定 testId 必须在场,且占位页文案不得出现
  // (只断 h1 文案时,页面被占位或文案漂移都可能漏判,故以根节点标识为主证据)
  if (item.pageTestId !== undefined) {
    expect(await screen.findByTestId(item.pageTestId, {}, LAZY_TIMEOUT)).toBeTruthy()
    expect(screen.queryByText(/本页尚未交付/)).toBeNull()
  }

  // 有权限进入:不呈现无权限态(design.md D7:路由级拒绝是另一种语义)
  expect(screen.queryByRole('heading', { name: '无权限' })).toBeNull()
  // 命中自己的落点,不落到全站兜底页
  expect(screen.queryByRole('heading', { name: '页面不存在' })).toBeNull()
  // 也不得被误判为「非 PC 承载」:这是一条真正挂载了的路由(tasks 2.3 的反向断言)
  expect(screen.queryByTestId('out-of-scope-notice')).toBeNull()
  if (item.implemented === true) {
    expect(screen.queryByTestId('page-placeholder')).toBeNull()
  } else {
    // 未交付页由唯一占位承接(design.md D8),仍保留所在布局与守卫
    expect(screen.getByTestId('page-placeholder')).toBeTruthy()
  }
  // 取数页须走成功态:先等只在档案成功态出现的证据,再断言没有「对象不存在」文案。
  // 只做负向断言不行——加载中也看不到该文案,等于没验到「拿到联调数据」。
  // 证据取档案成功态的主体头(shop-header-name):投诉入口已随非 PC 承载入口下线,
  // 不能再当「加载成功」的哨兵(fix-shop-detail-complaint-entry)。
  if (item.expectLoaded === true) {
    expect(await screen.findByTestId('shop-header-name', undefined, LAZY_TIMEOUT)).toBeTruthy()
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
      }, item.homeFirstLoad === true ? 25_000 : 60_000)
    }
  })
}

describeReach('6.1 消费端(CONSUMER):根命名空间可达', [Role.CONSUMER], Role.CONSUMER, CONSUMER_CASES)

describeReach('6.1 经营端(MERCHANT):/workspace 与 /manage/* 并存', [Role.MERCHANT], Role.MERCHANT, MERCHANT_CASES)
describeReach('6.1 监管端(REGULATOR):/supervise/* 可达', [Role.REGULATOR], Role.REGULATOR, REGULATOR_CASES)

/**
 * spec Requirement「商户工作台概览与待办」Scenario「指标可下钻」（任务 7.1 端到端判据）：
 * 从真实渲染的工作台点「待发货」卡 → 订单处理页 `?status=PAID`，且订单列表**真的**按该状态筛选。
 *
 * 证据链刻意分成三段，避免只断地址：
 * ① 地址带 `status=PAID`；② 订单页的状态筛选控件值为 `PAID`（URL 是页面筛选的唯一真相）；
 * ③ 列表每行状态单元格都是「已付款」（数据确实被端点参数收窄，不是前端摆设）。
 * 全部复用本文件既有的 msw/node server 与真实路由树，不另造测试基础设施。
 */
describe('指标可下钻：工作台「待发货」→ 订单处理页按状态筛选（spec「指标可下钻」）', () => {
  it('点击「待发货」→ /manage/orders?status=PAID 且订单列表只剩已付款订单', async () => {
    loginAs([Role.MERCHANT], Role.MERCHANT)

    renderAt('/workspace')

    await expectLayout('经营工作台')
    // 等「待发货」卡进入成功态（计数来自 TRD-2 的 status=PAID 查询）
    await waitFor(
      () =>
        expect(
          screen.getByTestId('dashboard-metric-pending-shipment').getAttribute('data-state'),
        ).toBe('success'),
      { timeout: 8000 },
    )
    const card = screen.getByTestId('dashboard-metric-pending-shipment')
    fireEvent.click(within(card).getByRole('link'))

    // ① 地址:`/manage/orders?status=PAID`
    await waitFor(() => expect(currentPath()).toBe('/manage/orders?status=PAID'), { timeout: 8000 })
    expect(await screen.findByRole('heading', { name: '订单处理' }, LAZY_TIMEOUT)).toBeTruthy()

    // ② 状态筛选控件按 URL 回填（父 agent 裁决的固定查询键 `status`）
    const statusSelect = screen.getByLabelText('订单状态') as HTMLSelectElement
    expect(statusSelect.value).toBe('PAID')

    // ③ 列表数据态:每行状态都必须是「已付款」（未筛掉的状态不得混入）
    const statusCells = await screen.findAllByTestId(/^order-status-/, {}, LAZY_TIMEOUT)
    expect(statusCells.length).toBeGreaterThan(0)
    for (const cell of statusCells) {
      expect(cell.textContent).toBe('已付款')
    }
  }, 25_000)
})

/**
 * design.md D8 的商户编号试点入口（父 agent 裁决）：装配层读 `?merchantId=`，
 * 仅接受 `/^[A-Za-z0-9_-]{1,64}$/`，不合法按「未提供」处理。
 *
 * 以 M-04 证照页作端到端证据：合法编号 → 挂载证照内容区（会发 CRED-5 请求）；
 * 非法编号（含路径分隔符）→ 只展示「商户编号未就绪」，内容区不挂载、不发请求。
 */
describe('商户编号试点入口 ?merchantId=（design.md D8）', () => {
  it('合法 ?merchantId= 挂载证照内容区，不再显示「未就绪」', async () => {
    loginAs([Role.MERCHANT], Role.MERCHANT)

    renderAt('/manage/certificates?merchantId=mer_202601001')

    expect(
      await screen.findByRole('heading', { name: '证照上传 / OCR 预审' }, LAZY_TIMEOUT),
    ).toBeTruthy()
    expect(await screen.findByTestId('manage-license-archive', {}, LAZY_TIMEOUT)).toBeTruthy()
    expect(screen.queryByText(/商户编号未就绪/)).toBeNull()
  }, 60_000)

  it('非法 ?merchantId= 按未提供处理：只显示未就绪，不挂载内容区', async () => {
    loginAs([Role.MERCHANT], Role.MERCHANT)

    renderAt('/manage/certificates?merchantId=bad%2Fid')

    expect(
      await screen.findByRole('heading', { name: '证照上传 / OCR 预审' }, LAZY_TIMEOUT),
    ).toBeTruthy()
    expect(await screen.findByText(/商户编号未就绪/)).toBeTruthy()
    expect(screen.queryByTestId('manage-license-archive')).toBeNull()
  }, 60_000)
})

/**
 * 已登记但非 PC 承载路径的判据(trim-pc-to-delivered-scope 任务 1.5、design D7;裁决 R-8):
 * 承载说明分支已挂开关并关闭(`PC_CONSUMER_OFFSCOPE_ENTRIES=false`),故直达**已登记**的
 * 非 PC 承载路径与完全未登记的路径**同语义**,落全站兜底「页面不存在」——同一个结果卡、
 * 同一个可访问名称。页面本体(含唯一占位)与曾经所属的角色布局壳都 MUST NOT 渲染,
 * 地址也不得被改写到别的落点。反向还要断言:不呈现已下线的承载说明,也不呈现「无权限」
 * (守卫不作用于未挂载路径)。
 */
async function expectOutOfScope(item: OutOfScopeCase) {
  // 前置事实:本用例依赖该路径确实已登记且交付归属为 out-of-scope(数据保留,只摘消费面)
  const entry = outOfScopeRoute(item.path)
  expect(entry?.pageId).toBe(item.pageId)

  // 与未登记路径同一结果卡:标题与 aria-label 逐字一致
  expect(await screen.findByRole('heading', { name: '页面不存在' }, LAZY_TIMEOUT)).toBeTruthy()
  expect(screen.getByLabelText('页面不存在')).toBeTruthy()

  // 承载说明整块已下线:testid / 标题 / 正文 / 返回工作台入口一律不在
  expect(screen.queryByTestId('out-of-scope-notice')).toBeNull()
  expect(screen.queryByRole('heading', { name: '该能力由小程序端承载' })).toBeNull()
  expect(screen.queryByText(/由小程序端承载/)).toBeNull()
  expect(screen.queryByRole('link', { name: '返回工作台' })).toBeNull()

  // 页面本体 MUST NOT 渲染:既没有唯一占位,也没有「页面编号 页面名」标题
  expect(screen.queryByTestId('page-placeholder')).toBeNull()
  expect(screen.queryByRole('heading', { name: `${item.pageId} ${item.name}` })).toBeNull()
  // 曾经所属的角色布局壳也不得为一条未挂载路由启动
  if (item.foreignLayout !== undefined) {
    expect(screen.queryByRole('heading', { name: `${item.foreignLayout}布局` })).toBeNull()
  }
  // 与守卫拒绝互斥:不是「无权限」
  expect(screen.queryByRole('heading', { name: '无权限' })).toBeNull()
  // 直达不被重定向
  expect(currentPath()).toBe(item.path)
}

describe('6.1 非 PC 承载路径直达:与未登记路径同语义落「页面不存在」,不渲染页面本体与布局壳(任务 1.5 / R-8)', () => {
  for (const item of OUT_OF_SCOPE_CASES) {
    it(`${item.role} 直达 ${item.path} 呈现「页面不存在」且不渲染 ${item.pageId} ${item.name}`, async () => {
      loginAs([item.role], item.role)

      renderAt(item.path)

      await expectOutOfScope(item)
    }, 60_000)
  }
})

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

  it('五个场景工作台入口页仍在注册表(IA:78),PC 只挂载 /、/workspace、/supervise', () => {
    const entryPaths = new Set(ROUTE_REGISTRY.flatMap((entry) => (entry.path === null ? [] : [entry.path])))

    // 页面地图不删:五个入口页仍全部登记(非 PC 承载的 /ops、/rider 也在表内)
    for (const path of ['/', '/workspace', '/supervise', '/ops', '/rider']) {
      expect(entryPaths.has(path), `缺少工作台入口页 ${path}`).toBe(true)
    }

    // 路由面(tasks 2.3):只有消费根、经营入口与监管入口挂载;运营 / 骑手两棵前缀树零可挂载条目
    const routablePaths = new Set(routableRoutes().map((entry) => entry.path))
    for (const path of ['/', '/workspace', '/supervise']) {
      expect(routablePaths.has(path), `${path} 应为 PC 承载`).toBe(true)
    }
    for (const path of ['/ops', '/rider']) {
      expect(routablePaths.has(path), `${path} 不应挂载`).toBe(false)
    }
    // 不挂载的原因是可查的:两条入口页在注册表里属「非 PC 承载」,直达落兜底页「页面不存在」
    expect(outOfScopeRoute('/ops')?.pageId).toBe('O-01')
    expect(outOfScopeRoute('/rider')?.pageId).toBe('D-01')
  })
})

/**
 * 6.1 跨端互不串:以 A 端角色直达 B 端前缀,一律落无权限态,且 MUST NOT 渲染 B 端布局与页面
 * (spec「无权限态与数据级越权分层」Scenario「路由级拒绝呈现明确状态」:不得是空白页)。
 *
 * 覆盖组合(6 条):CONSUMER→/supervise、CONSUMER→/workspace、MERCHANT→/supervise、
 * REGULATOR→/workspace、OPERATOR→/supervise、OPERATOR→/workspace。四条角色都在出发侧出现至少一次。
 *
 * 落点只取**真实挂载**的 PC 主线入口(tasks 2.3):`/supervise`(R-01)与 `/workspace`(M-01)。
 * 原用例中的 `/ops` 两条已删除——运营前缀树零可挂载条目,直达 `/ops` 落兜底页「页面不存在」
 * (见上方 OUT_OF_SCOPE_CASES),不再经过守卫,拿它当「跨端被拒」的正例会变成错误语义。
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
  { path: '/supervise', role: Role.CONSUMER, foreignLayout: '监管工作台', foreignPage: '监管工作台' },
  // 消费端角色 → 经营端入口页
  { path: '/workspace', role: Role.CONSUMER, foreignLayout: '经营工作台', foreignPage: 'M-01 经营工作台' },
  // 经营端角色 → 监管端前缀
  { path: '/supervise', role: Role.MERCHANT, foreignLayout: '监管工作台', foreignPage: '监管工作台' },
  // 监管端角色 → 经营端入口页
  { path: '/workspace', role: Role.REGULATOR, foreignLayout: '经营工作台', foreignPage: 'M-01 经营工作台' },
  // 运营端角色 → 监管端前缀
  { path: '/supervise', role: Role.OPERATOR, foreignLayout: '监管工作台', foreignPage: '监管工作台' },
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
    }, 60_000)
  }
})

/**
 * 完全未登记的路径仍为「页面不存在」(trim-pc-to-delivered-scope 任务 1.5:兜底页在开关关闭态下
 * 对「已登记非 PC 承载」与「完全未登记」两类落空同语义,都是同一张 404 结果卡)。
 *
 * 选路径的要求(tasks 2.3 裁决):必须**完全未登记**,不能拿 `/ops`、`/rider`、`/market` 一类
 * 已登记但非 PC 承载的路径——本组的意义是钉住「没有注册表命中时也不误报为小程序承载」,
 * 而承载说明分支现已随开关关闭,拿已登记路径来测就分不清是「命中后落 404」还是「没命中落 404」。
 * 因此这里用单段的 `/no-such-g6-route`:注册表里没有这条精确路径,也不落入任何动态模板
 * (`/shops/:id`、`/trace/:code` 一类模板首段都是静态段),前置断言先钉住这一点。
 */
describe('完全未登记的路径仍为「页面不存在」,不误报为小程序承载(tasks 2.3)', () => {
  const UNREGISTERED_PATH = '/no-such-g6-route'

  it(`${UNREGISTERED_PATH} 呈现页面不存在,且不出现承载说明`, async () => {
    // 前置事实:该路径确实不在注册表,也不命中任何 out-of-scope 模板
    expect(ROUTE_REGISTRY.some((entry) => entry.path === UNREGISTERED_PATH)).toBe(false)
    expect(outOfScopeRoute(UNREGISTERED_PATH)).toBeUndefined()

    loginAs([Role.CONSUMER], Role.CONSUMER)

    renderAt(UNREGISTERED_PATH)

    expect(await screen.findByRole('heading', { name: '页面不存在' }, LAZY_TIMEOUT)).toBeTruthy()
    expect(screen.getByLabelText('页面不存在')).toBeTruthy()
    expect(screen.getByText('请检查地址,或从顶部切换到对应工作台。')).toBeTruthy()

    // 反向断言:不得误报为「由小程序承载」,也不得给出承载页才有的返入口
    expect(screen.queryByTestId('out-of-scope-notice')).toBeNull()
    expect(screen.queryByRole('heading', { name: '该能力由小程序端承载' })).toBeNull()
    expect(screen.queryByRole('link', { name: '返回工作台' })).toBeNull()
    expect(currentPath()).toBe(UNREGISTERED_PATH)
  })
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

    // 落点 = 登录返回角色(MERCHANT)的落地路由 /workspace,渲染 M-01 页面本体
    await expectReachable({
      path: '/workspace',
      layout: '经营工作台',
      pageHeading: '经营工作台',
      pageTestId: 'manage-dashboard-page',
      implemented: true,
    })

    // 多角色 → 顶栏出现场景切换(IA:332):新结构为按钮组,当前项 = 落地场景「经营工作台」
    expectScopeSwitcher('经营工作台', ['消费工作台', '经营工作台'])
    const switcher = screen.getByRole('navigation', { name: '场景切换' })

    // 无刷新进入其余角色所属前缀:跳到消费工作台 `/`(同一文档内导航,不重新登录)
    fireEvent.click(within(switcher).getByRole('button', { name: '消费工作台' }))
    await waitFor(() => expect(currentPath()).toBe('/'), { timeout: 8000 })
    expect(
      await screen.findByRole('heading', { name: '石家庄 · 民生甄选' }, HOME_FIRST_LOAD_TIMEOUT),
    ).toBeTruthy()
    expect(screen.queryByRole('heading', { name: '无权限' })).toBeNull()
    // 按钮组的当前项随地址重算:`/` 上「消费工作台」带 data-current(不是靠颜色/类名)
    await expectCurrentScope('消费工作台')

    // 再切回经营端:跨场景双向可达,且外壳(顶栏)始终只有一份 → 未整页重挂
    fireEvent.click(
      within(screen.getByRole('navigation', { name: '场景切换' })).getByRole('button', {
        name: '经营工作台',
      }),
    )
    await waitFor(() => expect(currentPath()).toBe('/workspace'), { timeout: 8000 })
    await expectLayout('经营工作台')
    await expectCurrentScope('经营工作台')
    expectSingleHeader()
    // 用例级 120_000 的实测依据:本条要「真路由 + 真数据层 + 三次无刷新切换」,
    // 单跑本文件时本条耗时 12854ms(本机同轮负载),更早单跑实测 28.3s;
    // 而全量并行时超过 40s(原 40_000 正是这样超时的)。
    // 按「实测 × 4,向上取整到 10s 的倍数」:28.3s × 4 ≈ 113s → 120s(父裁决 R19 采纳的保守值)。
    // 只放大用例窗口,等待判据(LAZY_TIMEOUT / HOME_FIRST_LOAD_TIMEOUT)与断言一字未改。
  }, 120_000)

  it('[CONSUMER] 单角色:场景切换项恒为 1 项,顶栏不渲染切换器(IA:332)', async () => {
    // 纯函数:消费端角色没有角色专属前缀(scopeOfRole 为 null),回落到消费工作台一项
    expect(scopeOptionsForRole([Role.CONSUMER])).toHaveLength(1)

    loginAs([Role.CONSUMER], Role.CONSUMER)

    renderAt('/')

    // 外壳已渲染(顶栏 + 侧边导航各一份)后再断言「场景切换」不在场
    await expectRootShell()
    // 单角色不渲染切换器:唯一 banner(顶栏)内不存在「场景切换」按钮组(新结构判据)
    expect(
      within(screen.getByRole('banner')).queryByRole('navigation', { name: '场景切换' }),
    ).toBeNull()
  }, 25_000)

  it('[MERCHANT] 单角色:场景切换项恒为 1 项,顶栏不渲染切换器(IA:332)', async () => {
    // 纯函数:单角色只有自己场景一项(不是「消费工作台 + 经营工作台」两项,旧期望已删)
    expect(scopeOptionsForRole([Role.MERCHANT])).toHaveLength(1)

    loginAs([Role.MERCHANT], Role.MERCHANT)

    renderAt('/workspace')

    await expectLayout('经营工作台')
    // 单角色不渲染切换器:唯一 banner(顶栏)内不存在「场景切换」按钮组(新结构判据)
    expect(
      within(screen.getByRole('banner')).queryByRole('navigation', { name: '场景切换' }),
    ).toBeNull()
  }, 60_000)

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
    // 切换器挂在顶栏内且以按钮组呈现(新结构),当前项 = 落地场景「经营工作台」
    await screen.findByRole('navigation', { name: '场景切换' }, LAZY_TIMEOUT)
    expectScopeSwitcher('经营工作台', ['消费工作台', '经营工作台'])
  }, 60_000)

  it('登录落地由「登录返回角色 → 落地路由」单一映射决定(D5):经营端 /workspace、消费端 /', () => {
    // 登录回包的单值角色(SessionView.role)经 loginLandingRoute 落地
    expect(loginLandingRoute(Role.MERCHANT)).toBe('/workspace')
    expect(loginLandingRoute(Role.CONSUMER)).toBe('/')
    expect(loginLandingRoute(Role.REGULATOR)).toBe('/supervise')
    // OPERATOR 的落地映射改指消费端首页(trim-pc-to-delivered-scope design.md D8):运营端本期
    // PC 零页面,原 `/ops` 会直接落「页面不存在」。注意落地改指不影响能力域归属(R-6):
    // `scopeOfRole(OPERATOR)` 仍是 OPS,故运营身份仍可进入 `/ops` 能力域(该端本期无页面)。
    expect(loginLandingRoute(Role.OPERATOR)).toBe('/')
    // MUST NOT 用「角色 → 前缀」反推:经营端落地不是 /manage
    expect(loginLandingRoute(Role.MERCHANT)).not.toBe('/manage')
  })
})

/**
 * fix-merchant-login-landing 任务 1.2(design.md D3 第 3 层「路由级集成」):
 * 从 `/` 被守卫踢到 `/auth/login`(state.from='/')→ 以 MERCHANT 登录 → 落地 `/workspace`。
 *
 * 与 LoginPage.test 的分工:这里走真路由树 + 真守卫 + 登录页表单 + 本文件既有的 msw 登录端点
 * (`mocks/handlers/acc.ts` 的 ROLE_BY_MOBILE:`13800002222` → MERCHANT),断言端到端的落点行为,
 * 而不是纯函数的返回值。判据:URL 为 `/workspace` 且渲染经营工作台(M-01 页面本体),
 * 同时消费端首页不得在场——这正是「来路 `/` 把经营身份带回消费端首页」的回归锚点。
 */
describe('1.2 从 / 被踢到登录页后经营身份登录落地 /workspace(fix-merchant-login-landing)', () => {
  it('未登录访问 / → /auth/login(state.from=/) → MERCHANT 登录 → /workspace 且渲染经营工作台', async () => {
    clearSession()

    renderAt('/')

    // 守卫先踢到登录页,并把来路写成 state.from='/'——这是本次缺陷的入口条件
    expect(
      await screen.findByRole('heading', { name: '登录 / 注册' }, LAZY_TIMEOUT),
    ).toBeTruthy()
    expect(currentPath()).toBe('/auth/login')
    expect(screen.getByTestId('location-from').textContent).toBe('/')

    // 等图形码就绪再提交(提交时 challenge 不能为空),手机号取 mock 的 MERCHANT 映射号
    await screen.findByAltText('图形验证码', {}, LAZY_TIMEOUT)
    fireEvent.change(screen.getByLabelText('手机号'), { target: { value: '13800002222' } })
    fireEvent.change(screen.getByLabelText('图形验证码'), { target: { value: '1234' } })
    fireEvent.click(screen.getByRole('button', { name: '登录' }))

    // 缺陷态:旧判定让 from='/' 胜出,登录后停在消费端首页;期望按角色落到 /workspace
    await waitFor(() => expect(currentPath()).toBe('/workspace'), { timeout: 20_000 })
    await expectLayout('经营工作台')
    expect(await screen.findByTestId('manage-dashboard-page', {}, LAZY_TIMEOUT)).toBeTruthy()
    expect(screen.queryByRole('heading', { name: '石家庄 · 民生甄选' })).toBeNull()
  }, 120_000)
})