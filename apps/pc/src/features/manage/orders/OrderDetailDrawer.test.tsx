/**
 * 订单详情 + 时间轴抽屉用例(openspec 变更 complete-trade-service · 任务 8.1 / 8.2)。
 *
 * 覆盖:
 * - **列表 → 详情 → 时间轴**:选中订单后两个查询都按 `orderId` 取数;关闭态收到空串
 *   (`enabled = false`),列表渲染期间不发逐行请求;
 * - **收货信息只给买家视角**:买家视角渲染收货人 / 电话 / 地址;非买家视角整块不出现
 *   (`order-receiver` 为 null,页面上也搜不到地址文本),不渲染占位;
 * - **非买家视角的后端形态**:详情 `403 + 2002` → 「详情仅买家本人可查看（P-46）」专属说明
 *   (Ruling E,不是通用错误态),且时间轴照常渲染;网络 / 5xx 仍走通用错误态,两种态不混;
 * - **托管状态与应分金额展示口径**:托管状态中文;应分金额 / 服务费格式化;
 *   说明文案不含「已分账 / 已结算」;
 * - **系统动作差异化文案**:超时关单 / 自动确认带「系统动作」徽标与专属标题,
 *   普通事件只给状态文案;
 * - 时间轴空数组给固定说明,不留空白。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { ApiError, fromError, toError, toLoading, toSuccess } from '@minsheng/api-client'
import type { RequestState } from '@minsheng/api-client'
import type { OrderDetail, OrderEvents, OrderListItem } from './data'
import { useOrderDetail, useOrderEvents } from './data'
import {
  ORDER_PERSPECTIVE_BUYER,
  ORDER_PERSPECTIVE_COUNTERPARTY,
  SPLIT_DISPLAY_NOTE,
} from './detailDisplay'
import type { OrderEventItem, OrderPerspective } from './detailDisplay'
import { OrderDetailDrawer } from './OrderDetailDrawer'

vi.mock('./data', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./data')>()
  return { ...actual, useOrderDetail: vi.fn(), useOrderEvents: vi.fn() }
})

const ORDER_ID = 'order_test_001'
const RECEIVER_ADDRESS = '河北省石家庄市裕华区 XX 路 88 号'
const RECEIVER_PHONE = '13800138000'

/** 契约 `OrderItem` 工厂:字段逐字对齐生成物(没有的字段不补) */
function makeOrder(overrides: Partial<OrderListItem> = {}): OrderListItem {
  return {
    orderId: ORDER_ID,
    itemName: '有机复合肥',
    counterpartName: '张*农资',
    totalAmount: 337,
    status: 'PAID',
    createdAt: '2026-01-15T02:00:00Z',
    ...overrides,
  }
}

const ORDER = makeOrder()

/** 契约 `OrderDetailResult` 工厂:订单 + 托管 + 应分金额 */
function makeDetail(overrides: Partial<NonNullable<OrderDetail['order']>> = {}): OrderDetail {
  return {
    order: {
      orderId: ORDER_ID,
      itemId: 'item_test_001',
      itemName: '有机复合肥',
      buyerName: '李*华',
      sellerName: '张*农资',
      receiverName: '李四',
      receiverPhone: RECEIVER_PHONE,
      receiverAddress: RECEIVER_ADDRESS,
      qty: 2,
      totalAmount: 337,
      feeRate: 0.01,
      status: 'PAID',
      createdAt: '2026-01-15T02:00:00Z',
      ...overrides,
    },
    escrow: {
      escrowId: 'esc_test_001',
      status: 'FROZEN',
      amount: 337,
      channelOrderNo: 'wx4200001234567890',
    },
    split: {
      goodsAmount: 333.63,
      feeAmount: 3.37,
      status: 'PENDING',
    },
  }
}

/** 契约 `OrderEvent` 工厂 */
function makeEvent(overrides: Partial<OrderEventItem> = {}): OrderEventItem {
  return {
    eventId: 'evt_0001',
    orderId: ORDER_ID,
    status: 'PAID',
    actorRole: 'CONSUMER',
    occurredAt: '2026-01-15T02:12:00Z',
    note: null,
    ...overrides,
  }
}

/** 含系统动作与普通事件的完整时间轴 */
const EVENTS: OrderEvents = {
  orderId: ORDER_ID,
  events: [
    makeEvent({ eventId: 'evt_1', status: 'PENDING_PAYMENT', note: '买家下单' }),
    makeEvent({ eventId: 'evt_2', status: 'PAID', note: '买家完成支付（模拟支付）' }),
    makeEvent({
      eventId: 'evt_3',
      status: 'CLOSED',
      actorRole: 'OPERATOR',
      occurredAt: '2026-01-15T02:15:00Z',
      note: null,
    }),
  ],
}

const detailRetry = vi.fn()
const eventsRetry = vi.fn()

function serveDetail(state: RequestState<OrderDetail>): void {
  vi.mocked(useOrderDetail).mockReturnValue({
    state,
    data: state.status === 'success' ? state.data : undefined,
    error: state.status === 'error' ? state.error : null,
    retry: detailRetry,
  })
}

function serveEvents(state: RequestState<OrderEvents>): void {
  vi.mocked(useOrderEvents).mockReturnValue({
    state,
    data: state.status === 'success' ? state.data : undefined,
    error: state.status === 'error' ? state.error : null,
    retry: eventsRetry,
  })
}

function renderDrawer(perspective: OrderPerspective, order: OrderListItem | null = ORDER) {
  return render(
    <MemoryRouter>
      <OrderDetailDrawer order={order} perspective={perspective} onClose={vi.fn()} />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.mocked(useOrderDetail).mockReset()
  vi.mocked(useOrderEvents).mockReset()
  detailRetry.mockReset()
  eventsRetry.mockReset()

  serveDetail(toSuccess(makeDetail()))
  serveEvents(toSuccess(EVENTS))
})

afterEach(cleanup)

describe('详情与时间轴的取数(任务 8.1)', () => {
  it('选中订单后两个查询都按 orderId 取数(列表不预取)', () => {
    renderDrawer(ORDER_PERSPECTIVE_BUYER)

    expect(useOrderDetail).toHaveBeenCalledWith(ORDER_ID)
    expect(useOrderEvents).toHaveBeenCalledWith(ORDER_ID)
  })

  it('抽屉关闭时两个查询都收到空串(enabled=false),不渲染任何字段', () => {
    renderDrawer(ORDER_PERSPECTIVE_BUYER, null)

    expect(useOrderDetail).toHaveBeenCalledWith('')
    expect(useOrderEvents).toHaveBeenCalledWith('')
    expect(screen.queryByTestId('order-detail-fields')).toBeNull()
    expect(screen.queryByTestId('order-timeline')).toBeNull()
  })

  it('详情字段渲染订单号 / 商品 / 数量 / 金额 / 状态 / 下单时间', () => {
    renderDrawer(ORDER_PERSPECTIVE_BUYER)

    expect(screen.getByTestId('order-detail-order-id').textContent).toBe(ORDER_ID)
    expect(screen.getByTestId('order-detail-item-name').textContent).toBe('有机复合肥')
    expect(screen.getByTestId('order-detail-qty').textContent).toBe('2')
    expect(screen.getByTestId('order-detail-total-amount').textContent).toBe('337.00')
    expect(screen.getByTestId('order-detail-status').textContent).toBe('已付款')
    expect(screen.getByTestId('order-detail-created-at').textContent).not.toBe('')
  })

  it('时间轴逐条渲染,含事件标题、操作方与说明', () => {
    renderDrawer(ORDER_PERSPECTIVE_BUYER)

    const events = screen.getAllByTestId('order-event')
    expect(events).toHaveLength(EVENTS.events.length)

    const [created, paid] = events
    expect(created).toBeDefined()
    const createdScope = within(created as HTMLElement)
    expect(createdScope.getByTestId('order-event-title').textContent).toBe('待付款')
    expect(createdScope.getByTestId('order-event-actor').textContent).toContain('买家')
    expect(createdScope.getByTestId('order-event-note').textContent).toContain('买家下单')

    const paidScope = within(paid as HTMLElement)
    expect(paidScope.getByTestId('order-event-title').textContent).toBe('已付款')
  })

  it('时间轴为空数组时给固定说明,不留空白', () => {
    serveEvents(toSuccess({ orderId: ORDER_ID, events: [] }))
    renderDrawer(ORDER_PERSPECTIVE_BUYER)

    expect(screen.getByTestId('order-timeline-empty').textContent).toBe('该订单暂无状态事件')
    expect(screen.queryByTestId('order-timeline-list')).toBeNull()
  })

  it('详情失败给错误标题与重试入口;时间轴失败同理(两个区域互不牵连)', () => {
    serveDetail(toError(new ApiError('订单详情加载失败', { kind: 'http' })))
    serveEvents(toError(new ApiError('订单时间轴加载失败', { kind: 'http' })))
    renderDrawer(ORDER_PERSPECTIVE_BUYER)

    const detailRegion = screen.getByTestId('order-detail')
    expect(detailRegion.dataset.state).toBe('error')
    expect(within(detailRegion).getByRole('heading', { level: 3 }).textContent).toBe(
      '订单详情加载失败',
    )

    const timelineRegion = screen.getByTestId('order-timeline')
    expect(timelineRegion.dataset.state).toBe('error')
    expect(within(timelineRegion).getByRole('heading', { level: 3 }).textContent).toBe(
      '订单时间轴加载失败',
    )
  })

  it('加载态:两个区域各自出骨架,不渲染字段', () => {
    serveDetail(toLoading())
    serveEvents(toLoading())
    renderDrawer(ORDER_PERSPECTIVE_BUYER)

    expect(screen.getByTestId('order-detail').dataset.state).toBe('loading')
    expect(screen.getByTestId('order-detail-skeleton')).toBeTruthy()
    expect(screen.getByTestId('order-timeline').dataset.state).toBe('loading')
    expect(screen.queryByTestId('order-detail-fields')).toBeNull()
  })
})

describe('收货信息只在买家视角渲染(任务 8.2 · R-03)', () => {
  it('买家视角:收货人 / 联系电话 / 收货地址逐项渲染', () => {
    renderDrawer(ORDER_PERSPECTIVE_BUYER)

    const receiver = screen.getByTestId('order-receiver')
    expect(within(receiver).getByTestId('order-receiver-name').textContent).toBe('李四')
    expect(within(receiver).getByTestId('order-receiver-phone').textContent).toBe(RECEIVER_PHONE)
    expect(within(receiver).getByTestId('order-receiver-address').textContent).toBe(
      RECEIVER_ADDRESS,
    )
  })

  it('非买家视角(经营端查看他人订单):收货信息整块不渲染,也不留占位', () => {
    renderDrawer(ORDER_PERSPECTIVE_COUNTERPARTY)

    // 整块不出现:不是「渲染了但遮住」,所以连容器都查不到
    expect(screen.queryByTestId('order-receiver')).toBeNull()
    expect(screen.queryByText(RECEIVER_ADDRESS)).toBeNull()
    expect(screen.queryByText(RECEIVER_PHONE)).toBeNull()
    expect(screen.queryByText('李四')).toBeNull()
    // 其余详情字段与时间轴照常渲染(隐藏的只有收货信息)
    expect(screen.getByTestId('order-detail-order-id').textContent).toBe(ORDER_ID)
    expect(screen.getByTestId('order-timeline-list')).toBeTruthy()
  })

  it('非买家视角的 403 + 2002(Ruling E / P-46):专属说明代替通用错误,时间轴照常渲染', () => {
    serveDetail(
      fromError<OrderDetail>(
        new ApiError('仅买家本人可操作该订单', { kind: 'forbidden', code: 2002, status: 403 }),
      ),
    )
    renderDrawer(ORDER_PERSPECTIVE_COUNTERPARTY)

    const detailRegion = screen.getByTestId('order-detail')
    // 仍是「详情」区域,但按 P-46 专属表达呈现,不是通用错误态
    expect(detailRegion.dataset.state).toBe('forbidden')
    expect(detailRegion.dataset.reason).toBe('buyer-only')
    expect(screen.getByTestId('order-detail-buyer-only').textContent).toBe(
      '详情仅买家本人可查看（P-46）',
    )
    // 不出现通用错误提示(「订单详情加载失败」+「稍后重试」都不是这个语义)
    expect(screen.queryByText('订单详情加载失败')).toBeNull()
    expect(screen.queryByText('服务暂时不可用,请稍后重试')).toBeNull()

    // 不渲染收货字段;时间轴对买卖双方与监管可读,照常渲染
    expect(screen.queryByTestId('order-receiver')).toBeNull()
    expect(screen.queryByText(RECEIVER_ADDRESS)).toBeNull()
    expect(screen.getByTestId('order-timeline-list')).toBeTruthy()
    expect(screen.getAllByTestId('order-event')).toHaveLength(EVENTS.events.length)
  })

  it('网络 / 5xx 仍走通用错误态,不被 P-46 专属表达吞掉(两种态不混)', () => {
    serveDetail(toError(new ApiError('服务暂时不可用', { kind: 'http' })))
    renderDrawer(ORDER_PERSPECTIVE_COUNTERPARTY)

    const detailRegion = screen.getByTestId('order-detail')
    expect(detailRegion.dataset.state).toBe('error')
    expect(detailRegion.dataset.reason).toBeUndefined()
    expect(screen.getByTestId('order-detail')).toBeTruthy()
    expect(within(detailRegion).getByRole('heading', { level: 3 }).textContent).toBe(
      '订单详情加载失败',
    )
    expect(screen.queryByTestId('order-detail-buyer-only')).toBeNull()
  })

  it('买家视角但响应没带快照:整块不出现,不渲染空占位', () => {
    serveDetail(
      toSuccess(
        makeDetail({ receiverName: undefined, receiverPhone: undefined, receiverAddress: undefined }),
      ),
    )
    renderDrawer(ORDER_PERSPECTIVE_BUYER)

    expect(screen.queryByTestId('order-receiver')).toBeNull()
  })
})

describe('托管状态与应分金额展示口径(任务 8.1 · design.md D9)', () => {
  it('托管状态给中文,金额与单号照契约渲染', () => {
    renderDrawer(ORDER_PERSPECTIVE_BUYER)

    const escrow = screen.getByTestId('order-escrow')
    expect(within(escrow).getByTestId('order-escrow-status').textContent).toContain('资金托管中')
    expect(within(escrow).getByTestId('order-escrow-amount').textContent).toBe('337.00')
    expect(within(escrow).getByTestId('order-escrow-id').textContent).toBe('esc_test_001')
  })

  it('已完成订单的托管显示「已放款」', () => {
    const detail = makeDetail({ status: 'COMPLETED' })
    serveDetail(
      toSuccess({
        ...detail,
        escrow: { escrowId: 'esc_test_001', status: 'RELEASED', amount: 337 },
      }),
    )
    renderDrawer(ORDER_PERSPECTIVE_BUYER)

    expect(screen.getByTestId('order-escrow-status').textContent).toContain('已放款')
  })

  it('应分金额 / 服务费按展示口径格式化,说明常驻且不含「已分账 / 已结算」', () => {
    renderDrawer(ORDER_PERSPECTIVE_BUYER)

    expect(screen.getByTestId('split-goods-amount').textContent).toBe('333.63')
    expect(screen.getByTestId('split-fee-amount').textContent).toBe('3.37')

    const note = screen.getByTestId('split-note').textContent ?? ''
    expect(note).toBe(SPLIT_DISPLAY_NOTE)
    expect(note).toContain('展示口径')
    expect(note).not.toMatch(/已分账|已结算/)
  })

  it('托管 / 应分金额缺失时给固定说明,不编造金额', () => {
    serveDetail(toSuccess({ order: makeDetail().order }))
    renderDrawer(ORDER_PERSPECTIVE_BUYER)

    expect(screen.getByTestId('order-escrow-empty').textContent).toBe('该订单暂无托管信息')
    expect(screen.getByTestId('order-split-empty').textContent).toBe('该订单暂无应分金额')
    expect(screen.queryByTestId('split-goods-amount')).toBeNull()
  })
})

describe('时间轴系统动作的差异化文案(任务 8.2)', () => {
  it('超时关单:带「系统动作」徽标与专属标题,与普通事件文案不同', () => {
    renderDrawer(ORDER_PERSPECTIVE_BUYER)

    const events = screen.getAllByTestId('order-event')
    const systemEvent = events[2] as HTMLElement
    expect(systemEvent.dataset.kind).toBe('system')
    expect(systemEvent.dataset.systemAction).toBe('auto-close')

    const scope = within(systemEvent)
    expect(scope.getByTestId('order-event-title').textContent).toBe('系统自动关单')
    expect(scope.getByTestId('order-event-system-badge').textContent).toBe('系统动作')
    expect(scope.getByTestId('order-event-actor').textContent).toContain('系统')
    // 服务端没写 note 时给出触发条件(15 分钟),不冒充普通事件的状态文案
    expect(scope.getByTestId('order-event-note').textContent).toContain('超过 15 分钟未支付')

    // 普通事件没有徽标、标题就是状态文案
    const participant = events[0] as HTMLElement
    expect(participant.dataset.kind).toBe('participant')
    expect(within(participant).queryByTestId('order-event-system-badge')).toBeNull()
    expect(within(participant).getByTestId('order-event-title').textContent).toBe('待付款')
  })

  it('自动确认:标题为「系统自动确认」,说明写 48 小时阈值', () => {
    serveEvents(
      toSuccess({
        orderId: ORDER_ID,
        events: [
          makeEvent({ eventId: 'evt_1', status: 'PAID' }),
          makeEvent({
            eventId: 'evt_2',
            status: 'COMPLETED',
            actorRole: 'OPERATOR',
            occurredAt: '2026-01-17T02:00:00Z',
          }),
        ],
      }),
    )
    renderDrawer(ORDER_PERSPECTIVE_BUYER)

    const systemEvent = screen.getAllByTestId('order-event')[1] as HTMLElement
    expect(systemEvent.dataset.systemAction).toBe('auto-accept')
    const scope = within(systemEvent)
    expect(scope.getByTestId('order-event-title').textContent).toBe('系统自动确认')
    expect(scope.getByTestId('order-event-note').textContent).toContain('48 小时未验收')
  })
})