import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { setupServer } from 'msw/node'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { Role, clearSession, setSession } from '@minsheng/shared'
import { AppRoutes } from '../routes/router'
import { createQueryClient } from '../query/client'
import { useSessionStore } from '../stores/sessionStore'
import { useUiStore } from '../stores/uiStore'
import { handlers } from '../mocks/handlers'
import { setMockScenario } from '../mocks/scenario'
import { scopeOptionsForRole } from './RootLayout'
import { ROUTE_REGISTRY } from '../routes/registry'
import type { RouteEntry, RouteNav } from '../routes/registry'

/**
 * 浮窗挂载点断言(add-assistant-dock tasks 2.2)只需要「渲染了没有」这一条信息:
 * 把 `AssistantDock` 整体换成一个带 testid 的占位,既隔离它自己的取数/会话副作用,
 * 也让本文件继续只测外壳装配(不重复测浮窗内部行为)。
 */
vi.mock('../features/assistant/AssistantDock', () => ({
  AssistantDock: () => <div data-testid="assistant-dock" />,
  default: () => <div data-testid="assistant-dock" />,
}))

/** 角色布局是懒加载 chunk,jsdom 下首次解析慢于 findBy 默认的 1s 窗口(沿 router.test 口径) */
const LAZY_TIMEOUT = { timeout: 8000 }

/**
 * 路由级测试的联调 server(design.md D3):
 * `/shops` 已由 `routes/pages.ts` 接入 S-01,直达时会真的挂载 `ShopsPage` 并发 CRED-02 请求。
 * server 只在本文件内启停,不放进全局 `vitest.setup.ts`,也不跨文件共享实例;
 * 未命中的 auth / health 等请求按 `bypass` 放行,避免把外壳用例判死。
 */
const server = setupServer(...handlers)

/**
 * 本文件内**被 mock 接住**的请求路径(design.md D3)。
 * 用途只有一个:`/shops` 用例据此确认页面挂载后发出的 CRED-02 走了联调通道、没有落到真实网络;
 * 不读页面内容,本文件仍然只测外壳。
 */
const mockedPaths: string[] = []

const recordMockedPath = ({ request }: { request: Request }): void => {
  mockedPaths.push(new URL(request.url).pathname)
}

beforeAll(() => {
  server.listen({ onUnhandledRequest: 'bypass' })
  server.events.on('request:match', recordMockedPath)
})

afterAll(() => {
  server.events.removeListener('request:match', recordMockedPath)
  server.close()
})

/** 把当前地址暴露给断言(写法沿 router.test.tsx 的 LocationProbe 探针) */
function LocationProbe() {
  const location = useLocation()
  return <p data-testid="location">{location.pathname}</p>
}

function renderShell(path: string) {
  render(
    // 首页模块经 useRequestState 消费查询,测试侧补独立查询客户端(沿 router.test 的 renderAt)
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
 * shared 的 setSession 只写内存态,不通知 zustand 镜像;外壳订阅的是 permissionStore 的角色集合
 * 镜像,故外部写入后按 sessionStore 既有口径 syncFromAuth 对齐一次(sessionStore.test 同款)。
 * 角色模型是**集合**(design.md D3),主角色单列传入,不按数组顺序猜。
 */
function loginAs(roles: readonly Role[], primaryRole: Role = roles[0] ?? Role.CONSUMER) {
  setSession({ token: 'jwt-token', roles, primaryRole })
  useSessionStore.getState().syncFromAuth()
}

function setMerchantSession() {
  loginAs([Role.MERCHANT], Role.MERCHANT)
}

/** 侧边导航分组键:分组标题即 §4.2 的白话分组名,`data-group-key` 由 SideNav 透出 */
async function navGroupKeys(): Promise<string[]> {
  const nav = await screen.findByRole('navigation', { name: '侧边导航' }, LAZY_TIMEOUT)
  return Array.from(nav.querySelectorAll<HTMLElement>('[data-group-key]')).map(
    (element) => element.dataset.groupKey ?? '',
  )
}

/** 当前选中项:菜单项 key 是页面编号(IA 编号),选中态由 data-selected 透出 */
async function selectedItemKey(): Promise<string | null> {
  const nav = await screen.findByRole('navigation', { name: '侧边导航' }, LAZY_TIMEOUT)
  return nav.querySelector<HTMLElement>('[data-item-key][data-selected="true"]')?.dataset.itemKey ?? null
}

function sideNavText(): string {
  return screen.getByRole('navigation', { name: '侧边导航' }).textContent ?? ''
}

/**
 * 消费端 / 共享能力域的既有分组（IA:342-346）：消费角色与运营 / 骑手侧仍按既有口径渲染。
 * 后台角色（经营 / 监管）改为 R7 的四组口径，见下方 BACKOFFICE 常量。
 */
const SHARED_GROUP_KEYS = ['找好店', '查真伪', '投诉', '热线', '放心进货', '招工求职', '优质小店']
/** 经营角色（MERCHANT / SUPPLIER）的后台侧栏：工作台 + 经营（R7、R8b） */
const BACKOFFICE_MERCHANT_GROUP_KEYS = ['工作台', '经营']
/** 监管角色的后台侧栏：工作台 + 监管（R7、R8b） */
const BACKOFFICE_REGULATOR_GROUP_KEYS = ['工作台', '监管']
/** 骑手分组不在 IA §4.2 的四类里，由 spec「骑手场景导航可见」与 design.md D7 补入 */
const RIDER_GROUP_KEYS = ['骑手工作台']
/** 消费端与共享能力入口：后台角色的侧栏 MUST NOT 出现（spec「经营角色只看到后台分组」） */
const CONSUMER_ENTRY_LABELS = ['找好店', '查真伪', '投诉', '热线', '放心进货', '招工求职', '优质小店']

afterEach(() => {
  cleanup()
  clearSession()
  useSessionStore.getState().logout()
  useUiStore.getState().reset()
  // 场景开关与被接住的请求记录是跨用例状态:逐个复位,避免 empty/error 或上一用例的请求漏到下一用例
  setMockScenario(null)
  mockedPaths.length = 0
})

/**
 * IA:332「场景切换仅多角色账号下呈现」+ AppHeader 契约 `scopes.length > 1`:
 * 单角色恒为 1 项(只有该角色自己的入口),多角色才 >1 项。
 */
describe('scopeOptionsForRole:场景切换项由角色集合生成(任务 3.3 的集合口径)', () => {
  it('无角色只有消费工作台一项(不渲染切换器)', () => {
    expect(scopeOptionsForRole([])).toEqual([{ key: '/', label: '消费工作台' }])
  })

  it('CONSUMER 单角色只有消费工作台一项(scopeOfRole 为 null,不计入角色入口)', () => {
    expect(scopeOptionsForRole([Role.CONSUMER])).toEqual([{ key: '/', label: '消费工作台' }])
  })

  it('MERCHANT 单角色只有经营工作台一项,取入口页 /workspace 而非 /manage', () => {
    const options = scopeOptionsForRole([Role.MERCHANT])
    expect(options).toEqual([{ key: '/workspace', label: '经营工作台' }])
    // 1 项 → 顶栏不渲染场景切换器
    expect(options).toHaveLength(1)
  })

  it('[MERCHANT, SUPPLIER] 多角色两项:消费工作台 + 经营工作台(同前缀去重)', () => {
    expect(scopeOptionsForRole([Role.MERCHANT, Role.SUPPLIER])).toEqual([
      { key: '/', label: '消费工作台' },
      { key: '/workspace', label: '经营工作台' },
    ])
  })

  it('监管 + 运营多角色:消费工作台在前,再各自追加一项', () => {
    expect(scopeOptionsForRole([Role.REGULATOR, Role.OPERATOR])).toEqual([
      { key: '/', label: '消费工作台' },
      { key: '/supervise', label: '监管工作台' },
      { key: '/ops', label: '运营工作台' },
    ])
  })
})

describe('RootLayout 外壳装配(tasks 2.2)', () => {
  it('多角色显示切换器并触发跳转', async () => {
    loginAs([Role.CONSUMER, Role.MERCHANT], Role.MERCHANT)

    renderShell('/manage')

    expect(
      await screen.findByRole('heading', { name: '经营工作台布局' }, LAZY_TIMEOUT),
    ).toBeTruthy()
    // 多角色才恰好两项:消费工作台 + 经营工作台,多于一项才渲染切换器
    const switcher = screen.getByRole('navigation', { name: '场景切换' })
    expect(within(switcher).getByRole('button', { name: '消费工作台' })).toBeTruthy()
    expect(within(switcher).getByRole('button', { name: '经营工作台' })).toBeTruthy()

    // 竞态护栏(2026-11-20 实测约 50% 偶发):`/manage` 的 index 是 `<Navigate to="/workspace" replace>`,
    // 它的副作用若晚于本次点击执行,会把刚切到的 `/` 覆盖回 `/workspace`。先等重定向落定再点。
    await waitFor(() => expect(currentPath()).toBe('/workspace'), { timeout: 8000 })

    fireEvent.click(within(switcher).getByRole('button', { name: '消费工作台' }))

    // 地址断言:目标路由是懒加载 chunk,并行负载下默认 1s 窗口不够,显式给 8000ms
    await waitFor(() => expect(currentPath()).toBe('/'), { timeout: 8000 })
  }, 20_000)

  it('MERCHANT 单角色不渲染场景切换器(IA:332 仅多角色显示)', async () => {
    setMerchantSession()

    renderShell('/manage')

    expect(
      await screen.findByRole('heading', { name: '经营工作台布局' }, LAZY_TIMEOUT),
    ).toBeTruthy()
    // 单角色只有经营工作台一项,顶栏契约 scopes.length > 1 不成立
    expect(screen.queryByRole('navigation', { name: '场景切换' })).toBeNull()
    // 侧边导航不受影响,仍在
    expect(screen.getByRole('navigation', { name: '侧边导航' })).toBeTruthy()
  }, 20_000)

  it('折叠态持久到 store', async () => {
    setMerchantSession()

    renderShell('/manage')

    expect(
      await screen.findByRole('heading', { name: '经营工作台布局' }, LAZY_TIMEOUT),
    ).toBeTruthy()

    // 折叠入口是 AppShell 里 Sider 底部的那颗 trigger(tasks 2.3:贯穿全高的折叠条已删除)
    fireEvent.click(screen.getByTestId('app-shell-sider-trigger'))

    expect(useUiStore.getState().sidebarCollapsed).toBe(true)
    const nav = screen.getByRole('navigation', { name: '侧边导航' })
    expect(nav.dataset.collapsed).toBe('true')

    // spec「折叠后语义不丢失」:菜单项文字视觉隐藏,但可访问名称仍在、分组标题仍可读取
    expect(within(nav).getByRole('menuitem', { name: '经营工作台' })).toBeTruthy()
    expect(nav.querySelector('[data-group-key="工作台"]')?.textContent).toContain('工作台')

    // 刷新路径(design.md D9-2):折叠态已写进 uiStore 的持久化键 msz-ui,
    // 刷新后由 zustand persist 用同一份载荷回填 sidebarCollapsed,外壳再从 store 读折叠态
    expect(JSON.parse(localStorage.getItem('msz-ui') ?? '{}')).toMatchObject({
      version: 1,
      state: { sidebarCollapsed: true },
    })
  }, 20_000)

  it('布局层不写角色', async () => {
    // 需多角色才有切换器,故这里登录 [CONSUMER, MERCHANT](主角色 MERCHANT)
    loginAs([Role.CONSUMER, Role.MERCHANT], Role.MERCHANT)

    renderShell('/manage')

    expect(
      await screen.findByRole('heading', { name: '经营工作台布局' }, LAZY_TIMEOUT),
    ).toBeTruthy()
    // 两类交互都做过之后角色仍停在镜像里:切换器只导航、折叠只动 uiStore
    const switcher = screen.getByRole('navigation', { name: '场景切换' })
    // 同上一用例的竞态护栏:先等 `/manage` 的 index 重定向落定,再点场景切换
    await waitFor(() => expect(currentPath()).toBe('/workspace'), { timeout: 8000 })
    fireEvent.click(within(switcher).getByRole('button', { name: '消费工作台' }))
    // 同上:目标路由懒加载,并行负载下默认 1s 窗口不够
    await waitFor(() => expect(currentPath()).toBe('/'), { timeout: 8000 })
    fireEvent.click(screen.getByTestId('app-shell-sider-trigger'))
    expect(useUiStore.getState().sidebarCollapsed).toBe(true)

    expect(useSessionStore.getState().role).toBe(Role.MERCHANT)
  }, 20_000)
})

/**
 * 助手浮窗的全局挂载与可见性(add-assistant-dock tasks 2.2,spec「助手浮窗的全局挂载与可见性」):
 * - 已登录用户在任意页面可见(spec「已登录用户在任意页面可唤起」);
 * - 未登录(角色集合为空)不渲染(spec「未登录不渲染浮窗」);
 * - 登录 / 注册页不渲染(spec「登录页不渲染浮窗」),即使会话仍在。
 */
describe('助手浮窗挂载点(add-assistant-dock tasks 2.2)', () => {
  it('已登录用户在任意页面可见', async () => {
    setMerchantSession()

    renderShell('/workspace')

    expect(await screen.findByTestId('assistant-dock')).toBeTruthy()
  }, 20_000)

  it('未登录(角色集合为空)不渲染浮窗', async () => {
    clearSession()
    useSessionStore.getState().logout()

    renderShell('/')

    // 外壳照常渲染(spec「页面其余内容不受影响」),只是没有浮窗
    expect(await screen.findByTestId('app-header')).toBeTruthy()
    expect(screen.queryByTestId('assistant-dock')).toBeNull()
  }, 20_000)

  it('登录页不渲染浮窗(已登录访问 /auth/login 也不渲染)', async () => {
    setMerchantSession()

    renderShell('/auth/login')

    expect(await screen.findByTestId('app-header')).toBeTruthy()
    expect(screen.queryByTestId('assistant-dock')).toBeNull()
  }, 20_000)
})

/**
 * spec「未登录外壳不渲染空导航」+ design.md D5：
 * `showNav = roles.length > 0`，空角色时只隐藏侧栏与折叠按钮，顶栏与内容保留。
 */
describe('未登录外壳不渲染空导航（design.md D5）', () => {
  it('未登录访问 /auth/login：无侧边导航、无折叠控件，顶栏与内容仍在', () => {
    // 显式清空会话：共享 auth 与 store 镜像同时归零（不依赖上一个用例的 afterEach）
    clearSession()
    useSessionStore.getState().logout()

    renderShell('/auth/login')

    // 外壳还在：顶栏与内容区不受影响（不把 /auth/* 移出 RootLayout）
    expect(screen.getByTestId('app-header')).toBeTruthy()
    expect(screen.getByRole('main')).toBeTruthy()
    // 导航整体不渲染：既无空侧栏，也无 Sider 的折叠控件
    expect(screen.queryByRole('navigation', { name: '侧边导航' })).toBeNull()
    expect(screen.queryByTestId('app-shell-sider-trigger')).toBeNull()
    expect(document.querySelector('.ant-layout-sider')).toBeNull()
    // 场景切换同样不渲染（空角色时 scopes 只有消费工作台一项，AppHeader 契约 scopes.length > 1 不成立）
    expect(screen.queryByRole('navigation', { name: '场景切换' })).toBeNull()
  })

  it('登录后角色回填：侧边导航出现，不残留未登录态的空壳', async () => {
    loginAs([Role.MERCHANT], Role.MERCHANT)

    renderShell('/manage')

    expect(await screen.findByRole('navigation', { name: '侧边导航' }, LAZY_TIMEOUT)).toBeTruthy()
    expect(screen.getByTestId('app-shell-sider-trigger')).toBeTruthy()
  })
})

/**
 * tasks 4.1 验证:三种单角色 + 一种多角色的菜单渲染断言,且菜单文案为白话
 * (ia:346「单角色用户只看到自己场景的菜单」、ia:33「不暴露端/模块/服务术语」)。
 * 菜单分组全由注册表 `navGroupsFor(roles)` 给出,故这里断言分组键的**完整序列**:
 * 多一组/少一组都会红,等于同时锁住「共享分组不因多角色重复出现」。
 */
describe('侧边导航菜单由注册表分组生成、按 canEnterScope 过滤(任务 4.1)', () => {
  it('CONSUMER:既有消费/共享七组不变(本次不动消费端)', async () => {
    loginAs([Role.CONSUMER], Role.CONSUMER)

    renderShell('/')

    expect(await navGroupKeys()).toEqual(SHARED_GROUP_KEYS)
  }, 20_000)

  it('MERCHANT:后台侧栏恰为「工作台、经营」,不出现消费端 / 共享 / 监管入口', async () => {
    loginAs([Role.MERCHANT], Role.MERCHANT)

    renderShell('/workspace')

    expect(await navGroupKeys()).toEqual(BACKOFFICE_MERCHANT_GROUP_KEYS)

    const text = sideNavText()
    for (const label of CONSUMER_ENTRY_LABELS) {
      expect(text, `后台侧栏不应出现消费端入口 ${label}`).not.toContain(label)
    }
    // 监管组不出现;公共组为空,不渲染
    expect(text).not.toContain('监管')
    expect(text).not.toContain('公共')
  }, 20_000)

  it('REGULATOR:后台侧栏恰为「工作台、监管」,不出现经营与消费端入口', async () => {
    loginAs([Role.REGULATOR], Role.REGULATOR)

    renderShell('/supervise')

    expect(await navGroupKeys()).toEqual(BACKOFFICE_REGULATOR_GROUP_KEYS)

    const text = sideNavText()
    for (const label of CONSUMER_ENTRY_LABELS) {
      expect(text, `后台侧栏不应出现消费端入口 ${label}`).not.toContain(label)
    }
    expect(text).not.toContain('经营')
  }, 20_000)

  it('[CONSUMER, MERCHANT]:仍是后台口径,消费/共享分组不混入', async () => {
    loginAs([Role.CONSUMER, Role.MERCHANT], Role.CONSUMER)

    renderShell('/workspace')

    const keys = await navGroupKeys()
    expect(keys).toEqual(BACKOFFICE_MERCHANT_GROUP_KEYS)
    expect(keys).not.toContain('找好店')
  }, 20_000)

  it('[WORKER]:共享分组 + 骑手工作台分组(任务列表/车辆与资质),共享分组仍在', async () => {
    loginAs([Role.WORKER], Role.WORKER)

    renderShell('/rider')

    // 分组键完整序列:§4.2 的消费/共享七组在前,骑手分组在后(order 27/28)
    expect(await navGroupKeys()).toEqual([...SHARED_GROUP_KEYS, ...RIDER_GROUP_KEYS])

    const nav = screen.getByRole('navigation', { name: '侧边导航' })
    const riderGroup = nav.querySelector<HTMLElement>('[data-group-key="骑手工作台"]')
    expect(riderGroup, 'WORKER 看不到骑手工作台分组').not.toBeNull()
    if (riderGroup === null) throw new Error('骑手工作台分组未渲染')
    // 两个入口都有,且都是白话文案(任务列表 = D-01,车辆与资质 = D-03;D-02 详情页不入导航)。
    // 菜单项自 tasks 2.2 起由 antd Menu 渲染,角色是 `li[role=menuitem]`(不再是 button)
    expect(within(riderGroup).getByRole('menuitem', { name: '任务列表' })).toBeTruthy()
    expect(within(riderGroup).getByRole('menuitem', { name: '车辆与资质' })).toBeTruthy()
    expect(within(riderGroup).getByText('骑手工作台')).toBeTruthy()
    // 共享分组没有因骑手分组出现而丢失
    expect(within(nav).getAllByRole('menuitem', { name: '找好店' })).toHaveLength(1)
  }, 20_000)

  it('菜单文案为白话,不出现「端 / 模块 / 服务」等系统术语', async () => {
    loginAs([Role.MERCHANT], Role.MERCHANT)

    renderShell('/manage')

    await screen.findByRole('navigation', { name: '侧边导航' }, LAZY_TIMEOUT)
    expect(sideNavText()).not.toMatch(/端|模块|服务/)
  }, 20_000)

  it('菜单文案为白话:监管场景同样不出现系统术语', async () => {
    loginAs([Role.REGULATOR], Role.REGULATOR)

    renderShell('/supervise')

    await screen.findByRole('navigation', { name: '侧边导航' }, LAZY_TIMEOUT)
    expect(sideNavText()).not.toMatch(/端|模块|服务/)
  }, 20_000)

  it('选中项按当前地址精确命中;点击菜单项跳到注册表登记的路径', async () => {
    setMerchantSession()

    renderShell('/manage/products')

    // `/manage/products` 是 M-22:页面本体尚为占位,侧栏按当前地址精确选中 M-22
    expect(await selectedItemKey()).toBe('M-22')

    // 点击菜单项按注册表登记的路径跳转(菜单项 key 是页面编号 M-25,路径是 /manage/orders)
    const nav = screen.getByRole('navigation', { name: '侧边导航' })
    fireEvent.click(within(nav).getByRole('menuitem', { name: '订单管理（发货/收款/退货）' }))

    await waitFor(() => expect(currentPath()).toBe('/manage/orders'), { timeout: 8000 })
  }, 20_000)

  it('地址无精确命中时回退到当前场景入口,不写死消费端', async () => {
    loginAs([Role.REGULATOR], Role.REGULATOR)

    // 监管域内的深层地址:菜单无精确项,选中项回退到当前场景入口 R-01(监管工作台)
    renderShell('/supervise/archives/review')

    expect(await selectedItemKey()).toBe('R-01')
  }, 20_000)

  it('MERCHANT 访问经营入口页 /workspace:侧栏选中 M-01(经营工作台)', async () => {
    setMerchantSession()

    renderShell('/workspace')

    expect(await selectedItemKey()).toBe('M-01')
  }, 20_000)

  it('MERCHANT 访问经营能力页 /manage/onboard:顶栏当前场景为经营工作台,侧栏选中回退到 M-01', async () => {
    // 场景切换仅多角色呈现(IA:332),故这里按 [CONSUMER, MERCHANT] 登录,主角色 MERCHANT
    loginAs([Role.CONSUMER, Role.MERCHANT], Role.MERCHANT)

    renderShell('/manage/onboard')

    // 侧栏:能力页 M-02 不进菜单,选中回退到经营场景入口 M-01
    expect(await selectedItemKey()).toBe('M-01')

    // 顶栏:经营能力页归属经营场景,当前项是「经营工作台」,不得回落到「消费工作台」
    const switcher = screen.getByRole('navigation', { name: '场景切换' })
    expect(switcher.querySelector<HTMLElement>('[data-current="true"]')?.textContent).toBe('经营工作台')
    expect(
      within(switcher).getByRole('button', { name: '消费工作台' }).dataset.current,
    ).toBeUndefined()
  }, 20_000)

  /**
   * 数据驱动验证(spec Scenario「分组仍来自注册表」):布局层不持有分组名或条目清单,
   * 只把注册表字段投影成侧栏。这里临时改注册表某个条目,断言侧栏随之变化,用时结束后恢复原值。
   */
  it('分组仍来自注册表:改某条目的 nav 分组 → 侧栏随之变化(不动布局层)', async () => {
    setMerchantSession()
    const registry = ROUTE_REGISTRY as unknown as RouteEntry[]
    const index = registry.findIndex((entry) => entry.pageId === 'M-01')
    const original = registry[index]
    if (original === undefined) throw new Error('注册表缺少 M-01')
    const movedNav: RouteNav = { group: '监管', label: '经营工作台', order: 22 }
    registry[index] = { ...original, nav: movedNav }
    try {
      renderShell('/workspace')

      // M-01 挪到「监管」组后:工作台组空而不渲染,监管组出现
      expect(await navGroupKeys()).toEqual(['经营', '监管'])
    } finally {
      registry[index] = original
    }
  }, 20_000)

  it('交付归属过滤:把 out-of-scope 条目改成 in-scope → 侧栏出现该条目', async () => {
    setMerchantSession()
    const registry = ROUTE_REGISTRY as unknown as RouteEntry[]
    const index = registry.findIndex((entry) => entry.pageId === 'S-17')
    const original = registry[index]
    if (original === undefined) throw new Error('注册表缺少 S-17')
    // 先只把导航分组指到「经营」,交付归属仍是非 PC 承载
    registry[index] = {
      ...original,
      nav: { group: '经营', label: '选品广场首页', order: 33 },
    }
    try {
      renderShell('/workspace')

      expect(await navGroupKeys()).toEqual(BACKOFFICE_MERCHANT_GROUP_KEYS)
      expect(
        within(screen.getByRole('navigation', { name: '侧边导航' })).queryByRole('menuitem', {
          name: '选品广场首页',
        }),
      ).toBeNull()

      cleanup()

      // 再只改 delivery(out-of-scope → in-scope):侧栏出现该条目
      const patched = registry[index]
      if (patched === undefined) throw new Error('注册表缺少 S-17')
      registry[index] = { ...patched, delivery: 'in-scope' }
      renderShell('/workspace')

      expect(await navGroupKeys()).toEqual(BACKOFFICE_MERCHANT_GROUP_KEYS)
      expect(
        within(screen.getByRole('navigation', { name: '侧边导航' })).getByRole('menuitem', {
          name: '选品广场首页',
        }),
      ).toBeTruthy()
    } finally {
      registry[index] = original
    }
  }, 30_000)
})