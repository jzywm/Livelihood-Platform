import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { ROLE_HOME_ROUTE, ROLE_VALUES, ROUTE_SCOPE, Role, clearSession, setSession } from '@minsheng/shared'
import type { Role as RoleType, RouteScope } from '@minsheng/shared'
import { resolveGuard } from '../guards/RequireAuth'
import { createQueryClient } from '../query/client'
import { RouteFallback } from '../pages/placeholders'
import { useSessionStore } from '../stores/sessionStore'
import { CONSUMER_HOME_PATH, LOGIN_PATH, WORKSPACE_PATH, rolesForScope } from './paths'
import { getPageComponent } from './pages'
import { INFRA_ROUTES, ROUTE_REGISTRY, outOfScopeRoute, routableRoutes } from './registry'
import type { InfraRoute, RouteEntry } from './registry'
import { AppRoutes } from './router'

/**
 * 路由树的可达集合由注册表的交付归属派生（tasks 2.1、spec「注册表条目声明交付归属」）：
 * 本文件不另建路径清单，可路由条目一律从 `routableRoutes()` 取，再逐条断言「挂载了」；
 * 非 PC 承载的已登记条目则逐条断言「不挂载」。
 */

/**
 * 基础设施路由的路径取自注册表登记（tasks 2.3、design.md D2）：
 * `/login` 与 `/supervise/data-demo` 的字面量只出现在 `routes/registry.ts`，测试也不重抄。
 */
function infraPath(kind: InfraRoute['kind']): string {
  const route = INFRA_ROUTES.find((candidate) => candidate.kind === kind)
  if (route === undefined) {
    throw new Error(`INFRA_ROUTES 缺少 kind=${kind} 的登记`)
  }
  return route.path
}

/** `/login` 短别名（登记项 `kind: 'alias'`） */
const ALIAS_PATH = infraPath('alias')

/** 监管工作台内的样例数据区域（登记项 `kind: 'demo'`） */
const DEMO_REGION_PATH = infraPath('demo')

/** 注册表判定为「PC 承载」的条目（路由树必须逐条挂载；G-10 无独立路由，故不在其中） */
const ROUTABLE: ReadonlyArray<RouteEntry & { readonly path: string }> = routableRoutes().filter(
  (entry): entry is RouteEntry & { readonly path: string } => entry.path !== null,
)

/**
 * 用例矩阵：每条可路由条目一条**独立**用例，仍然动态取自注册表（不手抄清单）。
 * 原先「一个用例串行渲染 17 条路由」在全量并行跑测时会把前 16 条的耗累积到最后一条上，
 * 使其在默认等待窗口外超时；拆开以后每条用例各有自己的等待预算与用例级超时。
 */
const ROUTABLE_CASES: Array<RouteEntry & { readonly path: string }> = [...ROUTABLE]

/**
 * 单条可路由条目的等待预算：全量并行跑测时（126 个测试文件）滚动 chunk 的首次解析
 * 明显慢于单独跑本文件的 8s，故显式放宽到 20s；配套用例级超时 60s 兜底。
 */
const ROUTABLE_ENTRY_TIMEOUT = { timeout: 20_000 }

/** 单条可路由条目的用例级超时（渲染 + 断言 + 清理都在这条用例内完成） */
const ROUTABLE_ENTRY_TEST_TIMEOUT = 60_000

/** 把 `:id` 一类模板段换成具体值，得到可导航的地址 */
function concretePath(path: string): string {
  return path.replace(/:[^/]+/g, 's_1')
}

/**
 * 已实现页面的稳定地标（`routes/pages.ts` 里有组件的条目）。
 * 其余可路由条目渲染唯一占位，判据是标题「页面编号 页面名」。
 */
const IMPLEMENTED_PAGE_MARKERS: Readonly<
  Record<string, { readonly heading?: string; readonly testId?: string }>
> = {
  'G-01': { heading: '登录 / 注册' },
  'G-03': { heading: '石家庄 · 民生甄选' },
  // G-08 画像管理页（add-profile-management-page 任务 1.1）：页面根 testId 由 ProfilePage 固定
  'G-08': { testId: 'profile-page' },
  'S-01': { heading: '找好店' },
  'S-02': { testId: 'shop-detail-page' },
  'S-04': { heading: '红黑榜' },
  // 经营端六页（add-manage-backoffice-pages 任务 7.1）：根 testId 由各页 `PageLayout` 固定，
  // 判据取真实存在的根节点，不用「heading 文案」二次编码页面名（heading 仍会在直达用例里断言）
  'M-01': { testId: 'manage-dashboard-page' },
  'M-02': { testId: 'manage-onboard-page' },
  'M-03': { testId: 'manage-profile-page' },
  'M-04': { heading: '证照上传 / OCR 预审' },
  'M-22': { testId: 'manage-products-page' },
  'M-25': { testId: 'manage-orders-page' },
  'M-41': { testId: 'manage-seckill-page' },
  // R-01 监管工作台（add-supervise-workbench-page 任务 3.1）：页面本体已交付，根 testId 由 PageLayout 固定
  'R-01': { testId: 'supervise-workbench-page' },
  // 监管四页（add-supervise-pages 任务 5.2）：根 testId 由各页 `PageLayout` 固定
  'R-02': { testId: 'supervise-archives-page' },
  'R-03': { testId: 'supervise-cert-review-page' },
  'R-04': { testId: 'supervise-credit-page' },
  'R-11': { testId: 'supervise-funds-page' },
  'R-22': { testId: 'supervise-rankings-page' },
  'R-23': { testId: 'supervise-item-review-page' },
}

/**
 * 用例内临时改注册表后的还原动作：用例自身 `finally` 还原一次，`afterEach` 再兜底一次，
 * 保证任一条用例中途失败也不会把改动漏给其它用例（沿 `RootLayout.test.tsx` 的 mutation 写法）。
 */
const pendingRestores: Array<() => void> = []

function restoreRegistry(): void {
  while (pendingRestores.length > 0) pendingRestores.pop()?.()
}

afterEach(() => {
  cleanup()
  // logout 同时清 shared auth 与 store 镜像(角色集合 / 主角色 / 角色加载态)
  useSessionStore.getState().logout()
  clearSession()
  restoreRegistry()
})

/**
 * 把会话写进 shared auth 并同步 store 镜像：守卫按角色集合判定(tasks 3.3),
 * 直接调 shared 的 setSession 不会通知 zustand 镜像,故统一经此助手注入。
 */
function applySession(input: {
  token: string
  roles?: readonly RoleType[]
  primaryRole?: RoleType | null
}) {
  setSession(input)
  useSessionStore.getState().syncFromAuth()
}

/** 角色布局是懒加载 chunk,jsdom 下首次解析慢于 findBy 默认的 1s 窗口 */
const LAZY_TIMEOUT = { timeout: 8000 }

/**
 * 首页懒加载链(集成 features/home 四模块 + react-query + 四态容器)在全量并行
 * 跑测时的首次按需转换实测超过 8s(本机 collect/environment 慢),放宽到 15s;
 * 对应用例的用例级超时为 25s,保证首次加载有完整窗口
 */
const HOME_FIRST_LOAD_TIMEOUT = { timeout: 15_000 }

/** 把当前地址与守卫写入的 state.from 暴露给断言(声明式路由下没有 router.state 可读) */
function LocationProbe() {
  const location = useLocation()
  const from = (location.state as { from?: string } | null)?.from ?? ''
  return (
    <>
      <p data-testid="location">{location.pathname}</p>
      <p data-testid="location-from">{from}</p>
    </>
  )
}

function renderAt(path: string) {
  render(
    // 首页模块(4.4/4.6)经 useRequestState 消费查询:App 根已挂 QueryClientProvider,
    // 本测试直渲染 AppRoutes,故在测试侧补独立查询客户端(每次新实例,避免用例间共享缓存)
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

/** 守卫重定向时写入的来路(RequireAuth 既有语义:登录流程据此回到原页面) */
function currentFrom(): string | null {
  return screen.getByTestId('location-from').textContent
}

/** 角色布局(独立 chunk)的首屏判据:ScopeShell 的 h2 逐字为「{前缀中文名}布局」 */
async function expectLayout(label: string) {
  expect(await screen.findByRole('heading', { name: `${label}布局` }, LAZY_TIMEOUT)).toBeTruthy()
}

/**
 * 注册表驱动的页面落点判据(tasks 3.2、design.md D8):
 * 已实现页渲染页面本体;未实现页渲染统一占位(标题 = `页面编号 页面名`),
 * MUST NOT 落到全站兜底页「页面不存在」。
 */
async function expectPage(pageHeading: string, timeout: { timeout: number } = LAZY_TIMEOUT) {
  expect(await screen.findByRole('heading', { name: pageHeading }, timeout)).toBeTruthy()
  expect(screen.queryByRole('heading', { name: '页面不存在' })).toBeNull()
}

/** 未实现页的占位判据:命中唯一占位 PagePlaceholder(不是兜底页) */
async function expectPlaceholder(pageHeading: string, timeout: { timeout: number } = LAZY_TIMEOUT) {
  await expectPage(pageHeading, timeout)
  expect(screen.getByTestId('page-placeholder')).toBeTruthy()
}

/**
 * 一条可路由条目的「已挂载」判据(严格逐条断言,不弱化):
 * - 未实现页 → 唯一占位,标题逐字为「页面编号 页面名」;
 * - 已实现页 → 页面自身的地标在,且没有回落到占位;
 * - 两种情况都不许出现兜底页(「页面不存在」)或承载说明(「由小程序端承载」),地址不被重定向。
 */
async function expectRoutableEntry(
  entry: RouteEntry & { readonly path: string },
  timeout: { timeout: number } = LAZY_TIMEOUT,
) {
  const path = concretePath(entry.path)
  const marker = IMPLEMENTED_PAGE_MARKERS[entry.pageId]

  if (getPageComponent(entry.pageId) === null) {
    await expectPlaceholder(`${entry.pageId} ${entry.name}`, timeout)
  } else {
    if (marker === undefined) {
      throw new Error(`已实现页面 ${entry.pageId} 缺少地标判据,无法断言其挂载`)
    }
    if (marker.testId !== undefined) {
      expect(await screen.findByTestId(marker.testId, {}, timeout)).toBeTruthy()
    } else if (marker.heading !== undefined) {
      expect(await screen.findByRole('heading', { name: marker.heading }, timeout)).toBeTruthy()
    } else {
      throw new Error(`已实现页面 ${entry.pageId} 的地标判据为空`)
    }
    expect(screen.queryByTestId('page-placeholder')).toBeNull()
  }

  expect(screen.queryByRole('heading', { name: '页面不存在' })).toBeNull()
  expect(screen.queryByTestId('out-of-scope-notice')).toBeNull()
  expect(currentPath()).toBe(path)
}

describe('路由树只挂载注册表里 PC 承载的条目(tasks 2.1)', () => {
  it('可路由集合 = 注册表 20 条(15 条主线 + 5 条底座),路径互不重复', () => {
    expect(ROUTABLE).toHaveLength(20)
    expect(new Set(ROUTABLE.map((entry) => entry.path)).size).toBe(20)
    expect(ROUTABLE.filter((entry) => entry.delivery === 'in-scope')).toHaveLength(15)
    expect(ROUTABLE.filter((entry) => entry.delivery === 'base')).toHaveLength(5)
    // 用例矩阵与可路由集合一一对应(17 条一条不少,没有漏挂的用例)
    expect(ROUTABLE_CASES).toHaveLength(20)
    expect(ROUTABLE_CASES.map((entry) => entry.pageId)).toEqual(
      ROUTABLE.map((entry) => entry.pageId),
    )
  })

  /**
   * 每条可路由条目一条独立用例：只渲染 1 条路由、只断 1 条路由，
   * 断言强度与原串行用例一致（页面本体 / 唯一占位、不落兜底页、不呈承载说明、地址不被重定向）。
   */
  it.each(ROUTABLE_CASES)(
    '$pageId $path 直达渲染页面本体:不落兜底页、不呈承载说明、不被重定向',
    async (entry) => {
      applySession({
        token: 'jwt-token',
        roles: [entry.requiredRoles[0] ?? Role.CONSUMER],
        primaryRole: entry.requiredRoles[0] ?? Role.CONSUMER,
      })

      renderAt(concretePath(entry.path))

      await expectRoutableEntry(entry, ROUTABLE_ENTRY_TIMEOUT)
    },
    ROUTABLE_ENTRY_TEST_TIMEOUT,
  )
})

/**
 * 非 PC 承载：注册表里 `delivery === 'out-of-scope'` 的已登记路径不进路由树
 * （spec「注册表条目声明交付归属」场景「非 PC 承载的条目不挂路由」、design.md D1/D2）。
 * trim-pc-to-delivered-scope 任务 1.5 起「承载说明」Requirement 已 REMOVED：直达这些路径
 * 与任意未登记路径**同语义**落全站兜底「页面不存在」（同一可访问名称），不再渲染页面本体，
 * 也不再呈现承载说明。注册表数据与 `outOfScopeRoute` 保留（design D3）。
 */
describe('已登记的非 PC 承载路径不挂路由:直达落「页面不存在」(任务 1.5)', () => {
  it('/market 是已登记的非 PC 承载条目(S-17):直达落 404,不渲染页面本体、不呈承载说明', async () => {
    expect(outOfScopeRoute('/market')?.pageId).toBe('S-17')

    applySession({ token: 'jwt-token', roles: [Role.CONSUMER], primaryRole: Role.CONSUMER })

    renderAt('/market')

    expect(await screen.findByRole('heading', { name: '页面不存在' }, LAZY_TIMEOUT)).toBeTruthy()
    expect(screen.getByLabelText('页面不存在')).toBeTruthy()
    expect(screen.queryByTestId('out-of-scope-notice')).toBeNull()
    expect(screen.queryByRole('heading', { name: '该能力由小程序端承载' })).toBeNull()
    expect(screen.queryByTestId('page-placeholder')).toBeNull()
    expect(screen.queryByRole('heading', { name: 'S-17 选品广场首页' })).toBeNull()
    expect(currentPath()).toBe('/market')
  })

  it('前缀树内的非 PC 承载条目 /manage/batches(M-20)也不挂载:连经营布局都不渲染', async () => {
    expect(outOfScopeRoute('/manage/batches')?.pageId).toBe('M-20')

    applySession({ token: 'jwt-token', roles: [Role.MERCHANT], primaryRole: Role.MERCHANT })

    renderAt('/manage/batches')

    expect(await screen.findByRole('heading', { name: '页面不存在' }, LAZY_TIMEOUT)).toBeTruthy()
    expect(screen.queryByTestId('out-of-scope-notice')).toBeNull()
    expect(screen.queryByTestId('page-placeholder')).toBeNull()
    expect(screen.queryByRole('heading', { name: 'M-20 批次管理/溯源码生成' })).toBeNull()
    expect(screen.queryByRole('heading', { name: '经营工作台布局' })).toBeNull()
    expect(currentPath()).toBe('/manage/batches')
  })
})

/**
 * trim-pc-to-delivered-scope 任务 2.3（design D8）：`PREFIX_TREES` 的 `ops` / `rider` 两项
 * 挂在开关之后（用 `offScope` 标记 + 过滤，声明与布局文件都不删）。关闭态两棵树不参与建树，
 * `/ops`、`/rider` 与未登记路径同语义落全站兜底「页面不存在」，布局壳不启动。
 */
describe('运营 / 骑手前缀树由开关摘除:直达落「页面不存在」(任务 2.3)', () => {
  const OFF_SCOPE_TREES: ReadonlyArray<[RouteScope, string, RoleType]> = [
    [ROUTE_SCOPE.OPS, '运营工作台', Role.OPERATOR],
    [ROUTE_SCOPE.RIDER, '骑手工作台', Role.WORKER],
  ]

  for (const [scope, layoutLabel, role] of OFF_SCOPE_TREES) {
    it(`${scope} 直达不渲染 ${layoutLabel}布局,落全站兜底 404`, async () => {
      // 前置事实：该前缀在注册表里确有已登记条目（数据保留，只摘路由树，design D3）
      expect(outOfScopeRoute(scope)?.pageId).toMatch(/^[OD]-\d{2}$/u)

      applySession({ token: 'jwt-token', roles: [role], primaryRole: role })

      renderAt(scope)

      expect(await screen.findByRole('heading', { name: '页面不存在' }, LAZY_TIMEOUT)).toBeTruthy()
      // 与未登记路径同一结果卡（aria-label 逐字一致），不是承载说明
      expect(screen.getByLabelText('页面不存在')).toBeTruthy()
      expect(screen.queryByTestId('out-of-scope-notice')).toBeNull()
      expect(screen.queryByRole('heading', { name: '该能力由小程序端承载' })).toBeNull()
      // 布局壳与页面本体都不得启动
      expect(screen.queryByRole('heading', { name: `${layoutLabel}布局` })).toBeNull()
      expect(screen.queryByTestId('page-placeholder')).toBeNull()
      expect(currentPath()).toBe(scope)
    })
  }
})

/**
 * spec Scenario「调整归属不改路由文件」的**集成级**反证（GAP-1）：
 * 谓词级断言（`isRoutableEntry` 翻转）只能证明判据本身，证明不了路由树真的照着注册表重算。
 * 这里沿 `layouts/RootLayout.test.tsx` 的 mutation 写法，临时把一条 out-of-scope 条目改成 in-scope，
 * 重渲染路由树，断言同一条路径从「页面不存在」变成页面本体；改回后又变回 404。
 * 路由生成文件（`router.tsx`）一行未动，改动只落在注册表字段。
 */
describe('调整交付归属即改路由可达性，不必手改路由文件（spec「调整归属不改路由文件」，GAP-1）', () => {
  it('把 M-05 改成 in-scope：/manage/price-list 由 404 变为页面本体，改回即还原', async () => {
    const registry = ROUTE_REGISTRY as unknown as RouteEntry[]
    const index = registry.findIndex((entry) => entry.pageId === 'M-05')
    const original = registry[index]
    if (original === undefined) throw new Error('注册表缺少 M-05')
    const restore = () => {
      registry[index] = original
    }
    pendingRestores.push(restore)

    applySession({ token: 'jwt-token', roles: [Role.MERCHANT], primaryRole: Role.MERCHANT })

    try {
      // 1. 原状：非 PC 承载 → 不挂路由，直达落全站兜底「页面不存在」
      expect(outOfScopeRoute('/manage/price-list')?.pageId).toBe('M-05')
      renderAt('/manage/price-list')
      expect(await screen.findByRole('heading', { name: '页面不存在' }, LAZY_TIMEOUT)).toBeTruthy()
      expect(screen.queryByTestId('page-placeholder')).toBeNull()
      cleanup()

      // 2. 只改注册表字段（out-of-scope → in-scope）→ 重渲染后该路径挂上，渲染页面本体
      registry[index] = { ...original, delivery: 'in-scope' }
      renderAt('/manage/price-list')
      await expectPlaceholder('M-05 价目表维护')
      expect(screen.queryByRole('heading', { name: '页面不存在' })).toBeNull()
      expect(currentPath()).toBe('/manage/price-list')
      cleanup()

      // 3. 改回 out-of-scope → 又变回 404（全程未改路由生成文件）
      restore()
      renderAt('/manage/price-list')
      expect(await screen.findByRole('heading', { name: '页面不存在' }, LAZY_TIMEOUT)).toBeTruthy()
      expect(screen.queryByTestId('page-placeholder')).toBeNull()
    } finally {
      restore()
      cleanup()
    }
  }, 30_000)
})

/** 每个前缀一个代表角色(角色集合中的单角色;能力域归属按 `scopeOfRole` 显式登记,不从落地路由反推) */
const SCOPE_CASES: ReadonlyArray<[RouteScope, string, RoleType]> = [
  [ROUTE_SCOPE.MANAGE, '经营工作台', Role.MERCHANT],
  [ROUTE_SCOPE.SUPERVISE, '监管工作台', Role.REGULATOR],
]

/**
 * PC 主线的入口页(tasks 2.1/3.1、spec「路由按命名空间与端分层」):
 * `/workspace` 是经营工作台入口页(M-01),与能力页前缀 `/manage/*` 并存且互不重定向;
 * 监管入口页即前缀 `/supervise`,index 渲染注册表的 R-01。
 * 运营 / 骑手两棵前缀树当前零可挂载条目(全为「非 PC 承载」),不挂载,故不在此列。
 *
 * `pageTestId` 缺省 = 该条目仍是未实现页(统一占位);给出根 testId = 已实现页,
 * 按页面本体断言并反向锁定「没有回落到占位」(add-manage-backoffice-pages 任务 7.1 后 M-01 已实现)。
 */
interface EntryCase {
  readonly path: string
  readonly label: string
  readonly role: RoleType
  /** 未实现页 = 占位标题「页面编号 页面名」;已实现页 = 页面本体 heading */
  readonly pageHeading: string
  /** 已实现页的根节点 testId;缺省表示该页仍由统一占位承接 */
  readonly pageTestId?: string
}

const ENTRY_CASES: readonly EntryCase[] = [
  {
    path: WORKSPACE_PATH,
    label: '经营工作台',
    role: Role.MERCHANT,
    pageHeading: '经营工作台',
    pageTestId: 'manage-dashboard-page',
  },
  {
    path: ROUTE_SCOPE.SUPERVISE,
    label: '监管工作台',
    role: Role.REGULATOR,
    pageHeading: '监管工作台',
    pageTestId: 'supervise-workbench-page',
  },
]

describe('PC 主线入口页可直达且渲染在各自布局内(tasks 2.1/3.1)', () => {
  for (const item of ENTRY_CASES) {
    it(`${item.path} 直达并渲染 ${item.label} 布局内的入口页`, async () => {
      applySession({ token: 'jwt-token', roles: [item.role], primaryRole: item.role })

      renderAt(item.path)

      await expectLayout(item.label)
      // 布局的 Outlet 生效:入口页渲染在布局内(已实现页断言页面本体,未实现页断言唯一占位)
      if (item.pageTestId === undefined) {
        await expectPlaceholder(item.pageHeading)
      } else {
        await expectPage(item.pageHeading)
        expect(await screen.findByTestId(item.pageTestId, {}, LAZY_TIMEOUT)).toBeTruthy()
        expect(screen.queryByTestId('page-placeholder')).toBeNull()
      }
      // 入口页可直达、不被重定向到别处(经营入口 /workspace 尤其不能被弹到 /manage)
      expect(currentPath()).toBe(item.path)
    }, 20_000)
  }

  it('/manage 本身不是页面,重定向到经营工作台入口 /workspace', async () => {
    applySession({ token: 'jwt-token', roles: [Role.MERCHANT], primaryRole: Role.MERCHANT })

    renderAt(ROUTE_SCOPE.MANAGE)

    await expectLayout('经营工作台')
    // M-01 已接入页面本体(add-manage-backoffice-pages 任务 7.1),不再渲染统一占位
    await expectPage('经营工作台')
    expect(await screen.findByTestId('manage-dashboard-page', {}, LAZY_TIMEOUT)).toBeTruthy()
    expect(screen.queryByTestId('page-placeholder')).toBeNull()
    expect(currentPath()).toBe(WORKSPACE_PATH)
  }, 20_000)
})

/**
 * PC 主线的深层子路由(tasks 2.1 验证「非 PC 承载路径不再渲染页面本体」后的正面:
 * PC 承载的深链仍可直接访问,刷新不落到全站兜底页)。每条深链都命中自己的 pageId;
 * 覆盖两条新增主线(M-41 / R-22),证明新条目同样由注册表挂载、无需改路由文件。
 *
 * M-22 / M-41 已由 add-manage-backoffice-pages 任务 7.1 接入页面本体,故按页面本体断言;
 * R-11 / R-22 自 add-supervise-pages 任务 5.2 起同样接入页面本体(注册表 pageId 已有映射),
 * 判据改取各自页面根 testId,h1 仍逐字断言。
 */
interface DeepCase {
  readonly path: string
  readonly label: string
  readonly role: RoleType
  /** 未实现页 = 占位标题「页面编号 页面名」;已实现页 = 页面本体 heading */
  readonly pageHeading: string
  /** 已实现页的根节点 testId;缺省表示该页仍由统一占位承接 */
  readonly pageTestId?: string
}

const DEEP_CASES: readonly DeepCase[] = [
  {
    path: '/manage/products',
    label: '经营工作台',
    role: Role.MERCHANT,
    pageHeading: '商品上架管理',
    pageTestId: 'manage-products-page',
  },
  {
    path: '/manage/seckill',
    label: '经营工作台',
    role: Role.MERCHANT,
    pageHeading: '秒杀活动配置',
    pageTestId: 'manage-seckill-page',
  },
  {
    path: '/supervise/funds',
    label: '监管工作台',
    role: Role.REGULATOR,
    pageHeading: '资金流水审计',
    pageTestId: 'supervise-funds-page',
  },
  {
    path: '/supervise/rankings',
    label: '监管工作台',
    role: Role.REGULATOR,
    pageHeading: '红黑榜公示查询',
    pageTestId: 'supervise-rankings-page',
  },
]

describe('PC 主线深层子路由可直接访问并留在各自布局内(tasks 2.1)', () => {
  for (const item of DEEP_CASES) {
    it(`${item.path} 直达并渲染在 ${item.label} 布局内`, async () => {
      applySession({ token: 'jwt-token', roles: [item.role], primaryRole: item.role })

      renderAt(item.path)

      await expectLayout(item.label)
      if (item.pageTestId === undefined) {
        await expectPlaceholder(item.pageHeading)
      } else {
        await expectPage(item.pageHeading)
        expect(await screen.findByTestId(item.pageTestId, {}, LAZY_TIMEOUT)).toBeTruthy()
        expect(screen.queryByTestId('page-placeholder')).toBeNull()
      }
      // 深链刷新后仍停留原地址,不落到全站兜底页
      expect(currentPath()).toBe(item.path)
      expect(screen.queryByRole('heading', { name: '页面不存在' })).toBeNull()
    }, 20_000)
  }
})

describe('未登录守卫(tasks 3.1:登录 → 回原页)', () => {
  it('未登录访问经营能力页 /manage/orders 被跳转到登录页', async () => {
    clearSession()

    renderAt('/manage/orders')

    // 登录页是 G-01 页面(按 pageId 从 pages.ts 取用),懒加载 chunk 给足窗口
    expect(
      await screen.findByRole('heading', { name: '登录 / 注册' }, LAZY_TIMEOUT),
    ).toBeTruthy()
    expect(currentPath()).toBe(LOGIN_PATH)
    expect(screen.queryByRole('heading', { name: 'M-25 订单管理（发货/收款/退货）' })).toBeNull()
  })

  it('未登录访问角色前缀 /supervise 被跳转到登录页', async () => {
    clearSession()

    renderAt(ROUTE_SCOPE.SUPERVISE)

    expect(
      await screen.findByRole('heading', { name: '登录 / 注册' }, LAZY_TIMEOUT),
    ).toBeTruthy()
    expect(currentPath()).toBe(LOGIN_PATH)
    // 懒加载布局在并行负载下会超过默认 5s 用例窗口,显式放宽到 20s
  }, 20_000)
})

describe('已登录且角色命中(tasks 3.1/3.2)', () => {
  it('已登录用户访问底座的已实现页 /shops 渲染页面本体(registry 的 S-01)', async () => {
    applySession({ token: 'jwt-token', roles: [Role.CONSUMER], primaryRole: Role.CONSUMER })

    renderAt('/shops')

    // S-01 → ShopsPage(已实现页面),不是唯一占位、也不是兜底页
    expect(await screen.findByRole('heading', { name: '找好店' }, LAZY_TIMEOUT)).toBeTruthy()
    expect(screen.queryByTestId('page-placeholder')).toBeNull()
    expect(currentPath()).toBe('/shops')
  })
})

describe('首页 G-03 骨架(tasks 2.1:spec「首页访问与鉴权引导」)', () => {
  it('未登录访问 / 被拦到登录页,携带 from=/ 供登录后回到首页', async () => {
    clearSession()

    renderAt('/')

    expect(
      await screen.findByRole('heading', { name: '登录 / 注册' }, LAZY_TIMEOUT),
    ).toBeTruthy()
    expect(currentPath()).toBe(LOGIN_PATH)
    // RequireAuth 既有语义:重定向时把来路写入 state.from,登录流程据此回到 /
    expect(currentFrom()).toBe('/')
    expect(screen.queryByRole('heading', { name: '石家庄 · 民生甄选' })).toBeNull()
  })

  it('已登录用户访问 / 渲染五分区骨架(城市标题 + 四个模块分区;今日提醒已下线)', async () => {
    applySession({ token: 'jwt-token', roles: [Role.CONSUMER], primaryRole: Role.CONSUMER })

    renderAt('/')

    // 首页是懒加载 chunk,jsdom 下首次解析慢于 findBy 默认的 1s 窗口;
    // 集成 features/home 模块后懒加载链变大(react-query + 四态容器),
    // 首次按需转换可超过用例默认 5s 窗口,故本用例级超时放宽到 25s
    expect(
      await screen.findByRole('heading', { name: '石家庄 · 民生甄选' }, HOME_FIRST_LOAD_TIMEOUT),
    ).toBeTruthy()
    // 五分区(任务 1.3 起):城市标题、页内搜索、快捷入口、优质小店榜单、今日推荐商品。
    // 「今日提醒」整块随 TICKET 域裁剪下线,连分区地标一起不渲染(不是渲染后隐藏)。
    for (const label of ['城市标题', '页内搜索', '快捷入口', '优质小店榜单', '今日推荐商品']) {
      expect(screen.getByRole('region', { name: label })).toBeTruthy()
    }
    expect(screen.queryByRole('region', { name: '今日提醒' })).toBeNull()
    // 三卡网格与两张已裁卡下线:榜单区只剩红黑榜一卡(分区标题「优质小店榜单」不变)
    expect(screen.queryByTestId('home-ranking-grid')).toBeNull()
    expect(screen.queryByTestId('home-trusted-suppliers')).toBeNull()
    expect(screen.queryByTestId('home-recommended-shops')).toBeNull()
    expect(await screen.findByTestId('home-redblack', {}, HOME_FIRST_LOAD_TIMEOUT)).toBeTruthy()
    expect(currentPath()).toBe('/')
  }, 25_000)

  it('任一角色已登录均可渲染首页(页面不因角色拒绝渲染)', async () => {
    applySession({ token: 'jwt-token', roles: [Role.REGULATOR], primaryRole: Role.REGULATOR })

    renderAt('/')

    expect(
      await screen.findByRole('heading', { name: '石家庄 · 民生甄选' }, HOME_FIRST_LOAD_TIMEOUT),
    ).toBeTruthy()
    expect(screen.getByRole('region', { name: '今日推荐商品' })).toBeTruthy()
    expect(currentPath()).toBe('/')
  }, 25_000)
})

describe('已登录但角色不符时给无权限态', () => {
  it('监管角色访问 /manage 渲染无权限态而非空白', async () => {
    applySession({ token: 'jwt-token', roles: [Role.REGULATOR], primaryRole: Role.REGULATOR })

    renderAt(ROUTE_SCOPE.MANAGE)

    expect(
      await screen.findByRole('heading', { name: '无权限' }, LAZY_TIMEOUT),
    ).toBeTruthy()
    expect(currentPath()).toBe(ROUTE_SCOPE.MANAGE)
    expect(screen.queryByRole('heading', { name: '经营工作台布局' })).toBeNull()
  })

  it('令牌已持有但角色尚未回填(roleLoading=true)时放行', async () => {
    applySession({ token: 'jwt-token' })
    // 空集合 + 加载中 = 等待服务端回填;显式置加载态,避免落进「加载已结束却无角色」的分支
    useSessionStore.getState().setRoleLoading(true)

    renderAt(ROUTE_SCOPE.SUPERVISE)

    await expectLayout('监管工作台')
  }, 20_000)

  it('令牌已持有、加载已结束但角色集合为空时角色前缀给无权限态', async () => {
    applySession({ token: 'jwt-token' })
    useSessionStore.getState().setRoleLoading(false)

    renderAt(ROUTE_SCOPE.SUPERVISE)

    expect(
      await screen.findByRole('heading', { name: '无权限' }, LAZY_TIMEOUT),
    ).toBeTruthy()
    expect(currentPath()).toBe(ROUTE_SCOPE.SUPERVISE)
    expect(screen.queryByRole('heading', { name: '监管工作台布局' })).toBeNull()
  })
})

describe('根路径、别名与兜底', () => {
  it('/login 短别名重定向到 /auth/login', async () => {
    renderAt(ALIAS_PATH)

    expect(
      await screen.findByRole('heading', { name: '登录 / 注册' }, LAZY_TIMEOUT),
    ).toBeTruthy()
    expect(currentPath()).toBe(LOGIN_PATH)
  })

  it('基础设施样例路由 /supervise/data-demo 挂在监管工作台布局内', async () => {
    applySession({ token: 'jwt-token', roles: [Role.REGULATOR], primaryRole: Role.REGULATOR })

    renderAt(DEMO_REGION_PATH)

    // 路径来自 INFRA_ROUTES（tasks 2.3），挂载点仍是监管前缀树的子路由：
    // 布局在、样例区域在、不落到全站兜底页，深链刷新停留在原地址
    await expectLayout('监管工作台')
    expect(await screen.findByTestId('demo-region', {}, LAZY_TIMEOUT)).toBeTruthy()
    expect(screen.queryByRole('heading', { name: '页面不存在' })).toBeNull()
    expect(currentPath()).toBe(DEMO_REGION_PATH)
  }, 20_000)

  it('未知路径兜底到「页面不存在」', async () => {
    renderAt('/no-such-page')

    expect(
      await screen.findByRole('heading', { name: '页面不存在' }, LAZY_TIMEOUT),
    ).toBeTruthy()
  })

  it('懒加载回退是骨架件:按 role="status" 定位,行数固定且与最终内容同构(任务 3.3)', () => {
    render(<RouteFallback />)

    // 唯一的状态锚点(角色 + 可访问名称):不再是纯文本,但仍可被读屏播报
    const status = screen.getByRole('status', { name: '页面加载中…' })
    expect(status).toBeTruthy()
    // 骨架与最终内容同构:固定 3 张卡(不随机),占位块由 @minsheng/ui 的 Skeleton 提供
    expect(status.querySelectorAll('[data-skeleton-card]')).toHaveLength(3)
    expect(screen.getByTestId('route-fallback-skeleton')).toBeTruthy()
    expect(status.textContent).toContain('页面加载中…')
  })
})

describe('守卫纯函数 resolveGuard', () => {
  it('未登录一律跳登录', () => {
    expect(
      resolveGuard({
        authenticated: false,
        roles: [Role.OPERATOR],
        roleLoading: false,
        requiredRoles: ROLE_VALUES,
      }),
    ).toBe('login')
    expect(
      resolveGuard({ authenticated: false, roles: [], roleLoading: true, requiredRoles: [] }),
    ).toBe('login')
  })

  it('已登录且角色集合命中放行', () => {
    expect(
      resolveGuard({
        authenticated: true,
        roles: [Role.REGULATOR],
        roleLoading: false,
        requiredRoles: rolesForScope(ROUTE_SCOPE.SUPERVISE),
      }),
    ).toBe('allow')
  })

  it('已登录但角色集合与允许集合无交集时给无权限态', () => {
    expect(
      resolveGuard({
        authenticated: true,
        roles: [Role.OPERATOR],
        roleLoading: false,
        requiredRoles: rolesForScope(ROUTE_SCOPE.SUPERVISE),
      }),
    ).toBe('forbidden')
  })

  it('加载中放行;加载结束仍无角色则角色前缀不报文,无需角色的路由照常放行', () => {
    // 空集合 + 加载中:等待回填,放行(以监管前缀为角色专属前缀代表,不依赖已摘除的 ops/rider 树)
    expect(
      resolveGuard({
        authenticated: true,
        roles: [],
        roleLoading: true,
        requiredRoles: rolesForScope(ROUTE_SCOPE.SUPERVISE),
      }),
    ).toBe('allow')
    // 空集合 + 加载已结束:角色专属前缀必须拒绝(没有角色就没有凭据)
    expect(
      resolveGuard({
        authenticated: true,
        roles: [],
        roleLoading: false,
        requiredRoles: rolesForScope(ROUTE_SCOPE.SUPERVISE),
      }),
    ).toBe('forbidden')
    // 空要求:只判登录
    expect(
      resolveGuard({
        authenticated: true,
        roles: [],
        roleLoading: false,
        requiredRoles: [],
      }),
    ).toBe('allow')
    expect(
      resolveGuard({
        authenticated: true,
        roles: [Role.WORKER],
        roleLoading: false,
        requiredRoles: [],
      }),
    ).toBe('allow')
  })
})

/**
 * 登录落地与「能力域前缀」是两件事(父 agent 裁决 R-6、trim-pc-to-delivered-scope design D8):
 * - 落地点只由 `ROLE_HOME_ROUTE` 单独表达:运营 / 骑手也落消费端首页 `/`;
 * - 前缀放行的角色集合仍按能力域归属派生,**不再从落地路由反推**——否则落地页一改,
 *   运营 / 骑手两棵前缀树就会变成任何角色都进不去的空域(语义漂移)。
 * 故本组断言**四棵**前缀树的角色集:经营 / 监管在本期挂载,运营 / 骑手由开关摘除(任务 2.3),
 * 但四者的能力域归属都由 `routes/paths.ts` 的显式表(`ROLE_SCOPE`)恒定给出 —— `rolesForScope`
 * 是这条裁决的直接出口,故在此逐条锁定(含本期不挂载的 ops / rider,顺带证明「摘路由树」不等于
 * 「能力域归属消失」)。
 */
describe('能力域前缀的角色集与登录落地解耦(R-6)', () => {
  it('落地点由 ROLE_HOME_ROUTE 单独表达:运营 / 骑手均落消费端首页', () => {
    expect(ROLE_HOME_ROUTE[Role.OPERATOR]).toBe(CONSUMER_HOME_PATH)
    expect(ROLE_HOME_ROUTE[Role.WORKER]).toBe(CONSUMER_HOME_PATH)
  })

  it('经营 / 监管前缀仍按能力域归属放行', () => {
    // 消费端落在根命名空间(/),不属于经营前缀;经营端 = 商户 + 供应商
    expect(rolesForScope(ROUTE_SCOPE.MANAGE)).toEqual([Role.MERCHANT, Role.SUPPLIER])
    expect(rolesForScope(ROUTE_SCOPE.SUPERVISE)).toEqual([Role.REGULATOR])
    // 运营 / 骑手本期不挂载(任务 2.3),但能力域归属不随落地改指而漂移:
    // R-6 的显式表让 OPERATOR → OPS、WORKER → RIDER 恒成立(顺序按 ROLE_VALUES 的实际顺序)
    expect(rolesForScope(ROUTE_SCOPE.OPS)).toEqual([Role.OPERATOR])
    expect(rolesForScope(ROUTE_SCOPE.RIDER)).toEqual([Role.WORKER])
  })
})

describe('外壳只渲染一次(tasks 2.1)', () => {
  for (const [scope, label, role] of SCOPE_CASES) {
    it(`${scope} 页面渲染时顶栏与侧边导航各只出现一次`, async () => {
      applySession({ token: 'jwt-token', roles: [role], primaryRole: role })

      renderAt(scope)

      await expectLayout(label)
      // RootLayout 的 AppHeader 根节点是唯一 banner;侧边导航按可访问名称唯一定位
      expect(screen.getAllByRole('banner')).toHaveLength(1)
      expect(screen.getAllByRole('navigation', { name: '侧边导航' })).toHaveLength(1)
    }, 20_000)
  }
})
