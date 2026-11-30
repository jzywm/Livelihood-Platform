/**
 * P-03 列表的展示格式化(任务 2.3;R8:格式化逻辑放 TS,`.vue` 只装配)。
 *
 * 只做「契约字段 → 页面文案」的最后一步,不补契约外字段:契约 `MerchantListItem` 有
 * `creditScore` 与 `reviewRate`(0-1),没有距离、没有商品卡(**口径 P-18**)。
 */

/** 信用分:契约 `[0,100]` 的数字;缺失 / 非法显示「暂无」而不是 0 */
export const formatCreditScore = (score: number | null | undefined): string =>
  typeof score === 'number' && Number.isFinite(score) ? String(score) : '暂无'

/** 好评率:契约是 0-1 的小数,页面按百分比展示;缺失 / 非法显示「暂无评分」 */
export const formatReviewRate = (rate: number | null | undefined): string => {
  if (typeof rate !== 'number' || !Number.isFinite(rate)) return '暂无评分'
  return `${Math.round(rate * 100)}%`
}
