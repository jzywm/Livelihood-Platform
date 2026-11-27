/**
 * 监管端工作台四卡计数取数层用例 —— openspec 变更 `add-supervise-workbench-page` · 任务 1.1；
 * 对应 spec Requirement「计数与落地页同一口径」「单指标失败只降级该卡」、design.md D2 / D3。
 *
 * 断言口径（逐条对应任务书）：
 * 1. **四路端点与参数逐字一致**：`vi.mock('@minsheng/api-client')` 拦下四个端点函数，
 *    断言调用次数为 1 且入参与 design D3 表完全相等（`page: 1, pageSize: 1` + 该卡的筛选值），
 *    `toHaveBeenCalledWith` 的对象全等比较同时证明「没有多传参数」；
 * 2. **`pageSize` 恒为 1**：逐条检查四个替身的每次调用参数，`page` / `pageSize` 只能是 1，
 *    指标值只来自响应体的 `total`（不拿当前页条数冒充总数）；
 * 3. **四路各自独立**：资金流水一路 reject 时，其余三卡仍 success 且带计数；
 * 4. **重试只重发该路**：点资金待对账卡的重试后，只有 ACC-17 替身被再次调用，
 *    其余三个替身调用次数不变，且该卡从错误态恢复；
 * 5. **四路全无权限**：四段状态各自为 `forbidden`，没有任何一路把其余三路取消
 *    （页面级无权限结论与返回入口属任务 2.3，不在本文件断言）。
 *
 * 端点替身经 `vi.mock` 注入，不起 Service Worker、不发网络请求；
 * 查询键另有一条断言「四条键互不相同且都由已登记的端点键根派生」，锁定「不新增查询键」。
 */
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { ApiError, acc as accApi, cred as credApi } from '@minsheng/api-client'
import type { acc, cred } from '@minsheng/api-client/src/generated'
import { createQueryClient } from '../../../query/client'
import { queryKeys, withQueryParams } from '../../../query'
import {
  DEFAULT_WORKBENCH_LOADERS,
  EXPIRING_CERT_STATUS,
  PENDING_RECONCILE_STATUS,
  expiringCertsCountKey,
  loadExpiringCertsCount,
  loadPendingReconcileCount,
  loadRankingEntriesCount,
  loadTrustedSubjectsCount,
  pendingReconcileCountKey,
  rankingEntriesCountKey,
  trustedSubjectsCountKey,
  useWorkbenchMetrics,
} from './data'
import type { WorkbenchLoaders } from './data'

vi.mock('@minsheng/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@minsheng/api-client')>()
  return {
    ...actual,
    cred: {
      ...actual.cred,
      listMerchants: vi.fn(),
      listMerchantsAudit: vi.fn(),
      listRedblack: vi.fn(),
    },
    acc: {
      ...actual.acc,
      listFundsAudit: vi.fn(),
    },
  }
})

/** 证照临期卡样本：计数探针只取 1 条，`list` 为空、`total` 才是指标值 */
const expiringPage: cred.components['schemas']['MerchantAuditPage'] = {
  list: [],
  total: 2,
  page: 1,
  pageSize: 1,
}

/** 受信主体卡样本 */
const trustedPage: cred.components['schemas']['MerchantPage'] = {
  list: [],
  total: 9,
  page: 1,
  pageSize: 1,
}

/** 资金待对账卡样本 */
const reconcilePage: acc.components['schemas']['FundsAuditFlowPage'] = {
  list: [],
  total: 5,
  page: 1,
  pageSize: 1,
}

/** 榜单条目卡样本 */
const rankingPage: cred.components['schemas']['RedBlackPage'] = {
  list: [],
  total: 12,
  page: 1,
  pageSize: 1,
}

/** 四路全部成功：用于「单路失败」用例的对照组 */
const resolveAll = (): void => {
  vi.mocked(credApi.listMerchantsAudit).mockResolvedValue(expiringPage)
  vi.mocked(credApi.listMerchants).mockResolvedValue(trustedPage)
  vi.mocked(accApi.listFundsAudit).mockResolvedValue(reconcilePage)
  vi.mocked(credApi.listRedblack).mockResolvedValue(rankingPage)
}

beforeEach(() => {
  vi.mocked(credApi.listMerchantsAudit).mockReset()
  vi.mocked(credApi.listMerchants).mockReset()
  vi.mocked(accApi.listFundsAudit).mockReset()
  vi.mocked(credApi.listRedblack).mockReset()
})

afterEach(() => {
  cleanup()
})

describe('四路计数的端点与参数（design D3 逐行一致）', () => {
  it('证照临期：CRED-3，page=1&pageSize=1&certStatus=EXPIRING，指标取 total', async () => {
    vi.mocked(credApi.listMerchantsAudit).mockResolvedValue(expiringPage)

    await expect(loadExpiringCertsCount()).resolves.toBe(2)
    expect(credApi.listMerchantsAudit).toHaveBeenCalledTimes(1)
    expect(credApi.listMerchantsAudit).toHaveBeenCalledWith({
      page: 1,
      pageSize: 1,
      certStatus: 'EXPIRING',
    })
  })

  it('受信主体：CRED-2，page=1&pageSize=1，指标取 total', async () => {
    vi.mocked(credApi.listMerchants).mockResolvedValue(trustedPage)

    await expect(loadTrustedSubjectsCount()).resolves.toBe(9)
    expect(credApi.listMerchants).toHaveBeenCalledTimes(1)
    expect(credApi.listMerchants).toHaveBeenCalledWith({ page: 1, pageSize: 1 })
  })

  it('资金待对账：ACC-17，page=1&pageSize=1&reconcileStatus=PENDING，指标取 total', async () => {
    vi.mocked(accApi.listFundsAudit).mockResolvedValue(reconcilePage)

    await expect(loadPendingReconcileCount()).resolves.toBe(5)
    expect(accApi.listFundsAudit).toHaveBeenCalledTimes(1)
    expect(accApi.listFundsAudit).toHaveBeenCalledWith({
      page: 1,
      pageSize: 1,
      reconcileStatus: 'PENDING',
    })
  })

  it('榜单条目：CRED-14，page=1&pageSize=1，指标取 total', async () => {
    vi.mocked(credApi.listRedblack).mockResolvedValue(rankingPage)

    await expect(loadRankingEntriesCount()).resolves.toBe(12)
    expect(credApi.listRedblack).toHaveBeenCalledTimes(1)
    expect(credApi.listRedblack).toHaveBeenCalledWith({ page: 1, pageSize: 1 })
  })

  /**
   * D3 表里的筛选值是唯一定档：证照卡只认契约 `CertStatus.EXPIRING`，资金卡只认
   * `reconcileStatus.PENDING`；改口径只能改常量，不能在这里悄悄加参数。
   */
  it('D3 筛选值取自契约枚举常量，不被改写', () => {
    expect(EXPIRING_CERT_STATUS).toBe('EXPIRING')
    expect(PENDING_RECONCILE_STATUS).toBe('PENDING')
  })

  it('四路参数里 page 与 pageSize 恒为 1，且每条 loader 只发一次', async () => {
    resolveAll()

    await loadExpiringCertsCount()
    await loadTrustedSubjectsCount()
    await loadPendingReconcileCount()
    await loadRankingEntriesCount()

    const calls = [
      ...vi.mocked(credApi.listMerchantsAudit).mock.calls,
      ...vi.mocked(credApi.listMerchants).mock.calls,
      ...vi.mocked(accApi.listFundsAudit).mock.calls,
      ...vi.mocked(credApi.listRedblack).mock.calls,
    ]
    expect(calls).toHaveLength(4)
    for (const [query] of calls) {
      // 参数缺省即未传 → 视为不满足「page=1&pageSize=1」，故用可选链断言为 1
      expect(query?.page).toBe(1)
      expect(query?.pageSize).toBe(1)
    }
  })
})

describe('查询键：四条各自独立，且不新增键', () => {
  /**
   * 四个键根都已登记在 `query/keys.ts`（CRED-3 / CRED-2 / ACC-17 / CRED-14），
   * 本层只把参数并进键：重复登记键会让同端点出现两份缓存，也会打破 keys.test.ts 的覆盖断言。
   */
  it('四条键由已登记的端点键根 + D3 参数派生', () => {
    expect(expiringCertsCountKey).toEqual(
      withQueryParams(queryKeys.cred.listMerchantsAudit, {
        page: 1,
        pageSize: 1,
        certStatus: 'EXPIRING',
      }),
    )
    expect(trustedSubjectsCountKey).toEqual(
      withQueryParams(queryKeys.cred.listMerchants, { page: 1, pageSize: 1 }),
    )
    expect(pendingReconcileCountKey).toEqual(
      withQueryParams(queryKeys.acc.listFundsAudit, {
        page: 1,
        pageSize: 1,
        reconcileStatus: 'PENDING',
      }),
    )
    expect(rankingEntriesCountKey).toEqual(
      withQueryParams(queryKeys.cred.listRedblack, { page: 1, pageSize: 1 }),
    )
  })

  it('四条键两两不同：一张卡的缓存不会被另一张卡命中', () => {
    const keys = [
      expiringCertsCountKey,
      trustedSubjectsCountKey,
      pendingReconcileCountKey,
      rankingEntriesCountKey,
    ].map((key) => JSON.stringify(key))
    expect(new Set(keys).size).toBe(4)
  })
})

/** 探针渲染的观测快照：四段状态 + 四段计数（错误态为 null） */
interface ProbeSnapshot {
  readonly statuses: Readonly<Record<string, string>>
  readonly counts: Readonly<Record<string, number | null>>
}

/**
 * 探针组件：把 `useWorkbenchMetrics()` 的四段状态与计数原样打印，
 * 并给每段挂一个只调自己 `retry()` 的按钮——用于证明「重试只重取该卡」。
 */
function MetricProbe({ loaders }: { loaders: WorkbenchLoaders }) {
  const metrics = useWorkbenchMetrics(loaders)
  const snapshot: ProbeSnapshot = {
    statuses: {
      expiringCerts: metrics.expiringCerts.state.status,
      trustedSubjects: metrics.trustedSubjects.state.status,
      pendingReconcile: metrics.pendingReconcile.state.status,
      rankingEntries: metrics.rankingEntries.state.status,
    },
    counts: {
      expiringCerts: metrics.expiringCerts.data ?? null,
      trustedSubjects: metrics.trustedSubjects.data ?? null,
      pendingReconcile: metrics.pendingReconcile.data ?? null,
      rankingEntries: metrics.rankingEntries.data ?? null,
    },
  }

  const retryButton = (testId: string, label: string, onClick: () => void) =>
    createElement('button', { type: 'button', 'data-testid': testId, onClick }, label)

  return createElement(
    'div',
    null,
    createElement('pre', { 'data-testid': 'metrics' }, JSON.stringify(snapshot)),
    retryButton('retry-expiringCerts', '重试证照临期', metrics.expiringCerts.retry),
    retryButton('retry-trustedSubjects', '重试受信主体', metrics.trustedSubjects.retry),
    retryButton('retry-pendingReconcile', '重试资金待对账', metrics.pendingReconcile.retry),
    retryButton('retry-rankingEntries', '重试榜单条目', metrics.rankingEntries.retry),
  )
}

/** 渲染探针：查询客户端关掉自动重试，失败一次就进入错误态 */
function renderProbe(loaders: WorkbenchLoaders = DEFAULT_WORKBENCH_LOADERS): void {
  render(
    createElement(
      QueryClientProvider,
      { client: createQueryClient({ retry: 0 }) },
      createElement(MetricProbe, { loaders }),
    ),
  )
}

/** 读取当前四段状态与计数 */
function readProbe(): ProbeSnapshot {
  const text = screen.getByTestId('metrics').textContent ?? '{}'
  return JSON.parse(text) as ProbeSnapshot
}

describe('四路查询各自独立（spec「单指标失败只降级该卡」）', () => {
  it('四路并行取数：四条查询各自成功并带回自己的计数', async () => {
    resolveAll()
    renderProbe()

    await waitFor(() => {
      expect(readProbe()).toEqual({
        statuses: {
          expiringCerts: 'success',
          trustedSubjects: 'success',
          pendingReconcile: 'success',
          rankingEntries: 'success',
        },
        counts: { expiringCerts: 2, trustedSubjects: 9, pendingReconcile: 5, rankingEntries: 12 },
      })
    })
    // 四路各自发一次，互不等待
    expect(credApi.listMerchantsAudit).toHaveBeenCalledTimes(1)
    expect(credApi.listMerchants).toHaveBeenCalledTimes(1)
    expect(accApi.listFundsAudit).toHaveBeenCalledTimes(1)
    expect(credApi.listRedblack).toHaveBeenCalledTimes(1)
  })

  it('资金流水一路 reject：其余三卡仍显示计数，失败卡只降级自己', async () => {
    resolveAll()
    vi.mocked(accApi.listFundsAudit).mockRejectedValue(
      new ApiError('资金服务暂时不可用', { kind: 'http', status: 503 }),
    )
    renderProbe()

    await waitFor(() => {
      expect(readProbe()).toEqual({
        statuses: {
          expiringCerts: 'success',
          trustedSubjects: 'success',
          pendingReconcile: 'error',
          rankingEntries: 'success',
        },
        counts: { expiringCerts: 2, trustedSubjects: 9, pendingReconcile: null, rankingEntries: 12 },
      })
    })
  })

  it('点资金卡重试：只重发 ACC-17 这一路，其余三路调用次数不变且该卡恢复', async () => {
    resolveAll()
    vi.mocked(accApi.listFundsAudit)
      .mockRejectedValueOnce(new ApiError('资金服务暂时不可用', { kind: 'http', status: 503 }))
      .mockResolvedValue(reconcilePage)
    renderProbe()

    await waitFor(() => {
      expect(readProbe().statuses.pendingReconcile).toBe('error')
    })

    fireEvent.click(screen.getByTestId('retry-pendingReconcile'))

    await waitFor(() => {
      expect(readProbe()).toEqual({
        statuses: {
          expiringCerts: 'success',
          trustedSubjects: 'success',
          pendingReconcile: 'success',
          rankingEntries: 'success',
        },
        counts: { expiringCerts: 2, trustedSubjects: 9, pendingReconcile: 5, rankingEntries: 12 },
      })
    })
    // 重试只落在该卡：其余三路各仍是 1 次，资金一路 2 次（首查 + 重试）
    expect(accApi.listFundsAudit).toHaveBeenCalledTimes(2)
    expect(credApi.listMerchantsAudit).toHaveBeenCalledTimes(1)
    expect(credApi.listMerchants).toHaveBeenCalledTimes(1)
    expect(credApi.listRedblack).toHaveBeenCalledTimes(1)
  })

  /**
   * spec「Scenario: 全部无权限」的数据层一半：四路各自进入 `forbidden`，
   * 没有任何一路把其余三路取消（页面级无权限结论与返回入口由任务 2.3 断言）。
   */
  it('四路均无权限（2002）：四段状态各自为 forbidden，互不取消', async () => {
    const forbidden = () =>
      new ApiError('无权限访问该资源', { kind: 'forbidden', code: 2002 })
    vi.mocked(credApi.listMerchantsAudit).mockRejectedValue(forbidden())
    vi.mocked(credApi.listMerchants).mockRejectedValue(forbidden())
    vi.mocked(accApi.listFundsAudit).mockRejectedValue(forbidden())
    vi.mocked(credApi.listRedblack).mockRejectedValue(forbidden())
    renderProbe()

    await waitFor(() => {
      expect(readProbe()).toEqual({
        statuses: {
          expiringCerts: 'forbidden',
          trustedSubjects: 'forbidden',
          pendingReconcile: 'forbidden',
          rankingEntries: 'forbidden',
        },
        counts: {
          expiringCerts: null,
          trustedSubjects: null,
          pendingReconcile: null,
          rankingEntries: null,
        },
      })
    })
    // 四路都真正发出过请求：无权限不是「没发请求」也不是「被别的失败取消」
    expect(credApi.listMerchantsAudit).toHaveBeenCalledTimes(1)
    expect(credApi.listMerchants).toHaveBeenCalledTimes(1)
    expect(accApi.listFundsAudit).toHaveBeenCalledTimes(1)
    expect(credApi.listRedblack).toHaveBeenCalledTimes(1)
  })
})