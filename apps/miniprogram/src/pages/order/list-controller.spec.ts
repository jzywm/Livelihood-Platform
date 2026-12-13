/**
 * P-13 我的订单页控制器单测(任务 3.3;R9/R11:本机未起后端,点验用等价单测覆盖)。
 *
 * 覆盖验收点:
 * - 「不可评价状态下评价入口不可点」→ `openReview` 不跳转(入口同时是 `disabled`);
 * - 「待支付可取消 + 状态更新」→ 成功后本地状态随服务端返回刷新,连点只发一次请求;
 * - 「已发货可确认收货」→ 成功后状态更新为 `COMPLETED`(契约 `AcceptResult`);
 * - 「状态筛选与分页」→ 切状态请求 `status` 变化且 `page` 重置 1;翻页 `page` 递增;
 * - 「状态时间轴」→ 按 `occurredAt` 升序;事件失败 / 为空时降级不白屏。
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, setTransportAdapter } from '@minsheng/api-client'
import { createOrderApi, createOrderListController } from './list-controller'
import type { OrderApi } from './list-controller'
import { ALL_ORDER_STATUS, EMPTY_TIMELINE_TEXT } from './list-data'
import type {
  OrderDetailResult,
  OrderEvent,
  OrderEventsResult,
  OrderItem,
  OrderPage,
  OrderStatus,
  OrderView,
} from './list-data'

const ORDER_ID = 'O-20260901001'

const orderItem = (overrides: Partial<OrderItem> = {}): OrderItem => ({
  orderId: ORDER_ID,
  itemName: '小麦种子（50kg/袋）',
  counterpartName: 'XX农资',
  totalAmount: 2560,
  status: 'PENDING_PAYMENT',
  createdAt: '2026-09-01T10:00:00Z',
  ...overrides,
})

const pageOf = (
  items: OrderItem[],
  total: number = items.length,
  page = 1,
  pageSize = 20,
): OrderPage => ({ list: items, total, page, pageSize })

const orderView = (status: OrderStatus): OrderView => ({
  orderId: ORDER_ID,
  itemId: 'item_1',
  qty: 1,
  totalAmount: 2560,
  status,
  createdAt: '2026-09-01T10:00:00Z',
})

const orderEvent = (overrides: Partial<OrderEvent> = {}): OrderEvent => ({
  eventId: 'evt_1',
  orderId: ORDER_ID,
  status: 'PENDING_PAYMENT',
  actorRole: 'CONSUMER',
  occurredAt: '2026-09-01T10:00:00Z',
  note: null,
  ...overrides,
})

const eventsResult = (events: OrderEvent[]): OrderEventsResult => ({
  orderId: ORDER_ID,
  events,
})

const detailResult = (
  overrides: Partial<NonNullable<OrderDetailResult['order']>> = {},
): OrderDetailResult => ({
  order: {
    orderId: ORDER_ID,
    itemId: 'item_1',
    itemName: '小麦种子（50kg/袋）',
    qty: 1,
    totalAmount: 2560,
    status: 'SHIPPED',
    createdAt: '2026-09-01T10:00:00Z',
    shippedAt: '2026-09-03T10:00:00Z',
    ...overrides,
  },
  escrow: { escrowId: 'esc_1', status: 'FROZEN', amount: 2560 },
})

/** 五条 operation 的替身;用例只设置自己关心的那条 */
const createApi = () => {
  const list = vi.fn<OrderApi['list']>()
  const detail = vi.fn<OrderApi['detail']>()
  const events = vi.fn<OrderApi['events']>()
  const cancel = vi.fn<OrderApi['cancel']>()
  const accept = vi.fn<OrderApi['accept']>()
  const api: OrderApi = { list, detail, events, cancel, accept }
  return { api, list, detail, events, cancel, accept }
}

const createController = (api: OrderApi, navigate: (url: string) => void = () => undefined) =>
  createOrderListController({ api, navigate })

interface Deferred<T> {
  readonly promise: Promise<T>
  readonly resolve: (value: T) => void
}

const deferred = <T>(): Deferred<T> => {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise
  })
  return { promise, resolve }
}

afterEach(() => {
  setTransportAdapter(null)
})

/* ────────────────────── 幂等键:在传输层请求头上断言 ────────────────────── */

interface AdapterCall {
  /** 完整 URL(含 baseUrl),用 `includes` 判路径 */
  readonly path: string
  readonly method: string
  readonly idempotencyKey: string | undefined
  readonly body: string | undefined
}

const okEnvelope = (data: unknown) => ({
  code: 0,
  message: 'ok',
  data,
  traceId: 'trace-ok',
  timestamp: '2026-09-01T10:00:00Z',
})

const failEnvelope = (code: number, message: string) => ({
  code,
  message,
  data: null,
  traceId: 'trace-fail',
  timestamp: '2026-09-01T10:00:00Z',
})

/**
 * 传输层桩:把每次请求的 `Idempotency-Key` 请求头抄下来。
 * 断言落在请求头(而不是控制器变量)上:只有真的进了请求头,后端才会按同键重放。
 */
const captureAdapter = (
  respond: (call: AdapterCall, index: number) => { status: number; data: unknown },
): { readonly calls: AdapterCall[] } => {
  const calls: AdapterCall[] = []
  setTransportAdapter(async (config) => {
    const call: AdapterCall = {
      path: config.url,
      method: config.method,
      idempotencyKey: config.headers['Idempotency-Key'],
      body: config.data,
    }
    calls.push(call)
    return respond(call, calls.length - 1)
  })
  return { calls }
}

describe('状态筛选与分页', () => {
  it('按 query 取数;切换状态时 status 变化且 page 重置为 1;「全部」不带 status', async () => {
    const { api, list } = createApi()
    list.mockResolvedValue(pageOf([orderItem({ status: 'SHIPPED' })], 1, 2, 10))
    const controller = createController(api)

    await controller.start({ status: 'SHIPPED', page: '2', pageSize: '10' })
    expect(list).toHaveBeenLastCalledWith({ status: 'SHIPPED', page: 2, pageSize: 10 })
    expect(controller.state.value).toBe('ready')

    await controller.selectStatus('PAID')
    expect(list).toHaveBeenLastCalledWith({ status: 'PAID', page: 1, pageSize: 10 })

    await controller.selectStatus(ALL_ORDER_STATUS)
    expect(list).toHaveBeenLastCalledWith({ page: 1, pageSize: 10 })
    expect(list).toHaveBeenCalledTimes(3)
  })

  it('翻页 page 递增并追加列表;没有更多时不再发请求', async () => {
    const { api, list } = createApi()
    list.mockImplementation(async (query) =>
      query.page === 1
        ? pageOf([orderItem()], 2, 1, query.pageSize)
        : pageOf([orderItem({ orderId: 'O-2' })], 2, 2, query.pageSize),
    )
    const controller = createController(api)

    await controller.start()
    expect(controller.hasMore.value).toBe(true)

    await controller.loadMore()
    expect(list.mock.calls.map((call) => call[0].page)).toEqual([1, 2])
    expect(controller.items.value.map((row) => row.orderId)).toEqual([ORDER_ID, 'O-2'])
    expect(controller.hasMore.value).toBe(false)

    // 已没有下一页:再点也不发请求
    await controller.loadMore()
    expect(list).toHaveBeenCalledTimes(2)
  })

  it('列表失败走 describeRequestError 的文案与错误态', async () => {
    const { api, list } = createApi()
    list.mockRejectedValue(new ApiError('服务暂时不可用', { kind: 'http', status: 500 }))
    const controller = createController(api)

    await controller.start()
    expect(controller.state.value).toBe('error')
    expect(controller.errorKind.value).toBe('service')
    expect(controller.permissionReason.value).toBe('服务暂时不可用')
  })
})

describe('待支付可取消', () => {
  it('取消成功后状态随服务端返回刷新为已关闭,连点只发一次请求', async () => {
    const { api, list, cancel } = createApi()
    list.mockResolvedValue(pageOf([orderItem({ status: 'PENDING_PAYMENT' })]))
    const pendingCancel = deferred<OrderView>()
    cancel.mockReturnValue(pendingCancel.promise)
    const controller = createController(api)

    await controller.start()
    const first = controller.cancel(ORDER_ID)
    const second = controller.cancel(ORDER_ID)

    expect(cancel).toHaveBeenCalledTimes(1)
    expect(cancel).toHaveBeenCalledWith(ORDER_ID, expect.stringMatching(/^trade\.cancel:/))
    expect(controller.isPending(ORDER_ID, 'cancel')).toBe(true)

    pendingCancel.resolve(orderView('CLOSED'))
    await Promise.all([first, second])

    const row = controller.items.value[0]
    expect(row?.status).toBe('CLOSED')
    expect(row?.statusLabel).toBe('已关闭')
    expect(row?.actions.cancel.enabled).toBe(false)
    expect(controller.isPending(ORDER_ID, 'cancel')).toBe(false)
    expect(controller.actionError.value).toBe('')
  })

  it('取消失败只提示文案,状态不变、按钮恢复可点', async () => {
    const { api, list, cancel } = createApi()
    list.mockResolvedValue(pageOf([orderItem({ status: 'PENDING_PAYMENT' })]))
    cancel.mockRejectedValue(
      new ApiError('状态不允许该操作', { kind: 'business', code: 3007, status: 422 }),
    )
    const controller = createController(api)

    await controller.start()
    await controller.cancel(ORDER_ID)

    expect(controller.actionError.value).toBe('状态不允许该操作')
    expect(controller.items.value[0]?.status).toBe('PENDING_PAYMENT')
    expect(controller.items.value[0]?.actions.cancel.enabled).toBe(true)
    expect(controller.isPending(ORDER_ID, 'cancel')).toBe(false)
  })

  it('非待支付订单不展示可取消:即使调用也不发请求', async () => {
    const { api, list, cancel } = createApi()
    list.mockResolvedValue(pageOf([orderItem({ status: 'SHIPPED' })]))
    const controller = createController(api)

    await controller.start()
    await controller.cancel(ORDER_ID)
    expect(cancel).not.toHaveBeenCalled()
  })
})

describe('筛选态下写操作后的行归属(F3:不整页重拉)', () => {
  it('筛选 PENDING_PAYMENT 下取消成功:该行移出列表,已加载行与总数同步减一', async () => {
    const { api, list, cancel } = createApi()
    list.mockResolvedValue(pageOf([orderItem({ status: 'PENDING_PAYMENT' })]))
    cancel.mockResolvedValue(orderView('CLOSED'))
    const controller = createController(api)

    await controller.start({ status: 'PENDING_PAYMENT' })
    expect(controller.items.value).toHaveLength(1)

    await controller.cancel(ORDER_ID)

    // 已关闭不再属于「待付款」结果集:本地剔除,不重新取数
    expect(controller.items.value).toEqual([])
    expect(controller.total.value).toBe(0)
    expect(controller.hasMore.value).toBe(false)
    expect(controller.state.value).toBe('empty')
    expect(list).toHaveBeenCalledTimes(1)
  })

  it('筛选 SHIPPED 下确认收货成功:已完成的行同样移出列表', async () => {
    const { api, list, accept } = createApi()
    list.mockResolvedValue(pageOf([orderItem({ status: 'SHIPPED' })]))
    accept.mockResolvedValue({ orderId: ORDER_ID, status: 'COMPLETED', action: 'RELEASE' })
    const controller = createController(api)

    await controller.start({ status: 'SHIPPED' })
    await controller.accept(ORDER_ID)

    expect(controller.items.value).toEqual([])
    expect(controller.total.value).toBe(0)
    expect(controller.state.value).toBe('empty')
    expect(list).toHaveBeenCalledTimes(1)
  })

  it('筛选 ALL 下取消成功:行仍在列表,状态更新为已关闭', async () => {
    const { api, list, cancel } = createApi()
    list.mockResolvedValue(pageOf([orderItem({ status: 'PENDING_PAYMENT' })]))
    cancel.mockResolvedValue(orderView('CLOSED'))
    const controller = createController(api)

    await controller.start()
    expect(controller.status.value).toBe(ALL_ORDER_STATUS)

    await controller.cancel(ORDER_ID)

    expect(controller.items.value).toHaveLength(1)
    expect(controller.items.value[0]?.status).toBe('CLOSED')
    expect(controller.items.value[0]?.statusLabel).toBe('已关闭')
    expect(controller.total.value).toBe(1)
    expect(controller.state.value).toBe('ready')
    expect(list).toHaveBeenCalledTimes(1)
  })
})

describe('已发货可确认收货', () => {
  it('提交 result=ACCEPTED,成功后状态更新为已完成并打开评价入口', async () => {
    const { api, list, accept } = createApi()
    list.mockResolvedValue(pageOf([orderItem({ status: 'SHIPPED' })]))
    accept.mockResolvedValue({ orderId: ORDER_ID, status: 'COMPLETED', action: 'RELEASE' })
    const controller = createController(api)

    await controller.start()
    expect(controller.items.value[0]?.actions.accept.enabled).toBe(true)
    expect(controller.items.value[0]?.actions.review.enabled).toBe(false)

    await controller.accept(ORDER_ID)

    expect(accept).toHaveBeenCalledWith(
      ORDER_ID,
      { result: 'ACCEPTED' },
      expect.stringMatching(/^trade\.accept:/),
    )
    const row = controller.items.value[0]
    expect(row?.status).toBe('COMPLETED')
    expect(row?.statusLabel).toBe('已完成')
    expect(row?.actions.accept.enabled).toBe(false)
    expect(row?.actions.review.enabled).toBe(true)
  })

  it('待验收也可确认收货', async () => {
    const { api, list, accept } = createApi()
    list.mockResolvedValue(pageOf([orderItem({ status: 'PENDING_ACCEPTANCE' })]))
    accept.mockResolvedValue({ orderId: ORDER_ID, status: 'COMPLETED', action: 'RELEASE' })
    const controller = createController(api)

    await controller.start()
    await controller.accept(ORDER_ID)
    expect(accept).toHaveBeenCalledTimes(1)
    expect(controller.items.value[0]?.status).toBe('COMPLETED')
  })
})

describe('评价入口可点性(不可评价时不跳转、不弹错)', () => {
  // 与评价页同一判据(`src/pages/review/data.ts`):只有 `COMPLETED` 可评价
  it.each(['PENDING_ACCEPTANCE', 'SHIPPED'] as const)(
    '%s 订单点评价入口不调用 navigateTo',
    async (status) => {
      const { api, list } = createApi()
      list.mockResolvedValue(pageOf([orderItem({ status })]))
      const navigate = vi.fn()
      const controller = createController(api, navigate)

      await controller.start()
      expect(controller.items.value[0]?.actions.review.enabled).toBe(false)
      controller.openReview(ORDER_ID)
      expect(navigate).not.toHaveBeenCalled()
    },
  )

  it('已完成订单点评价入口跳评价页,只带契约 query orderId', async () => {
    const { api, list } = createApi()
    list.mockResolvedValue(pageOf([orderItem({ status: 'COMPLETED' })]))
    const navigate = vi.fn()
    const controller = createController(api, navigate)

    await controller.start()
    controller.openReview(ORDER_ID)
    expect(navigate).toHaveBeenCalledTimes(1)
    expect(navigate).toHaveBeenCalledWith(`/pages/review/index?orderId=${ORDER_ID}`)
  })
})

describe('物流入口(P-09):点击先取订单详情,只认 deliveryOrderId', () => {
  const DELIVERY_ORDER_ID = 'D-123384775489617920'

  // spec「页面互达 / 从订单进入物流」:落点必须带 deliveryOrderId,
  // 而不是交易单号(P-61:用交易单号打 DELIVERY 会 404 + 3006)。
  it('详情回显 deliveryOrderId 时,点击先重取详情并带该单号跳物流页(不带交易单号)', async () => {
    const { api, detail, events } = createApi()
    detail
      .mockResolvedValueOnce(detailResult({ deliveryOrderId: DELIVERY_ORDER_ID }))
      .mockResolvedValueOnce(detailResult({ deliveryOrderId: DELIVERY_ORDER_ID }))
    events.mockResolvedValue(eventsResult([]))
    const navigate = vi.fn()
    const controller = createController(api, navigate)

    await controller.toggleDetail(ORDER_ID)
    expect(controller.detail.value?.deliveryOrderId).toBe(DELIVERY_ORDER_ID)
    expect(controller.logisticsEnabled.value).toBe(true)

    await controller.openLogistics()

    // 点击时又取了一次订单详情(以最新 deliveryOrderId 为准)
    expect(detail).toHaveBeenCalledTimes(2)
    expect(navigate).toHaveBeenCalledTimes(1)
    expect(navigate).toHaveBeenCalledWith(
      `/pages/logistics/index?orderId=${DELIVERY_ORDER_ID}`,
    )
    const url = navigate.mock.calls[0]?.[0] as string
    expect(url).not.toContain(ORDER_ID)
  })

  it('deliveryOrderId 为空时入口不可点:点击不跳转,提示「物流信息暂不可用」', async () => {
    const { api, detail, events } = createApi()
    detail.mockResolvedValue(detailResult({ deliveryOrderId: null }))
    events.mockResolvedValue(eventsResult([]))
    const navigate = vi.fn()
    const controller = createController(api, navigate)

    await controller.toggleDetail(ORDER_ID)

    expect(controller.logisticsEnabled.value).toBe(false)
    expect(controller.logisticsHint.value).toBe('物流信息暂不可用')

    await controller.openLogistics()

    // 置灰后连详情都不再取,更不会把交易单号传进物流页
    expect(detail).toHaveBeenCalledTimes(1)
    expect(navigate).not.toHaveBeenCalled()
  })

  it('点击时详情请求失败:入口置灰并提示,不回退交易单号', async () => {
    const { api, detail, events } = createApi()
    detail
      .mockResolvedValueOnce(detailResult({ deliveryOrderId: DELIVERY_ORDER_ID }))
      .mockRejectedValueOnce(new ApiError('网络异常，请检查网络后重试', { kind: 'network' }))
    events.mockResolvedValue(eventsResult([]))
    const navigate = vi.fn()
    const controller = createController(api, navigate)

    await controller.toggleDetail(ORDER_ID)
    await controller.openLogistics()

    expect(navigate).not.toHaveBeenCalled()
    expect(controller.logisticsEnabled.value).toBe(false)
    expect(controller.logisticsHint.value).toBe('物流信息暂不可用')
  })
})

describe('订单详情与状态时间轴', () => {
  it('展开详情同时拉详情与事件,时间轴按 occurredAt 升序', async () => {
    const { api, detail, events } = createApi()
    detail.mockResolvedValue(detailResult())
    events.mockResolvedValue(
      eventsResult([
        orderEvent({
          eventId: 'evt_2',
          status: 'SHIPPED',
          actorRole: 'MERCHANT',
          occurredAt: '2026-09-03T10:00:00Z',
        }),
        orderEvent({ eventId: 'evt_1', occurredAt: '2026-09-01T10:00:00Z' }),
      ]),
    )
    const controller = createController(api)

    await controller.toggleDetail(ORDER_ID)

    expect(detail).toHaveBeenCalledWith(ORDER_ID)
    expect(events).toHaveBeenCalledWith(ORDER_ID)
    expect(controller.detailState.value).toBe('ready')
    expect(controller.detail.value?.escrow?.amountText).toBe('¥2560.00')
    expect(controller.timeline.value.map((row) => row.status)).toEqual([
      'PENDING_PAYMENT',
      'SHIPPED',
    ])

    // 再点一次即收起,不重复取数
    await controller.toggleDetail(ORDER_ID)
    expect(controller.detailOrderId.value).toBeNull()
    expect(detail).toHaveBeenCalledTimes(1)
  })

  it('事件为空 → 时间轴显示降级文案,详情照常渲染', async () => {
    const { api, detail, events } = createApi()
    detail.mockResolvedValue(detailResult())
    events.mockResolvedValue(eventsResult([]))
    const controller = createController(api)

    await controller.toggleDetail(ORDER_ID)
    expect(controller.detailState.value).toBe('ready')
    expect(controller.timeline.value).toEqual([])
    expect(controller.timelineMessage.value).toBe(EMPTY_TIMELINE_TEXT)
  })

  it('事件失败只降级时间轴,详情不受影响(两段互不拖累)', async () => {
    const { api, detail, events } = createApi()
    detail.mockResolvedValue(detailResult())
    events.mockRejectedValue(
      new ApiError('对象不存在', { kind: 'business', code: 3006, status: 404 }),
    )
    const controller = createController(api)

    await controller.toggleDetail(ORDER_ID)
    expect(controller.detailState.value).toBe('ready')
    expect(controller.timeline.value).toEqual([])
    expect(controller.timelineMessage.value).toBe('对象不存在')
  })

  it('详情失败走错误态,不白屏', async () => {
    const { api, detail, events } = createApi()
    detail.mockRejectedValue(new ApiError('无权限', { kind: 'forbidden', status: 403 }))
    events.mockResolvedValue(eventsResult([orderEvent()]))
    const controller = createController(api)

    await controller.toggleDetail(ORDER_ID)
    expect(controller.detailState.value).toBe('forbidden')
    expect(controller.detailMessage.value).toBe('无权限')
  })

  // P-13 实测:detail 与 events 均 200,面板却一直停在 loading。
  // 根因是成功路径上的转换异常没有人收口 —— loading 的退出必须由 finally 语义保证,
  // 不能指望「下一个事件」。
  it('detail 成功但事件列表为空:面板仍退出 loading,详情照常渲染', async () => {
    const { api, detail, events } = createApi()
    detail.mockResolvedValue(detailResult())
    events.mockResolvedValue(eventsResult([]))
    const controller = createController(api)

    await controller.toggleDetail(ORDER_ID)

    expect(controller.detailState.value).not.toBe('loading')
    expect(controller.detailState.value).toBe('ready')
    expect(controller.detail.value?.orderId).toBe(ORDER_ID)
  })

  it('detail 成功但事件请求失败:面板仍退出 loading,时间轴单独降级', async () => {
    const { api, detail, events } = createApi()
    detail.mockResolvedValue(detailResult())
    events.mockRejectedValue(
      new ApiError('对象不存在', { kind: 'business', code: 3006, status: 404 }),
    )
    const controller = createController(api)

    await controller.toggleDetail(ORDER_ID)

    expect(controller.detailState.value).not.toBe('loading')
    expect(controller.detailState.value).toBe('ready')
    expect(controller.detail.value?.orderId).toBe(ORDER_ID)
    expect(controller.timeline.value).toEqual([])
  })

  // 真实后端形态:订单详情的 escrow / split 段可缺省,Jackson 会把缺失段显式序列化成 null。
  // 旧实现只判 undefined,读 null.status 抛 TypeError,面板永远停在骨架(P-13 的根因)。
  it('详情 200 但 escrow / split 为 null:不抛错,面板退出 loading 并只渲染有值的段', async () => {
    const { api, detail, events } = createApi()
    const base = detailResult()
    detail.mockResolvedValue({
      order: base.order,
      escrow: null,
      split: null,
    } as unknown as OrderDetailResult)
    events.mockResolvedValue(eventsResult([]))
    const controller = createController(api)

    await controller.toggleDetail(ORDER_ID)

    expect(controller.detailState.value).toBe('ready')
    expect(controller.detail.value?.escrow).toBeNull()
    expect(controller.detail.value?.split).toBeNull()
    expect(controller.detail.value?.itemName).toBe('小麦种子（50kg/袋）')
  })

  // 真实后端形态:订单详情的 escrow / split 段可缺省,Jackson 会把缺失段显式序列化成 null。
  // 旧实现只判 undefined,读 null.status 抛 TypeError,面板永远停在骨架(P-13 的根因)。
  it('详情 200 但 escrow / split 为 null:不抛错,面板退出 loading 并只渲染有值的段', async () => {
    const { api, detail, events } = createApi()
    detail.mockResolvedValue({
      order: { ...detailResult().order },
      escrow: null,
      split: null,
    } as unknown as OrderDetailResult)
    events.mockResolvedValue(eventsResult([]))
    const controller = createController(api)

    await controller.toggleDetail(ORDER_ID)

    expect(controller.detailState.value).toBe('ready')
    expect(controller.detail.value?.escrow).toBeNull()
    expect(controller.detail.value?.split).toBeNull()
    expect(controller.detail.value?.itemName).toBe('小麦种子（50kg/袋）')
  })

  it('详情 200 但 order 为 null:按缺失处理落空态,不停在 loading、不抛错', async () => {
    const { api, detail, events } = createApi()
    detail.mockResolvedValue({ order: null } as unknown as OrderDetailResult)
    events.mockResolvedValue(eventsResult([]))
    const controller = createController(api)

    await controller.toggleDetail(ORDER_ID)

    expect(controller.detailState.value).toBe('empty')
    expect(controller.detail.value).toBeNull()
  })

  it('详情成功但转换层意外抛错时也退出 loading,落可重试错误态(不依赖下一个事件)', async () => {
    const { api, detail, events } = createApi()
    // `events` 返回的不是事件数组:转换层抛 TypeError(模拟未预期的服务端形状)
    detail.mockResolvedValue(detailResult())
    events.mockResolvedValue({ orderId: ORDER_ID, events: {} } as unknown as OrderEventsResult)
    const controller = createController(api)

    await controller.toggleDetail(ORDER_ID)

    expect(controller.detailState.value).not.toBe('loading')
    expect(controller.detailState.value).toBe('error')
    expect(controller.detailMessage.value).toBe('请求失败，请稍后重试')
    // 详情已渲染的部分不丢:面板给出的是可重试的错误态,不是白屏
    expect(controller.detail.value).toBeNull()
  })
})

describe('幂等键:重试复用同键、成功后才换键(`Idempotency-Key` 请求头)', () => {
  it('取消重试复用同键:首次下发新键,失败后重试仍是同一把;成功后才换键', async () => {
    let attempts = 0
    const { calls } = captureAdapter((call, index) => {
      if (!call.path.includes('/cancel')) throw new Error(`未预期请求: ${call.path}`)
      attempts += 1
      // 第一次:服务端出错(可能已经受理,属需重试的失败)
      if (index === 0) return { status: 502, data: failEnvelope(4002, '支付通道失败或超时') }
      return { status: 200, data: okEnvelope(orderView('CLOSED')) }
    })

    const { api, list } = createApi()
    list.mockResolvedValue(pageOf([orderItem({ status: 'PENDING_PAYMENT' })]))
    const real = createOrderApi()
    const controller = createOrderListController({
      // 列表用桩,取消走真实 request:幂等键要落在传输层请求头上才作数
      api: { ...api, cancel: real.cancel },
      navigate: () => undefined,
    })

    await controller.start()

    await controller.cancel(ORDER_ID)
    expect(controller.actionError.value).not.toBe('')
    expect(calls[0]?.idempotencyKey).toMatch(/^trade\.cancel:/)

    // 重试:复用同一把键(服务端按同键重放,不会二次变更)
    await controller.cancel(ORDER_ID)
    expect(calls[1]?.idempotencyKey).toBe(calls[0]?.idempotencyKey)
    expect(calls.map((call) => call.method.toUpperCase())).toEqual(['POST', 'POST'])
    // 成功后订单已关闭
    expect(controller.items.value[0]?.status).toBe('CLOSED')
    expect(attempts).toBe(2)

    // 列表重新拉回待付款(等价刷新后再取消):成功后已换键,不能复用上把键
    await controller.start()
    await controller.cancel(ORDER_ID)
    expect(calls[2]?.idempotencyKey).toMatch(/^trade\.cancel:/)
    expect(calls[2]?.idempotencyKey).not.toBe(calls[0]?.idempotencyKey)
  })

  it('确认收货重试复用同键:首次下发新键,失败后重试仍是同一把', async () => {
    const { calls } = captureAdapter((call, index) => {
      if (!call.path.includes('/accept')) throw new Error(`未预期请求: ${call.path}`)
      if (index === 0) return { status: 500, data: failEnvelope(5003, '网关暂不可用') }
      return {
        status: 200,
        data: okEnvelope({ orderId: ORDER_ID, status: 'COMPLETED', action: 'RELEASE' }),
      }
    })

    const { api, list } = createApi()
    list.mockResolvedValue(pageOf([orderItem({ status: 'SHIPPED' })]))
    const real = createOrderApi()
    const controller = createOrderListController({
      api: { ...api, accept: real.accept },
      navigate: () => undefined,
    })

    await controller.start()

    await controller.accept(ORDER_ID)
    expect(controller.actionError.value).not.toBe('')
    expect(calls[0]?.idempotencyKey).toMatch(/^trade\.accept:/)
    // 请求体仍是契约 `AcceptRequest.result=ACCEPTED`
    expect(calls[0]?.body).toBe(JSON.stringify({ result: 'ACCEPTED' }))

    await controller.accept(ORDER_ID)
    expect(calls[1]?.idempotencyKey).toBe(calls[0]?.idempotencyKey)
    expect(calls[1]?.body).toBe(JSON.stringify({ result: 'ACCEPTED' }))
    // 第二次成功后状态随服务端返回刷新
    expect(controller.items.value[0]?.status).toBe('COMPLETED')
  })
})

describe('巡页回归:已知页面缺陷（docs/qa/MP-缺陷台账.md）', () => {
  // BUG-016 (= 静态 S-06):loadMore 不校验 requestSeq/筛选,切筛选后旧筛选的下一页会追加进
  // 新列表。修复:load / loadMore 共用同一把 requestSeq;旧响应到达整份丢弃。
  it('BUG-016:切筛选时旧筛选的下一页不得追加进新列表', async () => {
    const { api, list } = createApi()
    list.mockResolvedValueOnce(pageOf([orderItem({ orderId: 'O-A1' })], 40))
    const stale = deferred<OrderPage>()
    list.mockReturnValueOnce(stale.promise)
    list.mockResolvedValueOnce(pageOf([orderItem({ orderId: 'O-B1' })], 1))

    const controller = createOrderListController({ api, navigate: () => undefined })

    await controller.load()
    const more = controller.loadMore()
    await controller.selectStatus('SHIPPED')

    // 新筛选已就绪:1 条、第 1 页
    expect(controller.items.value.map((item) => item.orderId)).toEqual(['O-B1'])
    expect(controller.page.value).toBe(1)

    // 旧筛选的第 2 页迟到:不追加、不改页码、不改总数
    stale.resolve(pageOf([orderItem({ orderId: 'O-A2' })], 40, 2))
    await more

    expect(controller.items.value.map((item) => item.orderId)).toEqual(['O-B1'])
    expect(controller.page.value).toBe(1)
    expect(controller.total.value).toBe(1)
    expect(controller.loadingMore.value).toBe(false)
    expect(controller.loadMoreError.value).toBe('')
  })
})
