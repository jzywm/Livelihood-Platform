/**
 * P-12 下单确认的纯逻辑层(任务 3.2):契约出参 → 展示视图,以及本页两条硬口径。
 *
 * 1. **金额以服务端为准,前端不重算**(R8 / 联调口径 P-02):
 *    - 商品/规格价是 PROD 契约里的**字符串小数**,原样展示、不转 number;
 *    - 订单金额只用 TRADE `OrderDetail.totalAmount`(契约现有类型是 number),
 *      **MUST NOT** 用「单价 × 数量」在前端算一个金额覆盖它;
 *    - 两种类型并存是 P-02 的既有分歧,页面按契约现状渲染并标注「口径 P-02」。
 * 2. **支付是模拟**:本期无真实支付通道(TRADE `/pay` 契约写明 `simulated` 固定 true),
 *    支付区文案必须含「模拟」且不引导真实付款。
 *
 * 本文件不取数、不依赖 Vue,便于逐条单测(取数、状态机与幂等键见 `confirm-page.ts`)。
 */

import type { ItemDetail, OrderDetail, PayResult, SkuView } from './confirm-data'

/** 本页下单数量:契约 `OrderCreateRequest.qty` 最小 1;P-12 query 没有数量参数,缺省一件 */
export const ORDER_QTY = 1

/** 金额口径标注(P-02:字符串小数与 number 的分歧,按契约现状渲染) */
export const MONEY_STANDARD_TEXT =
  '口径 P-02：商品价格按契约字符串小数展示，订单金额为 number；两者均以服务端返回为准，前端不重算'

/** 收货地址/联系电话在契约里没有字段时的提示(只说明缺字段,不臆造收货信息) */
export const RECEIVER_ADDRESS_MISSING_TEXT = '契约未提供收货地址与联系电话（本期不采集）'

/** 订单尚未建立时,收货方信息只能等下单后由服务端返回 */
export const RECEIVER_PENDING_TEXT = '下单后由服务端订单返回'

/** 订单金额尚未取到时的占位(不拿前端计算的金额顶替) */
export const AMOUNT_PENDING_TEXT = '下单后以服务端订单金额为准'

/** 商品展示视图(只含契约字段) */
export interface OrderItemView {
  readonly itemId: string
  readonly name: string
  readonly specText: string
  readonly unitText: string | null
  /** 预选规格;没有 `skuId` 或规格列表不可用时为 null */
  readonly skuId: string | null
  /** 单价文案:优先规格价(`SkuView.price`),否则商品起售价(`ItemDetail.price`),都是服务端字符串 */
  readonly priceText: string
  readonly supplierNameText: string | null
}

/** 收货信息视图:只使用契约里存在的买方/卖方名称,地址与电话登记为契约缺口(口径 P-45) */
export interface ReceiverView {
  readonly buyerText: string
  readonly sellerText: string
  readonly addressText: string
}

/** 金额视图:单价与数量用于说明,订单金额只来自服务端订单详情 */
export interface OrderAmountView {
  readonly priceText: string
  readonly qtyText: string
  readonly totalAmountText: string
  /** server = 服务端 `OrderDetail.totalAmount`;pending = 还没取到 */
  readonly totalAmountSource: 'server' | 'pending'
  readonly standardText: string
}

const readText = (value: string | undefined | null): string | null => {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed === '' ? null : trimmed
}

/**
 * 金额 → 展示文案。
 *
 * - 字符串按契约原样拼 `¥`(**不做 Number 换算、不补零、不四舍五入**);
 * - number 用 `String` 原样展示,同样不做二次运算;
 * - 缺失给占位符。
 */
export const formatMoney = (value: string | number | null | undefined): string => {
  if (typeof value === 'string') {
    const text = value.trim()
    return text === '' ? '—' : `¥${text}`
  }
  if (typeof value === 'number' && Number.isFinite(value)) return `¥${String(value)}`
  return '—'
}

const ISO_DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/

/** `date-time` 字面量截取为 `YYYY-MM-DD HH:mm`,不经过本地时区换算 */
export const formatDateTime = (value: string | undefined): string => {
  if (typeof value !== 'string') return '—'
  const matched = ISO_DATE_TIME.exec(value)
  if (matched === null) return value
  return `${matched[1]}-${matched[2]}-${matched[3]} ${matched[4]}:${matched[5]}`
}

/**
 * 商品 + 预选规格 → 展示视图。
 * 缺商品名时返回 null,由页面呈现空态(不渲染半张卡片)。
 */
export const toOrderItemView = (
  item: ItemDetail | null | undefined,
  sku: SkuView | null,
): OrderItemView | null => {
  if (item === null || item === undefined) return null
  const name = readText(item.name)
  if (name === null) return null

  const spec = readText(sku?.spec) ?? readText(item.spec)
  const unit = readText(item.unit)
  return {
    itemId: item.itemId,
    name,
    specText: spec ?? '默认规格',
    unitText: unit,
    skuId: sku?.skuId ?? null,
    priceText: formatMoney(sku?.price ?? item.price),
    supplierNameText: readText(item.supplierName),
  }
}

/**
 * 预选规格:优先 query 带来的 `skuId`(用户意图),否则首个服务端标记可售的规格,
 * 再否则首个规格(仅展示价格;可售校验不在本页做,本页不做库存判定)。
 */
export const selectConfirmSku = <T extends { readonly skuId: string; readonly available: boolean }>(
  skus: readonly T[],
  requestedSkuId: string | null,
): T | null => {
  if (requestedSkuId !== null) {
    const requested = skus.find((sku) => sku.skuId === requestedSkuId)
    if (requested !== undefined) return requested
  }
  return skus.find((sku) => sku.available === true) ?? skus[0] ?? null
}

/**
 * 收货信息:买方/卖方名称是 `OrderDetail` 的契约字段(已脱敏);下单前买方未知,
 * 供货方可先用 PROD `ItemDetail.supplierName` 兜底。地址与电话契约没有字段,
 * 显式提示缺口而不是留白或臆造。
 */
export const toReceiverView = (
  order: OrderDetail | null,
  fallbackSeller: string | null = null,
): ReceiverView => ({
  buyerText: readText(order?.buyerName) ?? (order === null ? RECEIVER_PENDING_TEXT : '—'),
  sellerText: readText(order?.sellerName) ?? readText(fallbackSeller) ?? '—',
  addressText: RECEIVER_ADDRESS_MISSING_TEXT,
})

/**
 * 金额视图:订单金额**只读** `OrderDetail.totalAmount`;没有订单时显示占位,
 * 不按「单价 × 数量」补一个值(P-02 / 本页验收「金额来自服务端」)。
 */
export const toOrderAmountView = (
  order: OrderDetail | null,
  priceText: string,
  qty: number,
  pendingText: string = AMOUNT_PENDING_TEXT,
): OrderAmountView => ({
  priceText,
  qtyText: String(qty),
  totalAmountText: order === null ? pendingText : formatMoney(order.totalAmount),
  totalAmountSource: order === null ? 'pending' : 'server',
  standardText: MONEY_STANDARD_TEXT,
})

/** 支付区固定标注:支付是模拟的(不是可移除的演示文案) */
export const SIMULATED_PAYMENT_LABEL = '模拟支付'

/** 支付区说明:本期无真实支付通道,不引导真实付款 */
export const SIMULATED_PAYMENT_NOTE =
  '本期无真实支付通道，支付为模拟，不引导真实付款；支付参数由服务端按订单生成。'

/** 模拟支付结果文案:以契约 `simulated` 为准,不把未标记的结果说成模拟成功 */
export const toPayResultText = (result: PayResult): string => {
  if (result.simulated === true) {
    return `模拟支付成功：${formatDateTime(result.paidAt)}（simulated=true，无真实资金流转）`
  }
  return '支付结果未标记模拟（simulated≠true），请勿视为真实付款'
}
