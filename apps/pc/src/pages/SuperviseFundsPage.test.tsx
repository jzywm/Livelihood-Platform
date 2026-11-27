/**
 * R-11 监管端「资金流水审计」页用例(openspec 变更 add-supervise-pages · 任务 2.1 / 2.2)。
 *
 * 覆盖:
 * - 2.1 流水列表:按契约字段呈现(发生时间 / 流水号 / 关联商户 / 收付款账户 / 业务类型 / 金额 /
 *   对账状态);金额列右对齐 + 数字等宽 + 空值占位(spec Scenario「金额列可核对」);
 *   时间区间与对账状态**组合**生效并交给取数层;非法日期给提示且不参与查询;
 *   起止颠倒自动调整并提示;分页按服务端 total;
 * - 2.2 导出:按当前筛选**全部命中**在导出侧循环翻页取满(跨 2 页场景),CSV 数据行数 = 命中总数,
 *   第二批行确实出现在文件中;文件头含生成时间 / 筛选条件 / 命中总数(spec Scenario「导出带范围」);
 *   关联商户与收付款账户已脱敏;中途某页失败或取到 0 行时**不落盘**并给出拒绝原因;
 * - 四态:加载 / 空 / 错误 / 无权限各一条(整页态由 DataStateBoundary 承担,
 *   行级受限表达与 traceId 呈现由 G5 补齐);
 * - 地址栏下钻(变更 add-supervise-workbench-page · 任务 3.3):`?reconcileStatus=` 合法值
 *   在首屏即成为选中项并进入列表请求;非法值按未筛选处理(请求不带该参数,也不给筛选提示);
 *   页内筛选变化写回地址栏(合法值 set、清空 / 重置 delete,日期等其余筛选不进 URL)。
 *   覆盖 spec「下钻保留筛选条件 / 从待对账卡下钻」与「计数与落地页同一口径」的落地页一侧。
 *
 * 取数层只用替身替换「列表 hook」`useFundsAudit`(驱动四态与筛选参数);
 * 导出走**真实实现** `fetchAllFundsAudit`(循环翻页)+ `buildFundsAuditCsv`,
 * 仅端点 `acc.listFundsAudit` 与落盘 `downloadFundsAuditCsv` 用替身,故 CSV 断言是真实产物。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { AMOUNT_PLACEHOLDER } from '@minsheng/shared'
import { ApiError } from '@minsheng/api-client'
import type { RequestState } from '@minsheng/api-client'
import { createQueryClient } from '../query'
import {
  FUNDS_AUDIT_EXPORT_PAGE_SIZE,
  FUNDS_AUDIT_PAGE_SIZE,
  useFundsAudit,
} from '../features/supervise/funds/data'
import type {
  FundsAuditFilters,
  FundsAuditFlow,
  FundsAuditFlowPage,
} from '../features/supervise/funds/data'
import type { FundsAuditQueryResult } from '../features/supervise/funds/data'
import { downloadFundsAuditCsv } from '../features/supervise/funds/export'
import { SuperviseFundsPage } from './SuperviseFundsPage'

vi.setConfig({ testTimeout: 20_000 })

vi.mock('@minsheng/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@minsheng/api-client')>()
  return { ...actual, acc: { ...actual.acc, listFundsAudit: vi.fn() } }
})

vi.mock('../features/supervise/funds/data', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../features/supervise/funds/data')>()
  return { ...actual, useFundsAudit: vi.fn() }
})

vi.mock('../features/supervise/funds/export', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../features/supervise/funds/export')>()
  return { ...actual, downloadFundsAuditCsv: vi.fn() }
})

// 必须在 vi.mock 之后取:拿到的是被替换后的 mock 函数
import { acc } from '@minsheng/api-client'

const listFundsAudit = vi.mocked(acc.listFundsAudit)

/** 契约流水工厂:字段逐字对齐 `FundsAuditFlow` */
function makeFlow(overrides: Partial<FundsAuditFlow> = {}): FundsAuditFlow {
  return {
    flowId: 'flw_a1b2c3d4e5f6',
    type: 'SPLIT',
    direction: 'IN',
    amount: '3200.00',
    status: 'SUCCEEDED',
    occurredAt: '2026-11-15T02:30:00Z',
    merchantName: '杭州鲜丰蔬果有限公司',
    payerId: 'acc_payer_0001',
    payeeId: 'acc_payee_0002',
    bizType: '分账',
    reconcileStatus: 'RECONCILED',
    ...overrides,
  }
}

/** 正常行:金额 3200.00、已对账 */
const FLOW_AMOUNT = makeFlow()

/** 空金额行:契约金额缺失时走占位符(不渲染 0、不渲染空白) */
const FLOW_NO_AMOUNT = makeFlow({
  flowId: 'flw_empty',
  amount: undefined,
  merchantName: '宁波小海鲜',
  payerId: 'acc_payer_0003',
  payeeId: 'acc_payee_0004',
  bizType: undefined,
  reconcileStatus: 'PENDING',
})

/** 批量流水:用于「命中跨 2 页」的导出场景 */
function makeFlows(count: number, prefix: string): FundsAuditFlow[] {
  return Array.from({ length: count }, (_value, index) =>
    makeFlow({ flowId: `${prefix}_${String(index + 1).padStart(3, '0')}` }),
  )
}

const PAGE_ONE_ROWS = makeFlows(FUNDS_AUDIT_EXPORT_PAGE_SIZE, 'flw_p1')
const PAGE_TWO_ROWS = makeFlows(20, 'flw_p2')
/** 命中总数:第一页 100 + 第二页 20 */
const TWO_PAGE_TOTAL = PAGE_ONE_ROWS.length + PAGE_TWO_ROWS.length

function pageOf(
  list: FundsAuditFlow[],
  total = list.length,
  page = 1,
  pageSize = FUNDS_AUDIT_PAGE_SIZE,
): FundsAuditFlowPage {
  return { list, total, page, pageSize }
}

/** 翻页 / 重试替身:断言「点几次调用几次、带什么参数」 */
const setPageMock = vi.fn()
const retryMock = vi.fn()

/** 列表取数替身:四态与页码由用例给定;`restrictedError` 模拟查询缓存里的原始拒绝错误 */
function mockList(
  state: RequestState<FundsAuditFlowPage>,
  payload?: FundsAuditFlowPage,
  page = 1,
  restrictedError?: unknown,
): void {
  const result: FundsAuditQueryResult = {
    state,
    data: payload ?? (state.status === 'success' ? state.data : undefined),
    page,
    pageSize: FUNDS_AUDIT_PAGE_SIZE,
    setPage: setPageMock,
    nextPage: vi.fn(),
    previousPage: vi.fn(),
    hasPreviousPage: page > 1,
    retry: retryMock,
    ...(restrictedError === undefined ? {} : { restrictedError }),
  }
  vi.mocked(useFundsAudit).mockReturnValue(result)
}

/** 页面最近一次交给取数层的筛选条件 */
function lastFilters(): FundsAuditFilters | undefined {
  return vi.mocked(useFundsAudit).mock.calls.at(-1)?.[0]
}

/**
 * 地址栏探针:把当前 `location.search` 暴露到 DOM。
 * 用于断言「筛选变化写回地址栏」而不必在用例里另造一套路由状态。
 */
function LocationProbe() {
  const location = useLocation()
  return <div data-testid="location-search">{location.search}</div>
}

/** 当前地址栏查询串(`?a=b` 形式;无参数为空串) */
function searchOf(): string {
  return screen.getByTestId('location-search').textContent ?? ''
}

function renderPage(initialEntry = '/supervise/funds') {
  // 四态容器在无权限 / 不存在态里带站内 Link,必须有路由上下文;
  // 导出复用查询层取数,故页面需要查询客户端(用例各取独立实例,retry=0)
  const client = createQueryClient({ retry: 0 })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <SuperviseFundsPage />
        <LocationProbe />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

/** 填写时间区间与对账状态(三个条件组合) */
function fillFilters(): void {
  fireEvent.change(screen.getByLabelText('开始日期'), { target: { value: '2026-11-01' } })
  fireEvent.change(screen.getByLabelText('结束日期'), { target: { value: '2026-11-20' } })
  fireEvent.change(screen.getByLabelText('对账状态'), { target: { value: 'PENDING' } })
}

/** CSV 数据行(去掉 BOM、注释头与表头) */
function csvDataLines(csv: string): string[] {
  return csv
    .replace(/^\uFEFF/, '')
    .split('\r\n')
    .filter((line) => line !== '' && !line.startsWith('#'))
}

/** 导出的 CSV 与文件名(取最近一次落盘调用) */
function lastDownload(): { csv: string; fileName: string } {
  const calls = vi.mocked(downloadFundsAuditCsv).mock.calls
  const [csv, fileName] = calls[calls.length - 1]
  return { csv, fileName }
}

beforeEach(() => {
  vi.mocked(useFundsAudit).mockReset()
  vi.mocked(downloadFundsAuditCsv).mockReset()
  listFundsAudit.mockReset()
  listFundsAudit.mockResolvedValue(pageOf([FLOW_AMOUNT]))
  setPageMock.mockReset()
  retryMock.mockReset()
})

afterEach(() => {
  cleanup()
})

describe('流水列表与金额列(tasks 2.1)', () => {
  it('按契约字段渲染流水:时间东八区、商户与账户已脱敏、对账状态为中文', () => {
    mockList({ status: 'success', data: pageOf([FLOW_AMOUNT]) })
    renderPage()

    const table = screen.getByTestId('supervise-funds-table')
    // UTC 02:30 → 东八区 10:30
    expect(within(table).getByText('2026-11-15 10:30:00')).toBeTruthy()
    expect(within(table).getByText('flw_a1b2c3d4e5f6')).toBeTruthy()
    // 脱敏后的商户名与账户(明文不出现在页面上)
    expect(within(table).getByText('杭********司')).toBeTruthy()
    expect(within(table).getByText('acc*******0001')).toBeTruthy()
    expect(within(table).getByText('acc*******0002')).toBeTruthy()
    expect(within(table).getByText('分账')).toBeTruthy()
    expect(within(table).getByText('已对账')).toBeTruthy()
    expect(within(table).queryByText('杭州鲜丰蔬果有限公司')).toBeNull()
  })

  /**
   * spec Scenario「金额列可核对」:金额右对齐、数字等宽,空值显示占位符。
   * 对齐与等宽来自列 DSL(`toAntdColumns` 映射到单元格内联样式),占位符来自
   * `packages/shared` 的 `AMOUNT_PLACEHOLDER`——页面与列工厂都不另写一套。
   */
  it('金额右对齐、数字等宽,空值渲染统一占位符', () => {
    mockList({ status: 'success', data: pageOf([FLOW_AMOUNT, FLOW_NO_AMOUNT]) })
    renderPage()

    const table = screen.getByTestId('supervise-funds-table')

    const amountCell = within(table).getByText('3,200.00').closest('td')
    expect(amountCell?.style.textAlign).toBe('right')
    expect(amountCell?.style.fontVariantNumeric).toBe('tabular-nums')

    // 表头同样右对齐(MUST 右对齐覆盖表头与单元格)
    const amountHeader = within(table).getByText('金额').closest('th')
    expect(amountHeader?.style.textAlign).toBe('right')

    // 空金额行:金额单元格是统一占位符,不是 0 也不是空串
    const emptyRow = within(table).getByText('flw_empty').closest('tr') as HTMLElement
    const emptyAmountCell = within(emptyRow).getAllByRole('cell')[6]
    expect(emptyAmountCell.textContent).toBe(AMOUNT_PLACEHOLDER)
    expect(emptyAmountCell.textContent).not.toBe('0')
    expect(emptyAmountCell.textContent).not.toBe('')
    // 空业务类型同样走文本占位符(与金额占位符同为仓库统一的「—」)
    expect(within(emptyRow).getAllByRole('cell')[5].textContent).toBe(AMOUNT_PLACEHOLDER)
  })

  it('时间区间与对账状态组合生效,三个条件一起交给取数层', () => {
    mockList({ status: 'success', data: pageOf([FLOW_AMOUNT]) })
    renderPage()

    fillFilters()

    expect(lastFilters()).toEqual({
      from: '2026-11-01',
      to: '2026-11-20',
      reconcileStatus: 'PENDING',
    })
  })

  it('非法日期:给出明确提示,且该条件不参与查询(不是静默忽略)', () => {
    mockList({ status: 'success', data: pageOf([FLOW_AMOUNT]) })
    renderPage()

    fireEvent.change(screen.getByLabelText('开始日期'), { target: { value: '2026/11/01' } })

    const notice = screen.getByTestId('supervise-funds-filter-notice')
    expect(notice.textContent).toContain('开始日期')
    expect(notice.textContent).toContain('YYYY-MM-DD')
    expect(notice.textContent).toContain('不参与查询')
    expect(lastFilters()?.from).toBeUndefined()

    // 不存在的日期(2026-02-30)同样提示且不收窄成查询参数
    fireEvent.change(screen.getByLabelText('开始日期'), { target: { value: '2026-02-30' } })
    expect(screen.getByTestId('supervise-funds-filter-notice').textContent).toContain(
      '该条件不参与查询',
    )
    expect(lastFilters()?.from).toBeUndefined()
  })

  it('起止颠倒:自动按先后顺序调整,并提示已调整', () => {
    mockList({ status: 'success', data: pageOf([FLOW_AMOUNT]) })
    renderPage()

    fireEvent.change(screen.getByLabelText('开始日期'), { target: { value: '2026-11-20' } })
    fireEvent.change(screen.getByLabelText('结束日期'), { target: { value: '2026-11-01' } })

    expect(screen.getByTestId('supervise-funds-filter-notice').textContent).toContain(
      '已按先后顺序自动调整',
    )
    expect(lastFilters()).toEqual({
      from: '2026-11-01',
      to: '2026-11-20',
      reconcileStatus: undefined,
    })
  })

  it('重置清空三项筛选,条件全部回到未筛选,提示一并消失', () => {
    mockList({ status: 'success', data: pageOf([FLOW_AMOUNT]) })
    renderPage()

    fillFilters()
    fireEvent.click(screen.getByRole('button', { name: '重置' }))

    expect(lastFilters()).toEqual({
      from: undefined,
      to: undefined,
      reconcileStatus: undefined,
    })
    expect(screen.queryByTestId('supervise-funds-filter-notice')).toBeNull()
  })

  it('服务端 total 超过每页条数时出现分页,翻页把页码交给查询层', () => {
    mockList({ status: 'success', data: pageOf([FLOW_AMOUNT], 45) })
    renderPage()

    const pagination = screen.getByTestId('supervise-funds-pagination')
    fireEvent.click(within(pagination).getByTitle('2'))

    expect(setPageMock).toHaveBeenCalledWith(2)
  })

  it('total 不超过每页条数时不渲染分页', () => {
    mockList({ status: 'success', data: pageOf([FLOW_AMOUNT]) })
    renderPage()

    expect(screen.queryByTestId('supervise-funds-pagination')).toBeNull()
  })
})

describe('地址栏下钻:?reconcileStatus= 只读一次作为初值(变更 add-supervise-workbench-page · 任务 3.3)', () => {
  /**
   * spec Scenario「从待对账卡下钻」+「卡片与落地页对得上」的落地页一侧:
   * 工作台卡片链接写 `?reconcileStatus=PENDING`,落地页首屏即按同一参数取数(ACC-17 同端点同参数)。
   */
  it('?reconcileStatus=PENDING:对账状态选中 PENDING,列表请求带该值', () => {
    mockList({ status: 'success', data: pageOf([FLOW_NO_AMOUNT]) })
    renderPage('/supervise/funds?reconcileStatus=PENDING')

    // ① 对账状态筛选初值即地址栏的值(不是「先取全量、再由用户自己筛」)
    expect((screen.getByLabelText('对账状态') as HTMLSelectElement).value).toBe('PENDING')
    // ② 首屏请求参数带同一值:交给取数层的条件就是卡片口径(toFundsAuditFilters 原样收窄)
    expect(lastFilters()).toEqual({ from: undefined, to: undefined, reconcileStatus: 'PENDING' })

    // ③ 「一次性」读取:之后的筛选变化按新值请求,不会被地址栏旧值覆盖
    fireEvent.change(screen.getByLabelText('对账状态'), { target: { value: 'DIFF' } })
    expect(lastFilters()?.reconcileStatus).toBe('DIFF')
  })

  /**
   * spec Requirement「下钻保留筛选条件」:非法值 MUST 按未筛选处理,
   * MUST NOT 把非法值发给端点(否则 ACC-17 会以 1002 拒绝),也 MUST NOT 显示成选中项。
   */
  it('?reconcileStatus=BOGUS:按未筛选渲染,请求不带该参数', () => {
    mockList({ status: 'success', data: pageOf([FLOW_AMOUNT]) })
    renderPage('/supervise/funds?reconcileStatus=BOGUS')

    // 下拉停在「全部」(空串),非法值不成为选中项
    expect((screen.getByLabelText('对账状态') as HTMLSelectElement).value).toBe('')
    // 请求参数里没有 reconcileStatus:既不是 BOGUS,也不是空串
    expect(lastFilters()).toEqual({ from: undefined, to: undefined, reconcileStatus: undefined })
    // 对账状态的非法值不是日期类输入,不应冒出筛选提示区
    expect(screen.queryByTestId('supervise-funds-filter-notice')).toBeNull()
  })
})

describe('地址栏回写:对账状态筛选变化同步到 URL(变更 add-supervise-workbench-page · 任务 3.3 / Ruling D)', () => {
  /**
   * design D4「之后筛选变化仍写回地址栏」:页内改选后地址栏必须跟着走,
   * 这样「地址栏是唯一来源」在监管四页里保持同一口径(刷新 / 分享 / 后退都还能复现)。
   */
  it('页内把对账状态改为 RECONCILED:地址栏出现 reconcileStatus=RECONCILED', () => {
    mockList({ status: 'success', data: pageOf([FLOW_AMOUNT]) })
    renderPage('/supervise/funds?reconcileStatus=PENDING')

    fireEvent.change(screen.getByLabelText('对账状态'), { target: { value: 'RECONCILED' } })

    expect(searchOf()).toBe('?reconcileStatus=RECONCILED')
    // 回写只是镜像:取数条件同时跟上,分页语义不变(筛选变化仍由查询层归 1)
    expect(lastFilters()?.reconcileStatus).toBe('RECONCILED')
  })

  it('选「全部」与重置:地址栏不再带 reconcileStatus', () => {
    mockList({ status: 'success', data: pageOf([FLOW_AMOUNT]) })
    renderPage('/supervise/funds?reconcileStatus=PENDING')

    // 「全部」= 未筛选:参数从地址栏删除,不是留一个空值
    fireEvent.change(screen.getByLabelText('对账状态'), { target: { value: '' } })
    expect(searchOf()).toBe('')

    // 再选一次后重置,同样清掉参数,且筛选回到未筛选
    fireEvent.change(screen.getByLabelText('对账状态'), { target: { value: 'DIFF' } })
    expect(searchOf()).toBe('?reconcileStatus=DIFF')
    fireEvent.click(screen.getByRole('button', { name: '重置' }))
    expect(searchOf()).toBe('')
    expect(lastFilters()?.reconcileStatus).toBeUndefined()
  })

  it('其余筛选变化不往地址栏塞参数:改日期区间后地址栏只有对账状态', () => {
    mockList({ status: 'success', data: pageOf([FLOW_AMOUNT]) })
    renderPage('/supervise/funds?reconcileStatus=PENDING')

    fireEvent.change(screen.getByLabelText('开始日期'), { target: { value: '2026-11-01' } })
    fireEvent.change(screen.getByLabelText('结束日期'), { target: { value: '2026-11-20' } })

    // 只有 reconcileStatus 进 URL(下钻参数);日期区间不进地址栏
    expect(searchOf()).toBe('?reconcileStatus=PENDING')
    expect(searchOf()).not.toContain('from=')
    expect(searchOf()).not.toContain('to=')
    // 取数条件仍带上了日期,回写不影响既有筛选语义
    expect(lastFilters()).toEqual({
      from: '2026-11-01',
      to: '2026-11-20',
      reconcileStatus: 'PENDING',
    })
  })
})

describe('列表四态(S-01 同款)', () => {
  it('加载态:四态容器为 loading,不渲染表格,筛选条仍在位(不整页拦截)', () => {
    mockList({ status: 'loading' })
    renderPage()

    expect(screen.getByTestId('supervise-funds-list').dataset.state).toBe('loading')
    expect(screen.getByTestId('supervise-funds-filter')).toBeTruthy()
    expect(screen.queryByTestId('supervise-funds-table')).toBeNull()
  })

  it('空态:给出业务空态文案', () => {
    mockList({ status: 'empty' }, pageOf([], 0))
    renderPage()

    expect(screen.getByTestId('supervise-funds-list').dataset.state).toBe('empty')
    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('没有符合条件的流水')
  })

  it('错误态:显示列表错误标题与重试,点击重试调用取数层 retry', () => {
    mockList({ status: 'error', error: new ApiError('资金流水加载失败', { kind: 'http' }) })
    renderPage()

    expect(screen.getByTestId('supervise-funds-list').dataset.state).toBe('error')
    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('流水列表加载失败')
    // 对照:http 错误仍走既有错误态,不是受限表达(判定依据只有 kind === 'forbidden')
    expect(screen.queryByTestId('supervise-restricted')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    expect(retryMock).toHaveBeenCalledTimes(1)
  })

  it('无权限态:只把列表区域换成受限表达,原因与 traceId 可追溯,筛选与导出仍在', () => {
    const forbidden = new ApiError('当前账号无权访问资金流水', {
      kind: 'forbidden',
      code: 2002,
      status: 403,
      traceId: 'trace-funds-403',
    })
    // 请求态只带 message;原始错误由查询缓存桥接(hook 的 restrictedError)带回 traceId
    mockList({ status: 'forbidden', message: forbidden.message }, undefined, 1, forbidden)
    renderPage()

    const region = screen.getByTestId('supervise-funds-list')
    expect(region.dataset.state).toBe('forbidden')
    expect(screen.queryByTestId('supervise-funds-table')).toBeNull()

    // 受限表达:固定结构 + 原因 + traceId 原值,不是只有「无权限」三个字
    const notice = within(region).getByTestId('supervise-restricted')
    expect(notice.getAttribute('role')).toBe('note')
    expect(within(notice).getByText(/当前账号无权访问资金流水/)).toBeTruthy()
    expect(within(notice).getByTestId('supervise-restricted-trace-id').textContent).toBe(
      'trace-funds-403',
    )

    // 页头 / 筛选 / 导出入口仍在:受限只发生在列表区域,不整页拦截
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('资金流水审计')
    expect(screen.getByTestId('supervise-funds-filter')).toBeTruthy()
    expect(screen.getByTestId('supervise-funds-export')).toBeTruthy()
    expect(screen.queryByText('无权限')).toBeNull()
  })
})

describe('导出当前筛选的全部命中(spec Scenario「导出带范围」,tasks 2.2)', () => {
  it('命中跨 2 页:导出 CSV 数据行数 = 命中总数,第二批行也出现在文件里', async () => {
    // 列表只展示当前页(100 行),导出必须自己翻到第 2 页
    mockList({ status: 'success', data: pageOf(PAGE_ONE_ROWS, TWO_PAGE_TOTAL) })
    listFundsAudit.mockImplementation(async (query) => {
      const page = query?.page ?? 1
      return page === 1
        ? pageOf(PAGE_ONE_ROWS, TWO_PAGE_TOTAL, 1, FUNDS_AUDIT_EXPORT_PAGE_SIZE)
        : pageOf(PAGE_TWO_ROWS, TWO_PAGE_TOTAL, 2, FUNDS_AUDIT_EXPORT_PAGE_SIZE)
    })

    renderPage()
    fillFilters()
    fireEvent.click(screen.getByRole('button', { name: '导出当前筛选结果' }))

    await waitFor(() => expect(vi.mocked(downloadFundsAuditCsv)).toHaveBeenCalledTimes(1), {
      timeout: 5_000,
    })

    const { csv, fileName } = lastDownload()
    const lines = csvDataLines(csv)
    // 第一行是表头,其余为数据行;数据行数 = 命中总数(不是当前页 100 行)
    expect(lines).toHaveLength(TWO_PAGE_TOTAL + 1)
    expect(lines[1]).toContain('flw_p1_001')
    expect(lines[lines.length - 1]).toContain('flw_p2_020')
    expect(csv).toContain('flw_p2_001')
    expect(csv).toContain(`# 数据范围：按当前筛选条件导出的全部命中，共 ${TWO_PAGE_TOTAL} 条`)
    expect(csv).not.toContain('第 1 页')

    // 生成时间(东八区)与筛选条件
    expect(csv).toMatch(/# 生成时间：\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/)
    expect(csv).toContain('# 筛选条件：时间范围 2026-11-01 至 2026-11-20；对账状态 待对账')

    // 脱敏前后对照:原值不在文件里,脱敏值在
    expect(csv).not.toContain('acc_payer_0001')
    expect(csv).toContain('acc*******0001')
    expect(csv).not.toContain('杭州鲜丰蔬果有限公司')
    expect(csv).toContain('杭********司')

    // 翻页取数走同一端点、同一筛选,页大小取契约上限
    const calls = listFundsAudit.mock.calls.map(([query]) => query)
    expect(calls.map((query) => query?.page)).toEqual([1, 2])
    expect(calls[0]?.pageSize).toBe(FUNDS_AUDIT_EXPORT_PAGE_SIZE)
    expect(calls[0]?.from).toBe('2026-11-01')
    expect(calls[0]?.reconcileStatus).toBe('PENDING')

    expect(fileName).toMatch(/^funds-audit-\d{8}-\d{6}\.csv$/)
  })

  it('中途某页取数失败:不落盘,并给出可读拒绝原因', async () => {
    mockList({ status: 'success', data: pageOf(PAGE_ONE_ROWS, TWO_PAGE_TOTAL) })
    listFundsAudit.mockImplementation(async (query) => {
      if ((query?.page ?? 1) === 1) {
        return pageOf(PAGE_ONE_ROWS, TWO_PAGE_TOTAL, 1, FUNDS_AUDIT_EXPORT_PAGE_SIZE)
      }
      throw new ApiError('资金流水导出取数失败', { kind: 'http', status: 500 })
    })

    renderPage()
    fireEvent.click(screen.getByRole('button', { name: '导出当前筛选结果' }))

    const alert = await screen.findByTestId('supervise-funds-export-error')
    expect(alert.textContent).toBe('资金流水导出取数失败')
    expect(vi.mocked(downloadFundsAuditCsv)).not.toHaveBeenCalled()
  })

  it('导出取到 0 行:拒绝落一个只有表头的空文件', async () => {
    mockList({ status: 'success', data: pageOf([FLOW_AMOUNT], 3) })
    listFundsAudit.mockResolvedValue(pageOf([], 0))

    renderPage()
    fireEvent.click(screen.getByRole('button', { name: '导出当前筛选结果' }))

    const alert = await screen.findByTestId('supervise-funds-export-error')
    expect(alert.textContent).toBe('当前筛选没有可导出的流水')
    expect(vi.mocked(downloadFundsAuditCsv)).not.toHaveBeenCalled()
  })

  it('没有命中时导出按钮禁用', () => {
    mockList({ status: 'empty' }, pageOf([], 0))
    renderPage()

    expect(
      (screen.getByRole('button', { name: '导出当前筛选结果' }) as HTMLButtonElement).disabled,
    ).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: '导出当前筛选结果' }))
    expect(vi.mocked(downloadFundsAuditCsv)).not.toHaveBeenCalled()
  })
})