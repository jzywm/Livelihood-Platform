/**
 * 秒杀活动列表列定义(openspec 变更 add-manage-backoffice-pages · 任务 6.1;
 * design.md D1「页面不直接写表格列数组,列由工厂产出」)。
 *
 * 字段一律取契约 `SeckillActivity` 已有字段,不自造列:
 * - 商品 / 秒杀价 / 活动库存 / 剩余库存 / 每人限购 / 已抢比例 / 状态 / 时间区间;
 * - 已抢比例用契约 `soldRatio`;缺字段渲染统一占位符,不臆造 0%;
 * - 状态列因 `packages/shared` 没有秒杀域词表,文案由 `display.ts` 集中映射(见交付 NEEDS)。
 */
import {
  TEXT_PLACEHOLDER,
  createActionColumn,
  createAmountColumn,
  createTextColumn,
} from '@minsheng/ui'
import type { DataColumn } from '@minsheng/ui'
import { formatDateTime } from '@minsheng/shared'
import type { SeckillActivity } from './data'
import { formatSoldRatio, seckillStatusLabel } from './display'

/**
 * 生成秒杀活动列表列。操作列只给「编辑」入口:
 * 契约没有启停 / 删除端点,不在列表上放没有契约支撑的动作。
 */
export function createSeckillColumns(
  onEdit: (activity: SeckillActivity) => void,
): DataColumn<SeckillActivity>[] {
  return [
    createTextColumn<SeckillActivity>({
      key: 'itemName',
      title: '商品',
      getValue: (activity) => activity.item.name,
    }),
    createAmountColumn<SeckillActivity>({
      key: 'seckillPrice',
      title: '秒杀价',
      getValue: (activity) => activity.seckillPrice,
    }),
    createTextColumn<SeckillActivity>({
      key: 'totalStock',
      title: '活动库存',
      numeric: true,
      getValue: (activity) => activity.totalStock,
    }),
    createTextColumn<SeckillActivity>({
      key: 'remainingStock',
      title: '剩余库存',
      numeric: true,
      getValue: (activity) => activity.remainingStock,
    }),
    {
      key: 'soldRatio',
      title: '已抢比例',
      numeric: true,
      render: (activity) => formatSoldRatio(activity.soldRatio),
    },
    createTextColumn<SeckillActivity>({
      key: 'purchaseLimit',
      title: '每人限购',
      numeric: true,
      getValue: (activity) => activity.purchaseLimit,
    }),
    {
      key: 'status',
      title: '状态',
      render: (activity) => seckillStatusLabel(activity.status),
    },
    {
      key: 'timeRange',
      title: '时间区间',
      render: (activity) =>
        activity.startAt === '' && activity.endAt === ''
          ? TEXT_PLACEHOLDER
          : `${formatDateTime(activity.startAt)} 至 ${formatDateTime(activity.endAt)}`,
    },
    createActionColumn<SeckillActivity>({
      key: 'actions',
      title: '操作',
      width: 96,
      render: (activity) => (
        <button
          type="button"
          aria-label={`编辑活动：${activity.item.name}`}
          onClick={() => onEdit(activity)}
        >
          编辑
        </button>
      ),
    }),
  ]
}