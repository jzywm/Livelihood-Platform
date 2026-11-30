/**
 * P-12 下单确认页 query 解析(任务 3.2;R8:逻辑放 `confirm-*.ts`,`.vue` 只装配)。
 *
 * query 名以 `src/router/routes.ts` 的 P-12 注册项为准:`itemId` + `skuId` + `source`
 * (docs/02-页面接口映射.md §十一)。本页只读这三个参数:
 * - `itemId` 必填,直接作为 `OrderCreateRequest.itemId`(契约字段名,不改名);
 * - `skuId` 只用于在 `GET /prod/items/{itemId}/skus` 的返回里预选规格、展示规格价,
 *   **不进入建单请求体**——契约 `OrderCreateRequest` 只有 `itemId` + `qty`
 *   (联调口径 P-33:本期下单是商品级,不补 `skuId` 入参);
 * - `source` 只作来源展示,不是契约字段,也不进入请求体。
 */

import type { RawQuery } from '../../router'

/** P-12 解析后的 query:键名与路由注册项一致 */
export interface OrderConfirmQuery {
  readonly itemId: string
  readonly skuId: string | null
  readonly source: string | null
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

/**
 * 解析 `onLoad` 的 query。
 *
 * 缺 `itemId` 时返回 null:页面落「缺少商品参数」态,不发请求、不猜商品
 * (与 P-10 缺参处理同口径)。
 */
export const parseOrderConfirmQuery = (raw: RawQuery = {}): OrderConfirmQuery | null => {
  const itemId = readText(raw, 'itemId')
  if (itemId === null) return null
  return {
    itemId,
    skuId: readText(raw, 'skuId'),
    source: readText(raw, 'source'),
  }
}
