/**
 * 经营工作台页面用例(openspec 变更 add-manage-backoffice-pages · 任务 4.1 / 4.2)。
 *
 * 覆盖 spec Requirement「商户工作台概览与待办」的两个 Scenario:
 * - 「指标可下钻」:点击待发货 / 待验收跳订单页,`status` 查询键取契约实际枚举值;
 *   证照临期 → 证照页、信用分 → 档案页(父 agent 裁决的目标);
 * - 「无待办时不留空壳」:计数为 0 的待办整卡不渲染;同一用例里用「0 分信用分照常渲染」
 *   作对照,证明 `queryByTestId` 的「找不到」确实是未渲染,而不是渲染了但内容为空。
 *
 * 另有任务 4.1 的核心断言:单指标失败只降级该卡,其余指标卡正常渲染。
 *
 * 任务 7.2 的四态验收:工作台没有单一列表,四态按「整页同态 + 单卡降级」落地——
 * 加载 / 空 / 无权限是整页同态(各自独立 testid,不共用一个 testid),错误按 D3 只降级
 * 失败指标,页面级断言取该卡的「原因 + 重试」并证明重试会让 loader 再次被调用。
 *
 * 下钻用例自给自足:用 MemoryRouter 挂探针路由读取 `location`,不依赖订单页 / 证照页本体
 * (它们由其他任务并行实现)。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactElement } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { ApiError } from '@minsheng/api-client'
import { createQueryClient } from '../query/client'
import { MANAGE_LICENSE_PATH, MANAGE_ORDERS_PATH, MANAGE_PROFILE_PATH } from '../routes/paths'
import { ManageDashboardPage } from './ManageDashboardPage'
import { useDashboardMetrics } from '../features/manage/dashboard/data'
import type { DashboardLoaders } from '../features/manage/dashboard/data'
import {
  PENDING_ACCEPTANCE_STATUS,
  PENDING_SHIPMENT_STATUS,
} from '../features/manage/dashboard/metricModel'
import type { MerchantArchiveDetail, MyCreditScore } from '../features/manage/dashboard/metricModel'

/** 探针路由:把当前 location 的 pathname + search 原样打印,断言下钻目标 */
function LocationProbe() {
  const location = useLocation()
  return <p data-testid="location-probe">{`${location.pathname}${location.search}`}</p>
}

/**
 * 查询状态探针:与页面消费同一份 `useDashboardMetrics`(同一 QueryClient、同一查询键),
 * 把「待发货查询的 status 与计数」暴露成可断言文本。
 *
 * 为什么需要它:计数为 0 的待办会整卡不渲染,页面 DOM 里无法再读到该查询的状态;
 * 只靠「其他卡成功」旁证不了「待发货查询本身成功返回 0」。本探针补齐这一条。
 */
function MetricsProbe({ loaders, merchantId }: { loaders: DashboardLoaders; merchantId: string }) {
  const metrics = useDashboardMetrics({ merchantId }, loaders)
  const shipment = metrics.pendingShipment.state
  const license = metrics.licenseArchive.state
  return (
    <pre data-testid="metrics-probe">
      {JSON.stringify({
        shipmentStatus: shipment.status,
        shipmentCount: shipment.status === 'success' ? shipment.data : null,
        licenseStatus: license.status,
      })}
    </pre>
  )
}

/** 读取查询状态探针 */
function readMetricsProbe(): {
  shipmentStatus: string
  shipmentCount: number | null
  licenseStatus: string
} {
  const text = screen.getByTestId('metrics-probe').textContent ?? '{}'
  return JSON.parse(text) as {
    shipmentStatus: string
    shipmentCount: number | null
    licenseStatus: string
  }
}

/** 把「今天 + N 天」格式化成契约 `format: date` 的 `YYYY-MM-DD` */
function dateFromToday(days: number): string {
  const date = new Date()
  date.setDate(date.getDate() + days)
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

/** 一店一档样本 */
function archiveWith(validTo: string): MerchantArchiveDetail {
  return {
    archive: {
      merchantId: 'm_1',
      name: '张*农资',
      category: '农资',
      creditScore: 92,
      license: { validTo },
    },
  }
}

/** 信用分样本 */
function scoreOf(score: number): MyCreditScore {
  return {
    subjectId: 'm_1',
    subjectType: 'MERCHANT',
    score,
    dims: [{ name: '基础合规', weight: 1, score }],
    updatedAt: '2026-11-23T00:00:00Z',
  }
}

/** 缺省四路成功;单项用 overrides 驱动四态 */
function makeLoaders(overrides: Partial<DashboardLoaders> = {}): DashboardLoaders {
  return {
    loadPendingShipmentCount: async () => 3,
    loadPendingAcceptanceCount: async () => 2,
    // 缺省给「不临期」的执照:只有显式需要证照卡时才换成临期日期
    loadLicenseArchive: async () => archiveWith('2099-12-31'),
    loadCreditScore: async () => scoreOf(92),
    ...overrides,
  }
}

/** 挂页面 + 三条下钻目标的探针路由(订单 / 证照 / 档案) */
function renderPage(loaders: DashboardLoaders, merchantId = 'm_1'): void {
  const element: ReactElement = (
    <QueryClientProvider client={createQueryClient({ retry: 0 })}>
      <MemoryRouter initialEntries={['/workspace']}>
        <Routes>
          <Route
            path="/workspace"
            element={
              <>
                <ManageDashboardPage merchantId={merchantId} loaders={loaders} />
                <MetricsProbe merchantId={merchantId} loaders={loaders} />
              </>
            }
          />
          <Route path={MANAGE_ORDERS_PATH} element={<LocationProbe />} />
          <Route path={MANAGE_LICENSE_PATH} element={<LocationProbe />} />
          <Route path={MANAGE_PROFILE_PATH} element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  )
  render(element)
}

/** 点击指定的下钻链接,返回探针解析出的 pathname 与查询参数 */
async function clickAndReadLocation(
  linkName: RegExp,
): Promise<{ pathname: string; search: URLSearchParams }> {
  const link = await screen.findByRole('link', { name: linkName })
  fireEvent.click(link)
  const probe = await screen.findByTestId('location-probe')
  const target = new URL(probe.textContent ?? '', 'https://example.test')
  return { pathname: target.pathname, search: target.searchParams }
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('任务 4.1 指标卡并行取数、各自降级', () => {
  it('单指标失败只让该卡进入错误态,其余三张指标卡正常渲染数值', async () => {
    const failure = new ApiError('订单服务暂时不可用', { kind: 'http', status: 503 })
    renderPage(
      makeLoaders({
        loadPendingShipmentCount: () => Promise.reject(failure),
        // 证照卡需要一条临期数据才会渲染,否则会被「无待办不留空壳」规则隐藏
        loadLicenseArchive: async () => archiveWith(dateFromToday(20)),
      }),
    )

    // 失败卡:进入错误态并给出原因与重试;不是整页错误
    const failed = await screen.findByTestId('dashboard-metric-pending-shipment')
    await waitFor(() => expect(failed.dataset.state).toBe('error'))
    expect(within(failed).getByRole('button', { name: '重试' })).toBeTruthy()
    expect(within(failed).getByRole('link', { name: '去查看待发货详情' })).toBeTruthy()

    // 其余三张卡照常成功渲染(各自独立的查询,未被失败卡拖垮)
    const expected: ReadonlyArray<readonly [string, string]> = [
      ['dashboard-metric-pending-acceptance', '2'],
      ['dashboard-metric-license', '1'],
      ['dashboard-metric-credit', '92'],
    ]
    for (const [testId, value] of expected) {
      const card = await screen.findByTestId(testId)
      await waitFor(() => expect(card.dataset.state).toBe('success'))
      expect(within(card).getByText(value)).toBeTruthy()
    }
  }, 20_000)
})

describe('spec Scenario「无待办时不留空壳」', () => {
  it('计数为 0 的待办整卡不渲染;0 分信用分照常渲染为 0(两种状态可区分)', async () => {
    const shipmentLoader = vi.fn(async () => 0)
    renderPage(
      makeLoaders({
        loadPendingShipmentCount: shipmentLoader,
        loadPendingAcceptanceCount: async () => 4,
        loadLicenseArchive: async () => archiveWith('2099-12-31'),
        loadCreditScore: async () => scoreOf(0),
      }),
    )

    // 核心证据:待发货查询**本身成功且返回 0**(不是仍在加载 / 报错),证照查询也成功;
    // 该状态由与页面共享同一 QueryClient 的探针读出,页面 DOM 里因整卡隐藏而看不到。
    await waitFor(() => {
      const probe = readMetricsProbe()
      expect(probe.shipmentStatus).toBe('success')
      expect(probe.shipmentCount).toBe(0)
      expect(probe.licenseStatus).toBe('success')
    })
    expect(shipmentLoader).toHaveBeenCalledTimes(1)

    // 同一时刻:计数 0 的待办测试 id 找不到 = 未渲染,而不是渲染了但内容为空
    expect(screen.queryByTestId('dashboard-metric-pending-shipment')).toBeNull()
    expect(screen.queryByTestId('dashboard-metric-license')).toBeNull()
    expect(screen.queryByText(/0 条/)).toBeNull()

    // 对照:同样是 0,信用分不是待办计数 → 卡片存在且值就是「0」
    const credit = await screen.findByTestId('dashboard-metric-credit')
    await waitFor(() => expect(credit.dataset.state).toBe('success'))
    expect(within(credit).getByText('0')).toBeTruthy()

    const acceptance = await screen.findByTestId('dashboard-metric-pending-acceptance')
    await waitFor(() => expect(acceptance.dataset.state).toBe('success'))
    expect(within(acceptance).getByText('4')).toBeTruthy()
  }, 20_000)
})

describe('任务 4.2 待办下钻到对应列表并带筛选', () => {
  it('点击「待发货」跳到订单页,status=PAID 生效', async () => {
    renderPage(makeLoaders())

    const { pathname, search } = await clickAndReadLocation(/待发货/)
    expect(pathname).toBe(MANAGE_ORDERS_PATH)
    expect(search.get('status')).toBe(PENDING_SHIPMENT_STATUS)
    expect(search.get('status')).toBe('PAID')
  }, 20_000)

  it('点击「待验收」跳到订单页,status=PENDING_ACCEPTANCE 生效', async () => {
    renderPage(makeLoaders())

    const { pathname, search } = await clickAndReadLocation(/待验收/)
    expect(pathname).toBe(MANAGE_ORDERS_PATH)
    expect(search.get('status')).toBe(PENDING_ACCEPTANCE_STATUS)
    expect(search.get('status')).toBe('PENDING_ACCEPTANCE')
  }, 20_000)

  it('点击「证照临期」跳到证照页,不带查询串', async () => {
    renderPage(makeLoaders({ loadLicenseArchive: async () => archiveWith(dateFromToday(20)) }))

    const { pathname, search } = await clickAndReadLocation(/证照临期/)
    expect(pathname).toBe(MANAGE_LICENSE_PATH)
    expect(search.toString()).toBe('')
  }, 20_000)

  it('点击「信用分」跳到档案页,不带查询串', async () => {
    renderPage(makeLoaders())

    const { pathname, search } = await clickAndReadLocation(/信用分/)
    expect(pathname).toBe(MANAGE_PROFILE_PATH)
    expect(search.toString()).toBe('')
  }, 20_000)
})

describe('证照指标的前置条件(商户编号未就绪 / 非法)', () => {
  it('merchantId 为空时证照卡显示不可用说明,不发请求、也不永久 loading', async () => {
    const licenseLoader = vi.fn(async () => archiveWith('2099-12-31'))
    renderPage(makeLoaders({ loadLicenseArchive: licenseLoader }), '')

    const card = await screen.findByTestId('dashboard-metric-license')
    expect(card.dataset.state).toBe('unavailable')
    expect(within(card).getByText('商户编号未就绪，暂时无法判断证照是否临期')).toBeTruthy()
    expect(licenseLoader).not.toHaveBeenCalled()
  }, 20_000)

  it.each(['../etc', 'a/b', 'x'.repeat(65)])(
    '非法 merchantId「%s」被白名单拦下:证照卡不可用且不发请求',
    async (invalidMerchantId) => {
      const licenseLoader = vi.fn(async () => archiveWith('2099-12-31'))
      renderPage(makeLoaders({ loadLicenseArchive: licenseLoader }), invalidMerchantId)

      const card = await screen.findByTestId('dashboard-metric-license')
      expect(card.dataset.state).toBe('unavailable')
      expect(within(card).getByText('商户编号未就绪，暂时无法判断证照是否临期')).toBeTruthy()
      expect(licenseLoader).not.toHaveBeenCalled()
    },
    20_000,
  )
})

/**
 * 任务 7.2:每页四态验收。工作台没有单一列表,四态按「整页同态 + 单卡降级」两种口径落地:
 * - 加载 / 无权限 / 空:整页同态,用页面级 testid 断言(不与卡片共用同一 testid);
 * - 错误:按 D3 只降级失败指标,页面级断言取该卡的「原因 + 重试」,并证明重试会再次取数。
 */
describe('任务 7.2 页面级四态', () => {
  it('加载态:四路取数都未返回时页面给加载文案,每张卡也明确在取数,不是空白', () => {
    const pendingForever = () => new Promise<never>(() => {})
    renderPage(
      makeLoaders({
        loadPendingShipmentCount: pendingForever,
        loadPendingAcceptanceCount: pendingForever,
        loadLicenseArchive: pendingForever,
        loadCreditScore: pendingForever,
      }),
    )

    const pageLoading = screen.getByTestId('manage-dashboard-loading')
    expect(pageLoading.textContent).toContain('正在加载指标数据')

    for (const testId of [
      'dashboard-metric-pending-shipment',
      'dashboard-metric-pending-acceptance',
      'dashboard-metric-license',
      'dashboard-metric-credit',
    ]) {
      const card = screen.getByTestId(testId)
      expect(card.dataset.state).toBe('loading')
      expect(card.getAttribute('aria-busy')).toBe('true')
      expect(within(card).getByText('正在取数…')).toBeTruthy()
    }

    // 加载中不得冒充「没有待办」
    expect(screen.queryByTestId('manage-dashboard-empty')).toBeNull()
    expect(screen.queryByTestId('manage-dashboard-forbidden')).toBeNull()
  }, 20_000)

  it('空态:三类待办都为 0 时给明确空态文案,不渲染 0 条空卡', async () => {
    renderPage(
      makeLoaders({
        loadPendingShipmentCount: async () => 0,
        loadPendingAcceptanceCount: async () => 0,
        loadLicenseArchive: async () => archiveWith('2099-12-31'),
        loadCreditScore: async () => scoreOf(92),
      }),
    )

    const empty = await screen.findByTestId('manage-dashboard-empty')
    expect(empty.textContent).toContain('当前没有待处理事项')
    expect(empty.textContent).toContain('待发货、待验收与证照临期均为 0')

    // 无待办不留空壳:三类待办的卡片一个都不渲染
    expect(screen.queryByTestId('dashboard-metric-pending-shipment')).toBeNull()
    expect(screen.queryByTestId('dashboard-metric-pending-acceptance')).toBeNull()
    expect(screen.queryByTestId('dashboard-metric-license')).toBeNull()
    // 信用分不是待办:仍照常渲染,证明空态不等于整页无数据
    const credit = await screen.findByTestId('dashboard-metric-credit')
    await waitFor(() => expect(credit.dataset.state).toBe('success'))
    expect(within(credit).getByText('92')).toBeTruthy()
  }, 20_000)

  it('错误态:给出失败原因与重试入口,点重试真的再次发起取数并恢复成功', async () => {
    let shipmentAttempts = 0
    const failOnce = async (): Promise<number> => {
      shipmentAttempts += 1
      if (shipmentAttempts === 1) {
        throw new ApiError('订单服务暂时不可用', { kind: 'http', status: 503 })
      }
      return 3
    }
    renderPage(
      makeLoaders({
        loadPendingShipmentCount: failOnce,
        // 证照卡需要一条临期数据才会渲染,否则会被「无待办不留空壳」规则隐藏
        loadLicenseArchive: async () => archiveWith(dateFromToday(20)),
      }),
    )

    const card = await screen.findByTestId('dashboard-metric-pending-shipment')
    await waitFor(() => expect(card.dataset.state).toBe('error'))
    // 原因:按 ApiErrorKind 给出的可行动说明,不是空白 / 通用 500
    expect(within(card).getByText('服务暂时不可用，请稍后重试')).toBeTruthy()
    expect(shipmentAttempts).toBe(1)

    // 重试入口真的接到取数:loader 被第二次调用,卡片回到成功态并显示新值
    fireEvent.click(within(card).getByRole('button', { name: '重试' }))
    await waitFor(() => expect(card.dataset.state).toBe('success'))
    expect(shipmentAttempts).toBe(2)
    expect(within(card).getByText('3')).toBeTruthy()
  }, 20_000)

  it('无权限态:403 / 2002 时说明无权限,不渲染业务数值也不给重试', async () => {
    const forbidden = () =>
      Promise.reject(
        new ApiError('当前账号无权查看经营数据', { kind: 'forbidden', code: 2002, status: 403 }),
      )
    renderPage(
      makeLoaders({
        loadPendingShipmentCount: forbidden,
        loadPendingAcceptanceCount: forbidden,
        loadLicenseArchive: forbidden,
        loadCreditScore: forbidden,
      }),
    )

    const pageForbidden = await screen.findByTestId('manage-dashboard-forbidden')
    expect(pageForbidden.textContent).toContain('当前账号无权查看经营工作台的指标数据')
    expect(pageForbidden.getAttribute('role')).toBe('alert')

    for (const testId of [
      'dashboard-metric-pending-shipment',
      'dashboard-metric-pending-acceptance',
      'dashboard-metric-license',
      'dashboard-metric-credit',
    ]) {
      const card = await screen.findByTestId(testId)
      await waitFor(() => expect(card.dataset.state).toBe('forbidden'))
      expect(within(card).getByText(/无权查看/)).toBeTruthy()
    }

    // 不渲染业务数据:成功态的下钻链接(带指标值)与信用分数值一个都不出现
    expect(screen.queryByRole('link', { name: /待发货：/ })).toBeNull()
    expect(screen.queryByRole('link', { name: /信用分：/ })).toBeNull()
    expect(screen.queryByText('92')).toBeNull()
    // 无权限不给重试(重试也不会变有权限)
    expect(screen.queryByRole('button', { name: '重试' })).toBeNull()
  }, 20_000)
})
