/**
 * P-13 我的订单页数据面单测(任务 3.3;R9:本机未起后端,点验用等价单测覆盖)。
 *
 * 锁定:
 * - 可点性矩阵**由 `OrderStatus` 派生**:不可评价时评价入口 `enabled=false`(不是点击后报错);
 * - 状态筛选与分页参数:`status` 只发契约值、「全部」时不带该键、页大小夹到 100;
 * - 状态时间轴按契约 `occurredAt` 升序渲染,缺字段时不抛错、不白屏;
 * - 详情三段聚合(`order` / `escrow` / `split`)缺省时降级为 null,不编造字段。
 */

import { describe, expect, it } from 'vitest'
import {
  ALL_ORDER_STATUS,
  EMPTY_TIMELINE_TEXT,
  LOGISTICS_UNAVAILABLE_TEXT,
  ORDER_STATUSES,
  ORDER_STATUS_FILTERS,
  ORDER_STATUS_LABELS,
  buildOrderActions,
  buildOrderListQuery,
  orderStatusLabel,
  parseOrderListQuery,
  toOrderDetailView,
  toOrderRow,
  toTimelineRows,
} from './list-data'
import type {
  OrderDetailResult,
  OrderEvent,
  OrderEventsResult,
  OrderItem,
  OrderStatus,
} from './list-data'

const orderItem = (overrides: Partial<OrderItem> = {}): OrderItem => ({
  orderId: 'O-20260901001',
  itemName: '小麦种子（50kg/袋）',
  counterpartName: 'XX农资',
  totalAmount: 2560,
  status: 'PENDING_PAYMENT',
  createdAt: '2026-09-01T10:00:00Z',
  ...overrides,
})

const orderEvent = (overrides: Partial<OrderEvent> = {}): OrderEvent => ({
  eventId: 'evt_1',
  orderId: 'O-20260901001',
  status: 'PENDING_PAYMENT',
  actorRole: 'CONSUMER',
  occurredAt: '2026-09-01T10:00:00Z',
  note: null,
  ...overrides,
})

const eventsResult = (events: OrderEvent[]): OrderEventsResult => ({
  orderId: 'O-20260901001',
  events,
})

describe('状态枚举与筛选(契约 OrderStatus)', () => {
  it('九个状态与契约枚举一致,筛选项是「全部 + 九个状态」', () => {
    expect(ORDER_STATUSES).toEqual([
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
    expect(ORDER_STATUS_FILTERS).toHaveLength(10)
    expect(ORDER_STATUS_FILTERS[0]?.value).toBe(ALL_ORDER_STATUS)
    expect(ORDER_STATUS_FILTERS.slice(1).map((option) => option.value)).toEqual([
      ...ORDER_STATUSES,
    ])
    // 消费者侧把 SHIPPED 展示为「待收货」,值仍是契约枚举
    expect(ORDER_STATUS_LABELS.SHIPPED).toBe('待收货')
    expect(ORDER_STATUS_LABELS.REFUNDING).toBe('退款处理中')
  })
})

describe('可点性矩阵:全部由状态派生', () => {
  const cases: readonly {
    status: OrderStatus
    enabled: readonly ('cancel' | 'accept' | 'review')[]
  }[] = [
    { status: 'PENDING_PAYMENT', enabled: ['cancel'] },
    { status: 'PAID', enabled: [] },
    { status: 'SHIPPED', enabled: ['accept'] },
    { status: 'PENDING_ACCEPTANCE', enabled: ['accept'] },
    { status: 'COMPLETED', enabled: ['review'] },
    { status: 'REFUNDING', enabled: [] },
    { status: 'REFUNDED', enabled: [] },
    { status: 'DISPUTING', enabled: [] },
    { status: 'CLOSED', enabled: [] },
  ]

  it.each(cases)('$status 只有 $enabled 可点', ({ status, enabled }) => {
    const actions = buildOrderActions(status)
    const actual = (['cancel', 'accept', 'review'] as const).filter(
      (kind) => actions[kind].enabled,
    )
    expect(actual).toEqual(enabled)
  })

  it('不可评价状态下评价入口为不可点,并给出原因(不进点击后报错分支)', () => {
    const actions = buildOrderActions('PENDING_ACCEPTANCE')
    expect(actions.review.enabled).toBe(false)
    expect(actions.review.disabledReason).toBe('仅已完成订单可评价')
    expect(actions.review.label).toBe('去评价')
  })

  it('REFUNDING 是事实终态(P-36):三个入口全部不可点', () => {
    const actions = buildOrderActions('REFUNDING')
    expect(actions.cancel.enabled || actions.accept.enabled || actions.review.enabled).toBe(
      false,
    )
  })

  it('物流入口只在可配送状态可点:契约 OrderStatus 里只有 SHIPPED / PENDING_ACCEPTANCE', () => {
    const deliverable = ORDER_STATUSES.filter((status) => buildOrderActions(status).logistics.enabled)
    expect(deliverable).toEqual(['SHIPPED', 'PENDING_ACCEPTANCE'])
    expect(buildOrderActions('PENDING_PAYMENT').logistics.enabled).toBe(false)
    expect(buildOrderActions('PENDING_PAYMENT').logistics.disabledReason).toContain('仅已发货')
    expect(buildOrderActions('COMPLETED').logistics.enabled).toBe(false)
  })
})

describe('状态筛选与分页参数', () => {
  it('合法 query 原样归一:status 保持契约值、page/pageSize 转数字', () => {
    expect(parseOrderListQuery({ status: 'SHIPPED', page: '2', pageSize: '10' })).toEqual({
      status: 'SHIPPED',
      page: 2,
      pageSize: 10,
    })
  })

  it('非法 query 回退默认且不报错:未知状态 → 全部、页码 → 1、页大小 → 20', () => {
    expect(parseOrderListQuery({ status: 'WAITING', page: '0', pageSize: 'x' })).toEqual({
      status: ALL_ORDER_STATUS,
      page: 1,
      pageSize: 20,
    })
  })

  it('页大小夹到契约上限 100', () => {
    expect(parseOrderListQuery({ pageSize: '500' }).pageSize).toBe(100)
  })

  it('「全部」时不发 status 键;选中状态时把契约值放进查询串', () => {
    const all = buildOrderListQuery({ status: ALL_ORDER_STATUS, page: 1, pageSize: 20 })
    expect('status' in all).toBe(false)
    expect(all).toEqual({ page: 1, pageSize: 20 })

    const shipped = buildOrderListQuery({ status: 'SHIPPED', page: 3, pageSize: 20 })
    expect(shipped).toEqual({ status: 'SHIPPED', page: 3, pageSize: 20 })
  })
})

describe('列表条目 → 卡片视图', () => {
  it('渲染契约字段并按状态派生文案与入口', () => {
    const row = toOrderRow(orderItem({ status: 'SHIPPED' }))
    expect(row.itemName).toBe('小麦种子（50kg/袋）')
    expect(row.counterpartName).toBe('XX农资')
    expect(row.totalAmountText).toBe('¥2560.00')
    expect(row.statusLabel).toBe('待收货')
    // 东八区口径:服务端 10:00Z → 18:00(design D2)
    expect(row.createdAtText).toBe('2026-09-01 18:00')
    expect(row.statusHint).toContain('可确认收货')
    expect(row.actions.cancel.enabled).toBe(false)
    expect(row.actions.accept.enabled).toBe(true)
    expect(row.actions.review.enabled).toBe(false)
  })

  it('契约可选字段缺省时给占位符,不显示 undefined', () => {
    const row = toOrderRow(
      orderItem({ itemName: undefined, counterpartName: undefined, status: 'COMPLETED' }),
    )
    expect(row.itemName).toBe('商品名称未提供')
    expect(row.counterpartName).toBe('对方名称未提供')
    expect(row.statusHint).toContain('可评价')
    expect(row.actions.review.enabled).toBe(true)
  })

  it('运行期收到契约外状态时降级为「状态未知」而不是抛错', () => {
    expect(orderStatusLabel('UNKNOWN' as OrderStatus)).toBe('状态未知')
  })

  // spec「时间展示口径」/「订单时间按本地时区」:07:11Z 在东八区是 15:11,不是 07:11。
  it('订单时间按本地时区展示:2026-11-30T07:11:28Z → 2026-11-30 15:11', () => {
    const row = toOrderRow(orderItem({ createdAt: '2026-11-30T07:11:28Z' }))
    expect(row.createdAtText).toBe('2026-11-30 15:11')
  })
})

describe('订单详情 → 视图', () => {
  const detailResult = (): OrderDetailResult => ({
    order: {
      orderId: 'O-20260901003',
      itemId: 'item_20260903001',
      itemName: '太阳能杀虫灯',
      buyerName: '李*店',
      sellerName: 'XX农资',
      qty: 25,
      totalAmount: 3200,
      feeRate: 0.01,
      status: 'COMPLETED',
      createdAt: '2026-09-04T08:00:00Z',
      shippedAt: '2026-09-05T10:00:00Z',
      acceptedAt: '2026-09-09T09:00:00Z',
    },
    escrow: {
      escrowId: 'esc_1',
      status: 'RELEASED',
      amount: 3200,
      channelOrderNo: 'wx4200',
    },
    split: { splitId: 'spl_1', goodsAmount: 3168, feeAmount: 32, status: 'SUCCESS' },
  })

  it('订单 / 托管 / 分账三段都按契约字段渲染', () => {
    const view = toOrderDetailView(detailResult())
    expect(view).not.toBeNull()
    expect(view?.itemName).toBe('太阳能杀虫灯')
    expect(view?.qtyText).toBe('25')
    expect(view?.feeRateText).toBe('服务费率 1.00%')
    expect(view?.shippedAtText).toBe('2026-09-05 18:00')
    expect(view?.acceptedAtText).toBe('2026-09-09 17:00')
    expect(view?.escrow).toEqual({
      escrowId: 'esc_1',
      statusLabel: '已放款',
      amountText: '¥3200.00',
      channelOrderNo: 'wx4200',
    })
    expect(view?.split).toEqual({
      splitId: 'spl_1',
      goodsAmountText: '¥3168.00',
      feeAmountText: '¥32.00',
      statusLabel: '已分账',
    })
  })

  // spec「页面互达 / 从订单进入物流」(P-61):物流入口只认详情回显的 deliveryOrderId,
  // 缺号时必须置灰并提示,不得拿交易单号兜底。
  it('物流入口叠加 deliveryOrderId:有号才放开,缺号置灰并提示「物流信息暂不可用」', () => {
    const base = detailResult()
    const order = base.order
    expect(order).toBeDefined()
    if (order === undefined) return

    const withId = toOrderDetailView({
      ...base,
      order: { ...order, status: 'SHIPPED', deliveryOrderId: 'D-123384775489617920' },
    })
    expect(withId?.deliveryOrderId).toBe('D-123384775489617920')
    expect(withId?.actions.logistics.enabled).toBe(true)

    const withoutId = toOrderDetailView({
      ...base,
      order: { ...order, status: 'SHIPPED', deliveryOrderId: null },
    })
    expect(withoutId?.deliveryOrderId).toBeNull()
    expect(withoutId?.actions.logistics.enabled).toBe(false)
    expect(withoutId?.actions.logistics.disabledReason).toBe(LOGISTICS_UNAVAILABLE_TEXT)
  })

  it('契约可缺省字段缺省时降级:无 order → null(页面走空态),无 escrow/split → null', () => {
    expect(toOrderDetailView(undefined)).toBeNull()
    expect(toOrderDetailView({})).toBeNull()

    const view = toOrderDetailView({
      order: {
        orderId: 'O-1',
        itemId: 'item_1',
        qty: 1,
        totalAmount: 10,
        status: 'PAID',
        createdAt: '2026-09-01T10:00:00Z',
      },
    })
    expect(view?.escrow).toBeNull()
    expect(view?.split).toBeNull()
    expect(view?.shippedAtText).toBeNull()
    expect(view?.feeRateText).toBeNull()
  })
})

describe('状态时间轴', () => {
  it('按契约 occurredAt 升序渲染,并给出状态/角色文案', () => {
    const rows = toTimelineRows(
      eventsResult([
        orderEvent({
          eventId: 'evt_3',
          status: 'SHIPPED',
          actorRole: 'MERCHANT',
          occurredAt: '2026-09-03T10:00:00Z',
        }),
        orderEvent({ eventId: 'evt_1', occurredAt: '2026-09-01T10:00:00Z' }),
        orderEvent({
          eventId: 'evt_2',
          status: 'PAID',
          occurredAt: '2026-09-02T10:00:00Z',
        }),
      ]),
    )
    expect(rows.map((row) => row.status)).toEqual([
      'PENDING_PAYMENT',
      'PAID',
      'SHIPPED',
    ])
    expect(rows.map((row) => row.actorRoleLabel)).toEqual(['消费者', '消费者', '商户'])
    expect(rows[2]?.occurredAtText).toBe('2026-09-03 18:00')
  })

  it('缺字段时降级不白屏:occurredAt 缺失显示占位并排到末尾,note 为空不渲染', () => {
    const rows = toTimelineRows(
      eventsResult([
        orderEvent({
          eventId: 'evt_missing',
          occurredAt: undefined as unknown as string,
        }),
        orderEvent({
          eventId: 'evt_ok',
          status: 'PAID',
          occurredAt: '2026-09-02T10:00:00Z',
          note: '支付成功',
        }),
      ]),
    )
    expect(rows.map((row) => row.eventId)).toEqual(['evt_ok', 'evt_missing'])
    expect(rows[1]?.occurredAtText).toBe('时间未提供')
    expect(rows[0]?.note).toBe('支付成功')
    expect(rows[1]?.note).toBeNull()
  })

  it('无事件 / 响应缺 events 时返回空数组(页面显示降级文案)', () => {
    expect(toTimelineRows({ orderId: 'O-1', events: [] })).toEqual([])
    expect(toTimelineRows(undefined)).toEqual([])
    expect(EMPTY_TIMELINE_TEXT).toBe('暂无状态记录')
  })
})
