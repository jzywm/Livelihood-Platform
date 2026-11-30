/**
 * P-14 评价页纯逻辑单测(任务 3.4)。
 *
 * 覆盖「仅已收货可进入」的判据(`COMPLETED` 唯一放行,不臆造 `PENDING_ACCEPTANCE` 等自动流转)、
 * 契约 path(R14「提交走交易侧」的静态一半)、评分/内容校验(契约 `maxLength=1000`)、
 * 草稿 → 契约请求体、订单摘要视图。
 */

import { describe, expect, it } from 'vitest'
import {
  COMMENT_MAX_LENGTH,
  DEFAULT_RATING,
  ORDER_DETAIL_PATH_TEMPLATE,
  RATING_MAX,
  REVIEWABLE_STATUSES,
  REVIEW_SUBMIT_PATH_TEMPLATE,
  buildOrderDetailPath,
  buildReviewSubmitPath,
  describeOrderStatus,
  isReviewableStatus,
  ratingOptions,
  toReviewOrderView,
  toReviewRequestBody,
  validateReviewDraft,
} from './data'
import type { OrderDetail, OrderStatus } from './data'

const NON_REVIEWABLE_STATUSES: readonly OrderStatus[] = [
  'PENDING_PAYMENT',
  'PAID',
  'SHIPPED',
  'PENDING_ACCEPTANCE',
  'REFUNDING',
  'REFUNDED',
  'DISPUTING',
  'CLOSED',
]

const order = (overrides: Partial<OrderDetail> = {}): OrderDetail => ({
  orderId: 'O-20260901004',
  itemId: 'item_20260901001',
  itemName: '小麦种子（50kg/袋）',
  qty: 5,
  totalAmount: 640,
  status: 'COMPLETED',
  createdAt: '2026-09-06T14:00:00Z',
  ...overrides,
})

describe('P-14 仅已收货可评价（契约 OrderStatus）', () => {
  it('只有 COMPLETED（已完成/已收货）放行', () => {
    expect(REVIEWABLE_STATUSES).toEqual(['COMPLETED'])
    expect(isReviewableStatus('COMPLETED')).toBe(true)
  })

  it('其余契约状态（含待验收 PENDING_ACCEPTANCE）一律不放行', () => {
    for (const status of NON_REVIEWABLE_STATUSES) {
      expect(isReviewableStatus(status), status).toBe(false)
    }
    expect(isReviewableStatus(undefined)).toBe(false)
    expect(isReviewableStatus(null)).toBe(false)
  })

  it('状态文案取契约枚举含义，未知值原样回显', () => {
    expect(describeOrderStatus('PENDING_PAYMENT')).toBe('待支付')
    expect(describeOrderStatus('SHIPPED')).toBe('已发货')
    expect(describeOrderStatus('COMPLETED')).toContain('已收货')
    expect(describeOrderStatus(undefined)).toBe('未知状态')
  })
})

describe('P-14 请求 path：提交走交易侧（不是 PROD）', () => {
  it('订单详情 path 取 TRADE 的 TRD-3', () => {
    expect(ORDER_DETAIL_PATH_TEMPLATE).toBe('/trade/orders/{orderId}')
    expect(buildOrderDetailPath('O-1')).toBe('/trade/orders/O-1')
  })

  it('评价提交 path 取 TRADE 的 TRD-6，且不含任何 PROD 前缀', () => {
    expect(REVIEW_SUBMIT_PATH_TEMPLATE).toBe('/trade/orders/{orderId}/review')
    expect(REVIEW_SUBMIT_PATH_TEMPLATE.startsWith('/trade/')).toBe(true)
    expect(REVIEW_SUBMIT_PATH_TEMPLATE).not.toContain('/prod/')
    expect(buildReviewSubmitPath('O-1')).toBe('/trade/orders/O-1/review')
  })

  it('路径参数编码后再拼，避免特殊字符把路径断成两段', () => {
    expect(buildReviewSubmitPath('O 1/2')).toBe('/trade/orders/O%201%2F2/review')
  })
})

describe('P-14 评价内容校验（契约 maxLength=1000、评分 1~5）', () => {
  it('空内容 / 纯空白不发请求', () => {
    expect(validateReviewDraft({ rating: 5, comment: '' })).toBe('请填写评价内容')
    expect(validateReviewDraft({ rating: 5, comment: '   ' })).toBe('请填写评价内容')
  })

  it('超长按契约上限拦截，等于上限放行', () => {
    expect(COMMENT_MAX_LENGTH).toBe(1000)
    expect(validateReviewDraft({ rating: 5, comment: '好'.repeat(1001) })).toBe(
      '评价内容不能超过 1000 字',
    )
    expect(validateReviewDraft({ rating: 5, comment: '好'.repeat(1000) })).toBeNull()
  })

  it('评分必须落在契约 1~5 的整数区间', () => {
    expect(validateReviewDraft({ rating: 0, comment: '不错' })).toBe('请选择 1~5 星评分')
    expect(validateReviewDraft({ rating: RATING_MAX + 1, comment: '不错' })).toBe(
      '请选择 1~5 星评分',
    )
    expect(validateReviewDraft({ rating: 3.5, comment: '不错' })).toBe('请选择 1~5 星评分')
    expect(validateReviewDraft({ rating: 1, comment: '不错' })).toBeNull()
  })

  it('请求体只写契约字段，内容去首尾空白', () => {
    expect(toReviewRequestBody({ rating: 4, comment: '  到货快，包装完好  ' })).toEqual({
      rating: 4,
      comment: '到货快，包装完好',
    })
    expect(Object.keys(toReviewRequestBody({ rating: 4, comment: '好' }))).toEqual([
      'rating',
      'comment',
    ])
  })
})

describe('P-14 订单摘要与评分选项', () => {
  it('摘要只取契约字段', () => {
    expect(toReviewOrderView(order())).toEqual({
      orderId: 'O-20260901004',
      itemName: '小麦种子（50kg/袋）',
      statusText: '已完成（已收货）',
      totalAmountText: '¥640.00',
    })
  })

  it('缺省评分为 5 星，选项按当前值高亮', () => {
    expect(DEFAULT_RATING).toBe(5)
    const options = ratingOptions(3)
    expect(options.map((option) => option.value)).toEqual([1, 2, 3, 4, 5])
    expect(options.filter((option) => option.active).map((option) => option.value)).toEqual([3])
  })
})
