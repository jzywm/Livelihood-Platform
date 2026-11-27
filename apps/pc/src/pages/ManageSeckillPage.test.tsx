/**
 * M-41 秒杀活动配置页用例(openspec 变更 add-manage-backoffice-pages · 任务 6.1 / 6.2)。
 *
 * 覆盖:
 * - 6.1 列表与状态展示:活动名称 / 状态 / 秒杀价 / 库存 / 已抢比例按契约字段呈现;
 *   状态筛选把 `status` 交给取数层且页码归 1;分页按服务端 total;四态各一条断言;
 * - 6.1 / spec Scenario「进行中活动不可改库存」:从列表进入进行中活动编辑,库存输入禁用 + 原因文案;
 * - 6.2 / spec Scenario「时间重叠被拒绝」:新建活动与既有活动重叠时阻止提交并提示,
 *   且不出现「服务端尚未实现」的写说明(证明冲突先于写开关);
 * - 6.2 写开关:无冲突提交只展示「服务端尚未实现，本次提交不会生效」,不发写请求。
 *
 * 取数层用模块替身驱动四态;页面级用例不触网(MSW 未注册本页 handler,也不应依赖它)。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { ApiError, fromError } from '@minsheng/api-client'
import type { RequestState } from '@minsheng/api-client'
import type { UseApiPagedQueryResult, UseApiQueryResult } from '../query'
import {
  PROD_WRITE_DISABLED_NOTICE,
  SECKILL_PAGE_SIZE,
  useSeckillActivities,
  useSeckillConflictBaseline,
} from '../features/manage/seckill/data'
import type {
  SeckillActivity,
  SeckillActivityPage,
  SeckillConflictBaseline,
  SeckillListParams,
} from '../features/manage/seckill/data'
import { ManageSeckillPage } from './ManageSeckillPage'
import type { ManageSeckillPageProps } from './ManageSeckillPage'

vi.mock('../features/manage/seckill/data', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../features/manage/seckill/data')>()
  return {
    ...actual,
    useSeckillActivities: vi.fn(),
    useSeckillConflictBaseline: vi.fn(),
  }
})

/** 契约活动工厂:字段逐字对齐 `SeckillActivity` */
function makeActivity(overrides: Partial<SeckillActivity> = {}): SeckillActivity {
  return {
    actId: 'act_ongoing',
    item: {
      itemId: 'item_1',
      name: '有机复合肥',
      category: '农资',
      price: '168.50',
      unit: '袋',
      supplierName: '张*农资',
      creditScore: 92,
      traceComplete: true,
    },
    seckillPrice: '99.00',
    totalStock: 100,
    remainingStock: 37,
    soldRatio: 0.63,
    purchaseLimit: 2,
    status: 'ONGOING',
    startAt: '2026-11-11T00:00:00Z',
    endAt: '2026-11-11T02:00:00Z',
    ...overrides,
  }
}

const ONGOING = makeActivity()
const UPCOMING = makeActivity({
  actId: 'act_upcoming',
  status: 'UPCOMING',
  item: { ...ONGOING.item, itemId: 'item_2', name: '当季脐橙（礼盒）' },
  seckillPrice: '88.00',
  soldRatio: 0.12,
  startAt: '2026-11-12T00:00:00Z',
  endAt: '2026-11-12T02:00:00Z',
})
const ENDED = makeActivity({
  actId: 'act_ended',
  status: 'ENDED',
  item: { ...ONGOING.item, itemId: 'item_3', name: '山地散养土鸡蛋' },
  seckillPrice: '66.00',
  soldRatio: 1,
  startAt: '2026-11-10T00:00:00Z',
  endAt: '2026-11-10T02:00:00Z',
})

const ALL = [ONGOING, UPCOMING, ENDED]

/** 契约默认列表语义:不传 status 只返回进行中 + 预告(ENDED 需显式查询) */
const DEFAULT_STATUS_ACTIVITIES = [ONGOING, UPCOMING]

/** 冲突基线 = 默认查询 + 显式 ENDED 查询按 actId 合并后的结果(data 层行为见 baseline.test.ts) */
const CONFLICT_BASELINE = [...DEFAULT_STATUS_ACTIVITIES, ENDED]

function pageOf(
  list: SeckillActivity[],
  total = list.length,
  pageSize: number = SECKILL_PAGE_SIZE,
): SeckillActivityPage {
  return { list, total, page: 1, pageSize }
}

/** 重试替身:断言「点几次调用几次」 */
const retryMock = vi.fn()

function queryResult(
  state: RequestState<SeckillActivityPage>,
  payload: SeckillActivityPage | undefined,
  pageSize: number,
): UseApiPagedQueryResult<SeckillActivityPage> {
  return {
    state,
    data: payload ?? (state.status === 'success' ? state.data : undefined),
    page: 1,
    pageSize,
    setPage: vi.fn(),
    nextPage: vi.fn(),
    previousPage: vi.fn(),
    hasPreviousPage: false,
    retry: retryMock,
  }
}

/**
 * 基线替身:契约默认查询(进行中 + 预告)与 ENDED 查询在 data 层合并后的结果。
 * 生产合并逻辑由 `baseline.test.ts` 直接覆盖,这里只模拟页面拿到的最终基线。
 */
function mockBaseline(activities: readonly SeckillActivity[], truncated = false): void {
  const data: SeckillConflictBaseline = { activities, truncated }
  const result: UseApiQueryResult<SeckillConflictBaseline> = {
    state: { status: 'success', data },
    data,
    error: null,
    retry: vi.fn(),
  }
  vi.mocked(useSeckillConflictBaseline).mockReturnValue(result)
}

/** 列表取数替身 + 默认基线(契约默认查询与 ENDED 查询的合并结果) */
function mockList(state: RequestState<SeckillActivityPage>, payload?: SeckillActivityPage): void {
  vi.mocked(useSeckillActivities).mockReturnValue(queryResult(state, payload, SECKILL_PAGE_SIZE))
  mockBaseline(CONFLICT_BASELINE)
}

/** 页面最近一次列表查询的参数(基线是独立 hook,不会混进列表参数) */
function listParams(): SeckillListParams[] {
  return vi.mocked(useSeckillActivities).mock.calls.map(([params]) => params)
}

function renderPage(props: ManageSeckillPageProps = {}) {
  // 四态容器在无权限 / 不存在态里带站内 Link,必须有路由上下文
  return render(
    <MemoryRouter>
      <ManageSeckillPage {...props} />
    </MemoryRouter>,
  )
}

/** 打开新建表单并填写合法值(区间由用例给,便于构造冲突 / 不冲突) */
function fillCreateForm(range: { startAt: string; endAt: string }): void {
  fireEvent.click(screen.getByRole('button', { name: '新建活动' }))
  fireEvent.change(screen.getByLabelText('商品'), { target: { value: 'item_1' } })
  fireEvent.change(screen.getByLabelText('秒杀价'), { target: { value: '88.00' } })
  fireEvent.change(screen.getByLabelText('活动库存'), { target: { value: '50' } })
  fireEvent.change(screen.getByLabelText('每人限购'), { target: { value: '2' } })
  fireEvent.change(screen.getByLabelText('开始时间'), { target: { value: range.startAt } })
  fireEvent.change(screen.getByLabelText('结束时间'), { target: { value: range.endAt } })
}

beforeEach(() => {
  vi.mocked(useSeckillActivities).mockReset()
  vi.mocked(useSeckillConflictBaseline).mockReset()
  retryMock.mockReset()
})

afterEach(() => {
  cleanup()
})

describe('列表与状态展示(tasks 6.1)', () => {
  it('按契约字段展示商品 / 秒杀价 / 库存 / 已抢比例 / 状态与时间区间', () => {
    mockList({ status: 'success', data: pageOf(ALL) })
    renderPage()

    const table = screen.getByTestId('seckill-table')
    expect(within(table).getByText('有机复合肥')).toBeTruthy()
    expect(within(table).getByText('99.00')).toBeTruthy()
    expect(within(table).getByText('63%')).toBeTruthy()
    // 三种进行状态各出现一次(筛选控件里的同名选项不算)
    expect(within(table).getByText('进行中')).toBeTruthy()
    expect(within(table).getByText('预告')).toBeTruthy()
    expect(within(table).getByText('已结束')).toBeTruthy()
    // 时间区间按东八区展示(UTC 00:00 → 08:00)
    expect(within(table).getAllByText(/2026-11-11 08:00:00 至 2026-11-11 10:00:00/).length).toBe(1)
  }, 20_000)

  it('状态筛选把 status 交给取数层,并把页码归 1', () => {
    mockList({ status: 'success', data: pageOf(ALL) })
    renderPage()

    fireEvent.change(screen.getByLabelText('活动状态'), { target: { value: 'ONGOING' } })

    const last = listParams().at(-1)
    expect(last?.status).toBe('ONGOING')
    expect(last?.page).toBe(1)
  })

  it('服务端 total 超过每页条数时出现分页,点第 2 页按 page=2 取数', () => {
    mockList({ status: 'success', data: pageOf(ALL, 25) })
    renderPage()

    const pagination = screen.getByTestId('seckill-pagination')
    fireEvent.click(within(pagination).getByTitle('2'))

    expect(listParams().at(-1)?.page).toBe(2)
  }, 20_000)

  it('total 不超过每页条数时不渲染分页', () => {
    mockList({ status: 'success', data: pageOf(ALL) })
    renderPage()

    expect(screen.queryByTestId('seckill-pagination')).toBeNull()
  })
})

describe('列表四态(S-01 同款)', () => {
  it('加载态:四态容器为 loading,骨架可见,不渲染表格', () => {
    mockList({ status: 'loading' })
    renderPage()

    expect(screen.getByTestId('seckill-list').dataset.state).toBe('loading')
    // 加载不是空白:骨架与成功态同构,且骨架自身可被断言
    expect(screen.getByTestId('seckill-list-skeleton')).toBeTruthy()
    expect(screen.queryByTestId('seckill-table')).toBeNull()
  })

  it('空态:给出业务空态文案与新建入口', () => {
    mockList({ status: 'empty' }, pageOf([], 0))
    renderPage()

    expect(screen.getByTestId('seckill-list').dataset.state).toBe('empty')
    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('还没有秒杀活动')
    expect(screen.getByRole('button', { name: '新建第一个秒杀活动' })).toBeTruthy()
  })

  it('错误态:显示列表错误标题与重试,点击重试调用取数层 retry', () => {
    mockList({ status: 'error', error: new ApiError('秒杀活动加载失败', { kind: 'http' }) })
    renderPage()

    const region = screen.getByTestId('seckill-list')
    expect(region.dataset.state).toBe('error')
    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('活动列表加载失败')
    // 原因:服务端 message + 按 kind 给出的可行动提示
    expect(within(region).getByText('秒杀活动加载失败')).toBeTruthy()
    expect(within(region).getByText('服务暂时不可用,请稍后重试')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    expect(retryMock).toHaveBeenCalledTimes(1)
  })

  it('无权限态:呈现无权限表达,不按有数据渲染', () => {
    mockList(
      fromError<SeckillActivityPage>(
        new ApiError('当前账号无权访问秒杀活动', { kind: 'forbidden', code: 2002, status: 403 }),
      ),
    )
    renderPage()

    expect(screen.getByTestId('seckill-list').dataset.state).toBe('forbidden')
    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('无权限')
    expect(screen.queryByTestId('seckill-table')).toBeNull()
  })
})

describe('进行中活动不可改库存(spec Scenario「进行中活动不可改库存」)', () => {
  it('从列表进入进行中活动编辑:库存输入禁用,并展示原因', () => {
    mockList({ status: 'success', data: pageOf([ONGOING]) })
    renderPage()

    fireEvent.click(screen.getByRole('button', { name: '编辑活动：有机复合肥' }))

    const stock = screen.getByLabelText('活动库存') as HTMLInputElement
    expect(stock.disabled).toBe(true)
    expect(stock.value).toBe('100')
    expect(screen.getByTestId('seckill-stock-lock-reason').textContent).toContain('进行中')
    expect(screen.getByTestId('seckill-stock-lock-reason').textContent).toContain('库存不可修改')
  }, 20_000)
})

describe('时间区间冲突与写开关(tasks 6.2)', () => {
  it('与既有活动重叠:阻止提交并提示,且不出现「服务端尚未实现」的写说明', async () => {
    mockList({ status: 'success', data: pageOf([ONGOING]) })
    renderPage()

    // 既有活动东八区 08:00 ~ 10:00;新建填同一区间即完全重叠
    fillCreateForm({ startAt: '2026-11-11T08:00', endAt: '2026-11-11T10:00' })
    fireEvent.click(screen.getByRole('button', { name: '保存活动' }))

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('重叠')
    expect(alert.textContent).toContain('有机复合肥')
    // 冲突先于写开关:不得展示「已提交但服务端未实现」的说明
    expect(screen.queryByTestId('seckill-write-notice')).toBeNull()
    // 表单仍在,用户可改时间后重试
    expect(screen.getByTestId('seckill-editor')).toBeTruthy()
  }, 20_000)

  it('与已结束活动重叠:阻止提交并提示(ENDED 不在契约默认列表里)', async () => {
    // 列表按契约默认语义只返回进行中 + 预告;ENDED 只能由基线合并进来
    mockList({ status: 'success', data: pageOf([ONGOING]) })
    mockBaseline([ONGOING, ENDED])
    renderPage()

    // 已结束活动东八区 2026-11-10 08:00 ~ 10:00
    fillCreateForm({ startAt: '2026-11-10T08:00', endAt: '2026-11-10T10:00' })
    fireEvent.click(screen.getByRole('button', { name: '保存活动' }))

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('重叠')
    expect(alert.textContent).toContain('山地散养土鸡蛋')
    expect(screen.queryByTestId('seckill-write-notice')).toBeNull()
  }, 20_000)

  it('时间不重叠:提交只展示「服务端尚未实现，本次提交不会生效」,不发写请求', async () => {
    mockList({ status: 'success', data: pageOf([ONGOING]) })
    const submitSeckillActivity = vi.fn()
    renderPage({ submitSeckillActivity })

    // 次日区间,与既有活动不相邻也不重叠
    fillCreateForm({ startAt: '2026-11-13T08:00', endAt: '2026-11-13T10:00' })
    fireEvent.click(screen.getByRole('button', { name: '保存活动' }))

    const notice = await screen.findByTestId('seckill-write-notice')
    // 自证:硬编码裁决文案字面量,常量被改坏时这里先红
    expect(notice.textContent).toBe('服务端尚未实现，本次提交不会生效')
    expect(notice.textContent).toBe(PROD_WRITE_DISABLED_NOTICE)
    expect(screen.queryByRole('alert')).toBeNull()
    // 注入的写提交桩零调用:开关为 false 时没有任何写请求进入写路径
    expect(submitSeckillActivity).not.toHaveBeenCalled()
    expect(screen.queryByText(/提交成功/)).toBeNull()
  }, 20_000)
})