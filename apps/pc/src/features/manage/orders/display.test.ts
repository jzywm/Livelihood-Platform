/**
 * 订单状态文案与筛选项用例(openspec 变更 add-manage-backoffice-pages · 任务 5.2)。
 *
 * 锁三件事:
 * - 九个契约枚举全部有文案(文案取契约 description,不自造、不漏项);
 * - 地址栏 `status` 的合法性判定只认契约枚举;
 * - 筛选选项 = 全部状态 + 九个枚举,值即端点参数原值。
 */
import { describe, expect, it } from 'vitest'
import {
  ORDER_STATUS_ALL,
  ORDER_STATUS_FILTER_OPTIONS,
  ORDER_STATUS_VALUES,
  isOrderStatus,
  orderStatusLabel,
} from './display'

describe('订单状态文案(契约 OrderStatus 九值)', () => {
  it.each([
    ['PENDING_PAYMENT', '待付款'],
    ['PAID', '已付款'],
    ['SHIPPED', '已发货'],
    ['PENDING_ACCEPTANCE', '待验收'],
    ['COMPLETED', '已完成'],
    // complete-trade-service 8.2 / design.md Risks:裁剪版 REFUNDING 是终态,不写「退款中」
    ['REFUNDING', '售后处理中（裁剪版无自动退款）'],
    ['REFUNDED', '已退款'],
    ['DISPUTING', '争议中'],
    ['CLOSED', '已关闭'],
  ] as const)('%s → %s', (status, label) => {
    expect(orderStatusLabel(status)).toBe(label)
  })

  it('枚举清单与契约一致(9 值,顺序同生成物)', () => {
    expect(ORDER_STATUS_VALUES).toEqual([
      'PENDING_PAYMENT',
      'PAID',
      'SHIPPED',
      'PENDING_ACCEPTANCE',
      'COMPLETED',
      'REFUNDING',
      'REFUNDED',
      'DISPUTING',
      'CLOSED',
    ])
  })
})

describe('地址栏状态值校验', () => {
  it('契约枚举为合法值', () => {
    for (const status of ORDER_STATUS_VALUES) expect(isOrderStatus(status)).toBe(true)
  })

  it.each([null, undefined, '', 'pending_payment', 'UNKNOWN', 'PAID '])(
    '契约外取值 %s 判为不合法(按未筛选处理)',
    (value) => {
      expect(isOrderStatus(value)).toBe(false)
    },
  )
})

describe('筛选选项', () => {
  it('首项是「全部状态」(空串),其后与九个枚举逐一对应', () => {
    expect(ORDER_STATUS_FILTER_OPTIONS).toHaveLength(ORDER_STATUS_VALUES.length + 1)
    expect(ORDER_STATUS_FILTER_OPTIONS[0]).toEqual({ value: ORDER_STATUS_ALL, label: '全部状态' })
    expect(ORDER_STATUS_ALL).toBe('')
    expect(ORDER_STATUS_FILTER_OPTIONS.slice(1).map((option) => option.value)).toEqual([
      ...ORDER_STATUS_VALUES,
    ])
    expect(ORDER_STATUS_FILTER_OPTIONS.slice(1).map((option) => option.label)).toEqual(
      ORDER_STATUS_VALUES.map((status) => orderStatusLabel(status)),
    )
  })
})