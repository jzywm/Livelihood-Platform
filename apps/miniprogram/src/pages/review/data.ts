/**
 * P-14 评价页的数据面(任务 3.4;R8:逻辑在本文件与 `use-review.ts`,`.vue` 只装配)。
 *
 * 三条契约口径(逐条读过 `services/trade/docs/openapi.yaml` 再写,不自造字段/接口):
 *
 * 1. **订单状态从哪来**:`GET /trade/orders/{orderId}`(TRD-3)→ `OrderDetailResult.order.status`,
 *    类型是契约 `OrderStatus` 枚举
 *    `PENDING_PAYMENT / PAID / SHIPPED / PENDING_ACCEPTANCE / COMPLETED / REFUNDING / REFUNDED / DISPUTING / CLOSED`。
 *    本页「已收货」只认 **`COMPLETED` 已完成(放款+互评)**——状态机口径
 *    `PENDING_PAYMENT → PAID → SHIPPED → PENDING_ACCEPTANCE → COMPLETED`,
 *    `PENDING_ACCEPTANCE` 是「待验收(48h)」尚未收货,契约里没有「待评价」这一状态,
 *    故 MUST NOT 自行把 `PENDING_ACCEPTANCE` 当成可评价(P-35/P-36:不臆造自动流转)。
 *
 * 2. **提交走交易侧**:`POST /trade/orders/{orderId}/review` → `TradeReviewRequest` / `TradeReviewResult`
 *    (T-13;评价写入权威在 TRADE,D23)。本页 **MUST NOT** 调 PROD 的任何写接口;
 *    PROD 的 `GET /prod/items/{itemId}/reviews` 只读聚合,属商品详情页(P-10)。
 *
 * 3. **回显口径**:契约提交响应只有 `reviewId`(`TradeReviewResult` 必填项仅此一项),
 *    不含评价对象,所以本页提交成功后**只**提示成功 + 展示评价编号,
 *    MUST NOT 在本地拼一条假评价来冒充「商品详情评价列表已回显」。
 *
 * 本文件不取数、不依赖 Vue,便于逐条单测(状态机见 `use-review.ts`)。
 */

import type { trade } from '@minsheng/api-client/src/generated'

/** 契约类型别名(唯一来源:`packages/api-client/src/generated` 的 OpenAPI 生成物) */
export type OrderStatus = trade.components['schemas']['OrderStatus']
export type OrderDetail = trade.components['schemas']['OrderDetail']
export type OrderDetailResult = trade.components['schemas']['OrderDetailResult']
export type ReviewRequestBody = trade.components['schemas']['TradeReviewRequest']
export type ReviewResult = trade.components['schemas']['TradeReviewResult']

/** 订单详情 path 模板(TRD-3;`{orderId}` 是契约路径参数) */
export const ORDER_DETAIL_PATH_TEMPLATE = '/trade/orders/{orderId}'

/** 评价提交 path 模板(TRD-6;交易侧,不是 PROD 的 `/prod/...`) */
export const REVIEW_SUBMIT_PATH_TEMPLATE = '/trade/orders/{orderId}/review'

/** 幂等键场景 slug(形态 `<slug>:<uuid v4>`;总长与字符集由 `newIdempotencyKey` 校验) */
export const REVIEW_INTENT = 'trade.review'

/** 评价内容上限:契约 `TradeReviewRequest.comment.maxLength = 1000`(不另立口径) */
export const COMMENT_MAX_LENGTH = 1000

/** 评分区间:契约 `TradeReviewRequest.rating` 为 1~5(必填) */
export const RATING_MIN = 1
export const RATING_MAX = 5

/** 进入页面时的默认评分:5 星(契约必填,给一个可提交的初始值,不做「未评分」拦截) */
export const DEFAULT_RATING = 5

/** 可评价状态:只有 `COMPLETED`(已完成 = 已收货并放款)可以进入与提交 */
export const REVIEWABLE_STATUSES: readonly OrderStatus[] = ['COMPLETED']

/** 订单状态文案(取自契约 `OrderStatus` 的枚举说明) */
const ORDER_STATUS_LABELS: Readonly<Record<OrderStatus, string>> = {
  PENDING_PAYMENT: '待支付',
  PAID: '已支付',
  SHIPPED: '已发货',
  PENDING_ACCEPTANCE: '待验收',
  COMPLETED: '已完成（已收货）',
  REFUNDING: '退款中',
  REFUNDED: '已退款',
  DISPUTING: '争议中',
  CLOSED: '已关闭',
}

/** 状态是否允许评价(唯一判据,页面与单测都从这里取,不各写一份) */
export const isReviewableStatus = (status: OrderStatus | undefined | null): boolean =>
  status !== undefined && status !== null && REVIEWABLE_STATUSES.includes(status)

/** 契约状态 → 中文文案;未知值原样回显,不吞掉服务端新枚举 */
export const describeOrderStatus = (status: OrderStatus | undefined | null): string => {
  if (status === undefined || status === null) return '未知状态'
  return ORDER_STATUS_LABELS[status] ?? status
}

/** 路径参数编码:只编码契约路径段,页面不二次改名 */
const buildTradePath = (template: string, orderId: string): string =>
  template.replace('{orderId}', encodeURIComponent(orderId))

/** 订单详情 path(读;用于进入页时判定订单状态) */
export const buildOrderDetailPath = (orderId: string): string =>
  buildTradePath(ORDER_DETAIL_PATH_TEMPLATE, orderId)

/** 评价提交 path(写;交易侧) */
export const buildReviewSubmitPath = (orderId: string): string =>
  buildTradePath(REVIEW_SUBMIT_PATH_TEMPLATE, orderId)

/** 页面上的评分输入(纯展示选项) */
export interface RatingOption {
  readonly value: number
  readonly label: string
  readonly active: boolean
}

/** 按当前选中评分生成 1~5 的选项 */
export const ratingOptions = (selected: number): readonly RatingOption[] =>
  Array.from({ length: RATING_MAX }, (_, index) => {
    const value = index + RATING_MIN
    return { value, label: `${value} 星`, active: value === selected }
  })

/** 评价草稿(评分 + 内容) */
export interface ReviewDraft {
  readonly rating: number
  readonly comment: string
}

/**
 * 就地校验:返回第一条不合契约的提示,全部合规则返回 null。
 *
 * 只校验契约里有的约束(评分 1~5、内容 ≤ 1000)与「内容必填」这一页面口径;
 * 校验不过 MUST NOT 发请求,提示就地展示(不跳页、不只弹一个通用失败)。
 */
export const validateReviewDraft = (draft: ReviewDraft): string | null => {
  if (
    !Number.isInteger(draft.rating) ||
    draft.rating < RATING_MIN ||
    draft.rating > RATING_MAX
  ) {
    return `请选择 ${RATING_MIN}~${RATING_MAX} 星评分`
  }
  if (draft.comment.trim() === '') return '请填写评价内容'
  if (draft.comment.length > COMMENT_MAX_LENGTH) {
    return `评价内容不能超过 ${COMMENT_MAX_LENGTH} 字`
  }
  return null
}

/** 草稿 → 契约请求体(只写契约字段;`comment` 去首尾空白后提交) */
export const toReviewRequestBody = (draft: ReviewDraft): ReviewRequestBody => ({
  rating: draft.rating,
  comment: draft.comment.trim(),
})

/** 金额文案(元,两位小数;契约 `totalAmount` 是 number) */
const formatAmount = (amount: number | undefined): string =>
  typeof amount === 'number' && Number.isFinite(amount) ? `¥${amount.toFixed(2)}` : '—'

/** 订单摘要视图(只取契约字段,用于让用户确认评的是哪一单) */
export interface ReviewOrderView {
  readonly orderId: string
  readonly itemName: string
  readonly statusText: string
  readonly totalAmountText: string
}

/** 契约订单 → 页面摘要 */
export const toReviewOrderView = (order: OrderDetail): ReviewOrderView => ({
  orderId: order.orderId,
  itemName: order.itemName ?? '未命名商品',
  statusText: describeOrderStatus(order.status),
  totalAmountText: formatAmount(order.totalAmount),
})
