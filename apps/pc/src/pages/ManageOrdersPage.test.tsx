/**
 * M-25 订单处理页用例(openspec 变更 add-manage-backoffice-pages · 任务 5.2)。
 *
 * 覆盖:
 * - 下钻承接:URL `?status=PAID` / `?status=PENDING_ACCEPTANCE` 直接成为初始筛选;
 *   筛选变化写回 URL 且页码归 1;翻页只写 URL;契约外状态按未筛选处理;
 * - spec Scenario「状态决定动作」:未支付订单只可取消,发货与验收禁用并说明原因
 *   (断言 `disabled` 与原因文案,证明是「禁用」而不是「未渲染」);已付款 / 待验收 / 已发货各一条;
 * - spec Scenario「重复提交不产生第二次状态迁移」:连点只发一次请求;服务端 3007 时提示
 *   「订单状态已变更，已刷新列表」并刷新列表,不出现「取消成功」;
 * - 写操作经意图层:验收请求携带 `manage.order.accept:` 前缀的键;发货 / 取消成功给可核对提示;
 * - 列表四态(加载 / 空 / 错误 / 无权限)与分页;
 * - complete-trade-service 8.1 / 8.2:列表 → 详情 → 时间轴可达(详情字段、托管状态、
 *   `split` 展示口径按契约渲染);收货信息只在买家视角渲染,非买家视角整块不出现;
 *   时间轴里系统动作(超时关单 / 自动确认)与普通事件文案不同。
 *
 * 取数层与写函数用模块替身;页面、四态容器、意图层与动作区用真实实现——本文件驱动的是
 * 「URL → 取数参数」「状态 → 动作可用性」「点击 → 意图键 → 写函数 → 结果提示 + 刷新」这三条链路。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { ApiError, fromError, toSuccess } from '@minsheng/api-client'
import type { RequestState } from '@minsheng/api-client'
import type { UseApiPagedQueryResult, UseApiQueryResult } from '../query'
import { useSessionStore } from '../stores'
import {
  ORDER_PAGE_SIZE,
  acceptOrder,
  cancelOrder,
  shipOrder,
  useOrderDetail,
  useOrderEvents,
  useOrdersQuery,
} from '../features/manage/orders/data'
import type {
  OrderAcceptResult,
  OrderCancelResult,
  OrderDetail,
  OrderEvents,
  OrderListItem,
  OrderListPage,
  OrderListParams,
  OrderShipResult,
} from '../features/manage/orders/data'
import { ManageOrdersPage } from './ManageOrdersPage'

vi.mock('../features/manage/orders/data', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../features/manage/orders/data')>()
  return {
    ...actual,
    useOrdersQuery: vi.fn(),
    useOrderDetail: vi.fn(),
    useOrderEvents: vi.fn(),
    cancelOrder: vi.fn(),
    shipOrder: vi.fn(),
    acceptOrder: vi.fn(),
  }
})

const ORDER_ID = 'order_test_001'

/** 契约 `OrderItem` 工厂:字段逐字对齐生成物(没有的字段不补) */
function makeOrder(overrides: Partial<OrderListItem> = {}): OrderListItem {
  return {
    orderId: ORDER_ID,
    itemName: '有机复合肥',
    counterpartName: '张*农资',
    totalAmount: 337,
    status: 'PENDING_PAYMENT',
    createdAt: '2026-01-15T02:00:00Z',
    ...overrides,
  }
}

const PENDING_PAYMENT_ORDER = makeOrder()
const PAID_ORDER = makeOrder({ orderId: 'order_test_paid', status: 'PAID', itemName: '当季脐橙' })
const ACCEPTANCE_ORDER = makeOrder({
  orderId: 'order_test_accept',
  status: 'PENDING_ACCEPTANCE',
  itemName: '土鸡蛋',
})
const SHIPPED_ORDER = makeOrder({ orderId: 'order_test_shipped', status: 'SHIPPED' })

function pageOf(list: OrderListItem[], total = list.length): OrderListPage {
  return { list, total, page: 1, pageSize: ORDER_PAGE_SIZE }
}

/** 重试替身:断言写操作后刷新、错误态重试「点几次调几次」 */
const retryMock = vi.fn()

function queryResult(
  state: RequestState<OrderListPage>,
  payload?: OrderListPage,
): UseApiPagedQueryResult<OrderListPage> {
  return {
    state,
    data: payload ?? (state.status === 'success' ? state.data : undefined),
    page: 1,
    pageSize: ORDER_PAGE_SIZE,
    setPage: vi.fn(),
    nextPage: vi.fn(),
    previousPage: vi.fn(),
    hasPreviousPage: false,
    retry: retryMock,
  }
}

function serve(state: RequestState<OrderListPage>, payload?: OrderListPage): void {
  vi.mocked(useOrdersQuery).mockReturnValue(queryResult(state, payload))
}

/** 详情 / 时间轴替身(任务 8.1):两个查询各自吃一份四态 */
const detailRetryMock = vi.fn()
const eventsRetryMock = vi.fn()

function serveDetail(state: RequestState<OrderDetail>): void {
  vi.mocked(useOrderDetail).mockReturnValue({
    state,
    data: state.status === 'success' ? state.data : undefined,
    error: state.status === 'error' ? state.error : null,
    retry: detailRetryMock,
  } satisfies UseApiQueryResult<OrderDetail>)
}

function serveEvents(state: RequestState<OrderEvents>): void {
  vi.mocked(useOrderEvents).mockReturnValue({
    state,
    data: state.status === 'success' ? state.data : undefined,
    error: state.status === 'error' ? state.error : null,
    retry: eventsRetryMock,
  } satisfies UseApiQueryResult<OrderEvents>)
}

const RECEIVER_ADDRESS = '河北省石家庄市裕华区 XX 路 88 号'
const RECEIVER_PHONE = '13800138000'

/** 契约 `OrderDetailResult` 工厂:订单 + 托管 + 应分金额(字段逐字对齐生成物) */
function detailOf(order: OrderListItem): OrderDetail {
  return {
    order: {
      orderId: order.orderId,
      itemId: `item_${order.orderId}`,
      itemName: order.itemName,
      buyerName: '李*华',
      sellerName: '张*农资',
      receiverName: '李四',
      receiverPhone: RECEIVER_PHONE,
      receiverAddress: RECEIVER_ADDRESS,
      qty: 2,
      totalAmount: order.totalAmount,
      feeRate: 0.01,
      status: order.status,
      createdAt: order.createdAt,
    },
    escrow: { escrowId: 'esc_test_001', status: 'FROZEN', amount: order.totalAmount },
    split: { goodsAmount: 333.63, feeAmount: 3.37, status: 'PENDING' },
  }
}

/** 时间轴样本:一条买家事件 + 一条系统动作(超时关单),两条文案必须可区分 */
function eventsOf(order: OrderListItem): OrderEvents {
  return {
    orderId: order.orderId,
    events: [
      {
        eventId: 'evt_test_1',
        orderId: order.orderId,
        status: 'PENDING_PAYMENT',
        actorRole: 'CONSUMER',
        occurredAt: '2026-01-15T02:00:00Z',
        note: '买家下单',
      },
      {
        eventId: 'evt_test_2',
        orderId: order.orderId,
        status: 'CLOSED',
        actorRole: 'OPERATOR',
        occurredAt: '2026-01-15T02:15:00Z',
        note: null,
      },
    ],
  }
}

/** 页面最近一次交给取数层的参数(URL → 请求参数这条链的断言口径) */
function lastParams(): OrderListParams {
  const calls = vi.mocked(useOrdersQuery).mock.calls
  const lastCall = calls[calls.length - 1]
  if (lastCall === undefined) throw new Error('页面没有调用 useOrdersQuery')
  return lastCall[0]
}

/** 地址栏探针:验证筛选变化 / 翻页确实写回 URL */
function LocationProbe() {
  const location = useLocation()
  return <output data-testid="location-search">{location.search}</output>
}

const currentSearch = (): URLSearchParams =>
  new URLSearchParams(screen.getByTestId('location-search').textContent ?? '')

function renderPage(initialEntry = '/manage/orders') {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <ManageOrdersPage />
      <LocationProbe />
    </MemoryRouter>,
  )
}

/** 取某订单的动作按钮(按订单号定位,避免多行同名按钮互相干扰) */
function actionsOf(orderId: string): ReturnType<typeof within> {
  return within(screen.getByTestId(`order-actions-${orderId}`))
}

function buttonOf(orderId: string, action: 'cancel' | 'ship' | 'accept'): HTMLButtonElement {
  return actionsOf(orderId).getByTestId(`order-action-${action}`) as HTMLButtonElement
}

/** 简易 deferred:控制写函数何时返回,用于验证在途闸门 */
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

const CANCELLED: OrderCancelResult = {
  orderId: ORDER_ID,
  itemId: 'item_test_001',
  qty: 1,
  totalAmount: 337,
  status: 'CLOSED',
  createdAt: '2026-01-15T02:00:00Z',
}

const SHIPPED: OrderShipResult = {
  orderId: 'order_test_paid',
  status: 'SHIPPED',
  shippedAt: '2026-01-16T02:00:00Z',
}

const ACCEPTED: OrderAcceptResult = {
  orderId: 'order_test_accept',
  status: 'COMPLETED',
  action: 'RELEASE',
}

beforeEach(() => {
  vi.mocked(useOrdersQuery).mockReset()
  vi.mocked(useOrderDetail).mockReset()
  vi.mocked(useOrderEvents).mockReset()
  vi.mocked(cancelOrder).mockReset()
  vi.mocked(shipOrder).mockReset()
  vi.mocked(acceptOrder).mockReset()
  retryMock.mockReset()
  detailRetryMock.mockReset()
  eventsRetryMock.mockReset()

  // 视角判定取会话角色(任务 8.2):用例默认是经营端(非买家视角),需要买家视角的那条自己注入
  useSessionStore.setState({ roles: [], role: null, primaryRole: null })

  serve({ status: 'success', data: pageOf([PENDING_PAYMENT_ORDER]) })
  serveDetail(toSuccess(detailOf(PENDING_PAYMENT_ORDER)))
  serveEvents(toSuccess(eventsOf(PENDING_PAYMENT_ORDER)))
  vi.mocked(cancelOrder).mockResolvedValue(CANCELLED)
  vi.mocked(shipOrder).mockResolvedValue(SHIPPED)
  vi.mocked(acceptOrder).mockResolvedValue(ACCEPTED)
})

afterEach(() => {
  cleanup()
  // 意图层会写 sessionStorage 的 msz:intent:* 白名单键;用例间隔离,避免恢复上次的未知意图
  window.sessionStorage.clear()
})

describe('页面壳与下钻承接(任务 5.2)', () => {
  it('工作台 ?status=PAID 下钻:初始筛选为已付款,取数带 status=PAID', () => {
    serve({ status: 'success', data: pageOf([PAID_ORDER]) })
    renderPage('/manage/orders?status=PAID')

    const h1s = screen.getAllByRole('heading', { level: 1 })
    expect(h1s).toHaveLength(1)
    expect(h1s[0]?.textContent).toBe('订单处理')

    // 地址栏 → 取数参数同一条链:工作台 4.2 的「待发货」下钻直接生效
    expect(lastParams()).toEqual({ status: 'PAID', page: 1, pageSize: ORDER_PAGE_SIZE })
    expect((screen.getByLabelText('订单状态') as HTMLSelectElement).value).toBe('PAID')
  }, 20_000)

  it('筛选变化写回 URL 且页码归 1:?status=PAID&page=2 → 改选待验收后 URL 无 page', () => {
    serve({ status: 'success', data: pageOf([PENDING_PAYMENT_ORDER]) })
    renderPage('/manage/orders?status=PAID&page=2')

    // 首屏按第 2 页取数(地址栏是唯一页码真相)
    expect(lastParams().page).toBe(2)

    fireEvent.change(screen.getByLabelText('订单状态'), {
      target: { value: 'PENDING_ACCEPTANCE' },
    })

    expect(currentSearch().get('status')).toBe('PENDING_ACCEPTANCE')
    expect(currentSearch().get('page')).toBeNull()
    expect(lastParams()).toEqual({
      status: 'PENDING_ACCEPTANCE',
      page: 1,
      pageSize: ORDER_PAGE_SIZE,
    })
  })

  it('契约外 status 按未筛选处理,不把非法值发给端点', () => {
    serve({ status: 'success', data: pageOf([PENDING_PAYMENT_ORDER]) })
    renderPage('/manage/orders?status=NOT_A_STATUS')

    expect(lastParams().status).toBeUndefined()
    expect((screen.getByLabelText('订单状态') as HTMLSelectElement).value).toBe('')
  })

  it('total 超过每页条数时出现分页,点第 2 页写回 page=2 且按第 2 页取数', () => {
    serve({ status: 'success', data: pageOf([PENDING_PAYMENT_ORDER], ORDER_PAGE_SIZE + 1) })
    renderPage()

    const pagination = screen.getByTestId('orders-pagination')
    fireEvent.click(within(pagination).getByTitle('2'))

    expect(currentSearch().get('page')).toBe('2')
    expect(lastParams().page).toBe(2)
  }, 20_000)
})

describe('动作可用性(spec Scenario「状态决定动作」)', () => {
  it('未支付订单只可取消:发货与验收是禁用态并说明原因,不是未渲染', () => {
    serve({ status: 'success', data: pageOf([PENDING_PAYMENT_ORDER]) })
    renderPage('/manage/orders?status=PENDING_PAYMENT')

    const cancel = buttonOf(ORDER_ID, 'cancel')
    const ship = buttonOf(ORDER_ID, 'ship')
    const accept = buttonOf(ORDER_ID, 'accept')

    // 三个动作都渲染(区分「未渲染」与「禁用」)
    expect(cancel.disabled).toBe(false)
    expect(ship.disabled).toBe(true)
    expect(accept.disabled).toBe(true)

    const reasons = actionsOf(ORDER_ID).getByTestId(`order-action-reasons-${ORDER_ID}`)
    expect(reasons.textContent).toContain('待付款订单不能发货')
    expect(reasons.textContent).toContain('待付款订单不能验收')

    // 禁用按钮不触发任何写请求
    fireEvent.click(ship)
    fireEvent.click(accept)
    expect(shipOrder).not.toHaveBeenCalled()
    expect(acceptOrder).not.toHaveBeenCalled()
  })

  it.each([
    { status: 'PAID', order: PAID_ORDER, enabled: 'ship' },
    { status: 'PENDING_ACCEPTANCE', order: ACCEPTANCE_ORDER, enabled: 'accept' },
  ] as const)('$status 只有 $enabled 可用,其余动作禁用', ({ order, enabled }) => {
    serve({ status: 'success', data: pageOf([order]) })
    renderPage()

    for (const action of ['cancel', 'ship', 'accept'] as const) {
      expect(buttonOf(order.orderId, action).disabled).toBe(action !== enabled)
    }
  })

  it('已发货等其余状态没有可执行动作:三项全部禁用并逐项给出原因', () => {
    serve({ status: 'success', data: pageOf([SHIPPED_ORDER]) })
    renderPage()

    expect(buttonOf(SHIPPED_ORDER.orderId, 'cancel').disabled).toBe(true)
    expect(buttonOf(SHIPPED_ORDER.orderId, 'ship').disabled).toBe(true)
    expect(buttonOf(SHIPPED_ORDER.orderId, 'accept').disabled).toBe(true)

    const reasons = actionsOf(SHIPPED_ORDER.orderId).getByTestId(
      `order-action-reasons-${SHIPPED_ORDER.orderId}`,
    )
    expect(reasons.textContent).toContain('仅待付款订单可取消')
    expect(reasons.textContent).toContain('订单已发货')
    expect(reasons.textContent).toContain('买家尚未确认到货')
  })
})

describe('取消订单(spec Scenario「重复提交不产生第二次状态迁移」)', () => {
  it('连点取消只发一次请求(在途闸门)', async () => {
    const pending = deferred<OrderCancelResult>()
    vi.mocked(cancelOrder).mockReturnValue(pending.promise)
    renderPage()

    const cancel = buttonOf(ORDER_ID, 'cancel')
    fireEvent.click(cancel)
    // 第二次点击发生在第一次请求返回之前:不得再发一次
    fireEvent.click(cancel)

    expect(cancelOrder).toHaveBeenCalledTimes(1)

    await act(async () => {
      pending.resolve(CANCELLED)
    })

    const notice = await screen.findByTestId('order-write-notice')
    expect(notice.dataset.kind).toBe('success')
  })

  it('服务端 3007:提示「订单状态已变更，已刷新列表」,不出现「取消成功」', async () => {
    vi.mocked(cancelOrder).mockRejectedValue(
      new ApiError('订单状态已变更，当前状态不可取消', { kind: 'business', code: 3007 }),
    )
    renderPage()

    fireEvent.click(buttonOf(ORDER_ID, 'cancel'))

    const notice = await screen.findByTestId('order-write-notice')
    expect(notice.dataset.kind).toBe('state-changed')
    expect(notice.textContent).toContain('订单状态已变更，已刷新列表')
    // 第二次提交被状态机拒绝,页面 MUST NOT 再呈现一次「取消成功」
    expect(notice.textContent).not.toContain('取消成功')
    expect(screen.queryByText(/取消成功/)).toBeNull()
    // 状态已被别的动作推进:刷新列表让界面跟上服务端
    expect(retryMock).toHaveBeenCalledTimes(1)
  })

  it('取消成功:提示含订单号与「已关闭」状态,并刷新列表', async () => {
    renderPage()

    fireEvent.click(buttonOf(ORDER_ID, 'cancel'))

    const notice = await screen.findByTestId('order-write-notice')
    expect(notice.dataset.kind).toBe('success')
    expect(notice.dataset.action).toBe('cancel')
    expect(notice.textContent).toContain(ORDER_ID)
    expect(notice.textContent).toContain('已取消')
    expect(notice.textContent).toContain('已关闭')
    expect(retryMock).toHaveBeenCalledTimes(1)
  })

  it('取消请求携带意图层生成的幂等键(与验收同一套写法,G3)', async () => {
    renderPage()

    fireEvent.click(buttonOf(ORDER_ID, 'cancel'))
    await screen.findByTestId('order-write-notice')

    // 页面 → 意图层 → 数据层:键由 useIntentKey 给出,数据层原样透传给端点
    const call = vi.mocked(cancelOrder).mock.calls[0]
    expect(call?.[0]).toBe(ORDER_ID)
    expect(call?.[1]).toMatch(
      /^manage\.order\.cancel:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    )
  })

  it('明确失败:提示失败原因,不冒充成功、不刷新列表', async () => {
    vi.mocked(cancelOrder).mockRejectedValue(
      new ApiError('订单不存在', { kind: 'business', code: 3006 }),
    )
    renderPage()

    fireEvent.click(buttonOf(ORDER_ID, 'cancel'))

    const notice = await screen.findByTestId('order-write-notice')
    expect(notice.dataset.kind).toBe('failed')
    expect(notice.textContent).toContain('取消失败')
    expect(notice.textContent).toContain('订单不存在')
    expect(notice.textContent).not.toContain('已取消')
    expect(retryMock).not.toHaveBeenCalled()
  })
})

describe('发货与验收(任务 5.2 · 写操作经意图层)', () => {
  it('发货成功:提示含「已发货」并刷新列表', async () => {
    serve({ status: 'success', data: pageOf([PAID_ORDER]) })
    renderPage()

    fireEvent.click(buttonOf(PAID_ORDER.orderId, 'ship'))

    const notice = await screen.findByTestId('order-write-notice')
    expect(notice.dataset.kind).toBe('success')
    expect(notice.dataset.action).toBe('ship')
    expect(notice.textContent).toContain(PAID_ORDER.orderId)
    expect(notice.textContent).toContain('已发货')
    expect(shipOrder).toHaveBeenCalledWith(PAID_ORDER.orderId, {})
    expect(retryMock).toHaveBeenCalledTimes(1)
  })

  it('验收成功:验收请求携带意图键,提示含「已验收」并刷新列表', async () => {
    serve({ status: 'success', data: pageOf([ACCEPTANCE_ORDER]) })
    renderPage()

    fireEvent.click(buttonOf(ACCEPTANCE_ORDER.orderId, 'accept'))

    const notice = await screen.findByTestId('order-write-notice')
    expect(notice.dataset.kind).toBe('success')
    expect(notice.dataset.action).toBe('accept')
    expect(notice.textContent).toContain('已验收')
    expect(notice.textContent).toContain('已完成')

    // D6:验收属资金流向写操作,键由 useIntentKey 给出并原样透传(带场景前缀)
    const call = vi.mocked(acceptOrder).mock.calls[0]
    expect(call?.[0]).toBe(ACCEPTANCE_ORDER.orderId)
    expect(call?.[1]).toEqual({ result: 'ACCEPTED' })
    expect(call?.[2]).toMatch(/^manage\.order\.accept:/)
    expect(retryMock).toHaveBeenCalledTimes(1)
  })
})

describe('列表四态(S-01 同款)', () => {
  it('加载态:四态容器为 loading,骨架可见,不渲染表格', () => {
    serve({ status: 'loading' })
    renderPage()

    expect(screen.getByTestId('orders-list').dataset.state).toBe('loading')
    // 加载不是空白:骨架与成功态同构,且骨架自身可被断言
    expect(screen.getByTestId('orders-list-skeleton')).toBeTruthy()
    expect(screen.queryByTestId('orders-table')).toBeNull()
  })

  it('空态:给出业务空态文案,不渲染表格', () => {
    serve({ status: 'empty' }, pageOf([], 0))
    renderPage()

    expect(screen.getByTestId('orders-list').dataset.state).toBe('empty')
    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('还没有订单')
    expect(screen.queryByTestId('orders-table')).toBeNull()
  })

  it('错误态:显示列表错误标题与重试,点击重试调用取数层 retry', () => {
    serve({ status: 'error', error: new ApiError('订单列表加载失败', { kind: 'http' }) })
    renderPage()

    const region = screen.getByTestId('orders-list')
    expect(region.dataset.state).toBe('error')
    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('订单列表加载失败')
    // 原因:服务端 message(标题同文) + 按 kind 给出的可行动提示
    expect(within(region).getAllByText('订单列表加载失败')).toHaveLength(2)
    expect(within(region).getByText('服务暂时不可用,请稍后重试')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    expect(retryMock).toHaveBeenCalledTimes(1)
  })

  it('无权限态:呈现无权限表达,不按有数据渲染', () => {
    serve(
      fromError<OrderListPage>(
        new ApiError('当前账号无权访问订单列表', { kind: 'forbidden', code: 2002, status: 403 }),
      ),
    )
    renderPage()

    expect(screen.getByTestId('orders-list').dataset.state).toBe('forbidden')
    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('无权限')
    expect(screen.queryByTestId('orders-table')).toBeNull()
  })
})

describe('列表 → 详情 → 时间轴(任务 8.1 / 8.2)', () => {
  it('列表不预取详情:抽屉关闭时两个详情查询都收到空串(enabled=false)', () => {
    renderPage()

    expect(useOrderDetail).toHaveBeenLastCalledWith('')
    expect(useOrderEvents).toHaveBeenLastCalledWith('')
    expect(screen.queryByTestId('order-detail-fields')).toBeNull()
    expect(screen.queryByTestId('order-timeline')).toBeNull()
  })

  it('点「详情」打开抽屉:按订单号取详情与时间轴,详情字段 / 托管状态 / 应分金额展示口径渲染正确', () => {
    renderPage()
    fireEvent.click(screen.getByTestId('order-detail-open'))

    // 列表 → 详情:两个端点都按该行订单号取数
    expect(useOrderDetail).toHaveBeenLastCalledWith(ORDER_ID)
    expect(useOrderEvents).toHaveBeenLastCalledWith(ORDER_ID)

    expect(screen.getByTestId('order-detail-order-id').textContent).toBe(ORDER_ID)
    expect(screen.getByTestId('order-detail-item-name').textContent).toBe('有机复合肥')
    expect(screen.getByTestId('order-detail-qty').textContent).toBe('2')
    expect(screen.getByTestId('order-detail-total-amount').textContent).toBe('337.00')
    expect(screen.getByTestId('order-detail-status').textContent).toBe('待付款')

    // 托管状态(契约 EscrowStatus 三值之一的中文表达)
    expect(screen.getByTestId('order-escrow-status').textContent).toContain('资金托管中')

    // split 展示口径:应分金额 / 服务费 + 固定说明,不出现「已分账 / 已结算」
    expect(screen.getByTestId('split-goods-amount').textContent).toBe('333.63')
    expect(screen.getByTestId('split-fee-amount').textContent).toBe('3.37')
    const splitNote = screen.getByTestId('split-note').textContent ?? ''
    expect(splitNote).toContain('展示口径')
    expect(splitNote).not.toMatch(/已分账|已结算/)

    // 详情 → 时间轴:事件逐条渲染
    expect(screen.getAllByTestId('order-event')).toHaveLength(2)
  })

  it('非买家视角(经营端查看他人订单):不渲染收货信息,详情其余字段与时间轴照常', () => {
    renderPage()
    fireEvent.click(screen.getByTestId('order-detail-open'))

    // R-03:非买家视角不展示地址与电话,也不渲染占位
    expect(screen.queryByTestId('order-receiver')).toBeNull()
    expect(screen.queryByText(RECEIVER_ADDRESS)).toBeNull()
    expect(screen.queryByText(RECEIVER_PHONE)).toBeNull()

    // 隐藏的只有收货信息,详情主体与时间轴不受影响
    expect(screen.getByTestId('order-detail-order-id').textContent).toBe(ORDER_ID)
    expect(screen.getByTestId('order-timeline-list')).toBeTruthy()
  })

  it('买家视角(会话持有 CONSUMER):收货人 / 电话 / 地址渲染出来', () => {
    useSessionStore.setState({ roles: ['CONSUMER'] })
    renderPage()
    fireEvent.click(screen.getByTestId('order-detail-open'))

    const receiver = screen.getByTestId('order-receiver')
    expect(within(receiver).getByTestId('order-receiver-name').textContent).toBe('李四')
    expect(within(receiver).getByTestId('order-receiver-phone').textContent).toBe(RECEIVER_PHONE)
    expect(within(receiver).getByTestId('order-receiver-address').textContent).toBe(
      RECEIVER_ADDRESS,
    )
  })

  it('非买家视角详情返回 403 + 2002(Ruling E):P-46 说明 + 时间轴正常,不出现通用错误提示', () => {
    serveDetail(
      fromError<OrderDetail>(
        new ApiError('仅买家本人可操作该订单', { kind: 'forbidden', code: 2002, status: 403 }),
      ),
    )
    // 时间轴对买卖双方与监管可读:详情被拒不影响它
    serveEvents(toSuccess(eventsOf(PENDING_PAYMENT_ORDER)))
    renderPage()
    fireEvent.click(screen.getByTestId('order-detail-open'))

    expect(useOrderDetail).toHaveBeenLastCalledWith(ORDER_ID)
    expect(useOrderEvents).toHaveBeenLastCalledWith(ORDER_ID)

    // 明确说明代替通用错误态
    expect(screen.getByTestId('order-detail-buyer-only').textContent).toBe(
      '详情仅买家本人可查看（P-46）',
    )
    expect(screen.queryByText('订单详情加载失败')).toBeNull()
    expect(screen.queryByText('服务暂时不可用,请稍后重试')).toBeNull()

    // 时间轴正常渲染,收货信息整块不出现
    expect(screen.getByTestId('order-timeline-list')).toBeTruthy()
    expect(screen.getAllByTestId('order-event')).toHaveLength(2)
    expect(screen.queryByTestId('order-receiver')).toBeNull()
    expect(screen.queryByText(RECEIVER_ADDRESS)).toBeNull()
  })

  it('时间轴系统动作与普通事件文案不同:超时关单带「系统动作」徽标与专属标题', () => {
    renderPage()
    fireEvent.click(screen.getByTestId('order-detail-open'))

    const events = screen.getAllByTestId('order-event')
    const participant = events[0] as HTMLElement
    const system = events[1] as HTMLElement

    expect(participant.dataset.kind).toBe('participant')
    expect(within(participant).getByTestId('order-event-title').textContent).toBe('待付款')
    expect(within(participant).queryByTestId('order-event-system-badge')).toBeNull()

    expect(system.dataset.kind).toBe('system')
    expect(system.dataset.systemAction).toBe('auto-close')
    expect(within(system).getByTestId('order-event-title').textContent).toBe('系统自动关单')
    expect(within(system).getByTestId('order-event-system-badge').textContent).toBe('系统动作')
    expect(within(system).getByTestId('order-event-note').textContent).toContain(
      '超过 15 分钟未支付',
    )
  })

  it('自动确认时间轴:标题为「系统自动确认」并给出 48 小时阈值', () => {
    const completed = makeOrder({ orderId: 'order_test_completed', status: 'COMPLETED' })
    serve({ status: 'success', data: pageOf([completed]) })
    serveDetail(toSuccess(detailOf(completed)))
    serveEvents(
      toSuccess({
        orderId: completed.orderId,
        events: [
          {
            eventId: 'evt_c_1',
            orderId: completed.orderId,
            status: 'COMPLETED',
            actorRole: 'OPERATOR',
            occurredAt: '2026-01-17T02:00:00Z',
            note: null,
          },
        ],
      }),
    )
    renderPage()
    fireEvent.click(screen.getByTestId('order-detail-open'))

    const event = screen.getByTestId('order-event')
    expect(event.dataset.systemAction).toBe('auto-accept')
    expect(within(event).getByTestId('order-event-title').textContent).toBe('系统自动确认')
    expect(within(event).getByTestId('order-event-note').textContent).toContain('48 小时未验收')
  })

  it('REFUNDING 列表文案按「售后处理中（裁剪版无自动退款）」,不写「退款中」', () => {
    const refunding = makeOrder({ orderId: 'order_test_refunding', status: 'REFUNDING' })
    serve({ status: 'success', data: pageOf([refunding]) })
    renderPage()

    const label = screen.getByTestId(`order-status-${refunding.orderId}`).textContent ?? ''
    expect(label).toBe('售后处理中（裁剪版无自动退款）')
    expect(label).not.toBe('退款中')
  })
})