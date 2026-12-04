/**
 * 订单详情 / 时间轴展示口径用例(openspec 变更 complete-trade-service · 任务 8.1 / 8.2)。
 *
 * 覆盖三类口径,全部是纯函数断言(不渲染、不发请求):
 * - **视角守卫**:只有买家视角 + 响应确实带快照才渲染收货信息;非买家视角一律不显示
 *   (R-03,与后端 `403 + 2002` 同向);
 * - **展示口径**:`split` 只算应分金额 / 服务费,说明文案不含「已分账 / 已结算」(design.md D9);
 *   `REFUNDING` 文案是「售后处理中（裁剪版无自动退款）」,不是「退款中」(design.md Risks);
 * - **系统动作**:`actorRole = OPERATOR` 超时关单 / 自动确认与普通事件在标题、徽标、原因上可区分
 *   (spec「履约时效自动流转」)。
 */
import { describe, expect, it } from 'vitest'
import { ApiError, toError, toForbidden, toLoading, toSuccess } from '@minsheng/api-client'
import {
  AUTO_ACCEPT_REASON,
  AUTO_ACCEPT_TITLE,
  AUTO_CLOSE_REASON,
  AUTO_CLOSE_TITLE,
  DETAIL_BUYER_ONLY_HINT,
  DETAIL_BUYER_ONLY_TITLE,
  ORDER_PERSPECTIVE_BUYER,
  ORDER_PERSPECTIVE_COUNTERPARTY,
  ORDER_SYSTEM_ACTION_BADGE,
  SPLIT_DISPLAY_NOTE,
  SYSTEM_EVENT_TITLE,
  actorRoleLabel,
  describeOrderEvent,
  escrowStatusLabel,
  formatSplitFeeAmount,
  formatSplitGoodsAmount,
  hasReceiverSnapshot,
  isBuyerOnlyForbidden,
  resolveOrderPerspective,
  shouldShowReceiverInfo,
} from './detailDisplay'
import type { OrderDetailInfo, OrderEventItem } from './detailDisplay'
import { orderStatusLabel } from './display'

/** 契约 `OrderDetail` 工厂:字段逐字对齐生成物,未给的保持缺省(可选字段不补) */
function makeDetail(overrides: Partial<OrderDetailInfo> = {}): OrderDetailInfo {
  return {
    orderId: 'order_test_001',
    itemId: 'item_test_001',
    itemName: '有机复合肥',
    qty: 2,
    totalAmount: 337,
    status: 'PAID',
    createdAt: '2026-01-15T02:00:00Z',
    ...overrides,
  }
}

/** 带完整收货快照的详情(买家本人读取时的形态) */
const DETAIL_WITH_RECEIVER = makeDetail({
  receiverName: '李四',
  receiverPhone: '13800138000',
  receiverAddress: '河北省石家庄市裕华区 XX 路 88 号',
})

/** 契约 `OrderEvent` 工厂 */
function makeEvent(overrides: Partial<OrderEventItem> = {}): OrderEventItem {
  return {
    eventId: 'evt_0001',
    orderId: 'order_test_001',
    status: 'PAID',
    actorRole: 'CONSUMER',
    occurredAt: '2026-01-15T03:00:00Z',
    note: null,
    ...overrides,
  }
}

describe('视角判定(任务 8.2 · R-03)', () => {
  it('持有 CONSUMER 才是买家视角,其余角色一律非买家视角', () => {
    expect(resolveOrderPerspective(['CONSUMER'])).toBe(ORDER_PERSPECTIVE_BUYER)
    expect(resolveOrderPerspective(['CONSUMER', 'MERCHANT'])).toBe(ORDER_PERSPECTIVE_BUYER)
    expect(resolveOrderPerspective(['MERCHANT'])).toBe(ORDER_PERSPECTIVE_COUNTERPARTY)
    expect(resolveOrderPerspective(['REGULATOR'])).toBe(ORDER_PERSPECTIVE_COUNTERPARTY)
    expect(resolveOrderPerspective([])).toBe(ORDER_PERSPECTIVE_COUNTERPARTY)
  })

  it('收货快照三项任一有值即为「带快照」,空串 / 纯空白视为没有', () => {
    expect(hasReceiverSnapshot(DETAIL_WITH_RECEIVER)).toBe(true)
    expect(hasReceiverSnapshot(makeDetail({ receiverName: '李四' }))).toBe(true)
    expect(hasReceiverSnapshot(makeDetail())).toBe(false)
    expect(
      hasReceiverSnapshot(
        makeDetail({ receiverName: '', receiverPhone: '   ', receiverAddress: '' }),
      ),
    ).toBe(false)
  })

  it('买家视角 + 带快照才渲染;非买家视角即使响应带了字段也不渲染', () => {
    expect(shouldShowReceiverInfo(ORDER_PERSPECTIVE_BUYER, DETAIL_WITH_RECEIVER)).toBe(true)
    // 经营端查看他人订单:后端本就 403,前端也不展示(不是「展示占位」)
    expect(shouldShowReceiverInfo(ORDER_PERSPECTIVE_COUNTERPARTY, DETAIL_WITH_RECEIVER)).toBe(
      false,
    )
    // 买家视角但响应没带快照(如后端尚未输出):整块不出现,不渲染空占位
    expect(shouldShowReceiverInfo(ORDER_PERSPECTIVE_BUYER, makeDetail())).toBe(false)
  })
})

describe('详情 403 的专属表达(Ruling E / P-46)', () => {
  const forbidden = toForbidden<unknown>('仅买家本人可操作该订单')

  it('非买家视角 + forbidden 命中「仅买家本人可查看」,不落通用错误态', () => {
    expect(isBuyerOnlyForbidden(ORDER_PERSPECTIVE_COUNTERPARTY, forbidden)).toBe(true)
    expect(DETAIL_BUYER_ONLY_TITLE).toContain('详情仅买家本人可查看')
    expect(DETAIL_BUYER_ONLY_TITLE).toContain('P-46')
    // 说明里点明时间轴仍可看,不写成「稍后重试」
    expect(DETAIL_BUYER_ONLY_HINT).toContain('状态时间轴')
    expect(DETAIL_BUYER_ONLY_HINT).not.toContain('稍后重试')
  })

  it('买家视角的 forbidden、网络 / 5xx 错误都不命中(仍走四态容器)', () => {
    expect(isBuyerOnlyForbidden(ORDER_PERSPECTIVE_BUYER, forbidden)).toBe(false)
    expect(
      isBuyerOnlyForbidden(
        ORDER_PERSPECTIVE_COUNTERPARTY,
        toError<unknown>(new ApiError('服务暂时不可用', { kind: 'http' })),
      ),
    ).toBe(false)
    expect(isBuyerOnlyForbidden(ORDER_PERSPECTIVE_COUNTERPARTY, toLoading())).toBe(false)
    expect(
      isBuyerOnlyForbidden(ORDER_PERSPECTIVE_COUNTERPARTY, toSuccess({ orderId: 'x' })),
    ).toBe(false)
  })
})

describe('托管状态文案', () => {
  it.each([
    ['FROZEN', '资金托管中（货款已冻结，待验收后放款给卖方）'],
    ['RELEASED', '已放款（货款已支付给卖方）'],
    ['REFUNDED', '已退回买家'],
  ] as const)('%s → %s', (status, label) => {
    expect(escrowStatusLabel(status)).toBe(label)
  })

  it('托管文案不出现「分账 / 结算」字样(裁剪版没有执行方)', () => {
    for (const status of ['FROZEN', 'RELEASED', 'REFUNDED'] as const) {
      expect(escrowStatusLabel(status)).not.toMatch(/分账|结算/)
    }
  })
})

describe('应分金额是展示口径(design.md D9)', () => {
  const split = { goodsAmount: 2534.4, feeAmount: 25.6, status: 'PENDING' as const }

  it('应分金额 / 服务费按金额口径格式化,空值渲染占位符', () => {
    expect(formatSplitGoodsAmount(split)).toBe('2,534.40')
    expect(formatSplitFeeAmount(split)).toBe('25.60')
    expect(formatSplitGoodsAmount({ status: 'PENDING' })).toBe('—')
    expect(formatSplitFeeAmount({ status: 'PENDING' })).toBe('—')
  })

  it('口径说明常驻且 MUST NOT 出现「已分账 / 已结算 / 等待分账」', () => {
    expect(SPLIT_DISPLAY_NOTE).toContain('展示口径')
    expect(SPLIT_DISPLAY_NOTE).not.toMatch(/已分账|已结算/)
    expect(SPLIT_DISPLAY_NOTE).not.toContain('等待')
  })
})

describe('状态文案:REFUNDING 是裁剪版终态(design.md Risks)', () => {
  it('REFUNDING 按「售后处理中（裁剪版无自动退款）」,不写「退款中」', () => {
    expect(orderStatusLabel('REFUNDING')).toBe('售后处理中（裁剪版无自动退款）')
    expect(orderStatusLabel('REFUNDING')).not.toBe('退款中')
    expect(orderStatusLabel('REFUNDING')).not.toContain('请等待')
  })

  it('其余状态文案不受影响', () => {
    expect(orderStatusLabel('PENDING_PAYMENT')).toBe('待付款')
    expect(orderStatusLabel('COMPLETED')).toBe('已完成')
    expect(orderStatusLabel('CLOSED')).toBe('已关闭')
  })
})

describe('时间轴:系统动作与普通事件区分(任务 8.2 · spec「履约时效自动流转」)', () => {
  it('超时关单:OPERATOR + CLOSED 给系统动作标题与固定原因', () => {
    const presentation = describeOrderEvent(
      makeEvent({ status: 'CLOSED', actorRole: 'OPERATOR' }),
    )
    expect(presentation.kind).toBe('system')
    expect(presentation.systemAction).toBe('auto-close')
    expect(presentation.title).toBe(AUTO_CLOSE_TITLE)
    expect(presentation.note).toBe(AUTO_CLOSE_REASON)
    expect(presentation.actorLabel).toBe('系统（平台自动执行）')
    expect(ORDER_SYSTEM_ACTION_BADGE).toBe('系统动作')
  })

  it('自动确认:OPERATOR + COMPLETED 给自动确认标题与固定原因', () => {
    const presentation = describeOrderEvent(
      makeEvent({ status: 'COMPLETED', actorRole: 'OPERATOR' }),
    )
    expect(presentation.kind).toBe('system')
    expect(presentation.systemAction).toBe('auto-accept')
    expect(presentation.title).toBe(AUTO_ACCEPT_TITLE)
    expect(presentation.note).toBe(AUTO_ACCEPT_REASON)
  })

  it('服务端写了 note 时以服务端原因为准,不自拟第二条', () => {
    const presentation = describeOrderEvent(
      makeEvent({
        status: 'CLOSED',
        actorRole: 'OPERATOR',
        note: '超时未支付，系统自动关闭（job 2026-01-15T02:15Z）',
      }),
    )
    expect(presentation.note).toBe('超时未支付，系统自动关闭（job 2026-01-15T02:15Z）')
  })

  it('OPERATOR 但未落到两个终态:仍是系统动作,但不冒充具体原因', () => {
    const presentation = describeOrderEvent(
      makeEvent({ status: 'PAID', actorRole: 'OPERATOR' }),
    )
    expect(presentation.kind).toBe('system')
    expect(presentation.systemAction).toBeNull()
    expect(presentation.title).toBe(SYSTEM_EVENT_TITLE)
    expect(presentation.note).toBeNull()
  })

  it('普通事件:标题是事件后状态文案,操作方是参与方角色,空 note 不渲染', () => {
    const buyer = describeOrderEvent(makeEvent({ status: 'PAID', actorRole: 'CONSUMER' }))
    expect(buyer.kind).toBe('participant')
    expect(buyer.systemAction).toBeNull()
    expect(buyer.title).toBe('已付款')
    expect(buyer.actorLabel).toBe('买家')
    expect(buyer.note).toBeNull()

    const seller = describeOrderEvent(
      makeEvent({ status: 'SHIPPED', actorRole: 'MERCHANT', note: '卖家已发货' }),
    )
    expect(seller.kind).toBe('participant')
    expect(seller.title).toBe('已发货')
    expect(seller.actorLabel).toBe('卖家')
    expect(seller.note).toBe('卖家已发货')
    // 空白备注同样视为没有说明,不渲染空壳
    expect(
      describeOrderEvent(makeEvent({ status: 'PAID', actorRole: 'CONSUMER', note: '   ' })).note,
    ).toBeNull()
  })

  it('六方角色都有中文文案(契约 ActorRole 六值)', () => {
    expect(actorRoleLabel('CONSUMER')).toBe('买家')
    expect(actorRoleLabel('MERCHANT')).toBe('卖家')
    expect(actorRoleLabel('SUPPLIER')).toBe('供应商')
    expect(actorRoleLabel('WORKER')).toBe('劳动者')
    expect(actorRoleLabel('REGULATOR')).toBe('监管方')
    expect(actorRoleLabel('OPERATOR')).toBe('系统（平台自动执行）')
  })
})