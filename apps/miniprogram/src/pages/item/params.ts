/**
 * P-10 商品详情页 query 解析(任务 2.8)。
 *
 * 参数名与契约一致(`src/router/routes.ts` 的 P-10 注册项 / docs/02 §十一):
 * - `itemId`:契约路径参数(`GET /prod/items/{itemId}`),**必填**;
 * - `skuId`:契约规格编号(`SkuView.skuId`),**可选**,用于预选规格。
 *
 * 缺 `itemId` 时返回 null,由页面呈现「缺少商品参数」态(MUST NOT 白屏、MUST NOT 猜商品);
 * `skuId` 缺省或非法都不算缺参,由页面回退到首个可售规格(见 `detail.ts` 的 `selectInitialSku`)。
 */

import type { RawQuery } from '../../router'

/** P-10 归一后的 query:键名即契约名,可直接作为请求参数使用 */
export interface ItemDetailQuery {
  readonly itemId: string
  readonly skuId: string | null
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
 * P-10 query → 契约参数。
 * `itemId` 缺失返回 null(页面据此进入缺参态);`skuId` 缺失返回 null(页面回退默认规格)。
 */
export const parseItemDetailQuery = (raw: RawQuery = {}): ItemDetailQuery | null => {
  const itemId = readText(raw, 'itemId')
  if (itemId === null) return null
  return { itemId, skuId: readText(raw, 'skuId') }
}
