/**
 * `pageId` → 组件映射与统一占位页的单测（tasks 2.5、design.md D8）。
 *
 * 覆盖：注册表每条 pageId 要么命中组件、要么能被占位承接（逐条无缺口）；
 * 映射里的 pageId 必须都在注册表内；未实现页（`/suppliers/s_1` → S-19）取不到组件时占位可构造。
 *
 * `enable-shared-pages` 任务 1.2 补充 S-01 / S-02 / S-04 三条映射的具名断言
 * （对应 spec「注册表条目映射到页面组件且未映射回落唯一占位」的 Scenario「映射键都在注册表内」）：
 * 三条各自非 null、互不共用、重复取值复用同一懒加载对象，且**解析后与各自目标模块的具名导出同一引用**
 * （只断言「非 null + typeof object」时，把两条 import 对调也照样绿，故必须锁模块身份）。
 * 三条键在注册表内的交叉校验由「映射中的 pageId 全部存在于注册表」用例承担，本文件不做自证。
 *
 * `add-profile-management-page` 任务 1.1 补 G-08：映射值解析到 `ProfilePage` 的具名导出、
 * 渲染后不再落到统一占位；并在「路径改名」用例里证明入口只由注册表派生
 * （spec「页面准入与路由」Scenario「路由来自注册表」）。
 *
 * `trim-pc-to-delivered-scope` 任务 1.6 改 S-21：`'S-21': CheckoutPage` 挂到消费端总开关
 * （`PC_CONSUMER_OFFSCOPE_ENTRIES`，design.md D2/D7）。现行关闭态下映射表不含 `S-21`、
 * `getPageComponent('S-21')` 为 `null`，与「`/orders` 在注册表里缺省为 out-of-scope」同一语义；
 * 开关改回 `true` 时本文件的关闭态断言需同步改写（design.md D10：改写断言、不删用例）。
 */
import { createElement, Suspense } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { createQueryClient } from '../query/client'
import { ROUTE_REGISTRY, outOfScopeRoute, routableRoutes } from './registry'
import type { RouteEntry } from './registry'
import { MAPPED_PAGE_IDS, getPageComponent } from './pages'
import type { PageComponent } from './pages'
import { SUPERVISE_WORKBENCH_PATH } from './paths'
import { parseMerchantIdParam } from './ManagePageEntries'
import { PagePlaceholder } from '../pages/PagePlaceholder'
import { PC_CONSUMER_OFFSCOPE_ENTRIES } from '../features/home/offScopeEntries'

vi.setConfig({ testTimeout: 20_000 })

afterEach(() => {
  cleanup()
})

function entryById(pageId: string): RouteEntry {
  const entry = ROUTE_REGISTRY.find((candidate) => candidate.pageId === pageId)
  if (entry === undefined) {
    throw new Error(`注册表缺少页面 ${pageId}`)
  }
  return entry
}

/**
 * React.lazy 的内部载荷（React 18.3.1 实装）：`_payload` 是 `{ _status, _result }`，
 * 未解析时 `_result` 是初始化函数、调用 `_init` 后变成 pending thenable，
 * 模块解析完成时 React 自己把 `{ default: 组件 }` 写回 `_result` 并置 `_status = 1`（Resolved）。
 */
interface LazyPayload {
  _status: number
  _result: unknown
}

/**
 * 取某个 `pageId` 映射里 lazy 组件**解析后的 default 导出**（用于锁定目标模块身份）。
 *
 * 为什么要读 React 内部字段：`lazy(() => import(...).then(...))` 的映射值只是一个 `{ $$typeof, _payload, _init }`
 * 对象，`getPageComponent` 的返回值和目标模块之间没有公开 API 可判定；只比较「非 null / typeof object」
 * 无法发现「S-01 的 import 被换成 S-04」这类错误。这里直接从 React 自己的解析缓存里取模块对象，
 * 再与测试侧 `await import(...)` 的具名导出做同一引用比对。
 *
 * 断言失败一律抛错（不用 `?.` 静默降级）：React 升级导致内部字段变化时本用例应显式红，而不是悄悄弱化。
 */
async function lazyExportOf(pageId: string): Promise<PageComponent> {
  const component = getPageComponent(pageId)
  if (component === null) {
    throw new Error(`${pageId} 未命中组件`)
  }
  const lazyComponent = component as unknown as {
    _init?: (payload: unknown) => unknown
    _payload?: LazyPayload
  }
  const payload = lazyComponent._payload
  if (typeof lazyComponent._init !== 'function' || payload === undefined) {
    throw new Error(`${pageId} 不是 React.lazy 组件，无法校验模块身份`)
  }
  try {
    // 未解析时 `_init` 抛出 pending thenable，await 它即等待模块解析（不需要额外渲染）
    await lazyComponent._init(payload)
  } catch (pending) {
    await pending
  }
  // React 在 thenable 的 then 回调里写回 `_result`：等回调落地而不是依赖固定 sleep
  for (let attempt = 0; attempt < 100 && payload._status !== 1; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  if (payload._status !== 1) {
    throw new Error(`${pageId} 的懒加载模块未在 1s 内解析`)
  }
  const module = (payload._result ?? {}) as { default?: PageComponent }
  if (module.default === undefined) {
    throw new Error(`${pageId} 的懒加载模块没有 default 导出`)
  }
  return module.default
}

describe('页面组件映射的唯一入口（tasks 2.5）', () => {
  it('注册表每条可路由 pageId 调用 getPageComponent 均不抛错（返回 null 合法）', () => {
    for (const entry of ROUTE_REGISTRY.filter((candidate) => candidate.path !== null)) {
      expect(() => getPageComponent(entry.pageId), `${entry.pageId} 取值抛错`).not.toThrow()
    }
  })

  it('映射中的 pageId 全部存在于注册表', () => {
    const registered = new Set(ROUTE_REGISTRY.map((entry) => entry.pageId))
    expect(MAPPED_PAGE_IDS.length).toBeGreaterThan(0)
    expect(new Set(MAPPED_PAGE_IDS).size).toBe(MAPPED_PAGE_IDS.length)
    for (const pageId of MAPPED_PAGE_IDS) {
      expect(registered.has(pageId), `映射里的 ${pageId} 不在注册表内`).toBe(true)
    }
  })

  it('已实现页面逐条命中组件：G-01 登录、G-03 首页', () => {
    // 两个映射键各自返回非 null 的具名断言（不依赖「不抛错」这种弱证据）
    expect(getPageComponent('G-01'), 'G-01 登录页应有组件').not.toBeNull()
    expect(getPageComponent('G-03'), 'G-03 首页应有组件').not.toBeNull()
    // G-01 与 G-03 是懒加载组件（各自独立 chunk），两键不得指向同一组件
    expect(getPageComponent('G-01')).not.toBe(getPageComponent('G-03'))
  })

  it('共享能力域三页已接入：S-01 / S-02 / S-04 各自非 null、互不共用且键都在注册表内', () => {
    const sharedPageIds = ['S-01', 'S-02', 'S-04'] as const
    const components = sharedPageIds.map((pageId) => getPageComponent(pageId))

    // ① 三条新映射各自返回非 null（具名断言，不依赖「不抛错」这种弱证据），
    //    且都是 React.lazy 返回的对象形态——路由 element 可直接挂载
    for (const [index, component] of components.entries()) {
      expect(component, `${sharedPageIds[index]} 应有页面组件`).not.toBeNull()
      expect(typeof component, `${sharedPageIds[index]} 应是可渲染组件`).toBe('object')
    }

    // ② 三页是三个独立映射项，映射值不得互相复用（也不得与 G-01 / G-03 撞车）；
    //    分包由 tasks 3.1/3.2 的构建证据覆盖，单测只证明映射是三个不同条目
    expect(new Set(components).size, 'S-01 / S-02 / S-04 命中了同一个组件').toBe(
      sharedPageIds.length,
    )
    for (const pageId of sharedPageIds) {
      expect(getPageComponent(pageId)).not.toBe(getPageComponent('G-01'))
      expect(getPageComponent(pageId)).not.toBe(getPageComponent('G-03'))
    }

    // ③ 映射是常量表：重复取值返回同一对象，不在每次调用时另建 lazy（否则每次渲染都会重新挂载）
    for (const pageId of sharedPageIds) {
      expect(getPageComponent(pageId), `${pageId} 重复取值返回了新对象`).toBe(
        getPageComponent(pageId),
      )
    }

    // ④ 映射的全量键精确为已知十七条（S-21 受消费端总开关约束，关闭态不计入；
    //    与具名清单比对，不用 MAPPED_PAGE_IDS 自己的 toContain 自证）
    expect([...MAPPED_PAGE_IDS].sort()).toEqual([
      'G-01',
      'G-03',
      'G-08',
      'M-01',
      'M-02',
      'M-03',
      'M-04',
      'M-22',
      'M-25',
      'M-41',
      'R-01',
      'R-02',
      'R-03',
      'R-04',
      'R-11',
      'R-22',
      'R-23',
      'S-01',
      'S-02',
      'S-04',
    ])
    // ⑤ 三条键在注册表里都有可路由条目；「映射键全部存在于注册表」的交叉校验由前一条用例承担
    for (const pageId of sharedPageIds) {
      expect(entryById(pageId).path, `${pageId} 在注册表里没有可路由路径`).not.toBeNull()
    }
  })

  it('S-01 / S-02 / S-04 与各自目标模块的具名导出同一引用（锁定模块身份）', async () => {
    // 反向证据：只断言「非 null + typeof object」时，把 S-01 与 S-04 的 import 对调也照样绿。
    // 这里解析每个 lazy 的已加载模块，与对应页面模块的具名导出做同一引用比对（各比一次）。
    const shops = await import('../pages/ShopsPage')
    const shopDetail = await import('../pages/ShopDetailPage')
    const rankings = await import('../pages/RankingsPage')

    await expect(lazyExportOf('S-01'), 'S-01 应解析到 ShopsPage').resolves.toBe(shops.ShopsPage)
    await expect(lazyExportOf('S-02'), 'S-02 应解析到 ShopDetailPage').resolves.toBe(
      shopDetail.ShopDetailPage,
    )
    await expect(lazyExportOf('S-04'), 'S-04 应解析到 RankingsPage').resolves.toBe(
      rankings.RankingsPage,
    )

    // 交叉反向：任一映射都不得解析成另一页的组件（import 对调会被上面三条中的两条抓住）
    await expect(lazyExportOf('S-01')).resolves.not.toBe(shopDetail.ShopDetailPage)
    await expect(lazyExportOf('S-04')).resolves.not.toBe(shops.ShopsPage)
  })

  it('未登记的 pageId（含原型链键与边界写法）一律返回 null，不猜测也不抛错', () => {
    expect(getPageComponent('G-99')).toBeNull()
    expect(getPageComponent('')).toBeNull()
    expect(getPageComponent('__proto__')).toBeNull()
    expect(getPageComponent('constructor')).toBeNull()
    expect(getPageComponent('toString')).toBeNull()
    // 原型链上的其它可枚举/可调用成员同样不得被判为已登记
    expect(getPageComponent('hasOwnProperty')).toBeNull()
    expect(getPageComponent('valueOf')).toBeNull()
    // 边界写法：前导空格 / 大小写不同的都不是同一个 pageId，不得模糊匹配
    expect(getPageComponent(' S-01')).toBeNull()
    expect(getPageComponent('s-01')).toBeNull()
    // 非字符串键按未登记回落（调用方只会传 pageId 字符串，这里显式模拟异常输入）
    expect(getPageComponent(Symbol('S-01') as unknown as string)).toBeNull()
  })
})

/**
 * 消费端非 PC 承载总开关在映射侧的语义
 * （openspec 变更 trim-pc-to-delivered-scope 任务 1.6、design.md D2/D7）。
 *
 * `S-21` 在注册表里没有写 `delivery`，按缺省落 out-of-scope，本就不进路由树；把
 * `'S-21': CheckoutPage` 挂到开关后面，是为了开关恢复时映射与注册表语义仍然一致。
 * 关闭态的判据落在这一层：映射表不产出该键 → `getPageComponent` 取不到组件 → 调用方回落；
 * 「呈现 404」由兜底页用例负责，本用例不重复验证渲染。
 */
describe('S-21 映射受消费端总开关约束（trim-pc-to-delivered-scope 任务 1.6）', () => {
  it('关闭态：映射表不含 S-21、取值为 null，与 /orders 的 out-of-scope 归属一致', () => {
    // 开关是编译期常量（design.md D2）：本用例锁定现行关闭态，改回 true 时需同步改写断言
    expect(PC_CONSUMER_OFFSCOPE_ENTRIES, '本用例锁定开关关闭态').toBe(false)

    expect(MAPPED_PAGE_IDS).not.toContain('S-21')
    expect(getPageComponent('S-21')).toBeNull()

    // /orders 在注册表里缺省为 out-of-scope：不进可路由集合，直达由全站兜底承接「页面不存在」。
    // 这与「映射里没有 S-21」是同一语义的两侧，任一侧漂移本用例都会红
    expect(entryById('S-21').path).toBe('/orders')
    expect(routableRoutes().some((entry) => entry.pageId === 'S-21')).toBe(false)
    expect(outOfScopeRoute('/orders')?.pageId).toBe('S-21')
  })

  it('映射键与开关同向：有 S-21 键 ⇔ 开关为 true（防止挂反方向）', () => {
    // 关系式对两态都成立：开关恢复时映射代码不再改动，只有本文件的关闭态断言需要改写
    expect(MAPPED_PAGE_IDS.includes('S-21')).toBe(PC_CONSUMER_OFFSCOPE_ENTRIES)
  })
})

describe('G-08 画像管理页接入（add-profile-management-page 任务 1.1）', () => {
  it('G-08 命中懒加载组件，且解析到 ProfilePage 的具名导出（不与既有已实现页共用）', async () => {
    const profilePage = await import('../pages/ProfilePage')

    expect(getPageComponent('G-08'), 'G-08 画像管理页应有组件').not.toBeNull()
    // 锁定模块身份：换错 import 时这条会红，而不是只比较「非 null」
    await expect(lazyExportOf('G-08')).resolves.toBe(profilePage.ProfilePage)
    // 与既有映射互不复用（lazy 组件是常量表里的同一对象，故可比较引用）
    for (const pageId of ['G-01', 'G-03', 'S-01', 'S-02', 'S-04']) {
      expect(getPageComponent('G-08')).not.toBe(getPageComponent(pageId))
    }
    // 映射是常量表：重复取值返回同一 lazy 对象，不在每次调用时另建
    expect(getPageComponent('G-08')).toBe(getPageComponent('G-08'))
  })

  it('G-08 不再渲染占位：渲染映射到的组件出现页面本体，且没有统一占位', async () => {
    const component = getPageComponent('G-08')
    if (component === null) throw new Error('G-08 未命中组件')

    render(
      // 分区组件会经 `useApiQuery` 取数（后续波次实现），故与页面在应用里的前提一致地提供查询客户端；
      // 本用例只断言「渲染出页面本体、不落占位」，请求失败由各分区自己的错误态承接
      <QueryClientProvider client={createQueryClient({ retry: 0 })}>
        <Suspense fallback={<p>加载中</p>}>{createElement(component)}</Suspense>
      </QueryClientProvider>,
    )

    // 页面本体的稳定标识（页面根 testId 由 `pages/ProfilePage.tsx` 固定）
    expect(await screen.findByTestId('profile-page')).toBeTruthy()
    expect(screen.queryByTestId('page-placeholder')).toBeNull()
    // 占位页的判据文本（「本页尚未交付」）同样不得出现
    expect(screen.queryByText(/本页尚未交付/)).toBeNull()
  })

  /**
   * spec「页面准入与路由」Scenario「路由来自注册表」的映射层证据：
   * 入口由注册表条目的 `pageId` 派生，页面内不保存路径常量——把注册表里的 G-08 路径改名后，
   * 新路径仍解析到同一页面组件（旧路径不再有登记），页面文件一行未改。
   */
  it('注册表里 G-08 的路径变化后，页面入口仍随注册表派生', () => {
    const registry = ROUTE_REGISTRY as unknown as RouteEntry[]
    const index = registry.findIndex((entry) => entry.pageId === 'G-08')
    const original = registry[index]
    if (original === undefined) throw new Error('注册表缺少 G-08')

    const renamedPath = '/me/profile-renamed'
    registry[index] = { ...original, path: renamedPath }
    try {
      // 新路径 → 同一条目 → 同一页面组件：路径只是注册表字段，不是页面常量
      const renamed = ROUTE_REGISTRY.find((entry) => entry.path === renamedPath)
      expect(renamed?.pageId).toBe('G-08')
      expect(getPageComponent(renamed?.pageId ?? '')).not.toBeNull()
      expect(getPageComponent(renamed?.pageId ?? '')).toBe(getPageComponent('G-08'))
      // 旧路径不再是任何注册表条目的路径（唯一来源是注册表）
      expect(ROUTE_REGISTRY.some((entry) => entry.path === original.path)).toBe(false)
    } finally {
      registry[index] = original
    }
  })
})

/**
 * 监管端四页的映射验收（openspec 变更 add-supervise-pages 任务 5.2）。
 *
 * 四条 pageId 必须解析到各自页面文件的具名导出——只断言「非 null」时把两条 import 对调
 * 也照样绿，故逐条锁模块身份；同时证明四页是四个独立 lazy 条目、互不共用。
 */
describe('监管端四页映射到页面本体（add-supervise-pages 任务 5.2）', () => {
  it('R-02 / R-11 / R-04 / R-22 各自解析到页面文件的具名导出，且互不共用', async () => {
    const archives = await import('../pages/SuperviseArchivesPage')
    const funds = await import('../pages/SuperviseFundsPage')
    const credit = await import('../pages/SuperviseCreditPage')
    const rankings = await import('../pages/SuperviseRankingsPage')

    await expect(lazyExportOf('R-02'), 'R-02 应解析到 SuperviseArchivesPage').resolves.toBe(
      archives.SuperviseArchivesPage,
    )
    await expect(lazyExportOf('R-11'), 'R-11 应解析到 SuperviseFundsPage').resolves.toBe(
      funds.SuperviseFundsPage,
    )
    await expect(lazyExportOf('R-04'), 'R-04 应解析到 SuperviseCreditPage').resolves.toBe(
      credit.SuperviseCreditPage,
    )
    await expect(lazyExportOf('R-22'), 'R-22 应解析到 SuperviseRankingsPage').resolves.toBe(
      rankings.SuperviseRankingsPage,
    )

    // 四页是四个独立映射项；键都在注册表内且可路由
    const supervisePageIds = ['R-02', 'R-04', 'R-11', 'R-22'] as const
    expect(new Set(supervisePageIds.map((pageId) => getPageComponent(pageId))).size).toBe(
      supervisePageIds.length,
    )
    for (const pageId of supervisePageIds) {
      expect(entryById(pageId).path, `${pageId} 在注册表里没有可路由路径`).not.toBeNull()
    }
  })
})

/**
 * R-01 监管工作台的映射验收（openspec 变更 add-supervise-workbench-page · 任务 3.1）。
 *
 * 注册表条目早已是 `in-scope` + `assistantWhitelist: true`，design.md D5 明确不改注册表，
 * 本组只补 `pages.ts` 的「pageId → 组件」这一层。故这里锁两件事：
 * 1. 映射解析到 `SuperviseWorkbenchPage` 的具名导出（换错 import 时这条会红，而不是只比较「非 null」）；
 * 2. 渲染映射到的组件时出现页面本体，且占位页与它的「里程碑」文案都不出现
 * （`/supervise` 不再由占位承接）。
 */
describe('R-01 监管工作台映射到页面本体（add-supervise-workbench-page 任务 3.1）', () => {
  it('R-01 解析到 SuperviseWorkbenchPage 的具名导出，且与监管四页互不共用', async () => {
    const workbench = await import('../pages/SuperviseWorkbenchPage')
    const archives = await import('../pages/SuperviseArchivesPage')

    expect(getPageComponent('R-01'), 'R-01 监管工作台应有页面组件').not.toBeNull()
    // 锁定模块身份：把 R-01 的 import 换成任一监管子页时这里会红
    await expect(lazyExportOf('R-01')).resolves.toBe(workbench.SuperviseWorkbenchPage)
    await expect(lazyExportOf('R-01')).resolves.not.toBe(archives.SuperviseArchivesPage)

    // 与监管四页是五个独立映射项；R-01 在注册表内且落到监管前缀 index
    for (const pageId of ['R-02', 'R-04', 'R-11', 'R-22']) {
      expect(getPageComponent('R-01'), `R-01 与 ${pageId} 命中了同一个组件`).not.toBe(
        getPageComponent(pageId),
      )
    }
    expect(entryById('R-01').path).toBe(SUPERVISE_WORKBENCH_PATH)
    // 映射是常量表：重复取值返回同一 lazy 对象，不在每次调用时另建
    expect(getPageComponent('R-01')).toBe(getPageComponent('R-01'))
  })

  it('R-01 不再渲染占位：页面本体 h1「监管工作台」在场，且没有占位页与「里程碑」文案', async () => {
    const component = getPageComponent('R-01')
    if (component === null) throw new Error('R-01 未命中组件')

    render(
      // 四卡会经 `useApiQuery` 取数（生产分支），故与页面在应用里的前提一致地提供查询客户端；
      // 本用例只断言「渲染出页面本体、不落占位」，请求失败由各卡自己的降级承接
      <QueryClientProvider client={createQueryClient({ retry: 0 })}>
        <MemoryRouter initialEntries={[SUPERVISE_WORKBENCH_PATH]}>
          <Suspense fallback={<p>加载中</p>}>{createElement(component)}</Suspense>
        </MemoryRouter>
      </QueryClientProvider>,
    )

    // 页面本体的稳定标识（页面根 testId 由 `pages/SuperviseWorkbenchPage.tsx` 固定）
    expect(await screen.findByTestId('supervise-workbench-page')).toBeTruthy()
    expect(await screen.findByRole('heading', { name: '监管工作台' })).toBeTruthy()
    // 统一占位的节点与判据文案都不得出现；「里程碑：M1」是占位页独有的行
    expect(screen.queryByTestId('page-placeholder')).toBeNull()
    expect(screen.queryByText(/里程碑/)).toBeNull()
    expect(screen.queryByText(/本页尚未交付/)).toBeNull()
  })
})

describe('注册表每条 pageId 都有落点（无缺口，tasks 2.5 验证）', () => {
  it('逐条：命中组件，或由统一占位承接', () => {
    for (const entry of ROUTE_REGISTRY) {
      const component = getPageComponent(entry.pageId)
      if (component !== null) {
        // 普通组件是函数、React.lazy 是对象，两者都可作为路由 element
        expect(['function', 'object'], `${entry.pageId} 命中的组件不可渲染`).toContain(
          typeof component,
        )
        continue
      }
      // 未实现 → 占位必须能承接这一条（渲染不抛错，且展示该条的编号与名称）
      render(<PagePlaceholder entry={entry} />)
      expect(screen.getByTestId('page-placeholder')).toBeTruthy()
      expect(
        screen.getByRole('heading', { name: `${entry.pageId} ${entry.name}` }),
        `${entry.pageId} 占位标题不符`,
      ).toBeTruthy()
      cleanup()
    }
  })
})

describe('统一占位页 PagePlaceholder（design.md D8）', () => {
  it('展示页面编号、名称、里程碑与「本页尚未交付」说明', () => {
    render(<PagePlaceholder entry={entryById('S-19')} />)

    const placeholder = screen.getByTestId('page-placeholder')
    // 唯一占位以 aria-label 标记，可被无障碍查询定位
    expect(screen.getByLabelText('页面占位')).toBe(placeholder)
    expect(screen.getByRole('heading', { name: 'S-19 供应商主页' })).toBeTruthy()
    expect(screen.getByTestId('page-placeholder-milestone').textContent).toContain('M2')
    expect(placeholder.textContent).toContain('本页尚未交付')
    expect(placeholder.textContent).toContain('S-19')
    expect(placeholder.textContent).toContain('供应商主页')
  })

  it('不同里程碑的条目各自展示自己的阶段', () => {
    render(<PagePlaceholder entry={entryById('S-23')} />)
    expect(screen.getByTestId('page-placeholder-milestone').textContent).toContain('M3')
    expect(screen.getByRole('heading', { name: 'S-23 优质小店榜单' })).toBeTruthy()
  })
})

describe('未实现页回落占位而非全站兜底（tasks 2.5 验收）', () => {
  it('`/suppliers/s_1` 的条目为 S-19，取不到组件，占位数据可构造', () => {
    const entry = ROUTE_REGISTRY.find((candidate) => candidate.path === '/suppliers/:id')
    expect(entry, '/suppliers/:id 未在注册表登记').toBeDefined()
    const supplierEntry = entry ?? entryById('S-19')
    expect(supplierEntry.pageId).toBe('S-19')
    // 路由级回落实测由下一组（tasks 3.2）做，本组只保证占位可构造
    expect(getPageComponent(supplierEntry.pageId)).toBeNull()

    render(<PagePlaceholder entry={supplierEntry} />)
    expect(screen.getByTestId('page-placeholder')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'S-19 供应商主页' })).toBeTruthy()
    // 占位不是「页面不存在」：不复用 NotFoundPage 的文案
    expect(screen.queryByRole('heading', { name: '页面不存在' })).toBeNull()
    expect(screen.queryByLabelText('页面不存在')).toBeNull()
  })
})

/**
 * 经营端六页的映射验收（openspec 变更 add-manage-backoffice-pages 任务 7.1）。
 *
 * 六条 pageId 的映射值**不是页面本身**，而是 `routes/ManagePageEntries.tsx` 的薄装配组件
 * （页面保持纯 props 接口，`?merchantId=` 的读取与校验只在装配层做）。因此这里锁两件事：
 * - 映射 → 装配组件的模块身份（只断言「非 null」时把两条 import 对调也照样绿）；
 * - 装配层的入参白名单是纯函数，可逐值覆盖合法 / 非法 / 缺失三类。
 */
describe('经营端六页映射到薄装配组件（add-manage-backoffice-pages 任务 7.1）', () => {
  /** pageId → 装配组件具名导出（componentName 用于失败信息，非断言数据源） */
  const MANAGE_ENTRIES = [
    { pageId: 'M-01', exportName: 'ManageDashboardEntry' },
    { pageId: 'M-03', exportName: 'ManageProfileEntry' },
    { pageId: 'M-04', exportName: 'ManageLicenseEntry' },
    { pageId: 'M-22', exportName: 'ManageProductsEntry' },
    { pageId: 'M-25', exportName: 'ManageOrdersEntry' },
    { pageId: 'M-41', exportName: 'ManageSeckillEntry' },
  ] as const

  it('六条映射各自非 null、互不共用，且解析到 ManagePageEntries 的对应装配组件（锁定模块身份）', async () => {
    const entries = await import('./ManagePageEntries')
    const components = MANAGE_ENTRIES.map(({ pageId }) => getPageComponent(pageId))

    // ① 六条映射各自非 null，且都是 React.lazy 返回的可挂载对象形态
    for (const [index, component] of components.entries()) {
      expect(component, `${MANAGE_ENTRIES[index]?.pageId} 应有装配组件`).not.toBeNull()
      expect(typeof component, `${MANAGE_ENTRIES[index]?.pageId} 应可挂载`).toBe('object')
    }
    // ② 六条互不共用（也不得与既有映射撞车）
    expect(new Set(components).size, '六条经营端映射命中了同一个组件').toBe(MANAGE_ENTRIES.length)
    for (const { pageId } of MANAGE_ENTRIES) {
      expect(getPageComponent(pageId), `${pageId} 重复取值返回了新对象`).toBe(
        getPageComponent(pageId),
      )
      expect(getPageComponent(pageId)).not.toBe(getPageComponent('G-01'))
      // ③ 六条键都在注册表内且可路由
      expect(entryById(pageId).path, `${pageId} 在注册表里没有可路由路径`).not.toBeNull()
    }

    // ④ 模块身份：M-01 解析到 ManageDashboardEntry、M-41 解析到 ManageSeckillEntry 等，
    //    换错 import 时这里会红（不是比较「非 null」的弱证据）
    await expect(lazyExportOf('M-01')).resolves.toBe(entries.ManageDashboardEntry)
    await expect(lazyExportOf('M-03')).resolves.toBe(entries.ManageProfileEntry)
    await expect(lazyExportOf('M-04')).resolves.toBe(entries.ManageLicenseEntry)
    await expect(lazyExportOf('M-22')).resolves.toBe(entries.ManageProductsEntry)
    await expect(lazyExportOf('M-25')).resolves.toBe(entries.ManageOrdersEntry)
    await expect(lazyExportOf('M-41')).resolves.toBe(entries.ManageSeckillEntry)
    // 交叉反向：映射不得解析成另一条装配组件
    await expect(lazyExportOf('M-01')).resolves.not.toBe(entries.ManageOrdersEntry)
    await expect(lazyExportOf('M-41')).resolves.not.toBe(entries.ManageProductsEntry)
  })

  it('parseMerchantIdParam 仅接受白名单形态，非法 / 缺失按未提供处理（design.md D8）', () => {
    // 合法：1~64 位字母、数字、下划线、连字符
    expect(parseMerchantIdParam('mer_202601001')).toBe('mer_202601001')
    expect(parseMerchantIdParam('a-b_C9')).toBe('a-b_C9')
    expect(parseMerchantIdParam('a'.repeat(64))).toBe('a'.repeat(64))

    // 非法：空串、超长、路径分隔符、空格、非 ASCII、前后空白、点号
    for (const invalid of [
      '',
      'a'.repeat(65),
      'mer/1',
      'mer 1',
      '商户',
      ' m_1',
      'm_1 ',
      'm.1',
    ]) {
      expect(parseMerchantIdParam(invalid), `「${invalid}」应被拒绝`).toBeUndefined()
    }

    // 缺失：地址栏没有参数时按未提供处理（页面展示「商户编号未就绪」且不发请求）
    expect(parseMerchantIdParam(null)).toBeUndefined()
    expect(parseMerchantIdParam(undefined)).toBeUndefined()
  })
})
