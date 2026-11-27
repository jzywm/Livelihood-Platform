/**
 * 秒杀活动页的展示口径(openspec 变更 add-manage-backoffice-pages · 任务 6.1 / 6.2)。
 *
 * 只做「契约枚举 → 界面文案 / 可编辑性」的映射,不取数、不发请求:
 * - 状态中文取契约 `SeckillActivityStatus` 的 description(预告 / 进行中 / 已结束),
 *   `packages/shared` 的状态词表尚未登记秒杀域,故在本模块集中一份并注明来源,
 *   待状态词表所有者登记后删除本文件中的映射(记入交付 NEEDS);
 * - 契约外的状态码原样呈现,保留可诊断性,不吞值;
 * - 「库存不可编辑」的原因按状态给出,页面与表单共用同一份文案。
 */
import { TEXT_PLACEHOLDER } from '@minsheng/ui'
import type { FilterOption } from '@minsheng/ui'
import type { SeckillActivityStatus } from './data'

/** 契约 `SeckillActivityStatus` 三个值的中文文案(逐字取契约 description:预告 → 进行中 → 已结束) */
export const SECKILL_STATUS_LABEL: Record<SeckillActivityStatus, string> = {
  UPCOMING: '预告',
  ONGOING: '进行中',
  ENDED: '已结束',
}

/** 状态筛选里「全部」的取值(空串表示不传 `status`,契约缺省返回进行中 + 预告) */
export const SECKILL_STATUS_FILTER_ALL = ''

/** 状态筛选选项:第一项是「全部」,其余与契约枚举一一对应 */
export const SECKILL_STATUS_FILTER_OPTIONS: readonly FilterOption[] = [
  { value: SECKILL_STATUS_FILTER_ALL, label: '全部（进行中 + 预告）' },
  { value: 'UPCOMING', label: SECKILL_STATUS_LABEL.UPCOMING },
  { value: 'ONGOING', label: SECKILL_STATUS_LABEL.ONGOING },
  { value: 'ENDED', label: SECKILL_STATUS_LABEL.ENDED },
]

/** 收窄:筛选控件回传的字符串是否属于契约状态枚举 */
export function isSeckillActivityStatus(value: string): value is SeckillActivityStatus {
  return value === 'UPCOMING' || value === 'ONGOING' || value === 'ENDED'
}

/** 状态文案:契约内值查表,契约外值原样呈现(与状态列的空值 / 未知值口径一致) */
export function seckillStatusLabel(status: string): string {
  return isSeckillActivityStatus(status) ? SECKILL_STATUS_LABEL[status] : status
}

/**
 * 库存字段不可编辑的原因(spec Scenario「进行中活动不可改库存」)。
 *
 * 只有预告(`UPCOMING`)阶段可调整活动库存;进行中与已结束都必须给出可理解的原因,
 * 不允许只把输入筐静默置灰。`UPCOMING` 返回 null。
 */
export function seckillStockLockReason(status: SeckillActivityStatus): string | null {
  switch (status) {
    case 'ONGOING':
      return '活动已开始（进行中），库存不可修改：进行中的活动不允许调整活动库存。'
    case 'ENDED':
      return '活动已结束，库存不可修改。'
    case 'UPCOMING':
      return null
  }
}

/**
 * 已抢比例:契约 `soldRatio`(0~1)展示为百分比整数。
 * 字段缺失 / 非有限数时给统一占位符,不自造 0%、不显示空白(spec「缺字段不臆造」)。
 */
export function formatSoldRatio(ratio: number | null | undefined): string {
  if (ratio === null || ratio === undefined || !Number.isFinite(ratio)) return TEXT_PLACEHOLDER
  return `${Math.round(ratio * 100)}%`
}