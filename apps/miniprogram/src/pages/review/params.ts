/**
 * P-14 评价页 query 解析(任务 3.4)。
 *
 * 参数名与契约一致:`orderId`(出处 `apps/miniprogram/docs/02-页面接口映射.md` §十一 P-14、
 * `src/router/routes.ts` 的 P-14 注册项)。页面内 MUST NOT 二次改名。
 *
 * 缺 `orderId` 时返回 null,由页面直接进入拒绝态(不白屏、不发请求、不猜订单)——
 * 本页没有任何可评价的兜底对象,猜测订单号会把评价写到别人的订单上。
 */

import type { RawQuery } from '../../router'

/** P-14 归一后的 query:键名即契约路径参数名,可直接用于拼请求路径 */
export interface ReviewQuery {
  readonly orderId: string
}

/** 读一个非空字符串参数;数字按十进制字符串收,其余类型视为未提供 */
const readText = (raw: RawQuery, key: string): string | null => {
  const value = raw[key]
  if (typeof value === 'string') {
    const trimmed = value.trim()
    return trimmed === '' ? null : trimmed
  }
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return null
}

/** P-14 query → 契约路径参数;缺 `orderId` 返回 null(页面呈现拒绝态) */
export const parseReviewQuery = (raw: RawQuery = {}): ReviewQuery | null => {
  const orderId = readText(raw, 'orderId')
  return orderId === null ? null : { orderId }
}
