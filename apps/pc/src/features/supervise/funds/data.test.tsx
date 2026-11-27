/**
 * 资金审计数据注入层用例(任务 2.1 / 2.2 的取数口径)。
 *
 * 覆盖:
 * - `useFundsAudit` 把 `page` / `pageSize` 与三项筛选(from / to / reconcileStatus)一起交给
 *   契约端点 ACC-17(`acc.listFundsAudit`),参数名与契约一致;
 * - 筛选变化时页码归 1:在第 2 页改筛选后,新筛选只按第 1 页取数,不存在「第 2 页 + 新筛选」
 *   的过渡请求(该行为由查询层的筛选指纹统一保证,本用例从数据模块这一层再验一遍);
 * - 本页没有流水时映射为「空」态,而不是空白成功态;
 * - 导出侧取数 `fetchAllFundsAudit`:按同一筛选循环翻页取满 `total`(跨 2 页),任一分页失败
 *   或取不全时抛出,绝不静默返回半份数据(任务 2.2「导出当前筛选结果」的取数口径)。
 *
 * 端点用模块替身(只替换 `acc.listFundsAudit`),查询层与请求态映射走真实实现。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { createQueryClient } from '../../../query'
import {
  FUNDS_AUDIT_EXPORT_PAGE_SIZE,
  FUNDS_AUDIT_PAGE_SIZE,
  fetchAllFundsAudit,
  useFundsAudit,
} from './data'
import type { FundsAuditFilters, FundsAuditFlow, FundsAuditFlowPage } from './data'

vi.mock('@minsheng/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@minsheng/api-client')>()
  return {
    ...actual,
    acc: { ...actual.acc, listFundsAudit: vi.fn() },
  }
})

// 必须在 vi.mock 之后取:拿到的是被替换后的 mock 函数
import { acc } from '@minsheng/api-client'

const listFundsAudit = vi.mocked(acc.listFundsAudit)

/** 契约同形流水:只给本层断言用到的字段 */
function makeFlow(overrides: Partial<FundsAuditFlow> = {}): FundsAuditFlow {
  return {
    flowId: 'flw_a1b2c3d4e5f6',
    type: 'SPLIT',
    direction: 'IN',
    amount: '3200.00',
    status: 'SUCCEEDED',
    occurredAt: '2026-11-15T02:30:00Z',
    reconcileStatus: 'RECONCILED',
    ...overrides,
  }
}

/** 批量流水:流水号带前缀,便于断言「第二批」是否真的取到 */
function makeFlows(count: number, prefix: string): FundsAuditFlow[] {
  return Array.from({ length: count }, (_value, index) =>
    makeFlow({ flowId: `${prefix}_${String(index + 1).padStart(3, '0')}` }),
  )
}

function pageOf(
  list: FundsAuditFlow[],
  total = list.length,
  page = 1,
  pageSize = FUNDS_AUDIT_PAGE_SIZE,
): FundsAuditFlowPage {
  return { list, total, page, pageSize }
}

/** 取数探针:把当前页码 / 状态 / 翻页动作暴露成可断言的 DOM */
function Probe({ filters }: { filters: FundsAuditFilters }) {
  const list = useFundsAudit(filters)
  return (
    <div>
      <p data-testid="page">{list.page}</p>
      <p data-testid="state">{list.state.status}</p>
      <button type="button" onClick={() => list.setPage(2)}>
        跳第 2 页
      </button>
    </div>
  )
}

function renderProbe(filters: FundsAuditFilters) {
  const client = createQueryClient({ retry: 0 })
  const view = render(
    <QueryClientProvider client={client}>
      <Probe filters={filters} />
    </QueryClientProvider>,
  )
  return {
    rerender: (next: FundsAuditFilters) =>
      view.rerender(
        <QueryClientProvider client={client}>
          <Probe filters={next} />
        </QueryClientProvider>,
      ),
  }
}

/** 最近一次端点调用的入参 */
function lastCall(): Record<string, unknown> {
  return listFundsAudit.mock.calls.at(-1)?.[0] as Record<string, unknown>
}

beforeEach(() => {
  listFundsAudit.mockReset()
  listFundsAudit.mockResolvedValue(pageOf([makeFlow()]))
})

afterEach(() => {
  cleanup()
})

describe('useFundsAudit · 契约参数(任务 2.1)', () => {
  it('page / pageSize 与三项筛选一起交给 ACC-17,参数名与契约一致', async () => {
    renderProbe({ from: '2026-11-01', to: '2026-11-20', reconcileStatus: 'PENDING' })

    await waitFor(() => expect(listFundsAudit).toHaveBeenCalled())
    expect(listFundsAudit.mock.calls[0][0]).toEqual({
      page: 1,
      pageSize: FUNDS_AUDIT_PAGE_SIZE,
      from: '2026-11-01',
      to: '2026-11-20',
      reconcileStatus: 'PENDING',
    })
  })

  it('筛选变化时页码归 1:第 2 页改筛选后只按第 1 页取新筛选', async () => {
    const view = renderProbe({ from: '2026-11-01' })
    await waitFor(() => expect(listFundsAudit).toHaveBeenCalledTimes(1))

    fireEvent.click(screen.getByRole('button', { name: '跳第 2 页' }))
    await waitFor(() => expect(lastCall().page).toBe(2))
    expect(lastCall().from).toBe('2026-11-01')

    view.rerender({ from: '2026-11-02' })
    await waitFor(() => expect(lastCall().from).toBe('2026-11-02'))

    expect(lastCall().page).toBe(1)
    // 不存在「新筛选 + 第 2 页」的过渡请求
    expect(
      listFundsAudit.mock.calls.filter(
        ([query]) => query?.from === '2026-11-02' && query?.page !== 1,
      ),
    ).toHaveLength(0)
    await waitFor(() => expect(screen.getByTestId('page').textContent).toBe('1'))
  })

  it('本页没有流水时映射为空态,不是空白成功态', async () => {
    listFundsAudit.mockResolvedValue(pageOf([], 0))
    renderProbe({})

    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('empty'))
  })
})

describe('fetchAllFundsAudit · 导出取「当前筛选的全部命中」(任务 2.2)', () => {
  /** 命中跨 2 页:第一页满 100 条,第二页 20 条 */
  const FIRST_PAGE = makeFlows(FUNDS_AUDIT_EXPORT_PAGE_SIZE, 'flw_p1')
  const SECOND_PAGE = makeFlows(20, 'flw_p2')
  const TOTAL = FIRST_PAGE.length + SECOND_PAGE.length

  beforeEach(() => {
    listFundsAudit.mockImplementation(async (query) => {
      const page = query?.page ?? 1
      return page === 1
        ? pageOf(FIRST_PAGE, TOTAL, 1, FUNDS_AUDIT_EXPORT_PAGE_SIZE)
        : pageOf(SECOND_PAGE, TOTAL, 2, FUNDS_AUDIT_EXPORT_PAGE_SIZE)
    })
  })

  it('循环翻页直到取满 total:第二批行进入结果,页大小取契约上限', async () => {
    const rows = await fetchAllFundsAudit(
      { from: '2026-11-01', to: '2026-11-20', reconcileStatus: 'PENDING' },
      createQueryClient({ retry: 0 }),
    )

    expect(rows).toHaveLength(TOTAL)
    expect(rows[0].flowId).toBe('flw_p1_001')
    // 第二批(第二页)的行确实取到了
    expect(rows.some((flow) => flow.flowId === 'flw_p2_001')).toBe(true)
    expect(rows[rows.length - 1].flowId).toBe('flw_p2_020')

    const calls = listFundsAudit.mock.calls.map(([query]) => query)
    expect(calls.map((query) => query?.page)).toEqual([1, 2])
    expect(calls[0]?.pageSize).toBe(FUNDS_AUDIT_EXPORT_PAGE_SIZE)
    expect(calls[0]?.from).toBe('2026-11-01')
    expect(calls[0]?.reconcileStatus).toBe('PENDING')
  })

  it('任一分页失败即抛出,不返回半份数据', async () => {
    listFundsAudit.mockImplementation(async (query) => {
      if ((query?.page ?? 1) === 1) {
        return pageOf(FIRST_PAGE, TOTAL, 1, FUNDS_AUDIT_EXPORT_PAGE_SIZE)
      }
      throw new Error('资金流水导出取数失败')
    })

    await expect(
      fetchAllFundsAudit({}, createQueryClient({ retry: 0 })),
    ).rejects.toThrow('资金流水导出取数失败')
  })

  it('服务端提前给空页但 total 更大(未取全)时抛出,不静默返回部分数据', async () => {
    listFundsAudit.mockImplementation(async (query) => {
      if ((query?.page ?? 1) === 1) {
        return pageOf(FIRST_PAGE, TOTAL, 1, FUNDS_AUDIT_EXPORT_PAGE_SIZE)
      }
      return pageOf([], TOTAL, 2, FUNDS_AUDIT_EXPORT_PAGE_SIZE)
    })

    await expect(fetchAllFundsAudit({}, createQueryClient({ retry: 0 }))).rejects.toThrow(
      '导出未取全',
    )
  })
})