/**
 * 红黑榜列表与分页用例(openspec/changes/add-rankings-page tasks 3.1、3.2)。
 *
 * 覆盖矩阵:
 * - 3.1 条目渲染:脱敏名称 / 分数 / 分档文字 / 上榜原因四段并存;分档由 `getCreditTier`
 *   派生、同分同档;`key` 用 subjectId、`metric` 用 reason;reason 为空不补文案;
 *   不出现名次编号、排队数与距离;
 * - 3.2 分页:`total>pageSize` 出现分页并翻页请求第 2 页;`total=0` 只显示空态、不渲染分页;
 *   页码写回 URL;外部改 URL 的 page(前进 / 后退)后列表跟到该页;已加载页不重复请求
 *   (由查询缓存保证);直达越界页码(page=999)不报错、不白屏,落可解释的空态;
 * - 空态(父 agent 裁决 3):黑榜为空「该类型暂无黑榜条目」+「返回红榜」、红榜为空
 *   「该类型暂无红榜条目」+「去逛找好店」(真实跳转 S-01 `/shops`)、品类过窄
 *   「当前品类下没有条目」+「清除品类筛选」;
 * - spec Scenario「刷新后筛选保持」:带 type/listType/category/page 直达时按地址栏恢复同一页,
 *   不先请求第 1 页。
 *
 * tasks 4.1(四态承载不空白)在本文件后半段:
 * - 加载态:与列表同构的骨架(一行一块、行数 = 页大小 20),不是整页 Spin;
 *   「加载不跳动」以「容器节点不替换 + 骨架行数与满页条目数一致 + 骨架行与列表行同节拍」锁定;
 * - 错误态:按 `ApiError.kind` 给出可用动作并保留「重试」,重试可重入且每次只发一次请求;
 * - 无权限态:403(`kind === 'forbidden'`)才出现,401(`unauthenticated`)仍走错误态并保留重试;
 * - 空态:标题按榜单类型给,不出现通用「该区域暂无数据」。
 *
 * tasks 4.2 的追加用例:
 * - 分档边界 84 / 85 / 60 / 59:档位标识与中文文案**用字面量写死**(不读实现的
 *   `CREDIT_TIER_DICTIONARY`),语义色断言到令牌层(`designTokens.color.*`),
 *   杜绝「用实现验实现」的自证循环;
 * - 黑榜渲染:以 `listType=BLACK` 取数,原样渲染服务端返回的黑榜条目(不改名);
 * - 骨架行与列表行同节拍:两边的内边距 / 行高 / 行间距都从 DOM 的令牌样式读出后比对。
 *
 * 依赖注入:与 G1 数据层用例同一手法——`vi.mock('@minsheng/api-client')` 只替换
 * `cred.listRedblack`,其余导出保持真实实现;每个用例独立 `createQueryClient({ retry: 0 })`,
 * 用例之间不共享缓存与重试计数。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom'
import { UiThemeProvider, designTokens } from '@minsheng/ui'
import { createQueryClient } from '../../query'
import type { RedBlackItem, RedBlackPage } from './data/redblack'
import {
  RankingsList,
  RANKINGS_PAGE_SIZE,
  RANKINGS_SKELETON_ROW_HEIGHT,
  parsePage,
  toRankListItems,
} from './RankingsList'

// 只替换 cred 命名空间下的红黑榜端点;其余业务服务与 ApiError 等保持真实实现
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
import { ApiError, cred } from '@minsheng/api-client'

/** CRED-14 的 query 入参类型:取端点函数签名,不手写同形类型 */
type RedBlackQuery = NonNullable<Parameters<typeof cred.listRedblack>[0]>

const listRedblack = vi.mocked(cred.listRedblack)

afterEach(cleanup)

beforeEach(() => {
  listRedblack.mockReset()
  listRedblack.mockImplementation(listImpl(45))
})

/** 构造分页出参:字段取自契约 RedBlackPage(PageResult + list) */
const makePage = (
  page: number,
  total: number,
  list: readonly RedBlackItem[],
): RedBlackPage => ({
  list: [...list],
  total,
  page,
  pageSize: RANKINGS_PAGE_SIZE,
})

/** 构造契约同形条目:名称带 `*` 脱敏符,便于断言「原样展示」 */
const makeItem = (page: number, index: number): RedBlackItem => ({
  subjectId: `m-red-p${page}-${index}`,
  name: `商户*第${page}页第${index}条`,
  subjectType: 'MERCHANT',
  score: 90,
  listType: 'RED',
  reason: `第${page}页原因`,
})

/** 缺省取数:按请求页码生成该页条目,`total` 固定,用于验证分页与缓存 */
const listImpl =
  (total: number) =>
  async (query?: RedBlackQuery): Promise<RedBlackPage> => {
    const page = query?.page ?? 1
    const pageSize = query?.pageSize ?? RANKINGS_PAGE_SIZE
    const start = (page - 1) * pageSize
    const count = Math.max(0, Math.min(pageSize, total - start))
    return makePage(
      page,
      total,
      Array.from({ length: count }, (_, offset) => makeItem(page, start + offset)),
    )
  }

/** 全部请求入参:mock 调用记录里的 query,未传时归一为空对象 */
const requests = (): RedBlackQuery[] => listRedblack.mock.calls.map(([query]) => query ?? {})

/** 落点探针:渲染当前 pathname + search,用于地址栏断言 */
function LocationProbe() {
  const location = useLocation()
  return <div data-testid="location-probe">{`${location.pathname}${location.search}`}</div>
}

/**
 * 外部改地址栏探针:模拟分享链接直达 / 浏览器前进 / 后退。
 * 与列表组件脱离,只经路由改 URL,避免把「组件内部翻页」当成「外部 URL 变化」。
 */
function ExternalNavigationProbe() {
  const navigate = useNavigate()
  return (
    <div>
      <button type="button" onClick={() => navigate('/rankings?type=MERCHANT&listType=RED&page=3')}>
        外部跳到第 3 页
      </button>
      <button type="button" onClick={() => navigate(-1)}>
        后退
      </button>
    </div>
  )
}

/** 按给定地址渲染列表(独立查询客户端,关闭自动重试) */
const renderList = (entry = '/rankings') =>
  render(
    <QueryClientProvider client={createQueryClient({ retry: 0 })}>
      <MemoryRouter initialEntries={[entry]}>
        <RankingsList />
        <LocationProbe />
        <ExternalNavigationProbe />
      </MemoryRouter>
    </QueryClientProvider>,
  )

/**
 * 带真实主题的渲染:语义色断言要落在**令牌层**(`designTokens.color.*`),
 * 必须经 `UiThemeProvider` 注入 `antdTheme`,否则拿到的是 antd 默认色,断了令牌链路。
 */
const renderThemedList = (entry = '/rankings') =>
  render(
    <QueryClientProvider client={createQueryClient({ retry: 0 })}>
      <UiThemeProvider>
        <MemoryRouter initialEntries={[entry]}>
          <RankingsList />
          <LocationProbe />
        </MemoryRouter>
      </UiThemeProvider>
    </QueryClientProvider>,
  )

/** 用 URLSearchParams 组地址,避免手写百分号转义 */
const entryWith = (params: Record<string, string>): string =>
  `/rankings?${new URLSearchParams(params).toString()}`

/** 当前地址(pathname + search) */
const location = (): string => screen.getByTestId('location-probe').textContent ?? ''

/** 当前地址的 pathname(不含查询串),用于断言真实跃迁的落点 */
const pathname = (): string => location().split('?')[0]

/** 当前地址栏查询参数(解码后取值,不比较编码形态) */
const urlParams = (): URLSearchParams => new URLSearchParams(location().split('?')[1] ?? '')

/** 榜单区域:所有条目断言都限定在这个区域内 */
const region = (): HTMLElement => screen.getByTestId('rankings-list')

/** 区域内的条目行(RankList 每条一个 [data-tier],顺序即传入顺序) */
const rowNodes = (): HTMLElement[] =>
  Array.from(region().querySelectorAll<HTMLElement>('[data-tier]'))

/**
 * 「地址栏 → 列表」同步用例的显式超时(收口修复:全量跑误报 `Test timed out in 5000ms`)。
 *
 * 这类用例天然要跨两次异步往返:先等地址栏 / 外部导航给出页码,再等 effect 把页码同步给取数
 * hook 并等这一页数据渲染出来(「外部改 URL」一例还要再往返一次后退)。单跑约 1.5s,但
 * `pnpm test` 全量并发(本机同时有其他会话在跑、单个测试文件的 collect 就要 20s+)时,事件循环
 * 排队会把这段往返拉长,默认 5s 的 `testTimeout` 会先到期,报成超时失败而不是断言失败。
 *
 * 只给这几个用例显式放宽到 15s:用例语义、断言、请求次数一条都没改,真实失败仍会照常失败,
 * 不是用超时掩盖问题(单跑该文件与 `-t` 隔离均已验证通过)。
 */
const URL_SYNC_TEST_TIMEOUT = 15_000

/** 分页当前页(antd 给激活项 li 标 title=页码) */
const activePage = (): string | null | undefined =>
  region().querySelector('.ant-pagination-item-active')?.getAttribute('title')

/**
 * 档位期望:按 spec 已定档阈值(≥85 放心 / 60~84 关注 / <60 风险)用**字面量**写死。
 *
 * 不用实现的 `getCreditTier` / `CREDIT_TIER_DICTIONARY` 现取,否则「实现改错、断言跟着错」
 * 也照样通过(自证循环);阈值口径的可证伪性落在本文件的两个字面量函数上。
 */
const expectedTier = (score: number): 'excellent' | 'good' | 'risk' =>
  score >= 85 ? 'excellent' : score >= 60 ? 'good' : 'risk'

/** 档位标识 → 中文文案:同样是字面量(spec 定档用词),不读实现字典 */
const TIER_LABEL = { excellent: '放心', good: '关注', risk: '风险' } as const

/** 档位 → 语义令牌(浅底 / 深字):断言只比对令牌值,不写死任何 hex */
const TIER_TONE_TOKEN = {
  excellent: { bg: designTokens.color.successBg, fg: designTokens.color.success },
  good: { bg: designTokens.color.warningBg, fg: designTokens.color.warning },
  risk: { bg: designTokens.color.errorBg, fg: designTokens.color.error },
} as const

/** 把颜色字符串归一成 jsdom 的读回形态(hex → rgb),避免比较两种写法 */
const normalizeColor = (value: string): string => {
  const probe = document.createElement('span')
  probe.style.background = value
  return probe.style.background
}

/**
 * 读元素的上下内边距之和:优先逻辑属性 `padding-block`(RankList 行),
 * 其次 `padding` 简写(Skeleton 单元格),最后回落上下两条物理属性。
 */
const paddingBlockOf = (element: HTMLElement): number => {
  const style = element.style
  const logical = style.paddingBlock || style.getPropertyValue('padding-block')
  if (logical !== '') return 2 * Number.parseFloat(logical)
  const shorthand = style.padding || style.getPropertyValue('padding')
  if (shorthand !== '') return 2 * Number.parseFloat(shorthand)
  return Number.parseFloat(style.paddingTop || '0') + Number.parseFloat(style.paddingBottom || '0')
}

/** 读元素的内联 px 长度(骨架占位条的 height) */
const pxStyleOf = (element: HTMLElement, property: 'height' | 'gap'): number =>
  Number.parseFloat(element.style.getPropertyValue(property) || '0')

describe('3.1 条目渲染 · 分档语义与脱敏(tasks 3.1)', () => {
  it('条目呈现脱敏名称、分数、分档文字与原因:同一分值同档,档位由 getCreditTier 派生', async () => {
    const items: RedBlackItem[] = [
      {
        subjectId: 'm-1',
        name: '张*饭馆',
        subjectType: 'MERCHANT',
        score: 92,
        listType: 'RED',
        reason: '明码标价',
      },
      {
        subjectId: 'm-2',
        name: '李*超市',
        subjectType: 'MERCHANT',
        score: 85,
        listType: 'RED',
        reason: '近一年无处罚',
      },
      {
        subjectId: 'm-3',
        name: '王*蔬菜合作社',
        subjectType: 'SUPPLIER',
        score: 85,
        listType: 'RED',
        reason: '抽检合格',
      },
      {
        subjectId: 'm-4',
        name: '赵*面馆',
        subjectType: 'MERCHANT',
        score: 72,
        listType: 'RED',
        reason: '限期整改中',
      },
      {
        subjectId: 'm-5',
        name: '孙*五金店',
        subjectType: 'MERCHANT',
        score: 58,
        listType: 'RED',
        reason: '多次投诉',
      },
    ]
    listRedblack.mockImplementation(async () => makePage(1, items.length, items))

    renderList()
    await screen.findByText('张*饭馆')

    const rows = rowNodes()
    expect(rows).toHaveLength(items.length)

    items.forEach((item, index) => {
      const tier = expectedTier(item.score)
      const label = TIER_LABEL[tier]
      // 档位由分数派生:不来自本页传入的档位入参(design D3)
      expect(rows[index].dataset.tier).toBe(tier)
      // 分档文字 / 分数 / 原因与名称同一条目内并存;textContent 精确等于四段拼接,证明没有名次前缀
      expect(rows[index].textContent).toBe(
        `${item.name}${label}${item.score} 分${item.reason ?? ''}`,
      )
      // 图标与文字并存,图标对读屏隐藏(语义不只靠颜色)
      const icon = rows[index].querySelector('svg')
      expect(icon).not.toBeNull()
      expect(icon?.getAttribute('aria-hidden')).toBe('true')
    })

    // 同分同档:85 分的两条落在同一档位,文字也一致(Scenario「分数跨档时语义一致」)
    expect(rows[1].dataset.tier).toBe(rows[2].dataset.tier)
    expect(rows[1].textContent).toContain(TIER_LABEL[expectedTier(85)])
    expect(rows[2].textContent).toContain(TIER_LABEL[expectedTier(85)])
  })

  it('脱敏名称与上榜原因原样展示,不还原、不拼接;reason 为空不补文案', async () => {
    const items: RedBlackItem[] = [
      {
        subjectId: 'm-1',
        name: '张*饭馆',
        subjectType: 'MERCHANT',
        score: 92,
        listType: 'RED',
        reason: '明码标价',
      },
      {
        subjectId: 'm-2',
        name: '李*超市',
        subjectType: 'MERCHANT',
        score: 87,
        listType: 'RED',
      },
      {
        subjectId: 'm-3',
        name: '王*五金店',
        subjectType: 'MERCHANT',
        score: 87,
        listType: 'RED',
        reason: '',
      },
    ]
    listRedblack.mockImplementation(async () => makePage(1, items.length, items))

    renderList()
    await screen.findByText('张*饭馆')

    // 脱敏名称原样出现(带 * 占位),没有还原或二次拼接
    expect(screen.getByText('张*饭馆')).toBeTruthy()
    expect(screen.getByText('明码标价')).toBeTruthy()

    // reason 缺省 / 空串:只渲染名称 + 分档文字 + 分数,不补「暂无说明」之类占位文案
    const rows = rowNodes()
    expect(rows[1].textContent).toBe(`李*超市${TIER_LABEL[expectedTier(87)]}87 分`)
    expect(rows[2].textContent).toBe(`王*五金店${TIER_LABEL[expectedTier(87)]}87 分`)
    expect(screen.queryByText(/暂无说明|暂无原因|未提供/)).toBeNull()
  })

  it('条目映射:key 用 subjectId、metric 用 reason,且不向 RankList 传档位', () => {
    const mapped = toRankListItems([
      {
        subjectId: 'm-1',
        name: '张*饭馆',
        subjectType: 'MERCHANT',
        score: 92,
        listType: 'RED',
        reason: '明码标价',
      },
      {
        subjectId: 'm-2',
        name: '李*超市',
        subjectType: 'MERCHANT',
        score: 87,
        listType: 'RED',
      },
    ])

    expect(mapped).toEqual([
      { key: 'm-1', name: '张*饭馆', score: 92, metric: '明码标价' },
      { key: 'm-2', name: '李*超市', score: 87, metric: undefined },
    ])
    // 映射结果只有 RankList 的四个槽位:没有档位字段(档位由 RankList 派生)
    expect(Object.keys(mapped[0]).sort()).toEqual(['key', 'metric', 'name', 'score'])
  })

  it('不出现名次编号、实时排队数与距离', async () => {
    renderList()
    await screen.findByText('商户*第1页第0条')

    const text = region().textContent ?? ''
    // 名次编号的常见形态一律不出现(条目顺序由数组顺序表达,不编号)
    expect(text).not.toMatch(/名次|第\s*\d+\s*名|No\.|#\d+/i)
    // 契约没有的实时排队 / 距离字段:连占位文案都不出现
    expect(text).not.toMatch(/排队|距离|km/i)
  })
})

describe('3.2 分页 · URL 同步与空态(tasks 3.2)', () => {
  it('total>pageSize 时出现分页:点击第 2 页请求 page=2 并写回 URL', async () => {
    renderList()
    await screen.findByText('商户*第1页第0条')

    // 服务端 total=45、pageSize=20 → 3 页;首屏只请求第 1 页
    expect(screen.getByTestId('rankings-pagination')).toBeTruthy()
    expect(screen.getByText('共 45 条')).toBeTruthy()
    expect(requests()).toEqual([{ page: 1, pageSize: 20, type: 'MERCHANT', listType: 'RED' }])

    fireEvent.click(screen.getByTitle('2'))
    await screen.findByText('商户*第2页第20条')

    expect(urlParams().get('page')).toBe('2')
    expect(activePage()).toBe('2')
    expect(requests().map((query) => query.page)).toEqual([1, 2])
  })

  it('翻页不重复请求已加载页:回到第 1 页命中查询缓存,不再发请求', async () => {
    renderList()
    await screen.findByText('商户*第1页第0条')

    fireEvent.click(screen.getByTitle('2'))
    await screen.findByText('商户*第2页第20条')

    fireEvent.click(screen.getByTitle('1'))
    await screen.findByText('商户*第1页第0条')

    // 第 1 页在新鲜期内直接复用缓存:总共只有两次请求(第 1 页、第 2 页)
    expect(listRedblack).toHaveBeenCalledTimes(2)
    expect(requests().map((query) => query.page)).toEqual([1, 2])
  })

  it('外部改 URL 的 page 后列表跟到该页(浏览器前进 / 后退可恢复,design D4)', async () => {
    renderList('/rankings?type=MERCHANT&listType=RED&page=1')
    await screen.findByText('商户*第1页第0条')

    // 外部导航(分享链接 / 前进)把 page 改成 3:effect 把 hook 拉到 URL 的页码
    fireEvent.click(screen.getByRole('button', { name: '外部跳到第 3 页' }))
    await screen.findByText('商户*第3页第40条')
    expect(urlParams().get('page')).toBe('3')
    expect(activePage()).toBe('3')
    expect(requests().map((query) => query.page)).toEqual([1, 3])

    // 后退回第 1 页:URL 恢复,列表跟回第 1 页;已加载页直接命中缓存
    fireEvent.click(screen.getByRole('button', { name: '后退' }))
    await screen.findByText('商户*第1页第0条')
    expect(urlParams().get('page')).toBe('1')
    expect(activePage()).toBe('1')
    expect(listRedblack).toHaveBeenCalledTimes(2)
  }, URL_SYNC_TEST_TIMEOUT)

  it('刷新后按地址栏恢复同一页:直达 page=2 时只请求第 2 页,不先请求第 1 页', async () => {
    renderList(
      entryWith({ type: 'PERSON', listType: 'BLACK', category: '农资', page: '2' }),
    )
    await screen.findByText('商户*第2页第20条')

    // 五个筛选 / 分页参数与地址栏一致,刷新即恢复同一页
    expect(requests()).toEqual([
      { page: 2, pageSize: 20, type: 'PERSON', listType: 'BLACK', category: '农资' },
    ])
    expect(urlParams().get('page')).toBe('2')
  }, URL_SYNC_TEST_TIMEOUT)

  it('直达越界页码不报错、不白屏:page=999 落可解释的空态,页码原样进请求', async () => {
    // 服务端 total=45、pageSize=20 → 3 页;page=999 越界,服务端返回空页
    renderList('/rankings?type=MERCHANT&listType=RED&page=999')

    // spec「直达越界页码」:MUST NOT 报错或白屏——区域照常渲染,状态是空而不是错误
    await waitFor(() => expect(region().dataset.state).toBe('empty'))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(region().textContent?.trim()).not.toBe('')

    // 页码不做客户端纠偏、也不切片:越界页码原样进请求,由服务端判定该页为空
    expect(requests()).toEqual([{ page: 999, pageSize: 20, type: 'MERCHANT', listType: 'RED' }])
  }, URL_SYNC_TEST_TIMEOUT)

  it('total=0 时只显示空态,不渲染分页控件', async () => {
    listRedblack.mockImplementation(async () => makePage(1, 0, []))
    renderList()
    await screen.findByText('该类型暂无红榜条目')

    expect(screen.queryByTestId('rankings-pagination')).toBeNull()
    expect(screen.queryByText('共 0 条')).toBeNull()
    expect(rowNodes()).toHaveLength(0)
  })

  it('黑榜为空:「该类型暂无黑榜条目」+「返回红榜」把 listType 置 RED、page=1', async () => {
    listRedblack.mockImplementation(async (query) =>
      query?.listType === 'BLACK'
        ? makePage(1, 0, [])
        : makePage(1, 1, [
            {
              subjectId: 'm-red-1',
              name: '张*饭馆',
              subjectType: 'MERCHANT',
              score: 92,
              listType: 'RED',
              reason: '明码标价',
            },
          ]),
    )
    renderList(entryWith({ type: 'MERCHANT', listType: 'BLACK', page: '1' }))
    await screen.findByText('该类型暂无黑榜条目')

    fireEvent.click(screen.getByRole('button', { name: '返回红榜' }))
    await screen.findByText('张*饭馆')

    expect(urlParams().get('listType')).toBe('RED')
    expect(urlParams().get('page')).toBe('1')
    expect(requests()[requests().length - 1]).toEqual({
      page: 1,
      pageSize: 20,
      type: 'MERCHANT',
      listType: 'RED',
    })
  })

  it('红榜为空:「该类型暂无红榜条目」+「去逛找好店」真实跃迁到 S-01 /shops', async () => {
    listRedblack.mockImplementation(async () => makePage(1, 0, []))
    renderList()
    await screen.findByText('该类型暂无红榜条目')

    // 可行动作,不是禁用占位:语义是链接(可聚焦、可跳转),落点为注册表 S-01 的 `/shops`
    const action = screen.getByRole('link', { name: '去逛找好店' })
    expect(action.getAttribute('href')).toBe('/shops')
    expect(screen.queryByRole('button', { name: '去逛找好店' })).toBeNull()
    expect(pathname()).toBe('/rankings')

    // 点击后真实跃迁:URL pathname 变为 /shops(spec「空态按分类给出出路」MUST 可行动作)
    fireEvent.click(action)
    await waitFor(() => expect(pathname()).toBe('/shops'))
  })

  it('品类过窄为空:「当前品类下没有条目」+「清除品类筛选」后回到该组合默认列表', async () => {
    listRedblack.mockImplementation(async (query) =>
      query?.category === undefined
        ? makePage(1, 1, [
            {
              subjectId: 'm-red-1',
              name: '张*饭馆',
              subjectType: 'MERCHANT',
              score: 92,
              listType: 'RED',
              reason: '明码标价',
            },
          ])
        : makePage(1, 0, []),
    )
    renderList(entryWith({ type: 'MERCHANT', listType: 'RED', category: '农资' }))
    await screen.findByText('当前品类下没有条目')

    // 品类过窄优先于「红榜为空」:给的是清除筛选动作,不是换榜动作
    expect(screen.queryByText('该类型暂无红榜条目')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '清除品类筛选' }))
    await screen.findByText('张*饭馆')

    expect(urlParams().has('category')).toBe(false)
    expect(urlParams().get('page')).toBe('1')
    const lastRequest = requests()[requests().length - 1]
    expect(Object.keys(lastRequest)).not.toContain('category')
    expect(lastRequest).toEqual({
      page: 1,
      pageSize: 20,
      type: 'MERCHANT',
      listType: 'RED',
    })
  })

  it('非法 / 非正整数 page 回落第 1 页', async () => {
    renderList('/rankings?page=abc')
    await screen.findByText('商户*第1页第0条')

    expect(requests()[0].page).toBe(1)
    expect(activePage()).toBe('1')
  })
})

describe('3.2 黑榜 · 服务端条目原样呈现(tasks 2.2 / 4.2)', () => {
  it('以 listType=BLACK 取数,渲染服务端返回的黑榜条目;不把红榜条目改名当黑榜', async () => {
    const blackItems: RedBlackItem[] = [
      {
        subjectId: 'm-black-1',
        name: '李*黑榜店',
        subjectType: 'MERCHANT',
        score: 58,
        listType: 'BLACK',
        reason: '多次违规',
      },
    ]
    listRedblack.mockImplementation(async () => makePage(1, blackItems.length, blackItems))

    renderList(entryWith({ type: 'MERCHANT', listType: 'BLACK', page: '1' }))
    await screen.findByText('李*黑榜店')

    // 服务端筛选参数与地址栏一致:MERCHANT 黑榜第 1 页
    expect(requests()).toEqual([
      { page: 1, pageSize: 20, type: 'MERCHANT', listType: 'BLACK' },
    ])
    // 条目只来自服务端返回的那一条(58 分 → 风险档,用字面量断言分档文字)
    const rows = rowNodes()
    expect(rows).toHaveLength(blackItems.length)
    expect(rows[0].dataset.tier).toBe('risk')
    expect(rows[0].textContent).toBe('李*黑榜店风险58 分多次违规')
    // 区域里没有别的条目被「改名」顶上(spec:不得把红榜条目直接改名展示)
    expect(within(region()).getAllByText('李*黑榜店')).toHaveLength(1)
    expect(region().textContent).not.toContain('张*饭馆')
  })
})

describe('4.2 分档边界 84 / 85 / 60 / 59 · 字面量期望与语义令牌(tasks 4.2)', () => {
  /**
   * 四个边界值:85(放心档下沿)、84(关注档上沿)、60(关注档下沿 / 风险档上沿)、59(风险档上沿)。
   * 期望文案与档位标识全部是字面量,不读实现的 `CREDIT_TIER_DICTIONARY` / `getCreditTier`,
   * 阈值若被改动,这里会红而不是跟着实现一起变。
   */
  const boundaryCases = [
    { score: 85, tier: 'excellent', label: '放心' },
    { score: 84, tier: 'good', label: '关注' },
    { score: 60, tier: 'good', label: '关注' },
    { score: 59, tier: 'risk', label: '风险' },
  ] as const

  it.each(boundaryCases)(
    '分数 $score → 档位 $tier / 文案「$label」,语义色取对应令牌',
    async ({ score, tier, label }) => {
      listRedblack.mockImplementation(async () =>
        makePage(1, 1, [
          {
            subjectId: `m-${score}`,
            name: `边界商户*${score}`,
            subjectType: 'MERCHANT',
            score,
            listType: score >= 60 ? 'RED' : 'BLACK',
            reason: `边界值 ${score}`,
          },
        ]),
      )

      // 语义色断言要落在令牌层,必须经 UiThemeProvider 注入 antdTheme
      renderThemedList()
      await screen.findByText(`边界商户*${score}`)

      const rows = rowNodes()
      expect(rows).toHaveLength(1)
      // 档位标识(实现口径的档位键)与分档文字(用户可见文案)都按字面量断言
      expect(rows[0].dataset.tier).toBe(tier)
      expect(rows[0].textContent).toBe(`边界商户*${score}${label}${score} 分边界值 ${score}`)

      // 语义色 = 该档位对应的设计令牌(浅底 + 深字),不写死 hex
      const rowBox = rows[0].firstElementChild as HTMLElement
      expect(rowBox.style.background).toBe(normalizeColor(TIER_TONE_TOKEN[tier].bg))
      expect(rowBox.style.color).toBe(normalizeColor(TIER_TONE_TOKEN[tier].fg))
    },
  )

  it('三档语义色互不相同:同一条目不会既像放心又像风险', async () => {
    listRedblack.mockImplementation(async () =>
      makePage(
        1,
        3,
        [92, 72, 58].map((score) => ({
          subjectId: `m-${score}`,
          name: `商户*${score}`,
          subjectType: 'MERCHANT',
          score,
          listType: 'RED',
          reason: '同屏对照',
        })),
      ),
    )

    renderThemedList()
    await screen.findByText('商户*92')

    const [excellent, good, risk] = rowNodes().map(
      (row) => (row.firstElementChild as HTMLElement).style.background,
    )
    expect(excellent).toBe(normalizeColor(designTokens.color.successBg))
    expect(good).toBe(normalizeColor(designTokens.color.warningBg))
    expect(risk).toBe(normalizeColor(designTokens.color.errorBg))
    expect(new Set([excellent, good, risk]).size).toBe(3)
  })
})

/**
 * 可手动落定的请求:驱动「加载中 → 数据到达」这一观察点,用真实查询链路而非静态替身,
 * 才能证明四态容器与取数 hook 接的是同一份 `RequestState`。
 */
function deferredPage() {
  let resolve!: (page: RedBlackPage) => void
  const promise = new Promise<RedBlackPage>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

/** 满页数据:行数与 `RANKINGS_PAGE_SIZE` 一致,用于「骨架行数 ≈ 最终条目量级」的对照 */
const fullPage = (total = 45): RedBlackPage =>
  makePage(
    1,
    total,
    Array.from({ length: RANKINGS_PAGE_SIZE }, (_, index) => makeItem(1, index)),
  )

describe('4.1 加载态 · 与列表同构的骨架(tasks 4.1 注意 1)', () => {
  it('加载态是与列表同构的骨架:页大小行数、骨架在区域内,不是整页 Spin', () => {
    // 永不落定的请求:停在加载态,观察骨架本身
    listRedblack.mockImplementation(() => new Promise<RedBlackPage>(() => {}))
    const { container } = renderList()

    const node = region()
    expect(node.dataset.state).toBe('loading')

    // 骨架在榜单区域内,并以 role=status 播报「加载中」(不是整页转圈,页面其它区域不受影响)
    const status = within(node).getByRole('status')
    expect(status.textContent).toContain('加载中')

    // 列表形态:一行一个占位块(无表头),行数 = 页大小,与满页条目量级一致
    expect(node.querySelectorAll('tbody tr')).toHaveLength(RANKINGS_PAGE_SIZE)
    expect(node.querySelector('thead')).toBeNull()
    expect(RANKINGS_PAGE_SIZE).toBe(20)

    // 没有整页 Spin:未引入 antd Spin,且加载中不画条目 / 分页
    expect(container.querySelector('.ant-spin')).toBeNull()
    expect(node.querySelectorAll('[data-tier]')).toHaveLength(0)
    expect(screen.queryByTestId('rankings-pagination')).toBeNull()
  })

  it('加载不跳动:容器节点不替换,骨架行数与满页条目数一致', async () => {
    const pending = deferredPage()
    listRedblack.mockImplementation(() => pending.promise)
    renderList()

    // 加载态:同一容器、20 行骨架
    const before = region()
    expect(before.dataset.state).toBe('loading')
    expect(before.querySelectorAll('tbody tr')).toHaveLength(RANKINGS_PAGE_SIZE)

    await act(async () => {
      pending.resolve(fullPage())
    })
    await screen.findByText('商户*第1页第0条')

    // 数据到达后仍是同一个 section 节点:四态切换不重挂容器,结构不位移
    const after = screen.getByTestId('rankings-list')
    expect(after).toBe(before)
    expect(after.dataset.state).toBe('success')
    // 骨架行数与该页条目数一致(20),不是「骨架几行、数据几十行」
    expect(after.querySelectorAll('[data-tier]')).toHaveLength(RANKINGS_PAGE_SIZE)
  })

  it('加载不跳动:骨架行与列表行同节拍(内边距 + 行高 + 行间距),20 行高度不位移', async () => {
    const pending = deferredPage()
    listRedblack.mockImplementation(() => pending.promise)
    renderList()

    // ① 加载态:从 DOM 读出骨架行的盒模型(不抄常量,改实现就会对不上)
    const loading = region()
    expect(loading.dataset.state).toBe('loading')
    const skeletonRows = Array.from(loading.querySelectorAll<HTMLTableRowElement>('tbody tr'))
    expect(skeletonRows).toHaveLength(RANKINGS_PAGE_SIZE)

    const cell = skeletonRows[0].querySelector('td') as HTMLTableCellElement
    const bar = cell.firstElementChild as HTMLElement
    const skeletonPadding = paddingBlockOf(cell)
    const skeletonBarHeight = pxStyleOf(bar, 'height')
    const skeletonSeparator = Number.parseFloat(getComputedStyle(cell).borderBottomWidth || '0')
    /** 一行骨架的节拍 = 上下内边距 + 占位条 + 行分隔线(Skeleton 表格形态的盒模型) */
    const skeletonPitch = skeletonPadding + skeletonBarHeight + skeletonSeparator

    // 占位条高度不是 `Skeleton` 的缺省控件高度(32),而是按列表行节拍算出来的值
    expect(skeletonBarHeight).toBe(RANKINGS_SKELETON_ROW_HEIGHT)
    expect(skeletonBarHeight).toBeGreaterThan(0)
    expect(skeletonPadding).toBeGreaterThan(0)

    await act(async () => {
      pending.resolve(fullPage())
    })
    await screen.findByText('商户*第1页第0条')

    // ② 成功态:同一容器内的列表行,盒模型同样从 DOM 读
    const rows = rowNodes()
    expect(rows).toHaveLength(RANKINGS_PAGE_SIZE)
    const rowBox = rows[0].firstElementChild as HTMLElement
    const listPadding = paddingBlockOf(rowBox)
    // 列表行文字行高取 `designTokens.lineHeight.body`(RankList 未内联 lineHeight,故按令牌比对)
    const listLineHeight = Number.parseFloat(designTokens.lineHeight.body)
    const listGap = pxStyleOf(rows[0].parentElement as HTMLElement, 'gap')
    /** 一行列表的节拍 = 上下内边距 + 内容行高 + 行间距 */
    const listPitch = listPadding + listLineHeight + listGap

    expect(listPadding).toBeGreaterThan(0)
    expect(listGap).toBeGreaterThan(0)
    // 核心断言:骨架行与列表行**同节拍**(可证伪:改回缺省 height 或改任一侧内边距都会红)
    expect(skeletonPitch).toBe(listPitch)

    // 20 行总高差只有一个行间距的量级(列表有 n-1 个 gap),不再是 20 行约 25% 的位移
    const skeletonTotal = RANKINGS_PAGE_SIZE * skeletonPitch
    const listTotal = RANKINGS_PAGE_SIZE * (listPadding + listLineHeight) + (RANKINGS_PAGE_SIZE - 1) * listGap
    expect(Math.abs(skeletonTotal - listTotal)).toBeLessThanOrEqual(listGap)
    // 位移率 < 5%:修复前缺省控件高度 32 时约 25%(验收者实测 57px vs 38px)
    expect(Math.abs(skeletonTotal - listTotal) / listTotal).toBeLessThan(0.05)
  })
})

describe('4.1 错误态 · 按 ApiError.kind 提示并可重试(tasks 4.1 注意 3)', () => {
  it.each([
    { kind: 'network', hint: '网络异常,请检查网络后重试' },
    { kind: 'timeout', hint: '请求超时,请稍后重试' },
    { kind: 'http', hint: '服务暂时不可用,请稍后重试' },
    { kind: 'business', hint: '请求未完成,请稍后重试' },
  ] as const)('$kind 错误显示失败原因、kind 提示与「重试」', async ({ kind, hint }) => {
    listRedblack.mockRejectedValue(new ApiError('榜单请求失败', { kind }))
    renderList()

    await screen.findByRole('button', { name: '重试' })

    const node = region()
    expect(node.dataset.state).toBe('error')
    // 页面级标题槽位 + 服务端原因 + kind → 可行动作(映射由四态容器唯一提供)
    expect(within(node).getByRole('heading', { level: 3 }).textContent).toBe('榜单加载失败')
    expect(node.textContent).toContain('榜单请求失败')
    expect(node.textContent).toContain(hint)
    // 错误态整区替换:不保留条目与分页,也不落空态
    expect(node.querySelectorAll('[data-tier]')).toHaveLength(0)
    expect(screen.queryByTestId('rankings-pagination')).toBeNull()
    expect(screen.queryByTestId('rankings-rank-list')).toBeNull()
  })

  it('重试可重入:每次点击只发一次请求,按钮不叠加', async () => {
    listRedblack.mockRejectedValue(new ApiError('服务异常', { kind: 'network' }))
    renderList()
    await screen.findByRole('button', { name: '重试' })
    expect(listRedblack).toHaveBeenCalledTimes(1)

    // 第一次重试:进入重新取数,再失败后错误态回来(仍只有一条错误区)
    fireEvent.click(await screen.findByRole('button', { name: '重试' }))
    await waitFor(() => expect(listRedblack).toHaveBeenCalledTimes(2))

    // 第二次重试:可再次进入,说明重试动作可重入而不是一次性
    fireEvent.click(await screen.findByRole('button', { name: '重试' }))
    await waitFor(() => expect(listRedblack).toHaveBeenCalledTimes(3))

    // 不重复叠加请求 / 错误区:每次点击恰好一次请求,页面上只有一个「重试」
    expect(listRedblack).toHaveBeenCalledTimes(3)
    expect(screen.getAllByRole('button', { name: '重试' })).toHaveLength(1)
    expect(screen.getAllByTestId('rankings-list')).toHaveLength(1)
  })
})

describe('4.1 无权限态 · 只在 403 出现(tasks 4.1 注意 4)', () => {
  it('403(forbidden)呈现无权限说明与返回入口,不提供重试', async () => {
    listRedblack.mockRejectedValue(
      new ApiError('无权查看该榜单', { kind: 'forbidden', status: 403 }),
    )
    renderList()

    await screen.findByText('无权限')

    const node = region()
    expect(node.dataset.state).toBe('forbidden')
    // 无权限态有可读说明(服务端给出的原因)+ 返回入口动作,不空白
    expect(node.textContent).toContain('无权查看该榜单')
    expect(screen.getByRole('link', { name: '返回工作台' }).getAttribute('href')).toBe('/')
    // 无权限不是可重试失败:不出现「重试」,也不冒充成功 / 空
    expect(screen.queryByRole('button', { name: '重试' })).toBeNull()
    expect(screen.queryByTestId('rankings-rank-list')).toBeNull()
  })

  it('401(unauthenticated)走错误态而不是无权限态,并保留重试', async () => {
    listRedblack.mockRejectedValue(
      new ApiError('登录状态已失效', { kind: 'unauthenticated', status: 401 }),
    )
    renderList()

    await screen.findByRole('button', { name: '重试' })

    const node = region()
    // 401 是「登录失效,可重试」的错误态,不是无权限态
    expect(node.dataset.state).toBe('error')
    expect(screen.queryByText('无权限')).toBeNull()
    expect(screen.queryByRole('link', { name: '返回工作台' })).toBeNull()
    expect(node.textContent).toContain('登录状态已失效,请重新登录')
    expect(screen.getByRole('button', { name: '重试' })).toBeTruthy()
  })
})

describe('4.1 空态 · 不落通用文案(tasks 4.1 注意 2)', () => {
  it('空态标题按榜单类型给出,不出现通用「该区域暂无数据」', async () => {
    listRedblack.mockImplementation(async () => makePage(1, 0, []))
    renderList()

    await screen.findByText('该类型暂无红榜条目')

    const node = region()
    expect(node.dataset.state).toBe('empty')
    // 通用占位文案不得出现:空态只有按榜单类型给的标题与可行动作
    expect(screen.queryByText('该区域暂无数据')).toBeNull()
    expect(screen.queryByText(/尚未接入/)).toBeNull()
    expect(screen.getByRole('link', { name: '去逛找好店' }).getAttribute('href')).toBe('/shops')
  })
})

describe('parsePage · 页码归一(父 agent 裁决 1)', () => {
  it('缺省 / 非正整数 / 非整数形态一律回落 1,合法正整数原样', () => {
    expect(parsePage(null)).toBe(1)
    expect(parsePage('')).toBe(1)
    expect(parsePage('0')).toBe(1)
    expect(parsePage('-2')).toBe(1)
    expect(parsePage('1.5')).toBe(1)
    expect(parsePage('+2')).toBe(1)
    expect(parsePage('abc')).toBe(1)
    expect(parsePage('99999999999999999999')).toBe(1)
    expect(parsePage('2')).toBe(2)
    expect(parsePage('03')).toBe(3)
  })
})