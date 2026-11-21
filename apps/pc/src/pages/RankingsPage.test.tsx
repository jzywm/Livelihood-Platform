/**
 * 红黑榜页面用例(openspec 变更 `add-rankings-page` · 任务 1.2 / 4.1)。
 *
 * 覆盖:
 * - 页面壳:渲染后**唯一 h1** 为「红黑榜」;页面根不是 `<main>`(主地标由 `RootLayout` 提供);
 *   版心取 `PageLayout` 的 wide 档,页面不持宽度 / 间距字面量;
 * - 4.1 装配(父 agent 裁决 1):`PageLayout` + 主体类型 tabs + 品类筛选 + 四态承载的榜单区域,
 *   三者都不接 props、URL 是唯一事实源;页面**不读写** `type/listType/category/page`;
 * - 4.1 四态:加载时页头与筛选仍在、只有榜单区域是骨架(不是整页 Spin);成功后渲染条目;
 *   403 只在榜单区域内呈现无权限,页面不按角色拒绝渲染;
 * - 父 agent 裁决 2:G2 的「榜单列表尚未接入…」占位已删除,四态里任何一态都不出现占位文案;
 * - spec「红黑榜页面按登录身份可见」:页面无角色判断、无角色专属提示,数据正常时不出现
 *   「无权限」文案。角色可见性最终由路由守卫与 `enable-shared-pages` 覆盖(V1 验收结论,
 *   父 agent 裁决 6):原「三次同 props 渲染 + Set size 1」的恒真断言已删除,改为本组
 *   可证伪的断言——页面渲染不受身份影响,也不含任何角色分支文案。
 *
 * 挂载方式(父 agent 裁决 7):本变更不接路由映射,故测试自行用 `MemoryRouter` +
 * `QueryClientProvider` 挂载页面,不依赖 router 里存在 `/rankings` 路由。
 *
 * 取数端点用模块替身(`vi.mock` 只替换 `cred.listRedblack`),其余导出保持真实实现;
 * 每个用例独立 `createQueryClient({ retry: 0 })`,用例之间不共享缓存与重试计数。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { ApiError } from '@minsheng/api-client'
import { createQueryClient } from '../query'
import type { RedBlackItem, RedBlackPage } from '../features/rankings/data/redblack'
import { RankingsPage } from './RankingsPage'

// 只替换 cred 命名空间下的红黑榜端点;ApiError 等保持真实实现
vi.mock('@minsheng/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@minsheng/api-client')>()
  return {
    ...actual,
    cred: {
      ...actual.cred,
      listRedblack: vi.fn(),
    },
  }
})

// 必须放在 vi.mock 之后:拿到的是被替换后的 mock 函数
import { cred } from '@minsheng/api-client'

const listRedblack = vi.mocked(cred.listRedblack)

/** 每页条数与列表侧同源:页面测试不重复写一份 20 */
const PAGE_SIZE = 20

afterEach(cleanup)

beforeEach(() => {
  listRedblack.mockReset()
  listRedblack.mockResolvedValue(pageOf(1))
})

/** 构造分页出参:字段取自契约 RedBlackPage(PageResult + list) */
function makePage(page: number, total: number, list: readonly RedBlackItem[]): RedBlackPage {
  return { list: [...list], total, page, pageSize: PAGE_SIZE }
}

/** 构造契约同形条目:名称带 `*` 脱敏符,便于断言原样展示 */
function makeItem(index: number): RedBlackItem {
  return {
    subjectId: `m-${index}`,
    name: `商户*${index}`,
    subjectType: 'MERCHANT',
    score: 92,
    listType: 'RED',
    reason: '明码标价',
  }
}

/** 一页成功响应:条目数 = 页大小,与加载骨架同行数 */
function pageOf(total: number): RedBlackPage {
  return makePage(
    1,
    total,
    Array.from({ length: PAGE_SIZE }, (_, index) => makeItem(index)),
  )
}

/** 按地址渲染整页:页面依赖路由(URL 自持)与查询客户端,二者都在测试内提供 */
function renderPage(entry = '/rankings') {
  return render(
    <QueryClientProvider client={createQueryClient({ retry: 0 })}>
      <MemoryRouter initialEntries={[entry]}>
        <RankingsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

/** 榜单区域:四态容器提供,页面装配的唯一列表地标 */
const region = (): HTMLElement => screen.getByTestId('rankings-list')

/** 已发出的取数入参:页面装配下三个 tab 是否真的按 type 重新取数,靠它断言 */
const requests = (): Record<string, unknown>[] =>
  listRedblack.mock.calls.map(([query]) => (query ?? {}) as Record<string, unknown>)

describe('页面壳与装配(tasks 1.2 / 4.1,父 agent 裁决 1)', () => {
  it('唯一 h1 为「红黑榜」,页面根不是 main,版心由 PageLayout 提供', async () => {
    renderPage()
    await screen.findByText('商户*0')

    // 可访问层面:h1 有且只有一个,名称逐字「红黑榜」;DOM 层面再兜一次
    const levelOne = screen.getAllByRole('heading', { level: 1 })
    expect(levelOne).toHaveLength(1)
    expect(levelOne[0].textContent).toBe('红黑榜')
    expect(document.querySelectorAll('h1')).toHaveLength(1)

    // 主地标由 RootLayout 唯一提供,页面不自造 main
    expect(document.querySelector('main')).toBeNull()

    // 版心两档常量来自 PageLayout:红黑榜是列表页,取 wide
    const layout = screen.getByTestId('rankings-page')
    expect(layout.getAttribute('data-width')).toBe('wide')
    expect(layout.style.maxWidth).toBe('1200px')
  })

  it('页面组装 tabs / 品类筛选 / 四态榜单区域,三者都不接 props', async () => {
    renderPage()
    await screen.findByText('商户*0')

    // 主体类型与红黑榜切换:URL 自持,页面不转发筛选状态
    expect(screen.getByRole('group', { name: '主体类型' })).toBeTruthy()
    expect(screen.getByRole('group', { name: '红黑榜' })).toBeTruthy()
    // 品类筛选:文本输入,自持 URL
    expect(screen.getByRole('search', { name: '筛选' })).toBeTruthy()
    expect(screen.getByRole('textbox', { name: '品类' })).toBeTruthy()
    // 榜单区域:四态容器的地标,成功态渲染条目
    expect(screen.getByRole('region', { name: '榜单列表' })).toBe(region())
    expect(region().dataset.state).toBe('success')
    expect(within(region()).getAllByText('商户*0').length).toBeGreaterThan(0)
  })

  it('G2 的占位文案已删除:四态里不出现「尚未接入」或通用空态文案', async () => {
    renderPage()
    await screen.findByText('商户*0')

    // 父 agent 裁决 2:占位 Empty 已删除
    expect(screen.queryByText(/榜单列表尚未接入/)).toBeNull()
    expect(screen.queryByTestId('rankings-list-slot')).toBeNull()
    // 成功态也不出现通用空态文案(空态用例见 RankingsList.test.tsx)
    expect(screen.queryByText('该区域暂无数据')).toBeNull()
  })
})

describe('页面级四态(tasks 4.1)', () => {
  it('加载态不是整页 Spin:页头与筛选仍在,只有榜单区域是骨架', async () => {
    let resolve!: (page: RedBlackPage) => void
    listRedblack.mockImplementation(
      () =>
        new Promise<RedBlackPage>((res) => {
          resolve = res
        }),
    )

    const { container } = renderPage()

    // 等待列表进入加载态(页面其余部分已经渲染)
    const node = region()
    expect(node.dataset.state).toBe('loading')

    // 页头与筛选保持可用:加载只发生在榜单区域,没有把整页换成转圈
    expect(screen.getByRole('heading', { level: 1, name: '红黑榜' })).toBeTruthy()
    expect(screen.getByRole('group', { name: '主体类型' })).toBeTruthy()
    expect(screen.getByRole('search', { name: '筛选' })).toBeTruthy()
    expect(container.querySelector('.ant-spin')).toBeNull()

    // 骨架在榜单区域内,行数取页大小,与满页条目同构
    expect(within(node).getByRole('status').textContent).toContain('加载中')
    expect(node.querySelectorAll('tbody tr')).toHaveLength(PAGE_SIZE)

    // 落定请求,避免用例结束时留下未完成的查询
    await act(async () => {
      resolve(pageOf(45))
    })
    await screen.findByText('商户*0')
  })

  it('403 只在榜单区域呈现无权限,页面不按角色拒绝渲染', async () => {
    listRedblack.mockRejectedValue(
      new ApiError('无权查看该榜单', { kind: 'forbidden', status: 403 }),
    )
    renderPage()

    await screen.findByText('无权限')

    // 页面仍完整渲染:页头、筛选都在,无权限只落在数据区域
    expect(screen.getByRole('heading', { level: 1, name: '红黑榜' })).toBeTruthy()
    expect(screen.getByRole('group', { name: '主体类型' })).toBeTruthy()
    expect(screen.getByRole('search', { name: '筛选' })).toBeTruthy()
    expect(region().dataset.state).toBe('forbidden')
    expect(region().textContent).toContain('无权查看该榜单')
  })
})

describe('三 tab 页面级联动(tasks 4.2)', () => {
  it('切到「人员」「供应商」:页面按 type 重新取数并回到第 1 页', async () => {
    // 从第 3 页进入:先证明地址栏恢复,再证明切 tab 会重置页码
    renderPage('/rankings?type=MERCHANT&listType=RED&page=3')
    await screen.findByText('商户*0')

    expect(requests()[0]).toMatchObject({ type: 'MERCHANT', page: 3 })

    fireEvent.click(screen.getByRole('button', { name: '人员' }))
    await waitFor(() =>
      expect(requests()[requests().length - 1]).toMatchObject({ type: 'PERSON', page: 1 }),
    )
    // 选中态随 URL 变化:页面把筛选交给 URL,不自持第二份状态
    expect(screen.getByRole('button', { name: '人员' }).getAttribute('aria-pressed')).toBe('true')

    fireEvent.click(screen.getByRole('button', { name: '供应商' }))
    await waitFor(() =>
      expect(requests()[requests().length - 1]).toMatchObject({ type: 'SUPPLIER', page: 1 }),
    )
    expect(screen.getByRole('button', { name: '供应商' }).getAttribute('aria-pressed')).toBe('true')
  })
})

describe('登录身份可见性(spec「红黑榜页面按登录身份可见」)', () => {
  it('页面不含角色判断:无角色专属提示,数据正常时不出现「无权限」', async () => {
    renderPage()
    await screen.findByText('商户*0')

    // 页面没有「仅消费者 / 仅商户 / 仅监管」这类按身份分化的提示
    expect(document.body.textContent).not.toMatch(/仅(消费者|商户|监管)/)
    // 数据正常时不呈现无权限态(spec:仅当数据访问层返回无权限时才出现)
    expect(screen.queryByText('无权限')).toBeNull()
    expect(region().dataset.state).toBe('success')

    // 页面渲染的是同一份榜单内容,与身份无关(页面无身份入参、无角色分支)
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
  })
})