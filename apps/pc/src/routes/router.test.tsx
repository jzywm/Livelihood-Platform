import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { ROLE_VALUES, ROUTE_SCOPE, Role, clearSession, setSession } from '@minsheng/shared'
import type { Role as RoleType, RouteScope } from '@minsheng/shared'
import { resolveGuard } from '../guards/RequireAuth'
import { createQueryClient } from '../query/client'
import { RouteFallback } from '../pages/placeholders'
import { useSessionStore } from '../stores/sessionStore'
import { CHECKOUT_PATH, LOGIN_PATH, WORKSPACE_PATH, rolesForScope } from './paths'
import { INFRA_ROUTES } from './registry'
import type { InfraRoute } from './registry'
import { AppRoutes } from './router'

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

afterEach(() => {
  cleanup()
  // logout 同时清 shared auth 与 store 镜像(角色集合 / 主角色 / 角色加载态)
  useSessionStore.getState().logout()
  clearSession()
})

/**
 * 把会话写进 shared auth 并同步 store 镜像:守卫按角色集合判定(tasks 3.3),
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
async function expectPage(pageHeading: string) {
  expect(await screen.findByRole('heading', { name: pageHeading }, LAZY_TIMEOUT)).toBeTruthy()
  expect(screen.queryByRole('heading', { name: '页面不存在' })).toBeNull()
}

/** 未实现页的占位判据:命中唯一占位 PagePlaceholder(不是兜底页) */
async function expectPlaceholder(pageHeading: string) {
  await expectPage(pageHeading)
  expect(screen.getByTestId('page-placeholder')).toBeTruthy()
}

/** 每个前缀一个代表角色(角色集合中的单角色,前缀由 shared 的 ROLE_HOME_ROUTE 反推) */
const SCOPE_CASES: ReadonlyArray<[RouteScope, string, RoleType]> = [
  [ROUTE_SCOPE.MANAGE, '经营工作台', Role.MERCHANT],
  [ROUTE_SCOPE.SUPERVISE, '监管工作台', Role.REGULATOR],
  [ROUTE_SCOPE.OPS, '运营工作台', Role.OPERATOR],
  [ROUTE_SCOPE.RIDER, '骑手工作台', Role.WORKER],
]

/**
 * 四端入口页(tasks 3.1/3.2、spec「路由按命名空间与端分层」):
 * `/workspace` 是经营工作台入口页(M-01),与能力页前缀 `/manage/*` 并存且互不重定向;
 * 另三端入口页即各自前缀,index 分别渲染注册表的 R-01 / O-01 / D-01。
 */
const ENTRY_CASES: ReadonlyArray<[string, string, RoleType, string]> = [
  [WORKSPACE_PATH, '经营工作台', Role.MERCHANT, 'M-01 经营工作台'],
  [ROUTE_SCOPE.SUPERVISE, '监管工作台', Role.REGULATOR, 'R-01 监管工作台'],
  [ROUTE_SCOPE.OPS, '运营工作台', Role.OPERATOR, 'O-01 配送运营工作台'],
  [ROUTE_SCOPE.RIDER, '骑手工作台', Role.WORKER, 'D-01 骑手工作台'],
]

describe('四端入口页可直达且渲染在各自布局内(tasks 3.1/3.2)', () => {
  for (const [path, label, role, pageHeading] of ENTRY_CASES) {
    it(`${path} 直达并渲染 ${label} 布局内的入口页`, async () => {
      applySession({ token: 'jwt-token', roles: [role], primaryRole: role })

      renderAt(path)

      await expectLayout(label)
      // 布局的 Outlet 生效:入口页渲染在布局内
      await expectPlaceholder(pageHeading)
      // 入口页可直达、不被重定向到别处(经营入口 /workspace 尤其不能被弹到 /manage)
      expect(currentPath()).toBe(path)
    }, 20_000)
  }

  it('/manage 本身不是页面,重定向到经营工作台入口 /workspace', async () => {
    applySession({ token: 'jwt-token', roles: [Role.MERCHANT], primaryRole: Role.MERCHANT })

    renderAt(ROUTE_SCOPE.MANAGE)

    await expectLayout('经营工作台')
    await expectPlaceholder('M-01 经营工作台')
    expect(currentPath()).toBe(WORKSPACE_PATH)
  }, 20_000)
})

/**
 * 深层子路由(tasks 3.2 验证「四端入口页与各自 2 条以上深层子路由可直接访问,
 * 刷新不落到全站兜底页」):整棵路由树由注册表生成,每条深链都能命中自己的 pageId。
 * 每端两条:一条两层段、一条三层段(或不同能力分组),确保前缀树的相对段拼接在两种深度都成立。
 */
const DEEP_CASES: ReadonlyArray<[string, string, RoleType, string]> = [
  ['/manage/batches', '经营工作台', Role.MERCHANT, 'M-20 批次管理/溯源码生成'],
  ['/manage/products', '经营工作台', Role.MERCHANT, 'M-22 商品上架管理'],
  ['/supervise/tickets', '监管工作台', Role.REGULATOR, 'R-12 工单分派/升级'],
  ['/supervise/funds', '监管工作台', Role.REGULATOR, 'R-11 资金流水审计'],
  ['/ops/delivery/orders', '运营工作台', Role.OPERATOR, 'O-02 配送订单管理'],
  ['/ops/delivery/dispatch', '运营工作台', Role.OPERATOR, 'O-03 配送调度看板'],
  ['/rider/orders/d_1', '骑手工作台', Role.WORKER, 'D-02 任务详情与导航'],
  ['/rider/profile', '骑手工作台', Role.WORKER, 'D-03 车辆与资质'],
]

describe('深层子路由可直接访问并留在各自布局内(tasks 3.2)', () => {
  for (const [path, label, role, pageHeading] of DEEP_CASES) {
    it(`${path} 直达并渲染在 ${label} 布局内`, async () => {
      applySession({ token: 'jwt-token', roles: [role], primaryRole: role })

      renderAt(path)

      await expectLayout(label)
      await expectPlaceholder(pageHeading)
      // 深链刷新后仍停留原地址,不落到全站兜底页
      expect(currentPath()).toBe(path)
      expect(screen.queryByRole('heading', { name: '页面不存在' })).toBeNull()
    }, 20_000)
  }

  it('共享能力域的未实现页 /suppliers/s_1 命中占位页而非全站兜底页', async () => {
    applySession({ token: 'jwt-token', roles: [Role.CONSUMER], primaryRole: Role.CONSUMER })

    renderAt('/suppliers/s_1')

    // 共享能力域只判登录(design.md D2):消费端角色可进入,不呈现无权限态
    await expectPlaceholder('S-19 供应商主页')
    expect(screen.queryByRole('heading', { name: '无权限' })).toBeNull()
    expect(currentPath()).toBe('/suppliers/s_1')
  })
})

describe('未登录守卫(tasks 3.1:checkout → login)', () => {
  it('未登录访问结算路径 /orders 被跳转到登录页', async () => {
    clearSession()

    renderAt(CHECKOUT_PATH)

    // 登录页是 G-01 页面(按 pageId 从 pages.ts 取用),懒加载 chunk 给足窗口
    expect(
      await screen.findByRole('heading', { name: '登录 / 注册' }, LAZY_TIMEOUT),
    ).toBeTruthy()
    expect(currentPath()).toBe(LOGIN_PATH)
    expect(screen.queryByRole('heading', { name: '结算 · /orders' })).toBeNull()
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
  it('已登录用户访问结算路径 /orders 正常渲染结算页(registry 的 S-21)', async () => {
    applySession({ token: 'jwt-token', roles: [Role.CONSUMER], primaryRole: Role.CONSUMER })

    renderAt(CHECKOUT_PATH)

    // S-21 → CheckoutPage(既有占位实现,保留 /orders 行为)
    expect(
      await screen.findByRole('heading', { name: '结算 · /orders' }, LAZY_TIMEOUT),
    ).toBeTruthy()
    expect(screen.queryByTestId('page-placeholder')).toBeNull()
    expect(currentPath()).toBe(CHECKOUT_PATH)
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

  it('已登录用户访问 / 渲染六分区骨架(城市标题 + 五个模块分区)', async () => {
    applySession({ token: 'jwt-token', roles: [Role.CONSUMER], primaryRole: Role.CONSUMER })

    renderAt('/')

    // 首页是懒加载 chunk,jsdom 下首次解析慢于 findBy 默认的 1s 窗口;
    // 集成 features/home 模块后懒加载链变大(react-query + 四态容器),
    // 首次按需转换可超过用例默认 5s 窗口,故本用例级超时放宽到 25s
    expect(
      await screen.findByRole('heading', { name: '石家庄 · 民生甄选' }, HOME_FIRST_LOAD_TIMEOUT),
    ).toBeTruthy()
    // 六分区(线框 G-03 自上而下):城市标题、页内搜索、快捷入口、优质小店榜单、今日提醒、今日推荐商品
    for (const label of [
      '城市标题',
      '页内搜索',
      '快捷入口',
      '优质小店榜单',
      '今日提醒',
      '今日推荐商品',
    ]) {
      expect(screen.getByRole('region', { name: label })).toBeTruthy()
    }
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

    renderAt(ROUTE_SCOPE.OPS)

    await expectLayout('运营工作台')
  }, 20_000)

  it('令牌已持有、加载已结束但角色集合为空时 /ops 给无权限态', async () => {
    applySession({ token: 'jwt-token' })
    useSessionStore.getState().setRoleLoading(false)

    renderAt(ROUTE_SCOPE.OPS)

    expect(
      await screen.findByRole('heading', { name: '无权限' }, LAZY_TIMEOUT),
    ).toBeTruthy()
    expect(currentPath()).toBe(ROUTE_SCOPE.OPS)
    expect(screen.queryByRole('heading', { name: '运营工作台布局' })).toBeNull()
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

  it('懒加载回退占位可渲染', () => {
    render(<RouteFallback />)

    expect(screen.getByRole('status').textContent).toBe('页面加载中…')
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
    // 空集合 + 加载中:等待回填,放行
    expect(
      resolveGuard({
        authenticated: true,
        roles: [],
        roleLoading: true,
        requiredRoles: rolesForScope(ROUTE_SCOPE.OPS),
      }),
    ).toBe('allow')
    // 空集合 + 加载已结束:角色专属前缀必须拒绝(没有角色就没有凭据)
    expect(
      resolveGuard({
        authenticated: true,
        roles: [],
        roleLoading: false,
        requiredRoles: rolesForScope(ROUTE_SCOPE.OPS),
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

describe('角色前缀与角色的映射取自 shared', () => {
  it('每个前缀只放行 ROLE_HOME_ROUTE 指向它的角色', () => {
    expect(rolesForScope(ROUTE_SCOPE.SUPERVISE)).toEqual([Role.REGULATOR])
    expect(rolesForScope(ROUTE_SCOPE.OPS)).toEqual([Role.OPERATOR])
    expect(rolesForScope(ROUTE_SCOPE.RIDER)).toEqual([Role.WORKER])
    // 消费端落在根命名空间(/),不属于经营前缀;经营端 = 商户 + 供应商
    expect(rolesForScope(ROUTE_SCOPE.MANAGE)).toEqual([Role.MERCHANT, Role.SUPPLIER])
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