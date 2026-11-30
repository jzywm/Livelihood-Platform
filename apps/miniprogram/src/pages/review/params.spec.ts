/**
 * P-14 评价页 query 解析单测(任务 3.4)。
 *
 * query 名 `orderId` 是契约路径参数名(docs/02 §十一 P-14);缺参必须返回 null,
 * 由页面落拒绝态——不猜订单、不发请求。
 */

import { describe, expect, it } from 'vitest'
import { parseReviewQuery } from './params'

describe('P-14 query 解析（orderId）', () => {
  it('读契约参数名 orderId 并去首尾空白', () => {
    expect(parseReviewQuery({ orderId: ' O-20260901004 ' })).toEqual({
      orderId: 'O-20260901004',
    })
  })

  it('数字形态按十进制字符串收', () => {
    expect(parseReviewQuery({ orderId: 2026 })).toEqual({ orderId: '2026' })
  })

  it('缺参 / 空白 / 非法类型一律返回 null（页面据此拒绝）', () => {
    expect(parseReviewQuery({})).toBeNull()
    expect(parseReviewQuery({ orderId: '' })).toBeNull()
    expect(parseReviewQuery({ orderId: '   ' })).toBeNull()
    expect(parseReviewQuery({ orderId: { id: 'O-1' } })).toBeNull()
    expect(parseReviewQuery({ orderId: Number.NaN })).toBeNull()
  })
})
