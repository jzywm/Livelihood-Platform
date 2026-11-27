/**
 * 监管端红黑榜公示查询页用例(R-22 · openspec/changes/add-supervise-pages tasks 4.1 / 4.2)。
 *
 * 覆盖口径逐条对齐 spec Requirement「红黑榜查询为只读」的两个 Scenario:
 * - Scenario「无写接口不造写入口」→ `describe('tasks 4.1 …')` 三条用例:
 *   ① 唯一 h1 为「红黑榜公示查询」(标题表明为查询);② 榜单 / 筛选 / 四态区域复用既有件;
 *   ③ 页面不存在任何写操作入口(按钮集合恰为 5 个筛选按钮,且按钮 / 链接 / 文案 / 表单
 *   都不含新增 / 撤销 / 复核 / 编辑 / 删除等写意图——连 disabled 的写按钮也没有);
 * - Scenario「榜单切换可回退」→ `describe('tasks 4.2 …')` 三条用例:
 *   ① 红榜切黑榜:地址栏写入 `listType=BLACK`、页码复位 1,列表按新参数取数;
 *   ② 切榜单后「返回上一页」(真实历史栈 `navigate(-1)`):地址栏与筛选(主体类型 / 品类 /
 *   页码)全部回到切换前,选中态与品类输入框同步恢复;
 *   ③ 品类输入直接落到地址栏并复位页码(筛选与地址栏同步的另一半)。
 *
 * 另加一组稳健性用例(父 agent 附加自查):非法 / 缺失 URL 参数时回落缺省值、不抛错、
 * 不改写用户地址栏。
 *
 * 挂载方式(父 agent 裁决 3):路由与导航不在本组,故测试自行用 `MemoryRouter` +
 * `initialEntries` 提供 URL、`QueryClientProvider` 提供查询客户端;历史回退由测试内的
 * `HistoryControls` 用真实 `navigate(-1)` 触发,不用内存 state 做副本(裁决 7)。
 *
 * 取数端点用模块替身(`vi.mock` 只替换 `cred.listRedblack`),其余导出保持真实实现;
 * 每个用例独立 `createQueryClient({ retry: 0 })`,用例之间不共享缓存与重试计数。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom'
import { ApiError } from '@minsheng/api-client'
import { createQueryClient } from '../query'
import type { RedBlackItem, RedBlackPage } from '../features/rankings/data/redblack'
import { SuperviseRankingsPage } from './SuperviseRankingsPage'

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

vi.setConfig({ testTimeout: 20_000 })

const listRedblack = vi.mocked(cred.listRedblack)

/** 每页条数与列表侧同源:页面测试不重复写一份 20 */
const PAGE_SIZE = 20

/**
 * 写意图词表(父 agent 裁决 6):页面 MUST NOT 出现这些语义的入口。
 * 4.1 的「不存在写操作按钮」按这张表逐词断言按钮 / 链接 / 文案 / 表单。
 */
const WRITE_INTENTS = ['新增', '撤销', '复核', '编辑', '删除', '下榜', '上架', '导出'] as const

/** 监管端页面根节点(`PageLayout` 的 testId):只读断言限定在页内,不含测试探针按钮 */
const pageRoot = (): HTMLElement => screen.getByTestId('supervise-rankings-page')

afterEach(cleanup)

beforeEach(() => {
  listRedblack.mockReset()
  listRedblack.mockResolvedValue(pageOf(PAGE_SIZE))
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

/** 按参数表拼地址:参数经 URLSearchParams 编码,不手写百分号转义 */
const entryWith = (params: Record<string, string>): string =>
  `/supervise/rankings?${new URLSearchParams(params).toString()}`

/** 地址栏探针:渲染当前 pathname + search(写法沿 RankingsTabs.test.tsx) */
function LocationProbe() {
  const location = useLocation()
  return <div data-testid="location-probe">{`${location.pathname}${location.search}`}</div>
}

/** 历史回退触发件:用真实 history 导航验证「返回上一页可回到原筛选」(裁决 7) */
function HistoryControls() {
  const navigate = useNavigate()
  return (
    <button type="button" onClick={() => navigate(-1)}>
      后退
    </button>
  )
}

/** 按地址渲染整页:页面依赖路由(URL 自持)与查询客户端,二者都在测试内提供 */
function renderPage(entry = '/supervise/rankings') {
  return render(
    <QueryClientProvider client={createQueryClient({ retry: 0 })}>
      <MemoryRouter initialEntries={[entry]}>
        <SuperviseRankingsPage />
        <LocationProbe />
        <HistoryControls />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

/** 当前地址(pathname + search) */
const location = (): string => screen.getByTestId('location-probe').textContent ?? ''

/** 当前地址栏查询参数(解码后取值,不比较编码形态) */
const urlParams = (): URLSearchParams => new URLSearchParams(location().split('?')[1] ?? '')

/** 已发出的取数入参:页面是否按地址栏的参数取数,靠它断言 */
const requests = (): Record<string, unknown>[] =>
  listRedblack.mock.calls.map(([query]) => (query ?? {}) as Record<string, unknown>)

/** 最近一次取数入参 */
const lastRequest = (): Record<string, unknown> => requests()[requests().length - 1]

/** 榜单区域:四态容器提供,页面装配的唯一列表地标 */
const region = (): HTMLElement => screen.getByTestId('rankings-list')

/** 品类文本输入框(FilterBar 以筛选项 label 作为可访问名称) */
const categoryInput = (): HTMLInputElement =>
  screen.getByRole('textbox', { name: '品类' }) as HTMLInputElement

describe('tasks 4.1 · 只读公示查询(spec Scenario「无写接口不造写入口」)', () => {
  it('唯一 h1 为「红黑榜公示查询」:标题表明为查询', async () => {
    renderPage()
    await screen.findByText('商户*0')

    // 可访问层面:h1 有且只有一个,名称逐字为「红黑榜公示查询」并含「公示查询」语义
    const levelOne = screen.getAllByRole('heading', { level: 1 })
    expect(levelOne).toHaveLength(1)
    expect(levelOne[0].textContent).toBe('红黑榜公示查询')
    expect(levelOne[0].textContent).toContain('公示查询')
    // DOM 层面再兜一次:不自造第二个 h1
    expect(document.querySelectorAll('h1')).toHaveLength(1)
    // 主地标由外壳 RootLayout 唯一提供,页面不自造 main
    expect(document.querySelector('main')).toBeNull()
    // 版心档位仍取 PageLayout 的 wide(列表页),页面不持宽度字面量
    expect(pageRoot().getAttribute('data-width')).toBe('wide')
  })

  it('原样复用既有只读榜单件:两组筛选 + 品类筛选 + 四态榜单区域', async () => {
    renderPage()
    await screen.findByText('商户*0')

    // 主体类型与红黑榜切换、品类筛选均来自 features/rankings,页面不转发筛选状态
    expect(screen.getByRole('group', { name: '主体类型' })).toBeTruthy()
    expect(screen.getByRole('group', { name: '红黑榜' })).toBeTruthy()
    expect(screen.getByRole('search', { name: '筛选' })).toBeTruthy()
    expect(categoryInput()).toBeTruthy()
    // 榜单区域:四态容器的地标,成功态渲染条目
    expect(screen.getByRole('region', { name: '榜单列表' })).toBe(region())
    expect(region().dataset.state).toBe('success')
    expect(within(region()).getAllByText('商户*0').length).toBeGreaterThan(0)
  })

  it('页面不存在任何写操作入口:按钮只有筛选,无新增 / 撤销 / 复核 / 编辑 / 删除', async () => {
    // 空榜:不渲染分页控件,页内可点击按钮集合只剩筛选,断言可穷尽
    listRedblack.mockResolvedValue(makePage(1, 0, []))
    renderPage()
    await screen.findByText('该类型暂无红榜条目')

    const page = pageRoot()
    const buttons = within(page).getAllByRole('button')
    // 页内按钮恰为 5 个筛选项:没有任何写操作按钮(含 disabled 的写按钮)
    expect(buttons.map((node) => node.textContent)).toEqual([
      '商户',
      '人员',
      '供应商',
      '红榜',
      '黑榜',
    ])
    // 逐词验证:按钮与链接里都不存在写意语文案
    for (const intent of WRITE_INTENTS) {
      expect(within(page).queryAllByRole('button', { name: new RegExp(intent) })).toHaveLength(0)
      expect(within(page).queryAllByRole('link', { name: new RegExp(intent) })).toHaveLength(0)
    }
    // 也没有写表单:页内只有「品类」一个文本输入,无下拉 / 文件 / 提交控件,无 form 元素
    expect(within(page).getAllByRole('textbox')).toHaveLength(1)
    expect(within(page).queryAllByRole('combobox')).toHaveLength(0)
    expect(page.querySelectorAll('form, input[type="submit"], input[type="file"]')).toHaveLength(0)
    // 文案层面同样不出现写意图(空态文案「该类型暂无红榜条目」属查询语义)
    expect(page.textContent).not.toMatch(/新增|撤销|复核|编辑|删除|下榜|上架|导出/)
    // 无写入口的菜单语义
    expect(within(page).queryAllByRole('menu')).toHaveLength(0)
    expect(within(page).queryAllByRole('menuitem')).toHaveLength(0)
  })
})

describe('tasks 4.2 · 榜单与筛选和地址栏同步(spec Scenario「榜单切换可回退」)', () => {
  it('从红榜切到黑榜:地址栏写入 listType=BLACK 并回到第 1 页,列表按新参数取数', async () => {
    // 从第 3 页、带主体类型与品类进入:先证明地址栏恢复,再证明切榜只改榜单类型与页码
    renderPage(entryWith({ type: 'SUPPLIER', listType: 'RED', category: '农资', page: '3' }))
    await screen.findByText('商户*0')
    expect(requests()[0]).toMatchObject({
      type: 'SUPPLIER',
      listType: 'RED',
      category: '农资',
      page: 3,
    })

    fireEvent.click(screen.getByRole('button', { name: '黑榜' }))

    await waitFor(() => expect(urlParams().get('listType')).toBe('BLACK'), { timeout: 5_000 })
    // 地址栏即唯一状态源:页码复位 1,主体类型与品类原样保留
    expect(urlParams().get('page')).toBe('1')
    expect(urlParams().get('type')).toBe('SUPPLIER')
    expect(urlParams().get('category')).toBe('农资')
    // 选中态随地址栏切换,不持第二份状态
    expect(screen.getByRole('button', { name: '黑榜' }).getAttribute('aria-pressed')).toBe('true')
    // 列表按新参数重新取数(服务端筛选,不在前端换标题当黑榜)
    await waitFor(
      () =>
        expect(lastRequest()).toMatchObject({
          type: 'SUPPLIER',
          listType: 'BLACK',
          category: '农资',
          page: 1,
        }),
      { timeout: 5_000 },
    )
  })

  it('切榜单后返回上一页:地址栏与筛选(主体类型 / 品类 / 页码)回到切换前', async () => {
    const original = entryWith({
      type: 'SUPPLIER',
      listType: 'RED',
      category: '农资',
      page: '3',
    })
    renderPage(original)
    await screen.findByText('商户*0')
    expect(urlParams().get('listType')).toBe('RED')

    // 红榜 → 黑榜(push 一条历史)
    fireEvent.click(screen.getByRole('button', { name: '黑榜' }))
    await waitFor(() => expect(urlParams().get('listType')).toBe('BLACK'), { timeout: 5_000 })

    // 返回上一页:用真实历史栈回退,不是把某个内存 state 复位
    fireEvent.click(screen.getByRole('button', { name: '后退' }))

    await waitFor(() => expect(urlParams().get('listType')).toBe('RED'), { timeout: 5_000 })
    expect(location()).toBe(original)
    expect(urlParams().get('type')).toBe('SUPPLIER')
    expect(urlParams().get('category')).toBe('农资')
    expect(urlParams().get('page')).toBe('3')
    // 选中态与品类输入框同步恢复为切换前
    expect(screen.getByRole('button', { name: '红榜' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: '黑榜' }).getAttribute('aria-pressed')).toBe('false')
    expect(categoryInput().value).toBe('农资')
    // 列表侧按恢复后的筛选取数(命中缓存的同键查询也算恢复,故按「已发出过该参数」断言)
    await waitFor(
      () =>
        expect(requests()).toContainEqual(
          expect.objectContaining({
            type: 'SUPPLIER',
            listType: 'RED',
            category: '农资',
            page: 3,
          }),
        ),
      { timeout: 5_000 },
    )
  })

  it('品类输入直接落到地址栏并复位页码(筛选与地址栏同步)', async () => {
    renderPage(entryWith({ type: 'PERSON', listType: 'BLACK', page: '4' }))
    await screen.findByText('商户*0')

    fireEvent.change(categoryInput(), { target: { value: '生鲜' } })

    await waitFor(() => expect(urlParams().get('category')).toBe('生鲜'), { timeout: 5_000 })
    expect(urlParams().get('page')).toBe('1')
    // 不清掉别人持有的参数
    expect(urlParams().get('type')).toBe('PERSON')
    expect(urlParams().get('listType')).toBe('BLACK')
    await waitFor(
      () =>
        expect(lastRequest()).toMatchObject({
          type: 'PERSON',
          listType: 'BLACK',
          category: '生鲜',
          page: 1,
        }),
      { timeout: 5_000 },
    )
  })
})

describe('任务 5.1 · 服务端拒绝可追溯(spec「监管越权分层与整页拦截分离」)', () => {
  it('榜单请求 forbidden:只把榜单区域换成受限表达,页头与两组筛选仍在,不整页拦截', async () => {
    listRedblack.mockRejectedValue(
      new ApiError('无权查看榜单数据', {
        kind: 'forbidden',
        code: 2002,
        status: 403,
        traceId: 'trace-rankings-403',
      }),
    )

    renderPage()

    await waitFor(() => expect(region().dataset.state).toBe('forbidden'), { timeout: 5_000 })

    // 受限表达:原因与 traceId 原值都可见,不是只有「无权限」
    const notice = within(region()).getByTestId('supervise-restricted')
    expect(notice.getAttribute('role')).toBe('note')
    expect(within(notice).getByText(/无权查看榜单数据/)).toBeTruthy()
    expect(within(notice).getByTestId('supervise-restricted-trace-id').textContent).toBe(
      'trace-rankings-403',
    )

    // 页头唯一 h1 与主体类型 / 红黑榜 / 品类三组筛选仍在
    const levelOne = screen.getAllByRole('heading', { level: 1 })
    expect(levelOne).toHaveLength(1)
    expect(levelOne[0].textContent).toBe('红黑榜公示查询')
    expect(screen.getByRole('group', { name: '主体类型' })).toBeTruthy()
    expect(screen.getByRole('group', { name: '红黑榜' })).toBeTruthy()
    expect(categoryInput()).toBeTruthy()
    expect(screen.queryByText('无权限')).toBeNull()
  })

  it('对照:http 错误仍走既有错误态(不是受限表达)', async () => {
    listRedblack.mockRejectedValue(
      new ApiError('榜单服务暂不可用', { kind: 'http', status: 503 }),
    )

    renderPage()

    await waitFor(() => expect(region().dataset.state).toBe('error'), { timeout: 5_000 })

    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('榜单加载失败')
    expect(within(region()).getByText(/榜单服务暂不可用/)).toBeTruthy()
    expect(screen.queryByTestId('supervise-restricted')).toBeNull()
    expect(screen.getByRole('button', { name: '重试' })).toBeTruthy()
  })
})

describe('非法 / 缺失参数的回落(不抛错、不回写地址栏)', () => {
  it('非法枚举与非数字页码:回落商户 + 红榜 + 第 1 页,地址栏保持用户原样', async () => {
    expect(() =>
      renderPage('/supervise/rankings?type=ALIEN&listType=GREEN&page=abc&category=%20%20'),
    ).not.toThrow()
    await screen.findByText('商户*0')

    // 读取侧回落,选中态即缺省值
    expect(screen.getByRole('button', { name: '商户' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: '红榜' }).getAttribute('aria-pressed')).toBe('true')
    // 非法值不写回地址栏(不退化成把用户的地址改写成缺省值)
    expect(urlParams().get('type')).toBe('ALIEN')
    expect(urlParams().get('listType')).toBe('GREEN')
    expect(urlParams().get('page')).toBe('abc')
    // 请求用回落后的值,且纯空白品类不参与筛选(参数不下发)
    expect(requests()[0]).toMatchObject({ type: 'MERCHANT', listType: 'RED', page: 1 })
    expect(requests()[0]).not.toHaveProperty('category')
  })

  it('完全缺参直接打开:按缺省值(商户 / 红榜 / 第 1 页)取数且不写回地址栏', async () => {
    renderPage()
    await screen.findByText('商户*0')

    expect(requests()[0]).toMatchObject({ type: 'MERCHANT', listType: 'RED', page: 1 })
    expect(requests()[0]).not.toHaveProperty('category')
    expect(location()).toBe('/supervise/rankings')
    expect(screen.getByRole('button', { name: '红榜' }).getAttribute('aria-pressed')).toBe('true')
    expect(categoryInput().value).toBe('')
  })
})