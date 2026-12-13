/**
 * P-13 我的订单页装配单测(任务 3.3;R9/R11:本机未起后端,两条「点验」用等价单测覆盖)。
 *
 * 只验装配与渲染:
 * - 不可评价状态下评价入口是**不可点**(`disabled`),点它不调用 `uni.navigateTo`、不弹错;
 * - 待支付取消成功后卡片状态更新,按钮点击后置灰且只发一次请求;
 * - 已发货确认收货成功后状态更新;
 * - 状态筛选与分页发出的 `status` / `page` 正确;
 * - 状态时间轴按 `occurredAt` 升序渲染,事件为空时降级不白屏;
 * - 详情区物流入口:可配送状态跳 P-09 并带 `orderId`,不可配送状态不可点、点击不跳不弹错;
 * - P-13 的 9 条 TRADE operation 已就绪,请求打到真实契约 path(不再走演示通道)。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import type { RequestOptions } from '../../request'
import type { OrderDetailResult, OrderEvent, OrderItem, OrderPage, OrderStatus } from './list-data'

const hooks = vi.hoisted(() => ({ onLoad: vi.fn() }))
const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  describeRequestError: vi.fn(),
}))

vi.mock('@dcloudio/uni-app', () => ({
  onLoad: (callback: unknown) => hooks.onLoad(callback),
}))

// 守卫依赖小程序运行时;本单测只验页面装配(守卫行为由 router 组覆盖)
vi.mock('../_shell/use-page-guard', () => ({ usePageGuard: () => undefined }))

// 统一请求出口整体替身;`installMiniProgramTransport` 供 demo 通道的入口模块解析
vi.mock('../../request', () => ({
  request: mocks.request,
  describeRequestError: mocks.describeRequestError,
  installMiniProgramTransport: vi.fn(),
  configureSessionHooks: vi.fn(),
}))

import OrderListPage from './list.vue'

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

const orderView = (status: OrderStatus) => ({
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

const detailResult = (
  status: OrderStatus = 'SHIPPED',
  deliveryOrderId: string | null = null,
): OrderDetailResult => ({
  order: {
    orderId: ORDER_ID,
    itemId: 'item_1',
    itemName: '小麦种子（50kg/袋）',
    buyerName: '李*店',
    sellerName: 'XX农资',
    qty: 1,
    totalAmount: 2560,
    status,
    createdAt: '2026-09-01T10:00:00Z',
    shippedAt: '2026-09-03T10:00:00Z',
    deliveryOrderId,
  },
  escrow: { escrowId: 'esc_1', status: 'FROZEN', amount: 2560 },
})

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

let navigateTo: ReturnType<typeof vi.fn>

const stubUni = (): void => {
  navigateTo = vi.fn()
  vi.stubGlobal('uni', { navigateTo })
}

type RouteHandler = (options?: RequestOptions) => unknown

/** 按契约 path 分发替身;未声明的 path 直接失败(避免请求悄悄打空) */
const installRoutes = (routes: {
  readonly list?: RouteHandler
  readonly detail?: RouteHandler
  readonly events?: RouteHandler
  readonly cancel?: RouteHandler
  readonly accept?: RouteHandler
}): void => {
  mocks.request.mockImplementation((path: string, options?: RequestOptions) => {
    const handler = path.endsWith('/events')
      ? routes.events
      : path.endsWith('/cancel')
        ? routes.cancel
        : path.endsWith('/accept')
          ? routes.accept
          : path === '/trade/orders'
            ? routes.list
            : routes.detail
    if (handler === undefined) throw new Error(`未预期请求: ${path}`)
    return Promise.resolve(handler(options))
  })
}

const mountPage = async (raw: Record<string, unknown> = {}) => {
  const wrapper = mount(OrderListPage, {
    global: { config: { warnHandler: () => undefined } },
  })
  const loadCalls = hooks.onLoad.mock.calls
  const callback = loadCalls[loadCalls.length - 1]?.[0] as
    ((query?: Record<string, unknown>) => void) | undefined
  expect(typeof callback).toBe('function')
  callback?.(raw)
  await flushPromises()
  return wrapper
}

const listQueries = (): unknown[] =>
  mocks.request.mock.calls
    .filter((call) => call[0] === '/trade/orders')
    .map((call) => (call[1] as RequestOptions | undefined)?.query)

const callsTo = (suffix: string): number =>
  mocks.request.mock.calls.filter((call) => String(call[0]).endsWith(suffix)).length

beforeEach(() => {
  hooks.onLoad.mockReset()
  mocks.request.mockReset()
  mocks.describeRequestError.mockReset()
  mocks.describeRequestError.mockReturnValue({
    kind: 'network',
    message: '网络异常，请检查网络后重试',
    action: '重试',
  })
  stubUni()
})

afterEach(() => {
  vi.clearAllMocks()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('状态决定入口可点性', () => {
  // 与 `src/pages/review/data.ts` 同一判据:`COMPLETED` 唯一可评价;
  // 待验收(未收货)与待收货都必须 disabled,且点击不跳转、不弹错
  it.each(['PENDING_ACCEPTANCE', 'SHIPPED'] as const)(
    '不可评价状态(%s)下评价入口不可点,点它不跳转也不弹错',
    async (status) => {
      installRoutes({
        list: () => pageOf([orderItem({ status })]),
      })
      const wrapper = await mountPage()

      const reviewButton = wrapper.find('[data-action="review"]')
      expect(reviewButton.exists()).toBe(true)
      expect(reviewButton.attributes('disabled')).toBeDefined()

      await reviewButton.trigger('click')
      await flushPromises()

      // 不可点是「点不进去」,不是「点进去报错」:既不跳转,也不产生错误提示
      expect(navigateTo).not.toHaveBeenCalled()
      expect(wrapper.find('[data-region="action-error"]').exists()).toBe(false)
      wrapper.unmount()
    },
  )

  it('待付款订单的取消/确认收货入口也按状态置灰', async () => {
    installRoutes({ list: () => pageOf([orderItem({ status: 'PENDING_PAYMENT' })]) })
    const wrapper = await mountPage()

    expect(wrapper.find('[data-action="cancel"]').attributes('disabled')).toBeUndefined()
    expect(wrapper.find('[data-action="accept"]').attributes('disabled')).toBeDefined()
    expect(wrapper.find('[data-action="review"]').attributes('disabled')).toBeDefined()
    wrapper.unmount()
  })
})

describe('待支付可取消', () => {
  it('取消成功后卡片状态更新;点击后置灰且只发一次请求', async () => {
    const pendingCancel = deferred<ReturnType<typeof orderView>>()
    installRoutes({
      list: () => pageOf([orderItem({ status: 'PENDING_PAYMENT' })]),
      cancel: () => pendingCancel.promise,
    })
    const wrapper = await mountPage()

    const button = wrapper.find('[data-action="cancel"]')
    await button.trigger('click')
    await flushPromises()

    // 在途:按钮立即置灰
    expect(wrapper.find('[data-action="cancel"]').attributes('disabled')).toBeDefined()
    // 重复点击不产生第二个请求
    await wrapper.find('[data-action="cancel"]').trigger('click')
    await flushPromises()
    expect(callsTo('/cancel')).toBe(1)

    pendingCancel.resolve(orderView('CLOSED'))
    await flushPromises()

    expect(callsTo('/cancel')).toBe(1)
    expect(wrapper.find('[data-order-status]').text()).toBe('已关闭')
    expect(wrapper.find('[data-action="cancel"]').attributes('disabled')).toBeDefined()
    wrapper.unmount()
  })
})

describe('已发货可确认收货', () => {
  it('确认收货成功后卡片状态更新为已完成,评价入口放开', async () => {
    installRoutes({
      list: () => pageOf([orderItem({ status: 'SHIPPED' })]),
      accept: () => ({ orderId: ORDER_ID, status: 'COMPLETED', action: 'RELEASE' }),
    })
    const wrapper = await mountPage()

    expect(wrapper.find('[data-action="accept"]').attributes('disabled')).toBeUndefined()
    expect(wrapper.find('[data-action="review"]').attributes('disabled')).toBeDefined()

    await wrapper.find('[data-action="accept"]').trigger('click')
    await flushPromises()

    expect(callsTo('/accept')).toBe(1)
    expect(wrapper.find('[data-order-status]').text()).toBe('已完成')
    expect(wrapper.find('[data-action="accept"]').attributes('disabled')).toBeDefined()
    expect(wrapper.find('[data-action="review"]').attributes('disabled')).toBeUndefined()
    wrapper.unmount()
  })
})

describe('状态筛选与分页', () => {
  it('切状态请求 status 变化且 page 重置为 1;加载更多 page 递增', async () => {
    installRoutes({
      list: (options) => {
        const query = (options?.query ?? {}) as { page?: number; pageSize?: number }
        const current = Number(query.page ?? 1)
        return pageOf(
          [orderItem({ orderId: `O-${current}`, status: 'PAID' })],
          2,
          current,
          Number(query.pageSize ?? 20),
        )
      },
    })
    const wrapper = await mountPage({ status: 'SHIPPED', page: '2', pageSize: '10' })

    // onLoad 的 query 原样进请求(非法值由数据层回退)
    expect(listQueries()[0]).toEqual({ status: 'SHIPPED', page: 2, pageSize: 10 })

    await wrapper.find('[data-status="PAID"]').trigger('click')
    await flushPromises()
    expect(listQueries()[1]).toEqual({ status: 'PAID', page: 1, pageSize: 10 })

    await wrapper.find('[data-action="load-more"]').trigger('click')
    await flushPromises()
    expect(listQueries()[2]).toEqual({ status: 'PAID', page: 2, pageSize: 10 })
    expect(wrapper.findAll('.order-card')).toHaveLength(2)
    wrapper.unmount()
  })
})

describe('订单详情与状态时间轴', () => {
  it('展开详情按契约字段渲染,时间轴按 occurredAt 升序', async () => {
    installRoutes({
      list: () => pageOf([orderItem({ status: 'SHIPPED' })]),
      detail: () => detailResult(),
      events: () => ({
        orderId: ORDER_ID,
        events: [
          orderEvent({
            eventId: 'evt_2',
            status: 'SHIPPED',
            actorRole: 'MERCHANT',
            occurredAt: '2026-09-03T10:00:00Z',
          }),
          orderEvent({ eventId: 'evt_1', occurredAt: '2026-09-01T10:00:00Z' }),
        ],
      }),
    })
    const wrapper = await mountPage()

    await wrapper.find('[data-action="detail"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-region="detail-body"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('货款托管')
    expect(wrapper.text()).toContain('冻结中')
    expect(wrapper.find('[data-region="timeline"]').exists()).toBe(true)
    expect(
      wrapper.findAll('[data-event-status]').map((node) => node.attributes('data-event-status')),
    ).toEqual(['PENDING_PAYMENT', 'SHIPPED'])
    expect(wrapper.text()).toContain('2026-09-03 18:00')
    wrapper.unmount()
  })

  it('无事件时时间轴降级显示「暂无状态记录」,详情仍渲染', async () => {
    installRoutes({
      list: () => pageOf([orderItem({ status: 'SHIPPED' })]),
      detail: () => detailResult(),
      events: () => ({ orderId: ORDER_ID, events: [] }),
    })
    const wrapper = await mountPage()

    await wrapper.find('[data-action="detail"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-region="timeline-empty"]').text()).toBe('暂无状态记录')
    expect(wrapper.find('[data-region="detail-body"]').exists()).toBe(true)
    wrapper.unmount()
  })

  // P-13 实测回归:detail 与 events 均 200,面板却停在「加载中」骨架。
  // 真实后端会把缺省的 escrow / split 段显式序列化成 null,转换层必须当「无该段」处理,
  // 且 loading 的退出不依赖下一个事件。
  it('详情 200 且 escrow/split 为 null、事件为空:面板退出加载骨架并渲染详情', async () => {
    installRoutes({
      list: () => pageOf([orderItem({ status: 'SHIPPED' })]),
      detail: () =>
        ({
          order: detailResult().order,
          escrow: null,
          split: null,
        }) as unknown as OrderDetailResult,
      events: () => ({ orderId: ORDER_ID, events: [] }),
    })
    const wrapper = await mountPage()

    await wrapper.find('[data-action="detail"]').trigger('click')
    await flushPromises()

    const panel = wrapper.find('[data-region="detail"] .data-state')
    expect(panel.exists()).toBe(true)
    expect(panel.attributes('data-state')).toBe('ready')
    expect(wrapper.find('[data-region="detail"] .data-state__skeleton').exists()).toBe(false)
    expect(wrapper.find('[data-region="detail-body"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('小麦种子（50kg/袋）')
    expect(wrapper.find('[data-region="escrow"]').exists()).toBe(false)
    expect(wrapper.find('[data-region="split"]').exists()).toBe(false)
    expect(wrapper.find('[data-region="timeline-empty"]').text()).toBe('暂无状态记录')
    wrapper.unmount()
  })
})

describe('物流入口(P-09)', () => {
  const DELIVERY_ORDER_ID = 'D-123384775489617920'

  const detailCalls = (): number =>
    mocks.request.mock.calls.filter((call) => call[0] === `/trade/orders/${ORDER_ID}`).length

  // spec「从订单进入物流」:入口以 orderId=<deliveryOrderId> 打开物流页,不是交易单号。
  it('详情回显 deliveryOrderId 时,点物流入口带该单号跳转(不带交易单号)', async () => {
    installRoutes({
      list: () => pageOf([orderItem({ status: 'SHIPPED' })]),
      detail: () => detailResult('SHIPPED', DELIVERY_ORDER_ID),
      events: () => ({ orderId: ORDER_ID, events: [] }),
    })
    const wrapper = await mountPage()

    await wrapper.find('[data-action="detail"]').trigger('click')
    await flushPromises()

    const logistics = wrapper.find('[data-action="logistics"]')
    expect(logistics.exists()).toBe(true)
    expect(logistics.attributes('disabled')).toBeUndefined()

    await logistics.trigger('click')
    await flushPromises()

    expect(navigateTo).toHaveBeenCalledTimes(1)
    expect(navigateTo).toHaveBeenCalledWith({
      url: `/pages/logistics/index?orderId=${DELIVERY_ORDER_ID}`,
    })
    const url = (navigateTo.mock.calls[0]?.[0] as { url: string }).url
    expect(url).not.toContain(ORDER_ID)
    // 点击时以订单详情为准重新取了一次 deliveryOrderId
    expect(detailCalls()).toBe(2)
    wrapper.unmount()
  })

  // P-61:历史订单 deliveryOrderId=null 时入口置灰,不跳转、不拿交易单号兜底。
  it('deliveryOrderId 为空时入口不可点:点击不跳转并提示「物流信息暂不可用」', async () => {
    installRoutes({
      list: () => pageOf([orderItem({ status: 'SHIPPED' })]),
      detail: () => detailResult('SHIPPED', null),
      events: () => ({ orderId: ORDER_ID, events: [] }),
    })
    const wrapper = await mountPage()

    await wrapper.find('[data-action="detail"]').trigger('click')
    await flushPromises()

    const logistics = wrapper.find('[data-action="logistics"]')
    expect(logistics.exists()).toBe(true)
    expect(logistics.attributes('disabled')).toBeDefined()
    expect(wrapper.find('[data-field="logistics-hint"]').text()).toContain('物流信息暂不可用')

    await logistics.trigger('click')
    await flushPromises()

    expect(navigateTo).not.toHaveBeenCalled()
    expect(wrapper.find('[data-region="action-error"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('不可配送状态入口不可点:点击不跳转,也不弹错', async () => {
    installRoutes({
      list: () => pageOf([orderItem({ status: 'PENDING_PAYMENT' })]),
      detail: () => detailResult('PENDING_PAYMENT', DELIVERY_ORDER_ID),
      events: () => ({ orderId: ORDER_ID, events: [] }),
    })
    const wrapper = await mountPage()

    await wrapper.find('[data-action="detail"]').trigger('click')
    await flushPromises()

    const logistics = wrapper.find('[data-action="logistics"]')
    expect(logistics.exists()).toBe(true)
    // 置灰(disabled),而不是点击后才报错
    expect(logistics.attributes('disabled')).toBeDefined()
    expect(wrapper.find('[data-field="logistics-hint"]').text()).toContain('仅已发货')

    await logistics.trigger('click')
    await flushPromises()

    expect(navigateTo).not.toHaveBeenCalled()
    expect(wrapper.find('[data-region="action-error"]').exists()).toBe(false)
    wrapper.unmount()
  })
})

describe('时间展示口径(spec「订单时间按本地时区」)', () => {
  // BUG-009:同一客户端 MUST NOT 混用 UTC 字面量与本地时区。
  it('订单卡片按东八区展示:2026-11-30T07:11:28Z → 2026-11-30 15:11', async () => {
    installRoutes({
      list: () => pageOf([orderItem({ createdAt: '2026-11-30T07:11:28Z' })]),
    })
    const wrapper = await mountPage()

    const meta = wrapper.find('.order-card__meta')
    expect(meta.text()).toContain('2026-11-30 15:11')
    expect(meta.text()).not.toContain('07:11')
    wrapper.unmount()
  })
})

describe('演示标注判据(与 P-11 / P-14 一致:只看本页是否有 operation 走演示通道)', () => {
  it.each(['true', 'false'])('整端开关 VITE_MP_DEMO_ENABLED=%s 时都不渲染演示标注', async (value) => {
    vi.stubEnv('VITE_MP_DEMO_ENABLED', value)
    installRoutes({ list: () => pageOf([orderItem()]) })
    const wrapper = await mountPage()

    // P-13 依赖的 9 条 TRADE operation 已就绪、演示路由已移除 → 任何开关状态都不标「演示数据」
    expect(wrapper.find('[data-demo="true"]').exists()).toBe(false)
    wrapper.unmount()
  })
})

describe('P-13 已转真接口(spec miniprogram-runtime「已就绪的服务 MUST NOT 再走演示数据」)', () => {
  it('列表 / 详情 / 时间轴的请求都打到真实契约 path', async () => {
    installRoutes({
      list: () => pageOf([orderItem()]),
      detail: () => detailResult(),
      events: () => ({ orderId: ORDER_ID, events: [] }),
    })
    const wrapper = await mountPage()

    await wrapper.find('[data-action="detail"]').trigger('click')
    await flushPromises()

    expect(mocks.request.mock.calls.map((call) => call[0])).toEqual([
      '/trade/orders',
      `/trade/orders/${ORDER_ID}`,
      `/trade/orders/${ORDER_ID}/events`,
    ])
    wrapper.unmount()
  })
})
