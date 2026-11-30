/**
 * P-12 下单确认页单测(任务 3.2)。
 *
 * 覆盖验收要求的六条:
 * 1. 重试复用同一幂等键(控制器 + 传输层请求头两处都断言);
 * 2. 重复点击只发一次请求,按钮点击后立即 disabled;
 * 3. 成功后再下一单换新键;
 * 4. 支付区存在「模拟」标注且绑定在支付区;
 * 5. 金额只来自服务端 `totalAmount`,不用前端算出的价格覆盖;
 * 6. 演示通道开启时「演示数据」标注存在。
 *
 * R9/R11:本机未启动后端,支付环节的「点验」在这里用页面装配单测等价覆盖,不起 H5、不截图。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import type { DefineComponent } from 'vue'
import { ApiError, setTransportAdapter } from '@minsheng/api-client'
import type {
  OrderConfirmDeps,
  OrderConfirmPage,
} from './confirm-page'
import { useOrderConfirm } from './confirm-page'
import type { ItemDetailResult, OrderCreateBody, OrderDetailResult, OrderSubmitResult, PayResult, SkuList } from './confirm-data'

/** `usePageGuard` 与页面 `onLoad` 都依赖它;jsdom 下不真实注册,只收集回调 */
const hooks = vi.hoisted(() => ({
  onLoad: [] as ((query?: Record<string, unknown>) => void)[],
  onShow: [] as (() => void)[],
}))

vi.mock('@dcloudio/uni-app', () => ({
  onLoad: (callback: (query?: Record<string, unknown>) => void) => {
    hooks.onLoad.push(callback)
  },
  onShow: (callback: () => void) => {
    hooks.onShow.push(callback)
  },
}))

import ConfirmPage from './confirm.vue'

type ConfirmPageProps = { deps?: OrderConfirmDeps }
const ConfirmPageUnderTest = ConfirmPage as unknown as DefineComponent<ConfirmPageProps>

/** 传输层适配器形态:不直接依赖未从包根导出的 TransportAdapter 类型 */
type Adapter = NonNullable<Parameters<typeof setTransportAdapter>[0]>

const itemDetail = (): ItemDetailResult => ({
  item: {
    itemId: 'item_1',
    name: '小麦种子（50kg/袋）',
    category: '农资',
    price: '10.00',
    unit: '袋',
    spec: '50kg/袋',
    supplierName: 'XX农资',
    status: 'LISTED',
  },
})

const skuList = (): SkuList => ({
  itemId: 'item_1',
  skus: [
    {
      skuId: 'sku_1',
      spec: '50kg/袋',
      price: '10.00',
      stock: 120,
      available: true,
    },
  ],
})

const orderSubmit = (orderId = 'O-1'): OrderSubmitResult => ({
  orderId,
  escrowStatus: 'FROZEN',
})

const orderDetailResult = (totalAmount = 25): OrderDetailResult => ({
  order: {
    orderId: 'O-1',
    itemId: 'item_1',
    itemName: '小麦种子（50kg/袋）',
    buyerName: '李*店',
    sellerName: 'XX农资',
    qty: 1,
    totalAmount,
    status: 'PENDING_PAYMENT',
    createdAt: '2026-09-01T10:00:00Z',
  },
})

const payResult = (): PayResult => ({
  orderId: 'O-1',
  status: 'PAID',
  paidAt: '2026-09-01T10:10:00Z',
  simulated: true,
})

/** 确定性幂等键生成器:形态仍是 `<slug>:<uuid v4>`,只是序号可预测 */
const keyGenerator = (): ((intent: string) => string) => {
  let sequence = 0
  return (intent: string) =>
    `${intent}:00000000-0000-4000-8000-${String(++sequence).padStart(12, '0')}`
}

const baseDeps = (overrides: Partial<OrderConfirmDeps> = {}): OrderConfirmDeps => ({
  fetchItem: async () => itemDetail(),
  fetchSkus: async () => skuList(),
  createOrder: async () => orderSubmit(),
  fetchOrder: async () => orderDetailResult(),
  payOrder: async () => payResult(),
  generateKey: keyGenerator(),
  isDemo: () => false,
  goHome: () => undefined,
  ...overrides,
})

/** 跑一次页面 `onLoad`(守卫与装载各注册了一个回调) */
const runLoad = async (query: Record<string, unknown>): Promise<void> => {
  const callbacks = [...hooks.onLoad]
  hooks.onLoad.length = 0
  for (const callback of callbacks) callback(query)
  await flushPromises()
}

const deferredSubmit = (): {
  readonly promise: Promise<OrderSubmitResult>
  readonly resolve: (value: OrderSubmitResult) => void
} => {
  let resolve!: (value: OrderSubmitResult) => void
  const promise = new Promise<OrderSubmitResult>((r) => {
    resolve = r
  })
  return { promise, resolve }
}

const loadReady = async (page: OrderConfirmPage, query: Record<string, unknown> = {}): Promise<void> => {
  await page.load({ itemId: 'item_1', skuId: 'sku_1', source: 'item', ...query })
}

beforeEach(() => {
  hooks.onLoad.length = 0
  hooks.onShow.length = 0
})

afterEach(() => {
  setTransportAdapter(null)
})

describe('幂等键:同一笔重试复用、新的一笔换新', () => {
  it('第一次失败后重试,两次请求体的幂等键相同', async () => {
    const keys: string[] = []
    const bodies: OrderCreateBody[] = []
    let attempt = 0
    const page = useOrderConfirm(
      baseDeps({
        createOrder: async (body, key) => {
          keys.push(key)
          bodies.push(body)
          attempt += 1
          if (attempt === 1) {
            throw new ApiError('支付通道失败或超时', { kind: 'business', code: 4002, status: 502 })
          }
          return orderSubmit()
        },
      }),
    )

    await loadReady(page)
    await page.submit()
    expect(page.model.value.submitErrorText).toBeTruthy()

    await page.submit()
    expect(keys).toHaveLength(2)
    expect(keys[0]).toBe(keys[1])
    expect(keys[0]).toMatch(/^trade\.order:/)
    expect(bodies[0]).toEqual({ itemId: 'item_1', qty: 1 })
    expect(bodies[0]).toEqual(bodies[1])
    expect(page.model.value.orderId).toBe('O-1')
  })

  it('传输层请求头复用同一把 Idempotency-Key(不是只在控制器层相等)', async () => {
    const headers: Record<string, string>[] = []
    const bodies: (string | undefined)[] = []
    let calls = 0

    const adapter: Adapter = async (config) => {
      calls += 1
      headers.push({ ...config.headers })
      bodies.push(config.data)
      if (calls === 1) {
        return {
          status: 502,
          data: {
            code: 4002,
            message: '支付通道失败或超时',
            data: null,
            traceId: 'trace-1',
            timestamp: '2026-09-01T10:00:00Z',
          },
        }
      }
      return {
        status: 200,
        data: {
          code: 0,
          message: 'ok',
          data: orderSubmit(),
          traceId: 'trace-2',
          timestamp: '2026-09-01T10:00:01Z',
        },
      }
    }
    setTransportAdapter(adapter)

    // 不注入 createOrder:走真实端点 + 真实 request,才能断言实际请求头
    const page = useOrderConfirm(
      baseDeps({
        createOrder: undefined,
        fetchOrder: async () => orderDetailResult(),
      }),
    )

    await loadReady(page)
    await page.submit()
    expect(page.model.value.submitErrorText).toBeTruthy()

    await page.submit()
    expect(headers).toHaveLength(2)
    const firstKey = headers[0]?.['Idempotency-Key']
    const secondKey = headers[1]?.['Idempotency-Key']
    expect(firstKey).toBeDefined()
    expect(firstKey).toMatch(/^trade\.order:/)
    expect(secondKey).toBe(firstKey)
    expect(bodies[0]).toBe(bodies[1])
  })

  it('成功后再下一单,使用新的幂等键', async () => {
    const keys: string[] = []
    const page = useOrderConfirm(
      baseDeps({
        createOrder: async (_body, key) => {
          keys.push(key)
          return orderSubmit(`O-${keys.length}`)
        },
      }),
    )

    await loadReady(page)
    await page.submit()
    expect(page.model.value.orderId).toBe('O-1')

    await page.submit()
    expect(keys).toHaveLength(2)
    expect(keys[0]).not.toBe(keys[1])
    expect(page.model.value.orderId).toBe('O-2')
  })
})

describe('页面装配:按钮置灰、支付模拟标注、金额来自服务端、演示标注', () => {
  it('连点 3 次只发 1 次请求,按钮在点击后立即置灰', async () => {
    const deferred = deferredSubmit()
    const createOrder = vi.fn(() => deferred.promise)
    const wrapper = mount(ConfirmPageUnderTest, {
      props: {
        deps: baseDeps({ createOrder }),
      },
    })
    await runLoad({ itemId: 'item_1', skuId: 'sku_1', source: 'item' })

    const button = wrapper.find('[data-action="submit"]')
    expect(button.attributes('disabled')).toBeUndefined()

    await button.trigger('click')
    expect(button.attributes('disabled')).toBeDefined()

    await button.trigger('click')
    await button.trigger('click')
    expect(createOrder).toHaveBeenCalledTimes(1)

    deferred.resolve(orderSubmit())
    await flushPromises()
    await flushPromises()
    expect(wrapper.find('[data-field="order-id"]').text()).toContain('O-1')

    wrapper.unmount()
  })

  it('支付区存在「模拟」标注,且支付流程标注 simulated=true', async () => {
    const payOrder = vi.fn(async () => payResult())
    const wrapper = mount(ConfirmPageUnderTest, {
      props: { deps: baseDeps({ payOrder }) },
    })
    await runLoad({ itemId: 'item_1' })

    const payRegion = wrapper.find('[data-region="pay"]')
    expect(payRegion.exists()).toBe(true)
    expect(payRegion.text()).toContain('模拟')
    expect(payRegion.find('[data-field="pay-simulated"]').text()).toContain('模拟')
    expect(payRegion.find('[data-field="pay-note"]').text()).toContain('无真实支付通道')

    // 下单前支付按钮不可点;下单成功后进入支付环节
    expect(wrapper.find('[data-action="pay"]').attributes('disabled')).toBeDefined()
    await wrapper.find('[data-action="submit"]').trigger('click')
    await flushPromises()
    await flushPromises()

    const payButton = wrapper.find('[data-action="pay"]')
    expect(payButton.attributes('disabled')).toBeUndefined()
    await payButton.trigger('click')
    await flushPromises()

    expect(payOrder).toHaveBeenCalledWith('O-1')
    expect(wrapper.find('[data-field="pay-result"]').text()).toContain('模拟支付成功')
    expect(wrapper.find('[data-field="pay-result"]').text()).toContain('simulated=true')

    wrapper.unmount()
  })

  it('金额来自服务端:展示 totalAmount=25,不用单价 10 × 数量 1 覆盖', async () => {
    const wrapper = mount(ConfirmPageUnderTest, {
      props: {
        deps: baseDeps({ fetchOrder: async () => orderDetailResult(25) }),
      },
    })
    await runLoad({ itemId: 'item_1', skuId: 'sku_1' })

    await wrapper.find('[data-action="submit"]').trigger('click')
    await flushPromises()
    await flushPromises()

    const total = wrapper.find('[data-field="total-amount"]')
    expect(total.text()).toContain('¥25')
    expect(total.text()).not.toContain('¥10')
    expect(total.attributes('data-amount-source')).toBe('server')

    const amountRegion = wrapper.find('[data-region="amount"]')
    expect(amountRegion.attributes('data-money-standard')).toBe('P-02')
    expect(amountRegion.text()).toContain('口径 P-02')
    expect(wrapper.find('[data-field="unit-price"]').text()).toContain('¥10.00')

    wrapper.unmount()
  })

  it('收货信息只展示契约字段:买方/卖方来自订单,地址缺口显式提示', async () => {
    const wrapper = mount(ConfirmPageUnderTest, {
      props: { deps: baseDeps() },
    })
    await runLoad({ itemId: 'item_1', skuId: 'sku_1' })

    await wrapper.find('[data-action="submit"]').trigger('click')
    await flushPromises()
    await flushPromises()

    const receiver = wrapper.find('[data-region="receiver"]')
    expect(receiver.exists()).toBe(true)
    expect(receiver.text()).toContain('李*店')
    expect(receiver.text()).toContain('XX农资')
    expect(wrapper.find('[data-field="receiver-address"]').text()).toContain('契约未提供')

    wrapper.unmount()
  })

  it('演示通道开启时渲染「演示数据」标注(不可移除)', async () => {
    const wrapper = mount(ConfirmPageUnderTest, {
      props: { deps: baseDeps({ isDemo: () => true }) },
    })
    await runLoad({ itemId: 'item_1' })

    const badge = wrapper.find('[data-demo="true"]')
    expect(badge.exists()).toBe(true)
    expect(badge.text()).toContain('演示数据')

    wrapper.unmount()
  })
})
