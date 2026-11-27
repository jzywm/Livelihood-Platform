/**
 * 秒杀活动时间区间冲突用例(openspec 变更 add-manage-backoffice-pages · 任务 6.2;
 * spec Scenario「时间重叠被拒绝」)。
 *
 * 覆盖父 agent 裁决要求的三类边界:
 * - 完全重叠 → 冲突;
 * - 包含(候选区间包住既有活动)→ 冲突;
 * - 相邻端点(一边结束 = 另一边开始)→ 不算重叠(左闭右开);
 * 另补「编辑排除自身」与「非法时间不误报」两条防回归。
 */
import { describe, expect, it } from 'vitest'
import { describeSeckillTimeConflict, findSeckillTimeConflict, isSeckillTimeRangeOverlap } from './conflict'
import type { SeckillActivity } from './data'

/** 契约活动工厂:只填本用例关心的区间字段,其余字段按契约给合法值 */
function makeActivity(
  actId: string,
  startAt: string,
  endAt: string,
  name = '有机复合肥',
): SeckillActivity {
  return {
    actId,
    item: {
      itemId: `item_${actId}`,
      name,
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
    status: 'UPCOMING',
    startAt,
    endAt,
  }
}

/** 既有活动:2026-11-11 00:00Z ~ 02:00Z(东八区 08:00 ~ 10:00) */
const EXISTING = makeActivity('act_existing', '2026-11-11T00:00:00Z', '2026-11-11T02:00:00Z')

describe('时间区间冲突判定 · 左闭右开', () => {
  it('完全重叠:候选区间与既有活动起止一致 → 冲突', () => {
    const candidate = { startAt: '2026-11-11T00:00:00Z', endAt: '2026-11-11T02:00:00Z' }

    expect(isSeckillTimeRangeOverlap(candidate, EXISTING)).toBe(true)
    expect(findSeckillTimeConflict(candidate, [EXISTING])).toBe(EXISTING)
  })

  it('包含:候选区间把既有活动整个包住 → 冲突', () => {
    const candidate = { startAt: '2026-11-10T23:00:00Z', endAt: '2026-11-11T03:00:00Z' }

    expect(isSeckillTimeRangeOverlap(candidate, EXISTING)).toBe(true)
    expect(findSeckillTimeConflict(candidate, [EXISTING])).toBe(EXISTING)
  })

  it('部分重叠:候选开始落在既有区间内 → 冲突', () => {
    const candidate = { startAt: '2026-11-11T01:00:00Z', endAt: '2026-11-11T03:00:00Z' }

    expect(isSeckillTimeRangeOverlap(candidate, EXISTING)).toBe(true)
  })

  it('相邻不重叠:候选开始 = 既有结束 → 不算重叠', () => {
    const candidate = { startAt: '2026-11-11T02:00:00Z', endAt: '2026-11-11T04:00:00Z' }

    expect(isSeckillTimeRangeOverlap(candidate, EXISTING)).toBe(false)
    expect(findSeckillTimeConflict(candidate, [EXISTING])).toBeUndefined()
  })

  it('相邻不重叠:候选结束 = 既有开始 → 不算重叠', () => {
    const candidate = { startAt: '2026-11-10T22:00:00Z', endAt: '2026-11-11T00:00:00Z' }

    expect(isSeckillTimeRangeOverlap(candidate, EXISTING)).toBe(false)
    expect(findSeckillTimeConflict(candidate, [EXISTING])).toBeUndefined()
  })

  it('编辑既有活动时排除自身:与自己完全相同的区间不算冲突', () => {
    const candidate = { startAt: EXISTING.startAt, endAt: EXISTING.endAt }

    expect(findSeckillTimeConflict(candidate, [EXISTING], EXISTING.actId)).toBeUndefined()
  })

  it('非法时间不误报:无法判定的区间按不重叠处理,交给表单的必填 / 顺序校验兜底', () => {
    const candidate = { startAt: '不是时间', endAt: '2026-11-11T02:00:00Z' }

    expect(isSeckillTimeRangeOverlap(candidate, EXISTING)).toBe(false)
    expect(findSeckillTimeConflict(candidate, [EXISTING])).toBeUndefined()
  })

  it('冲突提示点名活动与区间,不静默覆盖', () => {
    const message = describeSeckillTimeConflict(EXISTING)

    expect(message).toContain('重叠')
    expect(message).toContain('有机复合肥')
    // 时间按东八区展示(00:00Z → 08:00)
    expect(message).toContain('2026-11-11 08:00:00')
    expect(message).toContain('2026-11-11 10:00:00')
  })
})