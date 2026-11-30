/**
 * P-10 商品详情的纯逻辑层(任务 2.8):契约出参 → 视图模型,以及三条与本页验收直接相关的判定。
 *
 * 1. **可售状态取服务端派生标记**:`SkuView.available` 由服务端派生(=`stock > 0`,
 *    services/prod/docs/openapi.yaml:1088-1091,并明确「前端 MUST NOT 自行计算」)。
 *    本页所有「可售 / 售罄 / 不可选 / 购买入口可点」判定只读 `available`,
 *    **MUST NOT 用 `stock > 0` 重算**(口径:契约已提供派生标记,无需 stock 兜底)。
 * 2. **正评率缺省 → 「暂无评分」**:`ItemReviewPage.positiveRate` 可缺省
 *    (无评价或评价读失败,services/prod/docs/openapi.yaml:1163-1168)。
 *    `null` / `undefined` / 缺字段一律渲染「暂无评分」;`'0.0000'` 是合法值,渲染 `0%`,
 *    两者 MUST 分流(见 `toPositiveRateText`)。
 * 3. **库存口径 P-33**:本期不扣库存、下单只读商品,`stock` 只作静态展示,
 *    页面 MUST NOT 暗示「已扣库存 / 已回补」。
 *
 * 本文件不取数、不依赖 Vue,便于逐条单测(取数与状态机见 `use-item-detail.ts`)。
 */

import type { ItemDetailResult, ItemReviewPage, SkuView } from './data'

/** 详情页每个数据区块的状态:与四态容器 `DataState` 同名,不含「缺参」专用态 */
export type SectionState = 'loading' | 'ready' | 'empty' | 'error'

/** 错误态归类的两种文案档位(与 `DataState` 的 `errorKind` 同口径) */
export type DataErrorKind = 'network' | 'service'

/** 正评率缺省时的唯一文案(spec「正评率缺省」) */
export const POSITIVE_RATE_MISSING_TEXT = '暂无评分'

/** 商品状态枚举文案(`ItemStatus`,services/prod/docs/openapi.yaml:1088) */
const ITEM_STATUS_LABELS: Readonly<Record<string, string>> = {
  DRAFT: '草稿',
  REVIEWING: '审核中',
  LISTED: '在售',
  DELISTED: '已下架',
  FORCE_DELISTED: '强制下架',
}

/** 主信息区视图(只含契约字段,不取契约外字段) */
export interface ItemMainView {
  readonly itemId: string
  readonly name: string
  readonly categoryText: string
  readonly priceText: string
  readonly specText: string | null
  readonly unitText: string | null
  readonly statusText: string
  readonly supplierNameText: string | null
  readonly creditScoreText: string | null
  readonly riskNoticeText: string | null
}

/** 单个规格的展示条目 */
export interface SkuOptionView {
  readonly skuId: string
  readonly specText: string
  readonly priceText: string
  readonly stockText: string
  readonly available: boolean
  readonly availabilityText: string
}

/** 评价摘要:`positiveRateText` 与 `countText` 分开渲染,「暂无评分」不污染评价条数 */
export interface ReviewSummaryView {
  readonly positiveRateText: string
  readonly countText: string
}

/** 单条评价视图 */
export interface ReviewItemView {
  readonly reviewId: string
  readonly ratingText: string
  readonly content: string
  readonly buyerNameMasked: string
  readonly createdAtText: string
}

/** 只关心可售标记的结构:派生标记判定不要求完整 SKU 视图 */
export interface AvailabilityFlag {
  readonly available: boolean
}

const readText = (value: string | undefined | null): string | null => {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed === '' ? null : trimmed
}

/** 价格是 string 小数(不反推、不做浮点换算);缺失给占位符 */
export const formatPrice = (value: string | undefined): string => {
  const price = readText(value)
  return price === null ? '—' : `¥${price}`
}

const ISO_DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/

/**
 * `date-time` → `YYYY-MM-DD HH:mm`。
 * 只做字面量截取、不经过 `Date` 时区换算(与 P-06 同口径:服务端给 UTC,页面不擅自加 8 小时)。
 */
export const formatDateTime = (value: string | undefined): string => {
  if (typeof value !== 'string') return '—'
  const matched = ISO_DATE_TIME.exec(value)
  if (matched === null) return value
  return `${matched[1]}-${matched[2]}-${matched[3]} ${matched[4]}:${matched[5]}`
}

/**
 * 正评率 → 展示文案。契约值域 0~1 的字符串(`'0.9600'`),可缺省。
 *
 * - `null` / `undefined` / 缺字段 / 空串 / 非数值 →「暂无评分」;
 * - `0` 与 `'0.0000'` 是**合法值**,渲染 `0%`,不得与缺省混为一谈;
 * - `'0.9600'` → `96%`;`'0.9555'` → `95.55%`(最多两位小数,去掉无意义的尾零)。
 */
export const toPositiveRateText = (value: unknown): string => {
  if (value === null || value === undefined) return POSITIVE_RATE_MISSING_TEXT
  const text = typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : ''
  if (text === '') return POSITIVE_RATE_MISSING_TEXT
  const rate = Number(text)
  if (!Number.isFinite(rate) || rate < 0 || rate > 1) return POSITIVE_RATE_MISSING_TEXT
  const percent = Math.round(rate * 10000) / 100
  const formatted = percent.toFixed(2).replace(/\.?0+$/, '')
  return `${formatted}%`
}

/** 商品主信息:无 `item`(空聚合)返回 null,由页面呈现空态而不是空白卡片 */
export const toItemMainView = (
  result: ItemDetailResult | null | undefined,
): ItemMainView | null => {
  const item = result?.item
  if (item === undefined || item === null) return null
  const name = readText(item.name)
  if (name === null) return null
  return {
    itemId: item.itemId,
    name,
    categoryText: readText(item.category) ?? '未分类',
    priceText: formatPrice(item.price),
    specText: readText(item.spec),
    unitText: readText(item.unit),
    statusText: ITEM_STATUS_LABELS[item.status] ?? item.status,
    supplierNameText: readText(result?.supplierProfile?.name),
    creditScoreText:
      typeof item.creditScore === 'number' && Number.isFinite(item.creditScore)
        ? String(item.creditScore)
        : null,
    riskNoticeText: readText(item.riskNotice),
  }
}

/**
 * 单个 SKU → 展示条目。
 *
 * 可售/售罄**只读服务端 `available`**;`stock` 仅作静态数字展示(口径 P-33),
 * 不用它推导可售状态,也不推导「已扣 / 已回补」。
 */
export const toSkuOptionView = (sku: SkuView): SkuOptionView => {
  const spec = typeof sku.spec === 'string' ? sku.spec.trim() : ''
  const stock = typeof sku.stock === 'number' && Number.isFinite(sku.stock) ? String(sku.stock) : '—'
  const available = sku.available === true
  return {
    skuId: sku.skuId,
    specText: spec === '' ? '默认规格' : spec,
    priceText: formatPrice(sku.price),
    stockText: `库存 ${stock}`,
    available,
    availabilityText: available ? '可售' : '售罄',
  }
}

/** 全量 SKU → 展示条目(顺序即服务端返回顺序) */
export const toSkuOptionViews = (skus: readonly SkuView[] | undefined): SkuOptionView[] =>
  (skus ?? []).map(toSkuOptionView)

/**
 * 初始选中规格:优先 query 带来的 `skuId`(用户意图),否则首个**服务端标记可售**的规格,
 * 再否则首个规格(仅用于展示价格/库存,购买入口会因不可售而置灰)。
 */
export const selectInitialSku = <T extends { readonly skuId: string; readonly available: boolean }>(
  skus: readonly T[],
  requestedSkuId: string | null,
): T | null => {
  if (requestedSkuId !== null) {
    const requested = skus.find((sku) => sku.skuId === requestedSkuId)
    if (requested !== undefined) return requested
  }
  return skus.find((sku) => sku.available === true) ?? skus[0] ?? null
}

/** 全部规格均不可售(空列表不算「全部售罄」,由空态单独表达) */
export const isAllSoldOut = (skus: readonly AvailabilityFlag[]): boolean =>
  skus.length > 0 && skus.every((sku) => sku.available !== true)

/** 评价摘要:正评率缺省按「暂无评分」,评价条数单独成文 */
export const toReviewSummaryView = (page: ItemReviewPage): ReviewSummaryView => {
  const count = typeof page.reviewCount === 'number' && Number.isFinite(page.reviewCount)
    ? page.reviewCount
    : 0
  return {
    positiveRateText: toPositiveRateText(page.positiveRate),
    countText: `${count} 条评价`,
  }
}

/** 评价列表 → 展示条目(`buyerNameMasked` 已脱敏,原样展示) */
export const toReviewItemViews = (page: ItemReviewPage): ReviewItemView[] =>
  (page.items ?? []).map((review) => ({
    reviewId: review.reviewId,
    ratingText: `${review.rating} 分`,
    content: review.content,
    buyerNameMasked: review.buyerNameMasked,
    createdAtText: formatDateTime(review.createdAt),
  }))
