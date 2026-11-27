/**
 * G-08 画像管理页版式与分区用例（openspec 变更 add-profile-management-page · 任务 1.3；
 * spec `platform-frontend-profile`「页面准入与路由」、design.md D2 / D5 / D9）。
 *
 * 取数与页面在应用里的前提一致（父裁决 R16）：
 * - 五个分区自 G6~G10 起经 `useApiQuery` / `useApiPagedQuery` 取数，故渲染时提供
 *   `QueryClientProvider`（每个用例新建 client，`retry: 0`，不复用造成跨用例缓存污染）；
 * - 信息流分区的引导条目用路由 `Link`，故同时提供 `MemoryRouter`（与 `router.test.tsx` 同口径）；
 * - 请求由 `setupServer(...handlers)` 接住，复用 G2 落地的 `mocks/handlers/profile.ts`
 *   （tasks 5.1 / 5.2）：**不 mock 分区取数、不在用例里另编画像数据**；
 * - 本用例只断版式与结构，不依赖任何具体画像结论，MSW 返回什么不影响标题 / 锚点 / 列数断言。
 *
 * 覆盖：
 * - 五个分区标题逐字存在，且顺序即 tasks 1.3 的括注顺序（父裁决 R2：不得自拟同义词）；
 * - 每个分区是「可访问名称 = 分区标题」的 region，结构标识与锚点 id 一致；
 * - 窄屏单列、宽屏两列（列数由视口断点派生，`data-columns` 是稳定可观察量）；
 * - 锚点导航指向五个分区，且页面上确有对应锚点；
 * - 页面标题取注册表条目名（页面不另写页面名，入口身份只由注册表派生）。
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { setupServer } from 'msw/node'
import { cleanup, render, screen, within } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { designTokens } from '@minsheng/ui'
import { handlers } from '../mocks/handlers'
import { createQueryClient } from '../query/client'
import { ROUTE_REGISTRY } from '../routes/registry'
import type { RouteEntry } from '../routes/registry'
import { ProfilePage } from './ProfilePage'

/** 五个分区：标题逐字取 tasks 1.3 的括注口径（父裁决 R2），顺序即页面顺序 */
const SECTIONS: ReadonlyArray<{ readonly id: string; readonly title: string }> = [
  { id: 'section-overview', title: '概览' },
  { id: 'section-source', title: '数据源授权' },
  { id: 'section-habits', title: '我的习惯' },
  { id: 'section-audit', title: '操作审计' },
  { id: 'section-feeds', title: '信息流与引导' },
]

/** 并行跑测时懒加载链与 MSW 首次命中都慢于 findBy 默认的 1s 窗口（沿 access.test 的 LAZY_TIMEOUT 口径） */
const LAZY_TIMEOUT = { timeout: 8000 }

/**
 * 用例级预算：每条用例都走 `renderPage()`，即串行等一轮首屏取数（react-query + MSW + antd），
 * 该等待窗口本身已是 8s，默认 5s 会在等待窗口到期前先判超时。取值口径 = 本机单跑实测 × 3
 * 向上取整到 10s 的倍数，且不低于 30s；沿 `AuditSection.test.tsx` 的 CASE_TIMEOUT 先例。
 */
const CASE_TIMEOUT = 30_000

/** 断点断言用：替换 window.matchMedia，按查询串里的 min-width 计算是否命中 */
const originalMatchMedia = window.matchMedia

/** 本文件专属的联调 server：不进全局 setup，也不跨文件共享实例 */
const server = setupServer(...handlers)

beforeAll(() => {
  server.listen({ onUnhandledRequest: 'bypass' })
})

afterAll(() => {
  server.close()
})

afterEach(() => {
  cleanup()
  server.resetHandlers()
  window.matchMedia = originalMatchMedia
})

function mockViewportWidth(width: number): void {
  window.matchMedia = ((query: string) => {
    const minWidth = Number(/min-width:\s*(\d+)px/.exec(query)?.[1] ?? '0')
    return {
      matches: width >= minWidth,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }
  }) as typeof window.matchMedia
}

/** 取注册表里的 G-08 条目（不在用例里重抄页面名 / 路径） */
function profileEntry(): RouteEntry {
  const entry = ROUTE_REGISTRY.find((candidate) => candidate.pageId === 'G-08')
  if (entry === undefined) {
    throw new Error('注册表缺少 G-08')
  }
  return entry
}

/**
 * 挂载页面：与页面在应用里的前提一致——路由环境（信息流分区的引导条目用 `Link`）+
 * 每用例新建的查询客户端（不复用，避免缓存跨用例污染）；并等五个分区 region 全部出现后再断言。
 * 分区外壳（section / 标题 / 锚点）是同步渲染的，这个等待只兜住后续波次可能引入的异步外壳，
 * 不缩短、不替换任何断言。
 */
async function renderPage(): Promise<void> {
  render(
    <MemoryRouter initialEntries={[profileEntry().path ?? '/']}>
      <QueryClientProvider client={createQueryClient({ retry: 0 })}>
        <ProfilePage />
      </QueryClientProvider>
    </MemoryRouter>,
  )
  await screen.findAllByRole('region', {}, LAZY_TIMEOUT)
}

describe('页面结构：五个分区（tasks 1.3）', () => {
  it('五个分区标题逐字存在，顺序即括注顺序', async () => {
    await renderPage()

    const headings = screen.getAllByRole('heading', { level: 2 })
    expect(headings.map((heading) => heading.textContent)).toEqual(
      SECTIONS.map((section) => section.title),
    )
  }, CASE_TIMEOUT)

  it('每个分区是可访问名称 = 标题的 region，结构标识与锚点 id 一致', async () => {
    await renderPage()

    for (const section of SECTIONS) {
      const region = await screen.findByRole('region', { name: section.title }, LAZY_TIMEOUT)
      expect(region.getAttribute('data-testid')).toBe(section.id)
      expect(region.getAttribute('id')).toBe(section.id)
      // 分区标题是分区内部的一级结构，不属于页面 h1
      expect(within(region).getByRole('heading', { level: 2 }).textContent).toBe(section.title)
    }

    // 页面本体只有一个 h1（页头），五个分区不各自再起页面级标题
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
  }, CASE_TIMEOUT)

  it('页面根标识固定为 profile-page（路由映射与逐条路由用例据此断言挂载）', async () => {
    await renderPage()

    const page = screen.getByTestId('profile-page')
    expect(page.getAttribute('data-width')).toBe('wide')
    expect(screen.getByTestId('profile-sections')).toBeTruthy()
  }, CASE_TIMEOUT)
})

describe('版式：窄屏单列、宽屏两列（tasks 1.3）', () => {
  it.each([
    { name: '1440 宽屏', width: 1440, columns: '2' },
    { name: '1024 断点临界', width: 1024, columns: '2' },
    { name: '1023 窄于断点', width: 1023, columns: '1' },
    { name: '768 窄屏', width: 768, columns: '1' },
  ])('$name 下为 $columns 列', async ({ width, columns }) => {
    mockViewportWidth(width)
    await renderPage()

    // 稳定可观察量：网格节点上的 data-columns（不拿等价的内联模板串当判据）
    expect(screen.getByTestId('profile-sections').dataset.columns).toBe(columns)
    // 列数变化不减少分区：单列与两列都渲染完整的五个分区
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(SECTIONS.length)
  }, CASE_TIMEOUT)

  it('无 window.matchMedia 时按单列安全降级，不抛错', async () => {
    window.matchMedia = undefined as unknown as typeof window.matchMedia

    await renderPage()

    expect(screen.getByTestId('profile-sections').dataset.columns).toBe('1')
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(SECTIONS.length)
  }, CASE_TIMEOUT)

  it('分区网格间距取设计令牌，不写像素字面量', async () => {
    mockViewportWidth(1440)
    await renderPage()

    expect(screen.getByTestId('profile-sections').style.gap).toBe(designTokens.space['8'])
  }, CASE_TIMEOUT)
})

describe('单页锚点导航（design.md D2）', () => {
  it('导航五条链接各指向一个分区锚点，且锚点在页面上存在', async () => {
    await renderPage()

    const nav = screen.getByRole('navigation', { name: '分区导航' })
    const links = within(nav).getAllByRole('link')
    expect(links.map((link) => link.textContent)).toEqual(SECTIONS.map((section) => section.title))

    for (const [index, section] of SECTIONS.entries()) {
      const link = links[index]
      expect(link.getAttribute('href')).toBe(`#${section.id}`)
      // 锚点目标确实存在（跳转不会落空）
      expect(document.getElementById(section.id)).toBeTruthy()
    }
  }, CASE_TIMEOUT)
})

describe('页面标题来自注册表（spec「页面准入与路由」）', () => {
  it('h1 逐字等于注册表 G-08 条目名', async () => {
    await renderPage()

    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(profileEntry().name)
  }, CASE_TIMEOUT)

  it('注册表条目名变化后页面标题随之变化（页面不另写页面名）', async () => {
    const registry = ROUTE_REGISTRY as unknown as RouteEntry[]
    const index = registry.findIndex((entry) => entry.pageId === 'G-08')
    const original = registry[index]
    if (original === undefined) throw new Error('注册表缺少 G-08')

    const renamed = '画像管理（注册表改名验证）'
    registry[index] = { ...original, name: renamed }
    try {
      await renderPage()
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(renamed)
    } finally {
      registry[index] = original
    }
  }, CASE_TIMEOUT)
})