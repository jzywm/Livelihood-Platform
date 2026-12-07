/**
 * S-01 找好店页面用例(openspec 变更 add-shops-page · 任务 1.2 / 3.2 / 4.1 / 4.2 / 4.3)。
 *
 * 覆盖:
 * - 1.2 页面壳:渲染后唯一 h1 为「找好店」,计数「共 N 家 · 已按信用分排序」取服务端 `total`
 *   (当前页只有 12 条,计数仍是 37,证明不是拿当前页条数冒充总数);
 * - 3.2 分页:`total=13 > pageSize=12` 时出现分页,点第 2 页写回地址栏 `page=2` 且取数参数
 *   变成 `page=2`;直达 `page=2`(等价刷新)时激活项仍是第 2 页、取数仍按第 2 页;
 *   `total=0` 不渲染分页;
 * - 4.1 空态:三类成因在页面里渲染对应标题,REGION_UNCOVERED 不渲染「清除筛选条件」;
 *   清除后地址栏清空且是新历史条目,「恢复上次筛选」回到上一组值(浏览器返回可验证 push);
 *   `page > 1` 且当前页为空时按 D10 走「这一页没有商户」,不落到「你所在区域还没有覆盖」;
 * - 4.2 错误 / 加载:四类 `ApiError.kind` 由 `DataStateBoundary` 映射出对应提示且都有重试,
 *   重试可重入不叠加;加载态是 12 张卡片骨架,`prefers-reduced-motion` 下停 shimmer;
 *   success → error 的迁移用例锁定「错误态不保留旧卡片、不显示成功计数与分页」(先成功渲染,
 *   再在同一棵树里让取数失败,断言旧内容消失);
 * - 无权限:数据层返回 403 语义(`api-client` 的 forbidden 态)时呈现无权限表达,
 *   不渲染卡片 / 计数 / 分页,不伪装成「暂无数据」的空态,也不带出空态动作
 *   (清除筛选 / 回到第 1 页 / 恢复上次筛选一律不出现);
 * - 4.3 进店:卡片入口跳 `/shops/:id`,id 与卡片一致(与 G3 用例互补,这里只留一条集成断言)。
 *
 * 取数端点用模块替身(`vi.mock` 只替换 `useMerchantsQuery`):页面级用例要驱动的是
 * 「RequestState + 地址栏参数 → 槽位与动作」,而不是端点参数映射(归 data/merchants.test.ts);
 * 端点替身仍照真实 hook 的签名返回 `state / data / page / pageSize / setPage / retry`,
 * 因此页面读到的是一个真实形状的结果对象。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom'
import { ApiError, fromError } from '@minsheng/api-client'
import type { RequestState } from '@minsheng/api-client'
import type { UseApiPagedQueryResult } from '../query'
import type { MerchantListItem, MerchantsPage } from '../features/shops/data/merchants'
import { useMerchantsQuery } from '../features/shops/data/merchants'
import { SHOPS_PAGE_SIZE } from '../features/shops/useShopsQueryParams'
import { ShopsPage } from './ShopsPage'

// 只替换取数 hook:页面级用例不触网、不依赖网关。
// 用 importOriginal 保留真实导出(如契约上限常量),避免模块被整体替身后页面读到 `undefined`
// 而让「截断」这类护栏在页面用例里悄悄失效;类型导入在编译期被擦除,不受影响。
vi.mock('../features/shops/data/merchants', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../features/shops/data/merchants')>()
  return { ...actual, useMerchantsQuery: vi.fn() }
})

/** 契约条目工厂:字段逐字对齐 CRED-02(名称 / 品类 / 信用分 / 好评率 / 投诉率) */
function makeMerchant(index: number): MerchantListItem {
  return {
    merchantId: `mer_${index}`,
    name: `商户${index}`,
    category: '餐饮',
    creditScore: 90,
    reviewRate: 0.95,
    complaintRate: 0.01,
  }
}

/** 一页成功响应:总数为服务端权威值,条目数为当页条数 */
function pageOf(total: number, itemCount = SHOPS_PAGE_SIZE): MerchantsPage {
  return {
    list: Array.from({ length: itemCount }, (_, index) => makeMerchant(index + 1)),
    total,
    page: 1,
    pageSize: SHOPS_PAGE_SIZE,
  }
}

/** 重试替身:跨用例重置,断言「点几次调用几次」 */
const retryMock = vi.fn()

/** 按真实 `useApiPagedQuery` 的形状构造返回对象,避免页面读到缺字段的假结果 */
function queryResult(state: RequestState<MerchantsPage>): UseApiPagedQueryResult<MerchantsPage> {
  return {
    state,
    data: state.status === 'success' ? state.data : undefined,
    page: 1,
    pageSize: SHOPS_PAGE_SIZE,
    setPage: vi.fn(),
    nextPage: vi.fn(),
    previousPage: vi.fn(),
    hasPreviousPage: false,
    retry: retryMock,
  }
}

function mockState(state: RequestState<MerchantsPage>, payload?: MerchantsPage): void {
  const result = queryResult(state)
  // 空态也要能给出服务端 total(D10 的页码越界判定要用它),故允许单独注入 data
  vi.mocked(useMerchantsQuery).mockReturnValue({ ...result, data: payload ?? result.data })
}

/** 页面最近一次交给取数层的参数(地址栏 → 请求参数这条链的断言口径) */
function lastParams() {
  const calls = vi.mocked(useMerchantsQuery).mock.calls
  const lastCall = calls[calls.length - 1]
  if (lastCall === undefined) throw new Error('页面没有调用 useMerchantsQuery')
  return lastCall[0]
}

/** 地址栏探针:同时暴露 search / pathname / key(验证「新增历史条目」) */
function LocationProbe() {
  const location = useLocation()
  return (
    <>
      <output data-testid="location-search">{location.search}</output>
      <output data-testid="location-pathname">{location.pathname}</output>
      <output data-testid="location-key">{location.key}</output>
    </>
  )
}

/** 浏览器返回:验证「清除 / 恢复都是 push,上一轮仍可从历史恢复」 */
function BackButton() {
  const navigate = useNavigate()
  return (
    <button type="button" onClick={() => navigate(-1)}>
      返回
    </button>
  )
}

function renderPage(initialEntry = '/shops') {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <ShopsPage />
      <LocationProbe />
      <BackButton />
    </MemoryRouter>,
  )
}

/** 读回地址栏查询串;中文可能保留原文或百分号编码,比较时统一用 URLSearchParams 归一 */
const currentSearch = (): URLSearchParams =>
  new URLSearchParams(screen.getByTestId('location-search').textContent ?? '')

beforeEach(() => {
  vi.mocked(useMerchantsQuery).mockReset()
  retryMock.mockReset()
})

afterEach(() => {
  cleanup()
})

describe('页面壳与结果计数(tasks 1.2)', () => {
  it('渲染后唯一 h1 为「找好店」,计数取服务端 total(不是当前页条数)', () => {
    mockState({ status: 'success', data: pageOf(37) })
    renderPage()

    const h1s = screen.getAllByRole('heading', { level: 1 })
    expect(h1s).toHaveLength(1)
    expect(h1s[0]?.textContent).toBe('找好店')

    // 服务端 total=37,当页只有 12 张卡:计数必须取 37,不能数当前页
    expect(screen.getByTestId('shops-result-count').textContent).toBe(
      '共 37 家 · 已按信用分排序',
    )
    expect(screen.getAllByTestId('merchant-card')).toHaveLength(SHOPS_PAGE_SIZE)

    // 文案不出现竞价类诱导表述(design D1 / P-01)
    expect(screen.getByTestId('shops-result-count').textContent).not.toContain('竞价')
  })
})

describe('筛选参数下发(tasks 2.2 · spec「信用分下限」)', () => {
  it('?minScore=70 直达:交给取数层的 minScore 就是 70,不被吸附到 60 / 85', () => {
    mockState({ status: 'success', data: pageOf(1, 1) })
    renderPage('/shops?minScore=70')

    // 端到端的一环:地址栏 → useShopsQueryParams → 页面交给取数层的参数。
    // 之前只有「地址栏没被改写」的间接证据,这里直接锁服务端收到的数字。
    expect(lastParams()).toEqual({
      keyword: '',
      category: '',
      minScore: 70,
      page: 1,
      pageSize: SHOPS_PAGE_SIZE,
    })
    // 单独再锁一次关键值:防止整对象比对被改成只比部分字段后悄悄失效
    expect(lastParams().minScore).toBe(70)
    // 地址栏同样保持 70,没有在渲染过程中把非预设档位吸附成 60 / 85
    expect(currentSearch().get('minScore')).toBe('70')
  })

  it('品类改下拉:选「餐饮」后地址栏写回 category=餐饮,取数参数也带该品类', () => {
    mockState({ status: 'success', data: pageOf(1, 1) })
    renderPage('/shops?page=2')

    // 品类只能从既有枚举里选(BUG-02):以 combobox 的 change 触发,而不是自由文本输入
    fireEvent.change(screen.getByRole('combobox', { name: '品类' }), {
      target: { value: '餐饮' },
    })

    expect(currentSearch().get('category')).toBe('餐饮')
    // 筛选变化同时把页码归 1,服务端拿到的是所选品类而不是半截输入
    expect(currentSearch().get('page')).toBeNull()
    expect(lastParams().category).toBe('餐饮')
    expect(lastParams().page).toBe(1)
  })

  it('品类选「全部」:空串即不筛,地址栏 category 参数消失', () => {
    mockState({ status: 'success', data: pageOf(1, 1) })
    renderPage('/shops?category=餐饮')

    const category = screen.getByRole('combobox', { name: '品类' }) as HTMLSelectElement
    // 直达时选中项回显为「餐饮」,不是空白
    expect(category.value).toBe('餐饮')
    expect(category.selectedOptions[0]?.textContent).toBe('餐饮')

    fireEvent.change(category, { target: { value: '' } })

    // 「全部」= 空串 = 不筛:参数从地址栏消失,请求参数回落空串
    expect(currentSearch().get('category')).toBeNull()
    expect(lastParams().category).toBe('')
  })
})

describe('分页(tasks 3.2)', () => {
  it('total=13、pageSize=12 时出现分页,点第 2 页写回 URL 且请求 page=2', () => {
    mockState({ status: 'success', data: pageOf(13) })
    renderPage()

    const pagination = screen.getByTestId('shops-pagination')
    expect(lastParams().page).toBe(1)

    // AntD 的页码项把页码写在 title 上;点它等于点用户看到的第 2 页
    fireEvent.click(within(pagination).getByTitle('2'))

    expect(currentSearch().get('page')).toBe('2')
    // 地址栏 → 取数参数同一条链:页面确实按第 2 页请求
    expect(lastParams().page).toBe(2)
  })

  it('刷新后仍停在原页:直达 page=2 时激活项是第 2 页,取数也按第 2 页', () => {
    // 服务端 total=37、pageSize=12 → 4 页;`/shops?page=2` 等价于「翻到第 2 页后刷新」
    mockState({ status: 'success', data: pageOf(37) })
    renderPage('/shops?page=2')

    const pagination = screen.getByTestId('shops-pagination')
    // 收窄后的分页是受控的:激活项只为地址栏的页码,不会被重置回第 1 页
    expect(
      pagination.querySelector('.ant-pagination-item-active')?.getAttribute('title'),
    ).toBe('2')
    // 地址栏 → 请求参数同一条链:刷新后仍按第 2 页取数,不在客户端切片
    expect(lastParams().page).toBe(2)
    expect(currentSearch().get('page')).toBe('2')
  })

  it('total=0 时不渲染分页', () => {
    mockState({ status: 'success', data: pageOf(0, 0) })
    renderPage()

    expect(screen.queryByTestId('shops-pagination')).toBeNull()
  })

  it('total 未超过 pageSize 时不渲染分页', () => {
    mockState({ status: 'success', data: pageOf(12, 12) })
    renderPage()

    expect(screen.queryByTestId('shops-pagination')).toBeNull()
  })
})

describe('空态三类成因与恢复(tasks 4.1)', () => {
  it('筛选过窄:关键词优先,渲染对应标题与清除入口', () => {
    mockState({ status: 'empty' })
    renderPage('/shops?keyword=张记&category=餐饮')

    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('没有符合条件的店')
    expect(screen.getByRole('button', { name: '清除筛选条件' })).toBeTruthy()
    expect(screen.getByRole('link', { name: '看红黑榜' }).getAttribute('href')).toBe('/rankings')
    // 空态是「成功但无数据」:容器状态为 empty,不上报为失败
    expect(screen.getByTestId('shops-list').dataset.state).toBe('empty')
  })

  it('品类无商户:只设品类时渲染品类标题', () => {
    mockState({ status: 'empty' })
    // 任务 2.3 原文点名的品类是「餐饮」:只设品类(无关键词、无信用下限)且 0 条时,
    // 成因必须是 CATEGORY_EMPTY,不能落成「筛选过窄」或「区域未覆盖」。
    renderPage('/shops?category=餐饮')

    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('这个品类暂时还没有商户')
    expect(screen.getByRole('button', { name: '清除筛选条件' })).toBeTruthy()
  })

  it('位置未覆盖:无任何筛选时渲染覆盖标题,且不渲染清除按钮', () => {
    mockState({ status: 'empty' })
    renderPage('/shops')

    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('你所在区域还没有覆盖')
    expect(screen.queryByRole('button', { name: '清除筛选条件' })).toBeNull()
    expect(screen.getByRole('link', { name: '看红黑榜' }).getAttribute('href')).toBe('/rankings')
    // 没有快照:恢复入口也不出现
    expect(screen.queryByRole('button', { name: '恢复上次筛选' })).toBeNull()
  })

  it('清除筛选后地址栏清空且新增历史(push),「恢复上次筛选」回到上一组值', () => {
    mockState({ status: 'empty' })
    // 停在筛选后的第 1 页:页码 >1 且为空属 D10「这一页没有商户」的成因,
    // 不是「筛选过窄」,不能拿它验证清除 / 恢复这条路径。
    renderPage('/shops?keyword=餐饮&category=餐饮&minScore=60')

    const originalSearch = currentSearch()
    const keyBefore = screen.getByTestId('location-key').textContent
    // 首屏没有上一轮快照,不渲染恢复按钮
    expect(screen.queryByRole('button', { name: '恢复上次筛选' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '清除筛选条件' }))

    // 清除:三个筛选与页码都从地址栏消失
    expect(currentSearch().toString()).toBe('')
    expect(lastParams()).toEqual({
      keyword: '',
      category: '',
      minScore: 0,
      page: 1,
      pageSize: SHOPS_PAGE_SIZE,
    })
    // 新历史条目(location.key 变化),不是原地改写
    expect(screen.getByTestId('location-key').textContent).not.toBe(keyBefore)

    fireEvent.click(screen.getByRole('button', { name: '恢复上次筛选' }))

    // 恢复:回到上一轮的三个筛选与页码
    expect(currentSearch().toString()).toBe(originalSearch.toString())
    expect(lastParams()).toEqual({
      keyword: '餐饮',
      category: '餐饮',
      minScore: 60,
      page: 1,
      pageSize: SHOPS_PAGE_SIZE,
    })

    // push 而不是 replace 的硬证据:浏览器返回先回到「清除后」,再回到原始筛选;
    // 若任一次用了 replace,历史里只剩一条,下面第二次返回就到不了原始地址。
    fireEvent.click(screen.getByRole('button', { name: '返回' }))
    expect(currentSearch().toString()).toBe('')
    fireEvent.click(screen.getByRole('button', { name: '返回' }))
    expect(currentSearch().toString()).toBe(originalSearch.toString())
  })

  it('清除筛选后取数回到成功态:列表真的渲染出商户,而不是只有空态', () => {
    // 先以「筛选过窄 + 0 条」进入:没有这一步,后面「清除后出现卡片」的断言就是恒真
    mockState({ status: 'empty' })
    renderPage('/shops?keyword=餐饮&category=餐饮&minScore=60')

    expect(screen.getByTestId('shops-list').dataset.state).toBe('empty')
    expect(screen.queryByTestId('merchant-card')).toBeNull()
    expect(screen.queryByTestId('shops-result-count')).toBeNull()

    // 清除前把取数层切到成功态:清除会写回空参数并触发一次重渲染,页面这次拿到的是
    // 「服务端 5 家 / 当页 2 条」。(本文件用模块替身控制场景,没有 msw 的 server.use;
    // 切换点只能在这里——清除后落的是空态,空态里已没有可点击的取数入口。)
    mockState({ status: 'success', data: pageOf(5, 2) })

    fireEvent.click(screen.getByRole('button', { name: '清除筛选条件' }))

    // 地址栏与请求参数都回落(与上一条用例同一口径),但本次服务端有数据
    expect(currentSearch().toString()).toBe('')
    expect(lastParams()).toEqual({
      keyword: '',
      category: '',
      minScore: 0,
      page: 1,
      pageSize: SHOPS_PAGE_SIZE,
    })

    // 关键补强:断言不能停在「地址栏清空」——列表必须真的从空态换成商户卡片。
    // 计数、卡片条数、卡片标题三者都锁住,只查「空态消失」挡不住「清完后仍是一片空白」。
    expect(screen.getByTestId('shops-list').dataset.state).toBe('success')
    expect(screen.getByTestId('shops-result-count').textContent).toBe(
      '共 5 家 · 已按信用分排序',
    )
    const cards = screen.getAllByTestId('merchant-card')
    expect(cards).toHaveLength(2)
    const firstCard = cards[0]
    if (firstCard === undefined) throw new Error('清除筛选后没有渲染出商户卡')
    expect(within(firstCard).getByRole('heading', { level: 3 }).textContent).toBe('商户1')
    // 空态的出路(清除按钮)随之撤下:证明真的离开了空态,不是两种状态同时在
    expect(screen.queryByRole('button', { name: '清除筛选条件' })).toBeNull()
  })
})

describe('页码越界空态(D10)', () => {
  it('page=999 且服务端 total=13:给「回到第 1 页」,点击后地址栏 page 消失', () => {
    mockState({ status: 'empty' }, pageOf(13, 0))
    renderPage('/shops?page=999')

    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('这一页没有商户')
    expect(screen.getByTestId('shops-list').textContent).toContain(
      '页码超出范围，回到第 1 页继续找',
    )
    // 清空筛选解决不了页码问题,故不给清除按钮
    expect(screen.queryByRole('button', { name: '清除筛选条件' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '回到第 1 页' }))

    // 回到第 1 页:序列化只写非默认值,page 从地址栏消失,取数参数为 page=1
    expect(currentSearch().get('page')).toBeNull()
    expect(lastParams().page).toBe(1)
  })

  it.each([
    { name: 'total=0', payload: pageOf(0, 0) },
    { name: 'total=13 但当前页为空', payload: pageOf(13, 0) },
  ])('空结果且 page=2($name)不落到「你所在区域还没有覆盖」', ({ payload }) => {
    mockState({ status: 'empty' }, payload)
    renderPage('/shops?page=2')

    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('这一页没有商户')
    expect(screen.queryByText('你所在区域还没有覆盖')).toBeNull()
    expect(screen.getByRole('button', { name: '回到第 1 页' })).toBeTruthy()
  })
})

describe('错误态(tasks 4.2)', () => {
  it.each([
    { kind: 'network', hint: '网络异常,请检查网络后重试' },
    { kind: 'timeout', hint: '请求超时,请稍后重试' },
    { kind: 'http', hint: '服务暂时不可用,请稍后重试' },
    { kind: 'rate-limited', hint: '操作过于频繁,请稍后再试' },
  ] as const)('$kind 错误显示对应提示与重试', ({ kind, hint }) => {
    mockState({ status: 'error', error: new ApiError('商户列表加载失败', { kind }) })
    renderPage()

    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('列表加载失败')
    // kind → 文案的映射由四态容器负责,页面只给标题槽位
    expect(screen.getByTestId('shops-list').textContent).toContain(hint)
    expect(screen.getByRole('button', { name: '重试' })).toBeTruthy()
  })

  it('成功之后再失败:旧卡片、计数与分页全部撤下,不留下上一轮数据', () => {
    // 先真的成功渲染一屏:卡片、计数、分页都在(服务端总数 37 > pageSize 12,分页会渲染)。
    // 只有先有「旧数据」,后面的消失断言才不是恒真。
    mockState({ status: 'success', data: pageOf(37) })
    renderPage()

    expect(screen.getByTestId('shops-list').dataset.state).toBe('success')
    expect(screen.getAllByTestId('merchant-card')).toHaveLength(SHOPS_PAGE_SIZE)
    expect(screen.getByTestId('shops-result-count').textContent).toBe('共 37 家 · 已按信用分排序')
    expect(screen.getByTestId('shops-pagination')).toBeTruthy()

    // 在同一棵已挂载的树里切到失败态:改筛选触发一次真实重渲染,取数层这次返回错误。
    // 迁移断言才可能在「错误态偷偷保留旧数据」时变红。
    mockState({ status: 'error', error: new ApiError('商户列表加载失败', { kind: 'http' }) })
    fireEvent.change(screen.getByLabelText('关键词'), { target: { value: '失败' } })

    expect(screen.getByTestId('shops-list').dataset.state).toBe('error')
    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('列表加载失败')
    // 整区替换:旧卡片、旧计数、旧分页都不能留着冒充本次成功
    expect(screen.queryByTestId('merchant-card')).toBeNull()
    expect(screen.queryByTestId('shops-result-count')).toBeNull()
    expect(screen.queryByTestId('shops-pagination')).toBeNull()
    // 也不许把失败伪装成「空」:空态才是「成功但没有数据」
    expect(screen.queryByText('没有符合条件的店')).toBeNull()
  })

  it('重试可重入:连续点击每次都会重试,按钮不叠加', () => {
    mockState({ status: 'error', error: new ApiError('服务异常', { kind: 'network' }) })
    renderPage()

    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    fireEvent.click(screen.getByRole('button', { name: '重试' }))

    expect(retryMock).toHaveBeenCalledTimes(2)
    // 仍然只有一个重试按钮:重试不会把错误态再包一层
    expect(screen.getAllByRole('button', { name: '重试' })).toHaveLength(1)
  })
})

describe('无权限态(spec 找好店页面按登录身份可见)', () => {
  it('数据层返回 403 无权限:呈现无权限表达,不渲染卡片/计数/分页,也不落空态、不带空态动作', () => {
    // 403 语义由 api-client 统一成 forbidden 态(kind='forbidden' / 业务码 2002)。
    // 这里从 ApiError 派生状态,证明页面消费的是 api-client 的无权限态,而不是自造一种状态。
    const forbiddenState = fromError<MerchantsPage>(
      new ApiError('当前账号无权访问商户列表', { kind: 'forbidden', code: 2002, status: 403 }),
    )
    expect(forbiddenState.status).toBe('forbidden')
    mockState(forbiddenState)
    // 带上 keyword 与 page=2:若 forbidden 被降级成空态,D8「筛选过窄」会带出清除按钮、
    // D10「页码越界」会带出「回到第 1 页」——这样「清除筛选条件」「回到第 1 页」两条 null
    // 断言才不是恒真;「恢复上次筛选」也一并锁住,不许被空态带入。
    renderPage('/shops?keyword=餐饮&page=2')

    expect(screen.getByTestId('shops-list').dataset.state).toBe('forbidden')
    // 无权限是独立表达:既不是通用错误,也不是「没有数据」
    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('无权限')
    expect(screen.getByTestId('shops-list').textContent).toContain('当前账号无权访问商户列表')
    expect(screen.getByRole('link', { name: '返回工作台' }).getAttribute('href')).toBe('/')

    // 不按有权限渲染:卡片、成功计数、分页一个都不能出现
    expect(screen.queryByTestId('merchant-card')).toBeNull()
    expect(screen.queryByTestId('shops-result-count')).toBeNull()
    expect(screen.queryByTestId('shops-pagination')).toBeNull()

    // 无权限 MUST NOT 被伪装成空态:「暂无数据」会让用户以为只是没有结果
    expect(screen.queryByText(/暂无数据/)).toBeNull()

    // 也不得把空态的动作顺手带出来:无权限时应有的出路只有「返回工作台」。
    // 三个动作全查,防止「forbidden 降级成空态」只被标题断言挡住、动作却漏了。
    expect(screen.queryByRole('button', { name: '清除筛选条件' })).toBeNull()
    expect(screen.queryByRole('button', { name: '回到第 1 页' })).toBeNull()
    expect(screen.queryByRole('button', { name: '恢复上次筛选' })).toBeNull()
  })
})

describe('加载态(tasks 4.2)', () => {
  it('骨架卡数为 12,与满页卡片数一致;加载中不显示计数与分页', () => {
    mockState({ status: 'loading' })
    const { container } = renderPage()

    expect(screen.getByTestId('shops-list').dataset.state).toBe('loading')
    const skeletonCards = container.querySelectorAll('[data-skeleton-card]')
    expect(skeletonCards).toHaveLength(SHOPS_PAGE_SIZE)
    expect(SHOPS_PAGE_SIZE).toBe(12)

    // 加载中不伪造「共 0 家」,也不显示分页
    expect(screen.queryByTestId('shops-result-count')).toBeNull()
    expect(screen.queryByTestId('shops-pagination')).toBeNull()
  })

  it('prefers-reduced-motion 下骨架停 shimmer', () => {
    const originalMatchMedia = window.matchMedia
    window.matchMedia = ((query: string) => ({
      matches: query.includes('prefers-reduced-motion'),
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    })) as typeof window.matchMedia

    try {
      mockState({ status: 'loading' })
      const { container } = renderPage()

      const blocks = container.querySelectorAll<HTMLElement>('[data-skeleton-block]')
      expect(blocks.length).toBeGreaterThan(0)
      for (const block of blocks) {
        // 减弱动效命中时骨架整块不产生动画,占位块仍可见
        expect(block.style.animationName).toBe('')
      }
    } finally {
      window.matchMedia = originalMatchMedia
    }
  })
})

describe('进店跳转(tasks 4.3)', () => {
  it('点「进店看一店一档」跳到 /shops/:id,id 与卡片一致', () => {
    mockState({ status: 'success', data: pageOf(1, 1) })
    renderPage()

    const card = screen.getAllByTestId('merchant-card')[0]
    if (card === undefined) throw new Error('成功态没有渲染商户卡')
    fireEvent.click(within(card).getByRole('link', { name: '进店看一店一档' }))

    expect(screen.getByTestId('location-pathname').textContent).toBe('/shops/mer_1')
  })
})