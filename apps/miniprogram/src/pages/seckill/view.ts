/**
 * P-11 秒杀会场的展示映射(任务 3.1;R8:逻辑在本文件,`.vue` 只装配)。
 *
 * 只描述契约里已有的字段,不臆造库存 / 售罄 / 限购之外的值:
 * - 活动条目复用选品广场同构商品卡 `MarketItem`(services/prod/docs/openapi.yaml:1582-1594,
 *   docs/02 P-11 行 :144);
 * - 售罄标记取**服务端派生的活动余量**:`remainingStock` 为 0 即售罄
 *   (services/prod/docs/openapi.yaml:1619-1624 描述「售罄为 0」),活动 `status=ENDED` 表示已结束;
 *   契约没有单独的 `soldOut` 布尔字段,本页不新增。
 *
 * 金额保持字符串小数原样展示(与契约 `price` / `seckillPrice` 同一口径),不在前端做浮点运算;
 * 已抢比例取服务端 `soldRatio`(0~1,同上 :1625-1631),页面只做百分比展示,不用库存反算。
 */

import type { SeckillActivity, SeckillActivityStatus } from './data'

/** 活动状态文案 */
export const SECKILL_STATUS_TEXT: Record<SeckillActivityStatus, string> = {
  UPCOMING: '即将开抢',
  ONGOING: '抢购中',
  ENDED: '已结束',
}

/** 售罄文案(spec「售罄即时置灰」) */
export const SECKILL_SOLD_OUT_TEXT = '已售罄'

/** 活动已结束文案(ENDED 仍可查详情,但不再可下单) */
export const SECKILL_ENDED_TEXT = '活动已结束'

/**
 * 售罄判定:服务端口径 = 活动剩余库存为 0。
 * 活动库存是独立账本 `seckill_sku.stock`(D22),与商品库存 `sku.stock` 两套账,不互相推断。
 */
export const isActivitySoldOut = (activity: SeckillActivity): boolean =>
  activity.remainingStock <= 0

/** 不可再抢:已售罄或活动已结束(两种都要立即置灰并停止轮询) */
export const isActivityClosed = (activity: SeckillActivity): boolean =>
  isActivitySoldOut(activity) || activity.status === 'ENDED'

/** 每人限购的剩余额度 = 限购件数 - 本账号已抢件数,夹在 [0, purchaseLimit] */
export const remainingQuota = (
  purchaseLimit: number,
  myPurchasedQuantity: number,
): number => {
  const quota = purchaseLimit - myPurchasedQuantity
  if (!Number.isFinite(quota) || quota <= 0) return 0
  return Math.min(quota, purchaseLimit)
}

/** 已抢比例 → 0~100 整数(服务端给 0~1 浮点,页面只展示) */
export const toSoldPercent = (soldRatio: number): number => {
  if (!Number.isFinite(soldRatio)) return 0
  return Math.min(100, Math.max(0, Math.round(soldRatio * 100)))
}

/** 会场活动卡(列表项) */
export interface SeckillCardView {
  readonly actId: string
  readonly name: string
  readonly categoryText: string
  readonly seckillPriceText: string
  readonly originalPriceText: string
  readonly remainingText: string
  readonly soldRatioText: string
  readonly purchaseLimitText: string
  readonly statusText: string
  readonly soldOut: boolean
  readonly closed: boolean
}

/** 活动详情视图(倒计时由 `use-seckill.ts` 另算,不进本形状) */
export interface SeckillDetailView {
  readonly actId: string
  readonly itemId: string
  readonly name: string
  readonly categoryText: string
  readonly seckillPriceText: string
  readonly originalPriceText: string
  readonly totalStockText: string
  readonly remainingStockText: string
  readonly soldRatioText: string
  readonly soldRatioPercent: number
  readonly purchaseLimitText: string
  readonly myPurchasedText: string
  readonly quotaText: string
  readonly statusText: string
}

/** 契约 `SeckillActivity` → 列表卡视图 */
export const toSeckillCardView = (activity: SeckillActivity): SeckillCardView => ({
  actId: activity.actId,
  name: activity.item.name,
  categoryText: activity.item.category,
  seckillPriceText: `¥${activity.seckillPrice}`,
  originalPriceText: `¥${activity.item.price}`,
  remainingText: `剩 ${activity.remainingStock} 件`,
  soldRatioText: `已抢 ${toSoldPercent(activity.soldRatio)}%`,
  purchaseLimitText: `每人限购 ${activity.purchaseLimit} 件`,
  statusText: SECKILL_STATUS_TEXT[activity.status],
  soldOut: isActivitySoldOut(activity),
  closed: isActivityClosed(activity),
})

/** 契约 `SeckillActivity` + 本账号已抢件数 → 详情视图 */
export const toSeckillDetailView = (
  activity: SeckillActivity,
  myPurchasedQuantity: number,
): SeckillDetailView => ({
  actId: activity.actId,
  itemId: activity.item.itemId,
  name: activity.item.name,
  categoryText: activity.item.category,
  seckillPriceText: `¥${activity.seckillPrice}`,
  originalPriceText: `¥${activity.item.price}`,
  totalStockText: `共 ${activity.totalStock} 件`,
  remainingStockText: `剩 ${activity.remainingStock} 件`,
  soldRatioText: `已抢 ${toSoldPercent(activity.soldRatio)}%`,
  soldRatioPercent: toSoldPercent(activity.soldRatio),
  purchaseLimitText: `每人限购 ${activity.purchaseLimit} 件`,
  myPurchasedText: `本账号已抢 ${myPurchasedQuantity} 件`,
  quotaText: `还可抢 ${remainingQuota(activity.purchaseLimit, myPurchasedQuantity)} 件`,
  statusText: SECKILL_STATUS_TEXT[activity.status],
})
