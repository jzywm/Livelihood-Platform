/**
 * P-12 下单确认页单测(任务 3.2)。
 *
 * 覆盖验收要求的六条:
 * 1. 重试复用同一幂等键(控制器 + 传输层请求头两处都断言);
 * 2. 重复点击只发一次请求,按钮点击后立即 disabled;
 * 3. 成功后再下一单换新键;
 * 4. 支付区存在「模拟」标注且绑定在支付区;
 * 5. 金额只来自服务端 `totalAmount`,不用前端算出的价格覆盖;
 * 6. 收货信息由本页采集:三项齐备时随请求提交 `receiverName` / `receiverPhone` /
 *    `receiverAddress`;缺任一项或电话格式不合法时拦下提交(不发请求)并逐项就地提示。
 *    P-12 已就绪,商品/规格请求直接打真实契约 path,不走演示数据。
 *
 * R9/R11:本机未启动后端,支付环节的「点验」在这里用页面装配单测等价覆盖,不起 H5、不截图。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import type { DefineComponent } from 'vue'
import { ApiError, setTransportAdapter } from '@minsheng/api-client'
import type {
  OrderConfirmDeps,
  OrderConfirmPage,
} from './confirm-page'
import { useOrderConfirm } from './confirm-page'
import type { ItemDetailResult, OrderCreateBody, OrderDetail, OrderDetailResult, OrderSubmitResult, PayResult, SkuList } from './confirm-data'
import { RECEIVER_STORAGE_KEY } from './receiver'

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

const orderDetailResult = (
  totalAmount = 25,
  receiver: Pick<OrderDetail, 'receiverName' | 'receiverPhone' | 'receiverAddress'> = {},
): OrderDetailResult => ({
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
    ...receiver,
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

/** 契约必填的三段收货信息(控制器级用例直接写入) */
const RECEIVER = {
  receiverName: '李四',
  receiverPhone: '13800138000',
  receiverAddress: '河北省石家庄市裕华区 XX 路 88 号',
} as const

/** 控制器级:填满收货信息,让提交能进入请求分支 */
const fillReceiver = (page: OrderConfirmPage): void => {
  page.setReceiver('receiverName', RECEIVER.receiverName)
  page.setReceiver('receiverPhone', RECEIVER.receiverPhone)
  page.setReceiver('receiverAddress', RECEIVER.receiverAddress)
}

/** 页面级:通过三个录入框填写收货信息 */
const fillReceiverInputs = async (wrapper: VueWrapper): Promise<void> => {
  await wrapper.find('[data-field="receiver-name"]').setValue(RECEIVER.receiverName)
  await wrapper.find('[data-field="receiver-phone"]').setValue(RECEIVER.receiverPhone)
  await wrapper.find('[data-field="receiver-address"]').setValue(RECEIVER.receiverAddress)
}

beforeEach(() => {
  hooks.onLoad.length = 0
  hooks.onShow.length = 0
})

afterEach(() => {
  setTransportAdapter(null)
  vi.unstubAllGlobals()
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
    fillReceiver(page)
    await page.submit()
    expect(page.model.value.submitErrorText).toBeTruthy()
    // 失败后的重试提示也不含「幂等键」这类实现术语
    expect(page.model.value.submitHintText).not.toContain('幂等键')
    expect(page.model.value.submitHintText).toContain('不会重复下单')

    await page.submit()
    expect(keys).toHaveLength(2)
    expect(keys[0]).toBe(keys[1])
    expect(keys[0]).toMatch(/^trade\.order:/)
    expect(bodies[0]).toEqual({ itemId: 'item_1', qty: 1, ...RECEIVER })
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
    fillReceiver(page)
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
    fillReceiver(page)
    await page.submit()
    expect(page.model.value.orderId).toBe('O-1')

    await page.submit()
    expect(keys).toHaveLength(2)
    expect(keys[0]).not.toBe(keys[1])
    expect(page.model.value.orderId).toBe('O-2')
  })
})

describe('页面装配:按钮置灰、支付模拟标注、金额来自服务端、收货信息', () => {
  it('连点 3 次只发 1 次请求,按钮在点击后立即置灰', async () => {
    const deferred = deferredSubmit()
    const createOrder = vi.fn(() => deferred.promise)
    const wrapper = mount(ConfirmPageUnderTest, {
      props: {
        deps: baseDeps({ createOrder }),
      },
    })
    await runLoad({ itemId: 'item_1', skuId: 'sku_1', source: 'item' })
    await fillReceiverInputs(wrapper)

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
    await fillReceiverInputs(wrapper)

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
    await fillReceiverInputs(wrapper)

    await wrapper.find('[data-action="submit"]').trigger('click')
    await flushPromises()
    await flushPromises()

    const total = wrapper.find('[data-field="total-amount"]')
    expect(total.text()).toContain('¥25')
    expect(total.text()).not.toContain('¥10')
    expect(total.attributes('data-amount-source')).toBe('server')

    // 金额口径只作为内部实现约束(data 属性)保留,不向用户渲染「口径 P-02」这类术语
    const amountRegion = wrapper.find('[data-region="amount"]')
    expect(amountRegion.attributes('data-money-standard')).toBe('P-02')
    expect(amountRegion.text()).not.toContain('口径')
    expect(wrapper.find('[data-field="money-standard"]').exists()).toBe(false)
    expect(wrapper.find('[data-field="unit-price"]').text()).toContain('¥10.00')

    wrapper.unmount()
  })

  it('三项齐备时随请求提交收货人 / 联系电话 / 收货地址', async () => {
    const bodies: OrderCreateBody[] = []
    const createOrder = vi.fn(async (body: OrderCreateBody) => {
      bodies.push(body)
      return orderSubmit()
    })
    const wrapper = mount(ConfirmPageUnderTest, {
      props: {
        deps: baseDeps({ createOrder, fetchOrder: async () => orderDetailResult() }),
      },
    })
    await runLoad({ itemId: 'item_1', skuId: 'sku_1' })

    // 页面提供三个录入项(标签 + 输入框),初始不带任何默认值
    expect(wrapper.find('[data-field="receiver-name-field"]').text()).toContain('收货人')
    expect(wrapper.find('[data-field="receiver-phone-field"]').text()).toContain('联系电话')
    expect(wrapper.find('[data-field="receiver-address-field"]').text()).toContain('收货地址')
    expect((wrapper.find('[data-field="receiver-name"]').element as HTMLInputElement).value).toBe('')

    await fillReceiverInputs(wrapper)
    await wrapper.find('[data-action="submit"]').trigger('click')
    await flushPromises()
    await flushPromises()

    expect(createOrder).toHaveBeenCalledTimes(1)
    expect(bodies[0]).toEqual({ itemId: 'item_1', qty: 1, ...RECEIVER })
    expect(wrapper.find('[data-field="order-id"]').text()).toContain('O-1')
    // 校验通过时不出现逐项错误
    expect(wrapper.find('[data-error="receiver-name"]').exists()).toBe(false)
    expect(wrapper.find('[data-error="receiver-phone"]').exists()).toBe(false)
    expect(wrapper.find('[data-error="receiver-address"]').exists()).toBe(false)

    wrapper.unmount()
  })

  it('缺任一项或电话非法时点击提交不发请求并逐项就地提示', async () => {
    const createOrder = vi.fn(async () => orderSubmit())
    const wrapper = mount(ConfirmPageUnderTest, {
      props: { deps: baseDeps({ createOrder }) },
    })
    await runLoad({ itemId: 'item_1', skuId: 'sku_1' })

    // 三项全空:点击提交被拦下,一个请求都不发,三项各自提示
    await wrapper.find('[data-action="submit"]').trigger('click')
    await flushPromises()
    expect(createOrder).not.toHaveBeenCalled()
    expect(wrapper.find('[data-error="receiver-name"]').text()).toContain('请填写收货人')
    expect(wrapper.find('[data-error="receiver-phone"]').text()).toContain('请填写联系电话')
    expect(wrapper.find('[data-error="receiver-address"]').text()).toContain('请填写收货地址')

    // 只补收货人与地址、电话填非法值:仍不发请求,只提示电话这一项
    await wrapper.find('[data-field="receiver-name"]').setValue(RECEIVER.receiverName)
    await wrapper.find('[data-field="receiver-phone"]').setValue('12345')
    await wrapper.find('[data-field="receiver-address"]').setValue(RECEIVER.receiverAddress)
    await wrapper.find('[data-action="submit"]').trigger('click')
    await flushPromises()

    expect(createOrder).not.toHaveBeenCalled()
    expect(wrapper.find('[data-error="receiver-name"]').exists()).toBe(false)
    expect(wrapper.find('[data-error="receiver-phone"]').text()).toContain('格式不正确')
    expect(wrapper.find('[data-error="receiver-address"]').exists()).toBe(false)
    expect(wrapper.find('[data-field="order-id"]').exists()).toBe(false)

    // 改成合法电话后才允许提交
    await wrapper.find('[data-field="receiver-phone"]').setValue(RECEIVER.receiverPhone)
    await wrapper.find('[data-action="submit"]').trigger('click')
    await flushPromises()
    await flushPromises()
    expect(createOrder).toHaveBeenCalledTimes(1)

    wrapper.unmount()
  })

  it('P-12 已就绪:商品与规格请求直接打到真实契约 path,不经过演示数据', async () => {
    const urls: string[] = []
    const adapter: Adapter = async (config) => {
      const url = String(config.url)
      urls.push(url)
      return {
        status: 200,
        data: {
          code: 0,
          message: 'ok',
          data: url.endsWith('/skus') ? skuList() : itemDetail(),
          traceId: 'trace-real',
          timestamp: '2026-09-01T10:00:00Z',
        },
      }
    }
    setTransportAdapter(adapter)

    // 不注入 fetchItem / fetchSkus:走真实端点 + 真实 request
    const page = useOrderConfirm(baseDeps({ fetchItem: undefined, fetchSkus: undefined }))

    await loadReady(page)

    expect(page.model.value.item?.name).toBe('小麦种子（50kg/袋）')
    expect(urls).toContain('/prod/items/item_1')
    expect(urls).toContain('/prod/items/item_1/skus')
  })

  it('本地留存:进入时预填上次收货信息,改动回写且只落三项', async () => {
    const store = new Map<string, string>()
    vi.stubGlobal('uni', {
      getStorageSync: (key: string) => store.get(key) ?? '',
      setStorageSync: (key: string, value: string) => {
        store.set(key, value)
      },
      removeStorageSync: (key: string) => {
        store.delete(key)
      },
    })

    const first = mount(ConfirmPageUnderTest, { props: { deps: baseDeps() } })
    await runLoad({ itemId: 'item_1' })
    expect((first.find('[data-field="receiver-name"]').element as HTMLInputElement).value).toBe('')

    await fillReceiverInputs(first)
    expect(store.has(RECEIVER_STORAGE_KEY)).toBe(true)
    expect(JSON.parse(store.get(RECEIVER_STORAGE_KEY) ?? '{}')).toEqual(RECEIVER)

    // 重新进入页面:三项被预填(不用再手输)
    const second = mount(ConfirmPageUnderTest, { props: { deps: baseDeps() } })
    await runLoad({ itemId: 'item_1' })
    expect((second.find('[data-field="receiver-name"]').element as HTMLInputElement).value).toBe(
      RECEIVER.receiverName,
    )
    expect((second.find('[data-field="receiver-phone"]').element as HTMLInputElement).value).toBe(
      RECEIVER.receiverPhone,
    )
    expect((second.find('[data-field="receiver-address"]').element as HTMLInputElement).value).toBe(
      RECEIVER.receiverAddress,
    )

    first.unmount()
    second.unmount()
  })
})

describe('巡页回归:已知页面缺陷（docs/qa/MP-缺陷台账.md）', () => {
  // BUG-008:缺 itemId 时曾同时出现专用提示与通用空态「暂无内容 / 换个筛选条件或稍后再试」,
  // 且提示把用户导向一个本身不可达的商品详情入口。修复:缺参走专用面板,只给可达的返回首页。
  it('BUG-008:缺 itemId 不出现「换个筛选条件」这类无筛选场景的通用空态文案', async () => {
    const goHome = vi.fn()
    const wrapper = mount(ConfirmPageUnderTest, { props: { deps: baseDeps({ goHome }) } })
    await runLoad({})

    // 只有一套文案:专用面板(MUST NOT 叠加通用空态)
    expect(wrapper.find('[data-region="missing-param"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('缺少商品参数')
    expect(wrapper.text()).not.toContain('换个筛选条件')
    expect(wrapper.text()).not.toContain('暂无内容')
    expect(wrapper.find('[data-state="empty"]').exists()).toBe(false)
    // 去路可达且不引导去尚未交付的商品详情入口
    const homeAction = wrapper.find('[data-action="missing-param-home"]')
    expect(homeAction.text()).toContain('返回首页')
    await homeAction.trigger('click')
    expect(goHome).toHaveBeenCalledTimes(1)
    expect(wrapper.text()).not.toContain('商品详情')

    wrapper.unmount()
  })

  // BUG-013:就绪页曾常驻「同一笔提交重试会复用同一幂等键…」开发说明,「幂等键」不是用户词汇;
  // 同一处还渲染过「口径 P-02 …」的金额口径说明。修复:删掉常驻技术说明;幂等键与金额口径
  // 行为都保留(重试复用同键、金额只读服务端分别由上面的用例锁定)。
  it('BUG-013:就绪态不向用户展示「幂等键」「口径」「Σ」等开发术语', async () => {
    const wrapper = mount(ConfirmPageUnderTest, { props: { deps: baseDeps() } })
    await runLoad({ itemId: 'item_1', skuId: 'sku_1', source: 'item' })

    // 先确认确实渲染到就绪态,避免断言在空页上「空转」
    const text = wrapper.text()
    expect(text).toContain('确认订单')
    expect(text).toContain('收货信息')
    expect(text).toContain('模拟支付')

    expect(text).not.toContain('幂等键')
    expect(text).not.toContain('口径')
    expect(text).not.toContain('Σ')
    expect(text).not.toContain('P-02')
    expect(wrapper.find('[data-field="idempotency-hint"]').exists()).toBe(false)
    expect(wrapper.find('[data-field="money-standard"]').exists()).toBe(false)
    wrapper.unmount()
  })

  // D6:确认页没有筛选,其余空态也不得沿用组件默认的「换个筛选条件」。
  it('商品读取为空时给本页场景空态与返回首页,不出现「换个筛选条件」', async () => {
    const wrapper = mount(ConfirmPageUnderTest, {
      props: { deps: baseDeps({ fetchItem: async () => ({}) }) },
    })
    await runLoad({ itemId: 'item_1' })
    expect(wrapper.text()).toContain('商品不存在或已下架')
    expect(wrapper.text()).not.toContain('换个筛选条件')
    wrapper.unmount()
  })
})
