/**
 * 秒杀活动时间区间冲突校验(openspec 变更 add-manage-backoffice-pages · 任务 6.2;
 * spec Requirement「秒杀活动配置」Scenario「时间重叠被拒绝」,design.md D4 / D7)。
 *
 * 口径:
 * - 区间一律按**左闭右开** `[startAt, endAt)` 理解:起点包含、终点不包含。因此
 *   「上一场 10:00 结束、下一场 10:00 开始」不算重叠,可以直接相邻衔接;
 * - 本文件是纯函数层:不取数、不发请求、不自造字段,只拿契约 `SeckillActivity` 的
 *   `startAt` / `endAt` 与待提交区间比对;
 * - 任一端时间非法时按「无法判定」返回 false,由表单的必填与前后顺序校验兜底,
 *   不拿非法时间造出假冲突;
 * - 编辑既有活动时用 `excludeActId` 排除自己,否则任何编辑都会被自身区间判为冲突。
 */
import { formatDateTime } from '@minsheng/shared'
import type { SeckillActivity } from './data'

/** 待校验的时间区间(ISO 8601,契约时间口径) */
export interface SeckillTimeRange {
  readonly startAt: string
  readonly endAt: string
}

/** ISO 时间转毫秒;非法值返回 null,不抛错 */
const toEpoch = (value: string): number | null => {
  const time = Date.parse(value)
  return Number.isNaN(time) ? null : time
}

/**
 * 两个区间是否重叠:左闭右开下 `[aStart, aEnd)` 与 `[bStart, bEnd)` 重叠的充要条件是
 * `aStart < bEnd && bStart < aEnd`。相邻端点(一边的结束 = 另一边的开始)落到等号,
 * 因此不重叠。
 */
export function isSeckillTimeRangeOverlap(a: SeckillTimeRange, b: SeckillTimeRange): boolean {
  const aStart = toEpoch(a.startAt)
  const aEnd = toEpoch(a.endAt)
  const bStart = toEpoch(b.startAt)
  const bEnd = toEpoch(b.endAt)
  if (aStart === null || aEnd === null || bStart === null || bEnd === null) return false
  return aStart < bEnd && bStart < aEnd
}

/**
 * 在既有活动中找第一条与待提交区间重叠的活动。
 *
 * @param candidate 待提交区间
 * @param existing  冲突基线(本商户既有活动;分页结果原样传入)
 * @param excludeActId 编辑场景下要排除的活动编号(新建时省略)
 * @returns 冲突活动;无冲突(或无法判定)时返回 undefined
 */
export function findSeckillTimeConflict(
  candidate: SeckillTimeRange,
  existing: readonly SeckillActivity[],
  excludeActId?: string,
): SeckillActivity | undefined {
  return existing.find(
    (activity) =>
      activity.actId !== excludeActId && isSeckillTimeRangeOverlap(candidate, activity),
  )
}

/**
 * 冲突提示文案:点名冲突活动与它的区间,让用户知道该改哪里;不静默覆盖、不吞掉冲突。
 * 时间按平台统一口径(`packages/shared` 的东八区格式化)展示。
 */
export function describeSeckillTimeConflict(activity: SeckillActivity): string {
  return (
    `时间区间与既有活动「${activity.item.name}」` +
    `（${formatDateTime(activity.startAt)} 至 ${formatDateTime(activity.endAt)}）重叠，` +
    '请调整开始或结束时间后再提交。'
  )
}