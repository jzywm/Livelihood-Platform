/**
 * 「我的」页数据面单测(任务 2.6 / P-06;R9:本机未启动后端,用单测断言请求次数与 path 集合)。
 *
 * 覆盖:
 * - 月份区间 / 最近月份 / 分页归一 / 查询参数构造(跨月只改 query);
 * - 三个 path 的取数与信封拆解:信用分**不带任何参数**(口径 P-24:只读本人);
 * - 跨两个月连续取流水 → 两次请求 **path 相同**,只有 `from` / `to` 不同(路径集合大小 = 1)。
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  FLOW_PAGE_SIZE,
  FLOW_PAGE_SIZE_MAX,
  SCORE_MINE_PATH,
  WALLET_FLOWS_PATH,
  WALLET_SUMMARY_PATH,
  buildWalletFlowQuery,
  fetchScoreMine,
  fetchWalletFlows,
  fetchWalletSummary,
  flowTypeLabel,
  formatDateTime,
  formatMonthLabel,
  normalizePage,
  normalizePageSize,
  recentMonths,
  toMonthRange,
  toScoreMineView,
  toWalletFlowPageView,
  toWalletSummaryView,
} from './mine-data'
import {
  configureSessionHooks,
  installMiniProgramTransport,
  setRequestLogger,
} from '../../request'
import { installFakeUni, uninstallFakeUni } from '../../request/test-utils/fake-uni'

const SCORE_RESULT = {
  subjectId: 'p_20260101',
  subjectType: 'PERSON' as const,
  score: 88,
  dims: [
    { name: '基础合规', weight: 0.6, score: 92 },
    { name: '经营行为', weight: 0.4, score: 82 },
  ],
  updatedAt: '2026-01-15T10:30:00Z',
  deductions: [
    { reason: '投诉办结扣分', points: -2, at: '2026-01-10T09:00:00Z', appealable: true },
  ],
}

const SUMMARY = {
  totalIn: '8200.00',
  totalOut: '12.80',
  byType: [{ type: 'PAYROLL' as const, count: 3, amount: '8200.00' }],
}

const flowOf = (flowId: string, occurredAt: string) => ({
  flowId,
  type: 'SERVICE_FEE' as const,
  direction: 'OUT' as const,
  amount: '12.80',
  status: 'SUCCEEDED' as const,
  occurredAt,
})

const FLOW_PAGE = {
  list: [flowOf('flw_1', '2026-01-15T10:30:00Z')],
  total: 1,
  page: 1,
  pageSize: FLOW_PAGE_SIZE,
}

/** 一次被记录的真实请求(经统一请求层 → uni 适配器) */
const urlQuery = (url: string): URLSearchParams =>
  new URLSearchParams(url.split('?')[1] ?? '')

const pathOf = (url: string): string => url.split('?')[0] ?? url

const successEnvelope = (data: unknown) => ({
  statusCode: 200,
  data: { code: 0, message: 'ok', data, traceId: 'trace-mine' },
})

beforeEach(() => {
  setRequestLogger(() => {})
  configureSessionHooks({ getAccessToken: null, refreshToken: null, onUnauthorized: null })
  installMiniProgramTransport()
})

afterEach(() => {
  uninstallFakeUni()
  setRequestLogger(null)
  configureSessionHooks({ getAccessToken: null, refreshToken: null, onUnauthorized: null })
})

describe('月份区间与分页归一', () => {
  it('把 YYYY-MM 换成该月闭区间,月末天数按实际日历计算', () => {
    expect(toMonthRange('2026-01')).toEqual({ from: '2026-01-01', to: '2026-01-31' })
    expect(toMonthRange('2026-02')).toEqual({ from: '2026-02-01', to: '2026-02-28' })
    expect(toMonthRange('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' })
    expect(toMonthRange('2026-12')).toEqual({ from: '2026-12-01', to: '2026-12-31' })
  })

  it('非法月份返回 null,不猜一个区间', () => {
    expect(toMonthRange('2026-13')).toBeNull()
    expect(toMonthRange('2026-1')).toBeNull()
    expect(toMonthRange('')).toBeNull()
  })

  it('最近月份含当月并跨年正确,新的在前', () => {
    const now = new Date('2026-02-15T00:00:00Z').getTime()
    expect(recentMonths(now, 4)).toEqual(['2026-02', '2026-01', '2025-12', '2025-11'])
  })

  it('月份文案与页码 / 页大小归一', () => {
    expect(formatMonthLabel('2026-11')).toBe('2026年11月')
    expect(formatMonthLabel('bad')).toBe('bad')
    expect(normalizePage(0)).toBe(1)
    expect(normalizePage(2.9)).toBe(2)
    expect(normalizePage(Number.NaN)).toBe(1)
    expect(normalizePageSize(FLOW_PAGE_SIZE_MAX + 1)).toBe(FLOW_PAGE_SIZE_MAX)
    expect(normalizePageSize(0)).toBe(1)
    expect(normalizePageSize(Number.NaN)).toBe(FLOW_PAGE_SIZE)
  })

  it('查询参数只有 page / pageSize / from / to,不出现按月份拆分的字段', () => {
    const query = buildWalletFlowQuery({ page: 2, month: '2026-01' })
    expect(query).toEqual({
      page: 2,
      pageSize: FLOW_PAGE_SIZE,
      from: '2026-01-01',
      to: '2026-01-31',
    })
    expect(buildWalletFlowQuery({ page: 1, pageSize: 500, month: '2026-01' }).pageSize).toBe(
      FLOW_PAGE_SIZE_MAX,
    )
    expect(() => buildWalletFlowQuery({ page: 1, month: '2026-13' })).toThrow(RangeError)
  })
})

describe('契约 → 视图(不引入契约外字段)', () => {
  it('信用分视图取 dims 与 deductions 的契约字段', () => {
    const view = toScoreMineView(SCORE_RESULT)
    expect(view).toEqual({
      subjectTypeLabel: '人员',
      scoreText: '88',
      updatedAtText: '2026-01-15 18:30',
      dims: [
        { name: '基础合规', weightText: '60%', scoreText: '92' },
        { name: '经营行为', weightText: '40%', scoreText: '82' },
      ],
      deductions: [
        { reason: '投诉办结扣分', pointsText: '-2', metaText: '2026-01-10 17:00 · 可申诉' },
      ],
    })
  })

  it('扣分明细缺省时不补造数据,权重缺省显示占位符', () => {
    const view = toScoreMineView({
      subjectId: 'p_1',
      subjectType: 'PERSON',
      score: 100,
      dims: [{ name: '基础合规', score: 100 }],
      updatedAt: '2026-01-15T10:30:00Z',
    })
    expect(view.deductions).toEqual([])
    expect(view.dims[0]?.weightText).toBe('权重未定')
  })

  it('汇总视图只有 totalIn / totalOut / byType,byType 缺省为空数组', () => {
    const view = toWalletSummaryView(SUMMARY)
    expect(Object.keys(view).sort()).toEqual(['byType', 'totalIn', 'totalOut'])
    expect(view.byType[0]).toEqual({ type: 'PAYROLL', label: '代发', countText: '3 笔', amount: '8200.00' })
    expect(toWalletSummaryView({ totalIn: '0', totalOut: '0' }).byType).toEqual([])
  })

  it('流水类型缺省标「未分类」,时间按东八区换算为 YYYY-MM-DD HH:mm', () => {
    expect(flowTypeLabel(undefined)).toBe('未分类')
    expect(flowTypeLabel('REFUND')).toBe('退款')
    // spec「时间展示口径」:服务端 UTC → Asia/Shanghai,10:30Z 展示为 18:30
    expect(formatDateTime('2026-01-15T10:30:00Z')).toBe('2026-01-15 18:30')
    expect(formatDateTime('2026-11-30T07:11:28Z')).toBe('2026-11-30 15:11')
    // 非法时间降级为统一占位符,不把原始串直接抛给用户
    expect(formatDateTime('not-a-time')).toBe('—')
  })

  it('流水分页视图取 list / total / page / pageSize', () => {
    const view = toWalletFlowPageView(FLOW_PAGE)
    expect(view).toEqual({
      items: [
        {
          flowId: 'flw_1',
          typeLabel: '服务费',
          direction: 'OUT',
          directionLabel: '出账',
          amount: '12.80',
          statusLabel: '成功',
          occurredAtText: '2026-01-15 18:30',
        },
      ],
      total: 1,
      page: 1,
      pageSize: FLOW_PAGE_SIZE,
    })
  })
})

describe('三个 path 的取数(经统一请求层)', () => {
  it('信用分只请求 /cred/score/mine 且不带任何 query(不会传他人 personId,口径 P-24)', async () => {
    const fake = installFakeUni(() => successEnvelope(SCORE_RESULT))

    const view = await fetchScoreMine()

    expect(fake.calls).toHaveLength(1)
    expect(fake.calls[0]?.url).toBe(SCORE_MINE_PATH)
    expect(view.scoreText).toBe('88')
  })

  it('汇总请求 /acc/wallet/summary,流水请求 /acc/wallet/flows', async () => {
    const fake = installFakeUni((call) =>
      call.url.startsWith(WALLET_SUMMARY_PATH)
        ? successEnvelope(SUMMARY)
        : successEnvelope(FLOW_PAGE),
    )

    const summary = await fetchWalletSummary()
    const flows = await fetchWalletFlows({}, { page: 1, month: '2026-01' })

    expect(fake.calls.map((call) => pathOf(call.url))).toEqual([
      WALLET_SUMMARY_PATH,
      WALLET_FLOWS_PATH,
    ])
    expect(pathOf(fake.calls[1]?.url ?? '')).toBe(WALLET_FLOWS_PATH)
    const query = urlQuery(fake.calls[1]?.url ?? '')
    expect(query.get('page')).toBe('1')
    expect(query.get('pageSize')).toBe(String(FLOW_PAGE_SIZE))
    expect(query.get('from')).toBe('2026-01-01')
    expect(query.get('to')).toBe('2026-01-31')
    expect(summary.totalIn).toBe('8200.00')
    expect(flows.items).toHaveLength(1)
  })

  it('跨两个月连续取流水:path 集合大小为 1,只有月份区间(query)变化', async () => {
    const fake = installFakeUni(() => successEnvelope(FLOW_PAGE))

    await fetchWalletFlows({}, { page: 1, month: '2026-01' })
    await fetchWalletFlows({}, { page: 1, month: '2026-02' })

    expect(fake.calls).toHaveLength(2)
    const paths = new Set(fake.calls.map((call) => pathOf(call.url)))
    expect(paths.size).toBe(1)
    expect([...paths]).toEqual([WALLET_FLOWS_PATH])

    const [january, february] = fake.calls.map((call) => urlQuery(call.url))
    expect(january?.get('from')).toBe('2026-01-01')
    expect(january?.get('to')).toBe('2026-01-31')
    expect(february?.get('from')).toBe('2026-02-01')
    expect(february?.get('to')).toBe('2026-02-28')
    expect(january?.get('page')).toBe('1')
    expect(february?.get('page')).toBe('1')
  })
})

/**
 * G36-T3:路径断言不能只引用实现常量。
 *
 * 上面几条用例的期望值取自 `WALLET_FLOWS_PATH`,常量本身写错时它们仍然会绿(自证循环)。
 * 这里改成**字面量**,并把契约出处写进注释;实现常量与契约不一致时这条会先红。
 */
describe('请求 path 的字面量断言(与契约一致,不由实现常量自证)', () => {
  it('汇总与流水的真实请求 path 就是契约里的 /acc/wallet/summary 与 /acc/wallet/flows', async () => {
    const fake = installFakeUni((call) => {
      const path = pathOf(call.url)
      return path === '/acc/wallet/summary' ? successEnvelope(SUMMARY) : successEnvelope(FLOW_PAGE)
    })

    await fetchWalletSummary()
    await fetchWalletFlows({}, { page: 1, month: '2026-01' })

    // 契约出处:services/acc/docs/openapi.yaml:551(`/acc/wallet/summary`)、
    // :505(`/acc/wallet/flows`)。两处都按契约原文写成字面量,不取 `mine-data.ts` 的常量。
    expect(fake.calls.map((call) => pathOf(call.url))).toEqual([
      '/acc/wallet/summary',
      '/acc/wallet/flows',
    ])
  })
})
