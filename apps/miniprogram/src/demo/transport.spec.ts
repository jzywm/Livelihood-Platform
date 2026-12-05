/**
 * 演示数据通道单测(任务 2.1/2.2;spec Scenario「可切换到真实接口」「按 operation 切换」
 * 「仅覆盖后端缺口」「不得记为联调通过」;implement-delivery-realtime 8.1 收口)。
 *
 * 本期 `DEMO_ROUTES` 已收敛为空(DELIVERY 两条 operation 落地、P-09 转真接口),因此这里保留
 * 的口径是:
 * 1. **同一调用方代码、两条通道配置**:同一个 `loadRiderLocation` 函数,开关关闭 / 开启都打真实
 *    transport —— 演示通道不再命中任何 operation,开关只影响通道装配,不改变页面调用方式;
 * 2. **元信息可区分演示 / 真实**:`readDataChannelStatus()` 的 `isDemo` / `mode` / `enabledBy` 仍准确,
 *    且 `pendingBlocks` 与 `routes` 都为空(没有未联调块、没有演示覆盖,不得记为联调通过);
 * 3. **已就绪服务一律打真实 path**:TRADE / PROD / DELIVERY 都不再命中演示通道。
 *
 * 原「P-09 演示数据可用(全程不发网络请求)」两条用例的前提随演示路由删除而消失,
 * 已由 `pages/logistics/use-logistics.spec.ts` 的「请求路径与契约模板逐字一致」等用例替代。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { request, setRequestLogger } from '../request'
import { installFakeUni, uninstallFakeUni } from '../request/test-utils/fake-uni'
import type { FakeUni, RecordedUniCall } from '../request/test-utils/fake-uni'
import { installMiniProgramDataChannel, readDataChannelStatus } from './index'
import { DEMO_SWITCH_ENV, resolveDemoEnabled } from './switch'
import type { RiderRealtimeLocation, TrackResult } from './contract'

/** 真实接口的假响应(与后端同形信封);演示模式下不该被 P-09 命中 */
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

/** 真实轨迹响应(开关关闭时 `loadRiderTrack` 应读到它,而不是演示数据) */
const REAL_TRACK_ENVELOPE = {
  code: 0,
  message: 'ok',
  data: {
    orderId: 'D-2026090801',
    points: [{ lng: 116.404, lat: 39.915, at: '2026-09-08T12:20:00Z', hash: 'real-point-hash' }],
    hash: 'real-track-hash',
  },
  traceId: 'real-trace-2',
  timestamp: '2026-09-08T12:31:00Z',
}

/** 真实传输的假后端:轨迹 path 回轨迹信封,其余回位置信封 */
const respondReal = (call: RecordedUniCall): { statusCode: number; data: unknown } => ({
  statusCode: 200,
  data: call.url.includes('/track') ? REAL_TRACK_ENVELOPE : REAL_RIDER_ENVELOPE,
})

/**
 * 页面调用方:开关切到真实接口后,这两行代码不变。
 * 取数仍走统一请求出口 `request()`(spec「页面不直连接口」)。
 */
const loadRiderLocation = (orderId: string): Promise<RiderRealtimeLocation> =>
  request<RiderRealtimeLocation>(`/delivery/orders/${orderId}/rider-location`)

const loadRiderTrack = (orderId: string): Promise<TrackResult> =>
  request<TrackResult>(`/delivery/orders/${orderId}/track`)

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
  fakeUni = installFakeUni(respondReal)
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

  it('同一调用方函数:开关关闭与开启都走真实传输(演示通道已收敛为空,不再返回演示数据)', async () => {
    // 关闭:走真实传输,uni.request 被调用两次(位置 + 轨迹)
    disableDemo()
    const real = await loadRiderLocation('D-2026090801')
    const realTrack = await loadRiderTrack('D-2026090801')
    expect(fakeUni.calls).toHaveLength(2)
    expect(fakeUni.calls[0]?.url).toContain('/delivery/orders/D-2026090801/rider-location')
    expect(fakeUni.calls[1]?.url).toContain('/delivery/orders/D-2026090801/track')
    expect(real.riderName).toBe('真实骑手')
    expect(realTrack.hash).toBe('real-track-hash')

    // 开启:同样两个函数,仍然打真实 transport —— 演示路由表为空,没有可命中的演示数据
    enableDemo()
    const withDemoSwitch = await loadRiderLocation('D-2026090801')
    const withDemoSwitchTrack = await loadRiderTrack('D-2026090801')
    expect(fakeUni.calls).toHaveLength(4) // 开关不改变调用方式,也不跳过后端
    expect(withDemoSwitch.riderName).toBe('真实骑手')
    expect(withDemoSwitch.lng).toBe(REAL_RIDER_ENVELOPE.data.lng)
    expect(withDemoSwitchTrack.hash).toBe('real-track-hash')
  })

  it('链路标识日志来自真实响应:日志里是后端信封的 traceId,不含令牌与请求体', async () => {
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
        traceId: 'real-trace-1',
      },
    ])
  })

  it('已就绪的 TRADE / PROD / DELIVERY 一律打真实 path,不再命中演示通道', async () => {
    enableDemo()
    const before = fakeUni.calls.length

    // P-11 秒杀第一步、P-12 建单与支付、P-13 列表/详情/取消/验收/时间轴、P-14 评价与回显
    await request('/prod/seckill/activities/act_1/order', {
      method: 'POST',
      body: { quantity: 1 },
      // 秒杀扣减已登记进幂等写操作表(complete-miniprogram-consumer 7.4),开发态必须带键
      idempotencyKey: 'prod.seckill:demo-spec-1',
    })
    await request('/trade/orders', {
      method: 'POST',
      body: { itemId: 'item_1', qty: 1 },
      idempotencyKey: 'trade.order:demo-spec-1',
    })
    await request('/trade/orders/O-20260901001/pay', { method: 'POST' })
    await request('/trade/orders', { query: { status: 'COMPLETED' } })
    await request('/trade/orders/O-20260901004')
    await request('/trade/orders/O-20260901001/cancel', {
      method: 'POST',
      idempotencyKey: 'trade.cancel:demo-spec-1',
    })
    await request('/trade/orders/O-20260901003/accept', {
      method: 'POST',
      body: { result: 'ACCEPTED' },
      idempotencyKey: 'trade.accept:demo-spec-1',
    })
    await request('/trade/orders/O-20260901004/events')
    await request('/trade/orders/O-20260901004/review', {
      method: 'POST',
      body: { rating: 5 },
      idempotencyKey: 'trade.review:demo-spec-1',
    })
    await request('/prod/items/item_20260901001/reviews')
    // 本期落地的 DELIVERY 两条(原演示路由):开关开启也必须打到真实 path
    await loadRiderLocation('D-2026090801')
    await loadRiderTrack('D-2026090801')

    expect(fakeUni.calls).toHaveLength(before + 12)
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

  it('演示通道收敛为空:没有未联调块,也不覆盖任何 operation', () => {
    enableDemo()
    const status = readDataChannelStatus()

    expect(status.pendingBlocks).toHaveLength(0)
    expect(status.routes).toHaveLength(0)
  })
})

// 原「P-09 演示数据可用(全程不发网络请求)」两条用例(骑手位置推进一站、历史轨迹前缀 + 每点 hash)
// 的前提是演示路由表覆盖 DELIVERY 两条 operation;8.1 把路由表收敛为空后该前提消失,
// 两条用例随之删除,P-09 的请求路径与终态由 `pages/logistics/use-logistics.spec.ts` 断言。
