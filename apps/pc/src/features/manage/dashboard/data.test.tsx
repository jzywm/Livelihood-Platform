/**
 * 工作台四路取数用例(openspec 变更 add-manage-backoffice-pages · 任务 4.1;
 * design.md D3「指标并行取、单卡降级」)。
 *
 * 断言点:
 * - 四条查询**并行发起**:四个取数函数在同一渲染帧内各调用一次,任何一个都不等前一个完成;
 * - **单指标失败只影响自己**:待发货拒绝时,其余三个查询仍是 success;
 * - 证照查询的前置条件:`merchantId` 为空时 `enabled: false`,端点函数零调用;
 *   非空时原样透传该编号(不把别的标识冒充商户编号)。
 *
 * 取数函数经 `DashboardLoaders` 注入,不起 Service Worker、不依赖网络;
 * 生产分支的端点函数在 `data.ts` 里一一对应,由 typecheck 保证形状。
 */
import { createElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { ApiError } from '@minsheng/api-client'
import { createQueryClient } from '../../../query/client'
import { useDashboardMetrics } from './data'
import type { DashboardLoaders } from './data'
import type { MerchantArchiveDetail, MyCreditScore } from './metricModel'

/** 一店一档样本(信用分 92,执照到期日不参与本文件断言) */
const archive = (): MerchantArchiveDetail => ({
  archive: {
    merchantId: 'm_1',
    name: '张*农资',
    category: '农资',
    creditScore: 92,
    license: { validTo: '2028-12-31' },
  },
})

/** 我的信用分样本 */
const score = (): MyCreditScore => ({
  subjectId: 'm_1',
  subjectType: 'MERCHANT',
  score: 92,
  dims: [{ name: '基础合规', weight: 1, score: 92 }],
  updatedAt: '2026-11-23T00:00:00Z',
})

/** 可控 Promise:用于证明四条查询各自在途、互不等待 */
interface Deferred<T> {
  readonly promise: Promise<T>
  readonly resolve: (value: T) => void
  readonly reject: (reason?: unknown) => void
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

/** 缺省成功的四路取数;单项用 overrides 替换 */
function makeLoaders(overrides: Partial<DashboardLoaders> = {}): DashboardLoaders {
  return {
    loadPendingShipmentCount: async () => 3,
    loadPendingAcceptanceCount: async () => 2,
    loadLicenseArchive: async () => archive(),
    loadCreditScore: async () => score(),
    ...overrides,
  }
}

/** 探针:把四个 RequestState 的 status 原样打印,便于逐项断言 */
function MetricProbe({
  loaders,
  merchantId = 'm_1',
}: {
  loaders: DashboardLoaders
  merchantId?: string
}) {
  const metrics = useDashboardMetrics({ merchantId }, loaders)
  const statuses = {
    pendingShipment: metrics.pendingShipment.state.status,
    pendingAcceptance: metrics.pendingAcceptance.state.status,
    license: metrics.licenseArchive.state.status,
    credit: metrics.creditScore.state.status,
  }
  return <pre data-testid="metric-statuses">{JSON.stringify(statuses)}</pre>
}

function renderProbe(loaders: DashboardLoaders, merchantId = 'm_1'): void {
  render(
    <QueryClientProvider client={createQueryClient({ retry: 0 })}>
      {createElement(MetricProbe, { loaders, merchantId })}
    </QueryClientProvider>,
  )
}

/** 读取四个查询的当前状态 */
function readStatuses(): Record<string, string> {
  const text = screen.getByTestId('metric-statuses').textContent ?? '{}'
  return JSON.parse(text) as Record<string, string>
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('工作台四路取数(tasks 4.1;design D3)', () => {
  it('四条查询并行发起:四个取数函数在同一帧内各调用一次,互不等待', async () => {
    const shipment = deferred<number>()
    const acceptance = deferred<number>()
    const license = deferred<MerchantArchiveDetail>()
    const credit = deferred<MyCreditScore>()

    const spies = {
      shipment: vi.fn(() => shipment.promise),
      acceptance: vi.fn(() => acceptance.promise),
      license: vi.fn(() => license.promise),
      credit: vi.fn(() => credit.promise),
    }

    renderProbe({
      loadPendingShipmentCount: spies.shipment,
      loadPendingAcceptanceCount: spies.acceptance,
      loadLicenseArchive: spies.license,
      loadCreditScore: spies.credit,
    })

    // 四个查询函数都被调用时,四份 Promise 还都没结算 → 四条请求确实同时在途
    await waitFor(() => {
      expect(spies.shipment).toHaveBeenCalledTimes(1)
      expect(spies.acceptance).toHaveBeenCalledTimes(1)
      expect(spies.license).toHaveBeenCalledTimes(1)
      expect(spies.credit).toHaveBeenCalledTimes(1)
    })
    expect(readStatuses()).toEqual({
      pendingShipment: 'loading',
      pendingAcceptance: 'loading',
      license: 'loading',
      credit: 'loading',
    })

    shipment.resolve(3)
    acceptance.resolve(2)
    license.resolve(archive())
    credit.resolve(score())

    await waitFor(() => {
      expect(readStatuses()).toEqual({
        pendingShipment: 'success',
        pendingAcceptance: 'success',
        license: 'success',
        credit: 'success',
      })
    })
  })

  it('单指标失败只降级自己:待发货 error,其余三项 success', async () => {
    const failure = new ApiError('订单服务暂时不可用', { kind: 'http', status: 503 })
    renderProbe(
      makeLoaders({
        loadPendingShipmentCount: () => Promise.reject(failure),
      }),
    )

    await waitFor(() => {
      expect(readStatuses()).toEqual({
        pendingShipment: 'error',
        pendingAcceptance: 'success',
        license: 'success',
        credit: 'success',
      })
    })
  })

  it('merchantId 为空时证照查询不发请求,其余三路照常取数', async () => {
    const licenseLoader = vi.fn(async () => archive())
    renderProbe(makeLoaders({ loadLicenseArchive: licenseLoader }), '')

    await waitFor(() => {
      expect(readStatuses().pendingShipment).toBe('success')
      expect(readStatuses().pendingAcceptance).toBe('success')
      expect(readStatuses().credit).toBe('success')
    })
    // enabled:false 时 TanStack 停在 loading,但端点函数零调用(不发必然 3006 的请求)
    expect(readStatuses().license).toBe('loading')
    expect(licenseLoader).not.toHaveBeenCalled()
  })

  it('证照查询原样使用页面传入的 merchantId', async () => {
    const licenseLoader = vi.fn(async () => archive())
    renderProbe(makeLoaders({ loadLicenseArchive: licenseLoader }), 'mer_202601001')

    await waitFor(() => {
      expect(readStatuses().license).toBe('success')
    })
    expect(licenseLoader).toHaveBeenCalledWith('mer_202601001')
  })

  /**
   * 路径段注入防护(M-01 后续允许从 `?merchantId=` 读取):
   * 非法编号一律不发证照请求,查询停在 loading(页面侧显示「商户编号未就绪」)。
   */
  it.each(['../etc', 'a/b', 'x'.repeat(65)])(
    '非法 merchantId「%s」不发证照请求',
    async (invalidMerchantId) => {
      const licenseLoader = vi.fn(async () => archive())
      renderProbe(makeLoaders({ loadLicenseArchive: licenseLoader }), invalidMerchantId)

      await waitFor(() => {
        expect(readStatuses().pendingShipment).toBe('success')
        expect(readStatuses().pendingAcceptance).toBe('success')
        expect(readStatuses().credit).toBe('success')
      })
      expect(readStatuses().license).toBe('loading')
      expect(licenseLoader).not.toHaveBeenCalled()
    },
  )

  it('64 位合法 merchantId 仍在白名单内,照常请求', async () => {
    const validMerchantId = 'm'.repeat(64)
    const licenseLoader = vi.fn(async () => archive())
    renderProbe(makeLoaders({ loadLicenseArchive: licenseLoader }), validMerchantId)

    await waitFor(() => {
      expect(readStatuses().license).toBe('success')
    })
    expect(licenseLoader).toHaveBeenCalledWith(validMerchantId)
  })
})
