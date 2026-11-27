/**
 * 信用总览页面用例(openspec 变更 add-supervise-pages · 任务 3.1 / 3.2)。
 *
 * 覆盖 spec「信用总览」的两个 Scenario:
 * - 「并发聚合不阻塞」:本页主体分数按 6 并发取回并渲染;同时挂起的 CRED-12 请求不超过 6 条;
 *   单个主体 reject 时只有该行进入错误态,其余行照常成功渲染,整页不升级为错误态;
 * - 「分档语义一致」:相邻边界分值(85 / 84)的两行跨档,且每行档位 / 文案与
 *   `@minsheng/shared` 的 `getCreditTier` + `@minsheng/ui` 的 `CREDIT_TIER_TONE` 一致
 *   —— 页面只消费统一映射,不在页面里自持阈值(任务 3.2 的验证口径)。
 *
 * 并发与降级用「延迟可控的端点替身」断言:`vi.mock('@minsheng/api-client')` 只替换
 * `cred.listMerchants` / `cred.getScores`,其余导出保持真实实现;每个用例独立
 * `createQueryClient({ retry: 0 })`,用例之间不共享缓存与重试计数。
 *
 * 文件后半段是聚合纯函数(aggregate.ts)的单元用例:空列表 / 限流 / 顺序 / 任意 reject 值 /
 * 同步 throw / 极端上限。页面用例与纯函数用例共用同一份实现,避免「页面过、聚合错」的盲区。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { ApiError } from '@minsheng/api-client'
import { CREDIT_TIER_TONE } from '@minsheng/ui'
import { getCreditTier } from '@minsheng/shared'
import { createQueryClient } from '../query/client'
import { aggregateScores, mapWithConcurrency } from '../features/supervise/credit/aggregate'
import { SuperviseCreditPage } from './SuperviseCreditPage'

vi.setConfig({ testTimeout: 20_000 })

// 只替换 cred 命名空间下的两个端点;ApiError 等保持真实实现
vi.mock('@minsheng/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@minsheng/api-client')>()
  return {
    ...actual,
    cred: {
      ...actual.cred,
      listMerchants: vi.fn(),
      getScores: vi.fn(),
    },
  }
})

// 必须放在 vi.mock 之后:拿到的是被替换后的 mock 函数
import { cred } from '@minsheng/api-client'

type MerchantPage = Awaited<ReturnType<typeof cred.listMerchants>>
type MerchantItem = NonNullable<MerchantPage['list']>[number]
type SubjectScore = Awaited<ReturnType<typeof cred.getScores>>

const listMerchants = vi.mocked(cred.listMerchants)
const getScores = vi.mocked(cred.getScores)

/** 构造一页主体:编号从 `start` 起,名称带 `*` 脱敏符(断言原样展示) */
function makeSubjects(start: number, count: number): MerchantItem[] {
  return Array.from({ length: count }, (_, offset) => ({
    merchantId: `m_${start + offset}`,
    name: `商户*${start + offset}`,
    category: '餐饮',
    creditScore: 90,
    reviewRate: 0.95,
  }))
}

/** 构造 CRED-02 分页出参(契约 PageResult 的四个字段都在) */
function makePage(
  list: readonly MerchantItem[],
  total: number = list.length,
  page = 1,
): MerchantPage {
  return { list: [...list], total, page, pageSize: 20 }
}

/** 构造 CRED-12 出参:两维构成与契约示例同形 */
function makeScore(subjectId: string, score: number): SubjectScore {
  return {
    subjectId,
    subjectType: 'MERCHANT',
    score,
    dims: [
      { name: '基础合规', weight: 0.6, score },
      { name: '经营行为', weight: 0.4, score },
    ],
    updatedAt: '2026-11-23T00:00:00Z',
  }
}

/** 行级单元格:加载 / 成功 / 失败都挂在这个节点上 */
const rowCell = (subjectId: string): HTMLElement =>
  screen.getByTestId(`supervise-credit-score-${subjectId}`)

/** 挂页面:页面不读路由参数,MemoryRouter 只为潜在的四态入口提供上下文 */
function renderPage(): void {
  render(
    <QueryClientProvider client={createQueryClient({ retry: 0 })}>
      <MemoryRouter>
        <SuperviseCreditPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  listMerchants.mockReset()
  getScores.mockReset()
  // 缺省:一页 12 个主体,分数全部成功
  listMerchants.mockResolvedValue(makePage(makeSubjects(1, 12)))
  getScores.mockImplementation(async (subjectId) => makeScore(subjectId, 90))
})

afterEach(cleanup)

describe('spec Scenario「并发聚合不阻塞」/ 任务 3.1', () => {
  it('当前页主体分数按 6 并发取回:同时挂起的请求不超过 6 条,全部行渲染为成功', async () => {
    const subjects = makeSubjects(1, 12)
    listMerchants.mockResolvedValue(makePage(subjects))

    // 可控放行的取数替身:不用真实定时器,由用例显式放行每一波,
    // 于是「同时挂起数」是确定值,也不依赖 waitFor 与真实计时器的调度关系
    let inFlight = 0
    let maxInFlight = 0
    interface PendingScore {
      readonly resolve: () => void
    }
    let pending: PendingScore[] = []
    getScores.mockImplementation(
      (subjectId) =>
        new Promise((resolve) => {
          inFlight += 1
          maxInFlight = Math.max(maxInFlight, inFlight)
          pending.push({
            resolve: () => {
              inFlight -= 1
              resolve(makeScore(subjectId, 90))
            },
          })
        }),
    )

    renderPage()

    // 第一波:6 条同时挂起,且在第一波放行前不会开第 7 条(限并发的直接证据)
    await waitFor(() => expect(pending).toHaveLength(6), { timeout: 5_000 })
    expect(getScores).toHaveBeenCalledTimes(6)
    await act(async () => {
      await Promise.resolve()
    })
    expect(getScores).toHaveBeenCalledTimes(6)

    // 放行第一波:完成后立刻补位第二波,同时挂起数仍不超过 6
    await act(async () => {
      const wave = pending
      pending = []
      wave.forEach((item) => item.resolve())
    })
    await waitFor(() => expect(pending).toHaveLength(6), { timeout: 5_000 })
    expect(getScores).toHaveBeenCalledTimes(12)
    expect(maxInFlight).toBe(6)

    // 放行第二波:全部行渲染为成功
    await act(async () => {
      const wave = pending
      pending = []
      wave.forEach((item) => item.resolve())
    })

    for (const subject of subjects) {
      await waitFor(
        () => expect(rowCell(subject.merchantId).dataset.state).toBe('success'),
        { timeout: 5_000 },
      )
      expect(within(rowCell(subject.merchantId)).getByText('90')).toBeTruthy()
    }

    // design D2 的 6:断言字面量而不是读实现常量,否则实现把上限改成 1 也能过
    expect(maxInFlight).toBe(6)
    expect(getScores).toHaveBeenCalledTimes(subjects.length)
  }, 20_000)

  it('单条失败只让该行进入错误态:原因与 traceId 可追溯,其余行正常,整页不被拦截', async () => {
    const subjects = makeSubjects(1, 6)
    listMerchants.mockResolvedValue(makePage(subjects))
    const failingId = subjects[2].merchantId

    getScores.mockImplementation(async (subjectId) => {
      if (subjectId === failingId) {
        throw new ApiError('信用分服务暂时不可用', {
          kind: 'http',
          status: 503,
          traceId: 'trace-cred-503',
        })
      }
      return makeScore(subjectId, 90)
    })

    renderPage()

    // 先等逐主体取数全部落地,再断言行级状态:行节点会随状态从 span 换成 div,
    // 断言前必须重新按 subjectId 取当前节点,不能持有加载态的旧节点
    await waitFor(() => expect(getScores).toHaveBeenCalledTimes(subjects.length), {
      timeout: 5_000,
    })

    // 失败行:错误态 + 服务端原因 + traceId,不静默吞掉
    await waitFor(() => expect(rowCell(failingId).dataset.state).toBe('error'), {
      timeout: 5_000,
    })
    const failedCell = rowCell(failingId)
    expect(failedCell.getAttribute('role')).toBe('alert')
    expect(within(failedCell).getByText(/信用分服务暂时不可用/)).toBeTruthy()
    expect(within(failedCell).getByText(/trace-cred-503/)).toBeTruthy()
    // 对照:http 503 仍走既有错误态,不是受限表达(判定依据只有 kind === 'forbidden')
    expect(within(failedCell).queryByTestId('supervise-restricted')).toBeNull()

    // 其余行照常成功渲染(逐行断言,证明单条失败没有拖垮整页)
    for (const subject of subjects.filter((item) => item.merchantId !== failingId)) {
      await waitFor(() => expect(rowCell(subject.merchantId).dataset.state).toBe('success'), {
        timeout: 5_000,
      })
      expect(within(rowCell(subject.merchantId)).getByText('90')).toBeTruthy()
    }

    // 整页仍是成功态:单条失败没有升级成页面级错误 / 整页拦截
    expect(screen.getByTestId('supervise-credit-list').dataset.state).toBe('success')
    expect(screen.getByTestId('supervise-credit-page')).toBeTruthy()
  }, 20_000)

  it('按页聚合:翻到第 2 页只为第 2 页的主体发 CRED-12,顺序与本页清单一致', async () => {
    const pageOne = makeSubjects(1, 20)
    const pageTwo = makeSubjects(21, 5)
    listMerchants.mockImplementation(async (query) =>
      (query?.page ?? 1) === 1 ? makePage(pageOne, 25, 1) : makePage(pageTwo, 25, 2),
    )

    renderPage()

    // 首屏只聚合一页:20 条 CRED-12,且全部对应第 1 页主体
    await waitFor(() => expect(getScores).toHaveBeenCalledTimes(20), { timeout: 5_000 })
    expect(getScores.mock.calls.map(([subjectId]) => subjectId)).toEqual(
      pageOne.map((subject) => subject.merchantId),
    )

    fireEvent.click(screen.getByTitle('2'))

    // 第 2 页:查询层带 page=2,聚合只取第 2 页的 5 个主体
    await waitFor(() => expect(getScores).toHaveBeenCalledTimes(25), { timeout: 5_000 })
    const lastListQuery = listMerchants.mock.calls[listMerchants.mock.calls.length - 1]
    expect(lastListQuery?.[0]).toMatchObject({ page: 2, pageSize: 20 })
    expect(getScores.mock.calls.slice(20).map(([subjectId]) => subjectId)).toEqual(
      pageTwo.map((subject) => subject.merchantId),
    )
    for (const subject of pageTwo) {
      await waitFor(() => expect(rowCell(subject.merchantId).dataset.state).toBe('success'), {
        timeout: 5_000,
      })
    }
  }, 20_000)
})

describe('spec Scenario「分档语义一致」/ 任务 3.2', () => {
  it('相邻边界分值(85 / 84)跨档,且档位与文案取自统一映射', async () => {
    const [aboveSubject, belowSubject] = makeSubjects(1, 2)
    const aboveId = 'm_above'
    const belowId = 'm_below'
    listMerchants.mockResolvedValue(
      makePage([
        { ...aboveSubject, merchantId: aboveId, name: '商户*上界' },
        { ...belowSubject, merchantId: belowId, name: '商户*下界' },
      ]),
    )

    // 输入分值写在本用例里(85 / 84 是紧贴档位边界的一对),期望值不抄实现常量:
    // 档位一律经 shared 的统一函数现取,文案一律经 ui 的档位映射现取
    getScores.mockImplementation(async (subjectId) =>
      makeScore(subjectId, subjectId === aboveId ? 85 : 84),
    )

    renderPage()

    // 先等两条逐主体取数落地,再按 subjectId 重新取行节点(状态切换会替换节点)
    await waitFor(() => expect(getScores).toHaveBeenCalledTimes(2), { timeout: 5_000 })
    await waitFor(() => expect(rowCell(aboveId).dataset.state).toBe('success'), {
      timeout: 5_000,
    })
    await waitFor(() => expect(rowCell(belowId).dataset.state).toBe('success'), {
      timeout: 5_000,
    })

    const above = within(rowCell(aboveId)).getByTestId('credit-score')
    const below = within(rowCell(belowId)).getByTestId('credit-score')

    // 跨档:紧邻边界两侧的分值 MUST 落在不同档,证明分档确实由统一阈值判定
    expect(above.dataset.tier).not.toBe(below.dataset.tier)

    // 每一行的档位 / 文案 = shared 定档 + ui 档位映射现行给出的值(页面不自定义阈值)
    for (const [score, node] of [
      [85, above],
      [84, below],
    ] as const) {
      const tier = getCreditTier(score)
      expect(node.dataset.tier).toBe(tier)
      expect(within(node).getByText(CREDIT_TIER_TONE[tier].label)).toBeTruthy()
    }
  }, 20_000)
})

describe('任务 5.1 · 数据级受限与服务端拒绝可追溯(spec「监管越权分层与整页拦截分离」)', () => {
  it('单主体 forbidden:该行呈受限表达(原因 + traceId),其余行 success,列表区域仍 success', async () => {
    const subjects = makeSubjects(1, 4)
    listMerchants.mockResolvedValue(makePage(subjects))
    const restrictedId = subjects[1].merchantId
    const otherIds = subjects
      .filter((subject) => subject.merchantId !== restrictedId)
      .map((subject) => subject.merchantId)

    getScores.mockImplementation(async (subjectId) => {
      if (subjectId === restrictedId) {
        throw new ApiError('该主体信用分属受限数据', {
          kind: 'forbidden',
          code: 2002,
          status: 403,
          traceId: 'trace-credit-forbidden',
        })
      }
      return makeScore(subjectId, 90)
    })

    renderPage()

    // 该行:受限表达而不是 error;原因与 traceId 原值可见
    await waitFor(() => expect(rowCell(restrictedId).dataset.state).toBe('restricted'), {
      timeout: 5_000,
    })
    const restrictedCell = rowCell(restrictedId)
    expect(within(restrictedCell).getByTestId('supervise-restricted').getAttribute('role')).toBe(
      'note',
    )
    expect(within(restrictedCell).getByText(/该主体信用分属受限数据/)).toBeTruthy()
    expect(
      within(restrictedCell).getByTestId('supervise-restricted-trace-id').textContent,
    ).toBe('trace-credit-forbidden')
    expect(within(restrictedCell).queryByText('信用分加载失败')).toBeNull()

    // 其余行照常成功:单条受限没有拖垮整页
    for (const subjectId of otherIds) {
      await waitFor(() => expect(rowCell(subjectId).dataset.state).toBe('success'), {
        timeout: 5_000,
      })
      expect(within(rowCell(subjectId)).getByText('90')).toBeTruthy()
    }

    // 列表区域仍是成功态;页面标题仍在,不是整页无权限态
    expect(screen.getByTestId('supervise-credit-list').dataset.state).toBe('success')
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('信用总览')
    expect(screen.queryByText('无权限')).toBeNull()
  }, 20_000)

  it('列表请求 forbidden:只把列表区域换成受限表达,页面标题仍在,不整页拦截', async () => {
    listMerchants.mockRejectedValue(
      new ApiError('无权查看主体清单', {
        kind: 'forbidden',
        code: 2002,
        status: 403,
        traceId: 'trace-credit-list',
      }),
    )

    renderPage()

    await waitFor(
      () => expect(screen.getByTestId('supervise-credit-list').dataset.state).toBe('forbidden'),
      { timeout: 5_000 },
    )

    const region = screen.getByTestId('supervise-credit-list')
    const notice = within(region).getByTestId('supervise-restricted')
    expect(within(notice).getByText(/无权查看主体清单/)).toBeTruthy()
    expect(within(notice).getByTestId('supervise-restricted-trace-id').textContent).toBe(
      'trace-credit-list',
    )
    // 页头仍在(PageLayout 的唯一 h1),没有整页无权限态
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('信用总览')
    expect(screen.queryByText('无权限')).toBeNull()
    // 受限态不按有数据渲染
    expect(screen.queryByTestId('supervise-credit-pagination')).toBeNull()
  }, 20_000)
})

describe('任务 3.1 聚合纯函数(限并发 / 降级 / 顺序)', () => {
  /**
   * 跑一组可控延迟的聚合,返回观测到的最大同时挂起数。
   * 延迟数组的下标即主体编号后缀,便于让不同条按不同顺序完成。
   */
  async function maxConcurrencyWithDelays(
    delays: readonly number[],
    limit?: number,
  ): Promise<number> {
    let inFlight = 0
    let maxInFlight = 0
    const ids = delays.map((_, index) => `m_${index}`)

    await aggregateScores(
      ids,
      async (subjectId) => {
        inFlight += 1
        maxInFlight = Math.max(maxInFlight, inFlight)
        try {
          const index = Number(subjectId.slice(2))
          await new Promise((resolve) => setTimeout(resolve, delays[index]))
          return makeScore(subjectId, 90)
        } finally {
          inFlight -= 1
        }
      },
      limit,
    )

    return maxInFlight
  }

  it('空主体列表不发请求,直接返回空结果', async () => {
    const loadScore = vi.fn(async (subjectId: string) => makeScore(subjectId, 90))
    await expect(aggregateScores([], loadScore)).resolves.toEqual([])
    expect(loadScore).not.toHaveBeenCalled()
  })

  it('限并发生效:12 条最多 6 条同时挂起,结果顺序与入参一致', async () => {
    const subjects = makeSubjects(1, 12)
    const ids = subjects.map((subject) => subject.merchantId)
    let inFlight = 0
    let maxInFlight = 0

    const outcomes = await aggregateScores(ids, async (subjectId) => {
      inFlight += 1
      maxInFlight = Math.max(maxInFlight, inFlight)
      try {
        await new Promise((resolve) => setTimeout(resolve, 2))
        return makeScore(subjectId, 90)
      } finally {
        inFlight -= 1
      }
    })

    expect(maxInFlight).toBe(6)
    expect(outcomes.map((outcome) => outcome.subjectId)).toEqual(ids)
    expect(outcomes.every((outcome) => outcome.status === 'success')).toBe(true)
  })

  it('单条 reject 只影响该条:其余条成功,失败带原始 ApiError', async () => {
    const failure = new ApiError('对象不存在', { kind: 'business', code: 3006 })
    const outcomes = await aggregateScores(['m_1', 'm_2', 'm_3'], async (subjectId) => {
      if (subjectId === 'm_2') throw failure
      return makeScore(subjectId, 90)
    })

    expect(outcomes.map((outcome) => outcome.status)).toEqual(['success', 'error', 'success'])
    const failed = outcomes[1]
    expect(failed.status).toBe('error')
    if (failed.status === 'error') {
      expect(failed.error).toBe(failure)
    }
  })

  it('任意 reject 值与同步 throw 都归一为该行的错误,不让聚合整体 reject', async () => {
    const fromString = await aggregateScores(['m_1'], async () => Promise.reject('boom'))
    expect(fromString[0].status).toBe('error')
    if (fromString[0].status === 'error') {
      expect(fromString[0].error.message).toBe('boom')
    }

    const fromSyncThrow = await aggregateScores(['m_2'], (): Promise<SubjectScore> => {
      throw new Error('同步失败')
    })
    expect(fromSyncThrow[0].status).toBe('error')
    if (fromSyncThrow[0].status === 'error') {
      expect(fromSyncThrow[0].error.message).toBe('同步失败')
    }
  })

  it('并发上限大于条数时全部并发;非有限上限按全部并发;上限 0 退化为串行', async () => {
    expect(await maxConcurrencyWithDelays([3, 1, 2], 10)).toBe(3)
    expect(await maxConcurrencyWithDelays([3, 1, 2], Number.POSITIVE_INFINITY)).toBe(3)
    expect(await maxConcurrencyWithDelays([1, 1, 1], 0)).toBe(1)
  })

  it('mapWithConcurrency 按输入顺序回填结果', async () => {
    const results = await mapWithConcurrency(['a', 'b', 'c'], 2, async (item) => {
      await new Promise((resolve) => setTimeout(resolve, item === 'a' ? 5 : 1))
      return item.toUpperCase()
    })
    expect(results).toEqual(['A', 'B', 'C'])
  })
})