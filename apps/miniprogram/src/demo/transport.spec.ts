/**
 * 演示数据通道单测(任务 1.6;spec Scenario「可切换到真实接口」「不得记为联调通过」)。
 *
 * 覆盖三条验收口径:
 * 1. **同一调用方代码、两条通道**:同一个 `loadRiderLocation` 函数,开关关闭时走真实传输
 *    (断言假 `uni.request` 被调用),开关开启时走演示数据(断言未发请求);
 * 2. **元信息可区分演示 / 真实**:`readDataChannelStatus()` 的 `isDemo` / `mode` / `enabledBy`,
 *    且 5 处数据块一律 `NOT_INTEGRATED`(不得记为联调通过);
 * 3. **5 处演示数据可用**:P-09 / P-11 两步 / P-12 支付 / P-13 订单与时间轴 / P-14 评价,
 *    失败一律用契约已有业务码(3007 / 3006),且全程不发网络请求。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@minsheng/api-client'
import { request, setRequestLogger } from '../request'
import { installFakeUni, uninstallFakeUni } from '../request/test-utils/fake-uni'
import type { FakeUni } from '../request/test-utils/fake-uni'
import { installMiniProgramDataChannel, readDataChannelStatus } from './index'
import { DEMO_SWITCH_ENV, resolveDemoEnabled } from './switch'
import { DEMO_TRACE_ID } from './routes'
import { DEMO_ITEM_ID, DEMO_SECKILL_ACT_ID } from './data'
import type {
  AcceptResult,
  ItemReviewPage,
  OrderDetail,
  OrderDetailResult,
  OrderEventsResult,
  OrderPage,
  OrderSubmitResult,
  PayResult,
  RiderRealtimeLocation,
  SeckillOrderResult,
  TradeReviewResult,
} from './contract'

/** 真实接口的假响应(与后端同形信封);演示模式下不该被调用到 */
const REAL_RIDER_ENVELOPE = {
  code: 0,
  message: 'ok',
  data: {
    orderId: 'D-2026090801',
    riderName: '真实骑手',
    vehicleType: 'CAR',
    lng: 116.404,
    lat: 39.915,
    updatedAt: '2026-09-08T12:31:00Z',
  },
  traceId: 'real-trace-1',
  timestamp: '2026-09-08T12:31:00Z',
}

/**
 * 页面调用方:开关切到真实接口后,这一行代码不变。
 * 取数仍走统一请求出口 `request()`(spec「页面不直连接口」)。
 */
const loadRiderLocation = (orderId: string): Promise<RiderRealtimeLocation> =>
  request<RiderRealtimeLocation>(`/delivery/orders/${orderId}/rider-location`)

const enableDemo = (): void => {
  vi.stubEnv(DEMO_SWITCH_ENV, 'true')
  installMiniProgramDataChannel()
}

const disableDemo = (): void => {
  vi.stubEnv(DEMO_SWITCH_ENV, 'false')
  installMiniProgramDataChannel()
}

let fakeUni: FakeUni

beforeEach(() => {
  vi.unstubAllEnvs()
  fakeUni = installFakeUni(() => ({ statusCode: 200, data: REAL_RIDER_ENVELOPE }))
  setRequestLogger(null)
})

afterEach(() => {
  vi.unstubAllEnvs()
  uninstallFakeUni()
  setRequestLogger(null)
})

describe('演示数据开关', () => {
  it('只有字面量 true 才启用,未设置 / false / 其它取值一律关闭', () => {
    expect(resolveDemoEnabled({})).toBe(false)
    expect(resolveDemoEnabled({ VITE_MP_DEMO_ENABLED: '' })).toBe(false)
    expect(resolveDemoEnabled({ VITE_MP_DEMO_ENABLED: 'false' })).toBe(false)
    expect(resolveDemoEnabled({ VITE_MP_DEMO_ENABLED: '1' })).toBe(false)
    expect(resolveDemoEnabled({ VITE_MP_DEMO_ENABLED: 'TRUE' })).toBe(false)
    expect(resolveDemoEnabled({ VITE_MP_DEMO_ENABLED: 'true' })).toBe(true)
  })

  it('生产构建一律关闭,即使变量写成 true', () => {
    expect(resolveDemoEnabled({ VITE_MP_DEMO_ENABLED: 'true', PROD: true })).toBe(false)
    expect(resolveDemoEnabled({ VITE_MP_DEMO_ENABLED: 'true', MODE: 'production' })).toBe(false)
    expect(
      resolveDemoEnabled({ VITE_MP_DEMO_ENABLED: 'true', PROD: true, MODE: 'production' }),
    ).toBe(false)
  })

  it('同一调用方函数:开关关闭走真实传输,开启走演示数据且不发请求', async () => {
    // 关闭:走真实传输,uni.request 被调用一次
    disableDemo()
    const real = await loadRiderLocation('D-2026090801')
    expect(fakeUni.calls).toHaveLength(1)
    expect(fakeUni.calls[0]?.url).toContain('/delivery/orders/D-2026090801/rider-location')
    expect(real.riderName).toBe('真实骑手')

    // 开启:同一个 loadRiderLocation,不再发请求,数据来自演示通道
    enableDemo()
    const demo = await loadRiderLocation('D-2026090801')
    expect(fakeUni.calls).toHaveLength(1) // 没有新增请求
    expect(demo.orderId).toBe('D-2026090801')
    expect(demo.riderName).toBe('王*傅')
    expect(demo.vehicleType).toBe('E_BIKE')
  })

  it('演示通道保留链路标识日志:日志里是 demo- 前缀的 traceId,不含令牌与请求体', async () => {
    const entries: { path: string; status: number; traceId: string | null }[] = []
    setRequestLogger((entry) => {
      entries.push({ path: entry.path, status: entry.status, traceId: entry.traceId })
    })
    enableDemo()

    await loadRiderLocation('D-2026090801')

    expect(entries).toEqual([
      {
        path: '/delivery/orders/D-2026090801/rider-location',
        status: 200,
        traceId: DEMO_TRACE_ID,
      },
    ])
    expect(DEMO_TRACE_ID.startsWith('demo-')).toBe(true)
  })

  it('演示通道未覆盖的路径回落真实传输(活动列表走真接口、抢购走演示可以同页共存)', async () => {
    enableDemo()

    const before = fakeUni.calls.length
    await request('/prod/seckill/activities')
    expect(fakeUni.calls).toHaveLength(before + 1)

    const seckill = await request<SeckillOrderResult>(
      `/prod/seckill/activities/${DEMO_SECKILL_ACT_ID}/order`,
      { method: 'POST', body: { quantity: 1 } },
    )
    expect(fakeUni.calls).toHaveLength(before + 1) // 抢购走演示,不发请求
    expect(seckill.actId).toBe(DEMO_SECKILL_ACT_ID)
    expect(seckill.orderId).toBeNull()
  })
})

describe('元信息区分演示 / 真实且标记未联调', () => {
  it('关闭时 mode=real、isDemo=false;开启时 mode=demo、isDemo=true', () => {
    disableDemo()
    const real = readDataChannelStatus()
    expect(real.isDemo).toBe(false)
    expect(real.mode).toBe('real')
    expect(real.enabledBy).toBeNull()

    enableDemo()
    const demo = readDataChannelStatus()
    expect(demo.isDemo).toBe(true)
    expect(demo.mode).toBe('demo')
    expect(demo.enabledBy).toBe(DEMO_SWITCH_ENV)
  })

  it('5 处演示数据块一律 NOT_INTEGRATED,并逐条列出覆盖的契约 operation', () => {
    enableDemo()
    const status = readDataChannelStatus()

    expect(status.pendingBlocks.map((block) => block.id)).toEqual([
      'P-09',
      'P-11',
      'P-12',
      'P-13',
      'P-14',
    ])
    for (const block of status.pendingBlocks) {
      expect(block.integration).toBe('NOT_INTEGRATED')
    }

    expect(status.routes.length).toBeGreaterThanOrEqual(10)
    for (const route of status.routes) {
      expect(route.contract.startsWith('services/')).toBe(true)
      expect(route.schema).not.toBe('')
      expect(status.pendingBlocks.map((block) => block.id)).toContain(route.block)
    }
  })
})

describe('5 处演示数据可用(全程不发网络请求)', () => {
  it('P-09 骑手位置:出参字段与契约一致,位置更新时间为调用时刻', async () => {
    enableDemo()
    const location = await loadRiderLocation('D-2026090801')

    expect(location.orderId).toBe('D-2026090801')
    expect(location.lng).toBe(114.511)
    expect(location.lat).toBe(38.042)
    expect(Number.isNaN(Date.parse(location.updatedAt))).toBe(false)
    expect(fakeUni.calls).toHaveLength(0)
  })

  it('P-11 抢购两步:先拿凭证(不代建单、活动库存不递减),再凭凭证建单', async () => {
    enableDemo()

    const first = await request<SeckillOrderResult>(
      `/prod/seckill/activities/${DEMO_SECKILL_ACT_ID}/order`,
      { method: 'POST', body: { quantity: 1 } },
    )
    const second = await request<SeckillOrderResult>(
      `/prod/seckill/activities/${DEMO_SECKILL_ACT_ID}/order`,
      { method: 'POST', body: { quantity: 1 } },
    )

    expect(first.orderId).toBeNull()
    expect(first.deductStatus).toBe('DEDUCTED')
    expect(first.seckillVoucher).not.toBe(second.seckillVoucher)
    // 联调口径 P-30 / P-33:演示数据不得暗示已扣库存 / 已回补
    expect(first.remainingStock).toBe(second.remainingStock)

    const order = await request<OrderSubmitResult>('/trade/orders', {
      method: 'POST',
      body: { itemId: DEMO_ITEM_ID, qty: 1, seckillVoucher: first.seckillVoucher },
      idempotencyKey: 'trade.order:8f7e6d5c-4b3a-4c2d-9e1f-123456789abc',
    })
    expect(order.escrowStatus).toBe('FROZEN')
    expect(order.orderId).not.toBe('')
    expect(fakeUni.calls).toHaveLength(0)
  })

  it('P-12 模拟支付:待支付 → 已付款,重复支付幂等返回同一 paidAt', async () => {
    enableDemo()

    const orderId = 'O-20260901001'
    const paid = await request<PayResult>(`/trade/orders/${orderId}/pay`, { method: 'POST' })
    expect(paid.status).toBe('PAID')
    expect(paid.simulated).toBe(true)

    const again = await request<PayResult>(`/trade/orders/${orderId}/pay`, { method: 'POST' })
    expect(again.paidAt).toBe(paid.paidAt)

    const detail = await request<OrderDetailResult>(`/trade/orders/${orderId}`)
    expect(detail.order?.status).toBe('PAID')
    expect(fakeUni.calls).toHaveLength(0)
  })

  it('P-13 订单:按状态筛选、详情带托管、时间轴升序、取消后状态更新', async () => {
    enableDemo()

    const page = await request<OrderPage>('/trade/orders', { query: { status: 'COMPLETED' } })
    expect(page.total).toBe(1)
    expect(page.list?.[0]?.status).toBe('COMPLETED')

    const detail = await request<OrderDetailResult>('/trade/orders/O-20260901004')
    expect(detail.order?.status).toBe('COMPLETED')
    expect(detail.escrow?.amount).toBe(detail.order?.totalAmount)
    expect(detail.split?.status).toBe('SUCCESS')

    const timeline = await request<OrderEventsResult>('/trade/orders/O-20260901004/events')
    const times = timeline.events.map((event) => event.occurredAt)
    expect(times).toEqual([...times].sort())

    const cancelled = await request<OrderDetail>('/trade/orders/O-20260901001/cancel', {
      method: 'POST',
    })
    expect(cancelled.status).toBe('CLOSED')
    const afterCancel = await request<OrderPage>('/trade/orders', { query: { status: 'CLOSED' } })
    expect(afterCancel.total).toBe(1)
    expect(fakeUni.calls).toHaveLength(0)
  })

  it('P-13 确认收货:待验收 → 已完成(放款)', async () => {
    enableDemo()

    const accepted = await request<AcceptResult>('/trade/orders/O-20260901003/accept', {
      method: 'POST',
      body: { result: 'ACCEPTED' },
    })
    expect(accepted.status).toBe('COMPLETED')
    expect(accepted.action).toBe('RELEASE')
    expect(fakeUni.calls).toHaveLength(0)
  })

  it('P-14 评价:已完成订单可提交,提交后在评价聚合里可见;其它状态按 3007 拒绝', async () => {
    enableDemo()

    const result = await request<TradeReviewResult>('/trade/orders/O-20260901004/review', {
      method: 'POST',
      body: { rating: 5, comment: '货真价实，发货及时' },
    })
    expect(result.reviewId).not.toBe('')

    const reviews = await request<ItemReviewPage>(`/prod/items/${DEMO_ITEM_ID}/reviews`)
    expect(reviews.items.some((item) => item.reviewId === result.reviewId)).toBe(true)
    expect(reviews.total).toBe(3)

    const error = await request<TradeReviewResult>('/trade/orders/O-20260901002/review', {
      method: 'POST',
      body: { rating: 5 },
    }).catch((reason: unknown) => reason)
    expect(error).toBeInstanceOf(ApiError)
    expect((error as ApiError).code).toBe(3007)
    expect((error as ApiError).status).toBe(422)
    expect((error as ApiError).message).toBe('状态不允许该操作')
    expect(fakeUni.calls).toHaveLength(0)
  })

  it('演示通道的错误同样不发真实请求:取消非待支付订单 → 3007', async () => {
    enableDemo()

    const error = await request('/trade/orders/O-20260901002/cancel', { method: 'POST' }).catch(
      (reason: unknown) => reason,
    )
    expect(error).toBeInstanceOf(ApiError)
    expect((error as ApiError).code).toBe(3007)
    expect(fakeUni.calls).toHaveLength(0)
  })

  it('P-13 确认收货:已发货订单按 P-34 两跳受理 → 已完成(不是 3007)', async () => {
    enableDemo()

    const accepted = await request<AcceptResult>('/trade/orders/O-20260901002/accept', {
      method: 'POST',
      body: { result: 'ACCEPTED' },
    })
    expect(accepted.status).toBe('COMPLETED')
    expect(accepted.action).toBe('RELEASE')

    const detail = await request<OrderDetailResult>('/trade/orders/O-20260901002')
    expect(detail.order?.status).toBe('COMPLETED')
    expect(detail.order?.acceptedAt).toBeDefined()

    const timeline = await request<OrderEventsResult>('/trade/orders/O-20260901002/events')
    // ES2020 写法(tsconfig 的 lib 不含 ES2022,不用 Array.prototype.at)
    const lastEvent = timeline.events[timeline.events.length - 1]
    expect(lastEvent?.status).toBe('COMPLETED')
    expect(lastEvent?.actorRole).toBe('CONSUMER')
    expect(fakeUni.calls).toHaveLength(0)
  })

  it('P-13 确认收货:待支付 / 已付款 / 已完成仍按 3007 拒绝(P-34 不放宽)', async () => {
    enableDemo()

    const pending = await request('/trade/orders/O-20260901001/accept', {
      method: 'POST',
      body: { result: 'ACCEPTED' },
    }).catch((reason: unknown) => reason)
    expect(pending).toBeInstanceOf(ApiError)
    expect((pending as ApiError).code).toBe(3007)

    await request<PayResult>('/trade/orders/O-20260901001/pay', { method: 'POST' })
    const paid = await request('/trade/orders/O-20260901001/accept', {
      method: 'POST',
      body: { result: 'ACCEPTED' },
    }).catch((reason: unknown) => reason)
    expect(paid).toBeInstanceOf(ApiError)
    expect((paid as ApiError).code).toBe(3007)

    const completed = await request('/trade/orders/O-20260901004/accept', {
      method: 'POST',
      body: { result: 'ACCEPTED' },
    }).catch((reason: unknown) => reason)
    expect(completed).toBeInstanceOf(ApiError)
    expect((completed as ApiError).code).toBe(3007)
    expect((completed as ApiError).status).toBe(422)
    expect(fakeUni.calls).toHaveLength(0)
  })

  it('P-13 确认收货:全拒分支仍直接置 REFUNDING(P-36 事实终态)', async () => {
    enableDemo()

    const rejected = await request<AcceptResult>('/trade/orders/O-20260901003/accept', {
      method: 'POST',
      body: { result: 'FULL_REJECT' },
    })
    expect(rejected.status).toBe('REFUNDING')
    expect(rejected.action).toBe('REFUND')

    const detail = await request<OrderDetailResult>('/trade/orders/O-20260901003')
    expect(detail.order?.status).toBe('REFUNDING')
    expect(fakeUni.calls).toHaveLength(0)
  })
})
