/**
 * 秒杀冲突基线取数用例(openspec 变更 add-manage-backoffice-pages · 任务 6.2;
 * 验收 GAP-1 / GAP-2)。
 *
 * 锁定两条契约真实语义:
 * - PRD-6 缺省查询只返回「进行中 + 预告」,`ENDED` 必须显式查询,基线必须两轮合并后才能拦住
 *   「与已结束活动重叠」;
 * - 基线按 `PageResult.total` 翻页取全量,第 101 条活动同样参与冲突判定;上限常量只防异常数据。
 */
import { describe, expect, it } from 'vitest'
import { findSeckillTimeConflict } from './conflict'
import {
  SECKILL_BASELINE_MAX_PAGES,
  SECKILL_BASELINE_PAGE_SIZE,
  fetchSeckillConflictBaseline,
} from './data'
import type {
  SeckillActivity,
  SeckillActivityPage,
  SeckillActivityStatus,
  SeckillBaselineQuery,
} from './data'

/** 契约活动工厂 */
function makeActivity(
  actId: string,
  startAt: string,
  endAt: string,
  status: SeckillActivityStatus = 'ONGOING',
): SeckillActivity {
  return {
    actId,
    item: {
      itemId: `item_${actId}`,
      name: `商品${actId}`,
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
    status,
    startAt,
    endAt,
  }
}

function pageOf(
  list: SeckillActivity[],
  total: number,
  page: number,
  pageSize = SECKILL_BASELINE_PAGE_SIZE,
): SeckillActivityPage {
  return { list, total, page, pageSize }
}

describe('冲突基线取数(GAP-1 / GAP-2)', () => {
  it('ENDED 需显式查询:默认查询 + ENDED 查询合并后,与已结束活动重叠能被拦住', async () => {
    const ongoing = makeActivity('act_ongoing', '2026-11-11T00:00:00Z', '2026-11-11T02:00:00Z')
    const ended = makeActivity(
      'act_ended',
      '2026-11-10T00:00:00Z',
      '2026-11-10T02:00:00Z',
      'ENDED',
    )
    const requests: SeckillBaselineQuery[] = []

    const baseline = await fetchSeckillConflictBaseline(async (query) => {
      requests.push(query)
      // 契约缺省语义:不传 status 只返回进行中 + 预告,ENDED 不在默认结果里
      if (query.status === 'ENDED') return pageOf([ended], 1, query.page)
      return pageOf([ongoing], 1, query.page)
    })

    // 两轮都请求了,且 ENDED 是显式带 status 的那一轮
    expect(requests.some((query) => query.status === undefined)).toBe(true)
    expect(requests.some((query) => query.status === 'ENDED')).toBe(true)
    expect(baseline.activities.map((activity) => activity.actId)).toEqual([
      'act_ongoing',
      'act_ended',
    ])
    expect(baseline.truncated).toBe(false)

    // 与已结束活动重叠:基线合并后能命中
    const candidate = { startAt: ended.startAt, endAt: ended.endAt }
    expect(findSeckillTimeConflict(candidate, baseline.activities)).toBe(ended)
  })

  it('共 101 条活动时翻到第 2 页:第 101 条参与冲突判定', async () => {
    const firstHundred = Array.from({ length: SECKILL_BASELINE_PAGE_SIZE }, (_, index) =>
      makeActivity(
        `act_${index + 1}`,
        '2026-01-01T00:00:00Z',
        '2026-01-01T01:00:00Z',
      ),
    )
    const last = makeActivity('act_101', '2026-12-31T00:00:00Z', '2026-12-31T01:00:00Z')
    const requests: SeckillBaselineQuery[] = []

    const baseline = await fetchSeckillConflictBaseline(async (query) => {
      requests.push(query)
      if (query.status === 'ENDED') return pageOf([], 0, query.page)
      if (query.page === 1) return pageOf(firstHundred, 101, 1)
      return pageOf([last], 101, 2)
    })

    expect(baseline.activities).toHaveLength(101)
    // 确实为第 2 页发过请求,不是只取前 100 条
    expect(
      requests.some(
        (query) =>
          query.status === undefined &&
          query.page === 2 &&
          query.pageSize === SECKILL_BASELINE_PAGE_SIZE,
      ),
    ).toBe(true)

    const candidate = { startAt: last.startAt, endAt: last.endAt }
    expect(findSeckillTimeConflict(candidate, baseline.activities)).toBe(last)
  })

  it('异常总数不无限翻页:超过上限即停止并标记 truncated', async () => {
    let sequence = 0

    const baseline = await fetchSeckillConflictBaseline(async (query) => {
      const prefix = query.status ?? 'DEFAULT'
      const list = Array.from({ length: query.pageSize }, (_, index) =>
        makeActivity(
          `act_${prefix}_${sequence + index}`,
          '2026-01-01T00:00:00Z',
          '2026-01-01T01:00:00Z',
        ),
      )
      sequence += query.pageSize
      // 服务端声称有一万条,但页面只允许翻到上限
      return pageOf(list, 10000, query.page)
    })

    expect(baseline.truncated).toBe(true)
    // 两轮 × 上限页数 × 每页条数:证明在上限处停止,没有按 total=10000 继续翻
    expect(baseline.activities).toHaveLength(
      SECKILL_BASELINE_MAX_PAGES * SECKILL_BASELINE_PAGE_SIZE * 2,
    )
    // 断言没有越过上限:总共只发生两轮各自的最后一次请求
    expect(sequence).toBe(SECKILL_BASELINE_MAX_PAGES * SECKILL_BASELINE_PAGE_SIZE * 2)
  })
})