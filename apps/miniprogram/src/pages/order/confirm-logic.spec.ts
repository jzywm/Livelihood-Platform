/**
 * P-12 纯逻辑单测(任务 3.2):金额口径、收货信息、支付模拟文案。
 *
 * 重点不是「能不能格式化」,而是两条验收口径:
 * - 金额只来自服务端 `OrderDetail.totalAmount`,不能用 `单价 × 数量` 覆盖(P-02);
 * - 支付文案必须含「模拟」,且 `simulated≠true` 时不得说成模拟成功。
 */

import { describe, expect, it } from 'vitest'
import type { ItemDetail, OrderDetail, PayResult, SkuView } from './confirm-data'
import {
  AMOUNT_PENDING_TEXT,
  MONEY_STANDARD_TEXT,
  ORDER_QTY,
  RECEIVER_ADDRESS_MISSING_TEXT,
  RECEIVER_PENDING_TEXT,
  SIMULATED_PAYMENT_LABEL,
  SIMULATED_PAYMENT_NOTE,
  formatDateTime,
  formatMoney,
  selectConfirmSku,
  toOrderAmountView,
  toOrderItemView,
  toPayResultText,
  toReceiverView,
} from './confirm-logic'

const item = (): ItemDetail => ({
  itemId: 'item_1',
  name: '小麦种子（50kg/袋）',
  category: '农资',
  price: '10.00',
  unit: '袋',
  spec: '50kg/袋',
  supplierName: 'XX农资',
  status: 'LISTED',
})

const sku = (): SkuView => ({
  skuId: 'sku_1',
  spec: '50kg/袋',
  price: '10.00',
  stock: 120,
  available: true,
})

const order = (totalAmount = 25): OrderDetail => ({
  orderId: 'O-1',
  itemId: 'item_1',
  itemName: '小麦种子（50kg/袋）',
  buyerName: '李*店',
  sellerName: 'XX农资',
  qty: 1,
  totalAmount,
  status: 'PENDING_PAYMENT',
  createdAt: '2026-09-01T10:00:00Z',
})

describe('金额:字符串小数原样展示,number 不二次运算', () => {
  it('字符串价格不转 number、不补零(P-02 契约现状)', () => {
    expect(formatMoney('128.00')).toBe('¥128.00')
    expect(formatMoney('0.50')).toBe('¥0.50')
  })

  it('number 金额原样展示', () => {
    expect(formatMoney(2560)).toBe('¥2560')
    expect(formatMoney(25.5)).toBe('¥25.5')
  })

  it('缺失金额给占位符,不伪造 0 元', () => {
    expect(formatMoney(undefined)).toBe('—')
    expect(formatMoney(null)).toBe('—')
    expect(formatMoney('')).toBe('—')
  })

  it('商品单价优先取规格价,没有规格时取商品起售价', () => {
    expect(toOrderItemView(item(), sku())?.priceText).toBe('¥10.00')
    expect(toOrderItemView(item(), null)?.priceText).toBe('¥10.00')
    expect(toOrderItemView(null, sku())).toBeNull()
  })
})

describe('金额来自服务端:订单金额只读 OrderDetail.totalAmount', () => {
  it('订单金额取服务端 totalAmount,不等于单价 × 数量', () => {
    const view = toOrderAmountView(order(25), '¥10.00', ORDER_QTY)
    expect(view.totalAmountText).toBe('¥25')
    expect(view.totalAmountSource).toBe('server')
    // 前端若按 10 × 1 重算,这里会是 ¥10
    expect(view.totalAmountText).not.toBe('¥10')
  })

  it('订单尚未建立时只给占位,不拿前端计算值顶替', () => {
    const view = toOrderAmountView(null, '¥10.00', ORDER_QTY)
    expect(view.totalAmountText).toBe(AMOUNT_PENDING_TEXT)
    expect(view.totalAmountSource).toBe('pending')
  })

  it('金额区固定标注口径 P-02', () => {
    expect(MONEY_STANDARD_TEXT).toContain('口径 P-02')
    expect(toOrderAmountView(order(), '¥10.00', ORDER_QTY).standardText).toContain('口径 P-02')
  })
})

describe('收货信息:只用契约字段,缺字段显式提示', () => {
  it('下单前买方未知、卖方可用 PROD 供应商名兜底', () => {
    const view = toReceiverView(null, 'XX农资')
    expect(view.buyerText).toBe(RECEIVER_PENDING_TEXT)
    expect(view.sellerText).toBe('XX农资')
  })

  it('下单后买方/卖方取订单契约字段(脱敏名)', () => {
    const view = toReceiverView(order(), null)
    expect(view.buyerText).toBe('李*店')
    expect(view.sellerText).toBe('XX农资')
  })

  it('地址与电话契约没有字段,显式提示缺口而不是留白/臆造', () => {
    expect(toReceiverView(order(), null).addressText).toBe(RECEIVER_ADDRESS_MISSING_TEXT)
    expect(RECEIVER_ADDRESS_MISSING_TEXT).toContain('契约未提供')
  })
})

describe('规格预选与支付模拟文案', () => {
  it('规格预选:优先 query 指定,其次首个可售,再否则首个', () => {
    const skus = [
      { skuId: 'sku_a', available: false },
      { skuId: 'sku_b', available: true },
    ]
    expect(selectConfirmSku(skus, 'sku_a')?.skuId).toBe('sku_a')
    expect(selectConfirmSku(skus, 'sku_missing')?.skuId).toBe('sku_b')
    expect(selectConfirmSku([], 'sku_a')).toBeNull()
  })

  it('支付区文案含「模拟」且说明无真实通道', () => {
    expect(SIMULATED_PAYMENT_LABEL).toContain('模拟')
    expect(SIMULATED_PAYMENT_NOTE).toContain('模拟')
    expect(SIMULATED_PAYMENT_NOTE).toContain('无真实支付通道')
  })

  it('支付结果以契约 simulated 为准', () => {
    const simulated: PayResult = {
      orderId: 'O-1',
      status: 'PAID',
      paidAt: '2026-09-01T10:10:00Z',
      simulated: true,
    }
    expect(toPayResultText(simulated)).toContain('模拟支付成功')
    expect(toPayResultText(simulated)).toContain('simulated=true')

    const unmarked = { ...simulated, simulated: false } as unknown as PayResult
    expect(toPayResultText(unmarked)).toContain('未标记模拟')
  })

  it('时间只做字面量截取,不做本地时区换算', () => {
    expect(formatDateTime('2026-09-01T10:10:00Z')).toBe('2026-09-01 10:10')
    expect(formatDateTime(undefined)).toBe('—')
  })
})
