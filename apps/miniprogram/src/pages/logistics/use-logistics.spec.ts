/**
 * P-09 实时物流状态机单测(任务 3.3 / 3.4 / 3.5;implement-delivery-realtime 8.2:R10/R11)。
 *
 * 取数口径:页面调 `@minsheng/api-client` 的既有端点函数(`getOrdersTrack` /
 * `getOrdersRiderLocation`),单测在**传输层**注入假适配器,因此断言的是页面真会发出的
 * 请求路径(`/delivery/orders/{orderId}/track`、`…/rider-location`),不依赖演示构建器,
 * 也不需要 localhost:8084 真跑(D6:本期不做 SSE,前端短轮询)。
 *
 * 覆盖验收要求的八类行为:
 * 1. **历史轨迹一次拉全**:首次进入调一次 `GET …/track` 并绘出全部点,切后台再回前台不重复拉;
 * 2. **轮询只追加**:轮询回来的位置追加到已绘轨迹,既有轨迹点与轨迹数组不被覆盖 / 替换;
 * 3. 切后台停止轮询(推进 30s 请求数不变),回前台恢复(立即刷新 + 继续轮询);
 * 4. 断流不清空最后位置,「更新于 x 秒前」按 0 → 1 → 10 递增,恢复后归零;
 * 5. 送达终态(422 + 3007)停止请求、**清空上一次的经纬度**(R10:服务端不返回最后一次位置)、
 *    保留已绘轨迹并显示终态文案;网络 / 5xx 只按「位置暂不可用」展示并继续轮询,两者不混为一谈;
 * 6. 位置以平移方式更新:标记坐标变化,地图实例 id 与已绘轨迹点保留;
 * 7. 业务错误落错误态可重试、无权限态(含实时位置的 403)、卸载丢弃在途结果、缺参不发请求、
 *    换单后旧单在途响应不写进新单(轨迹与位置各一条);
 * 8. `riderName` 缺失按缺省文案处理(R11),且 `DEMO_ROUTES` 已收敛为空(演示通道不再覆盖本页)。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setTransportAdapter } from '@minsheng/api-client'
import type { TransportAdapterResponse } from '@minsheng/api-client'
import { DEMO_BLOCKS, DEMO_ROUTE_META, DEMO_ROUTES } from '../../demo'
import { createDeliveryTransport, failBody, networkDown, okBody } from './fake-delivery-transport'
import type { DeliveryFakeTransport } from './fake-delivery-transport'
import { createLogisticsController } from './use-logistics'
import type { LogisticsController } from './use-logistics'
import type { RiderRealtimeLocation, TrackPoint, TrackResult } from './logistics-data'

const BASE = Date.parse('2026-11-29T12:00:00Z')
const ORDER = 'D-2026090801'
const TRACK_URL = `/delivery/orders/${ORDER}/track`
const LOCATION_URL = `/delivery/orders/${ORDER}/rider-location`

/** 历史轨迹:末点(114.511 / 38.042)与契约 example 一致 */
const TRACK_POINTS: readonly TrackPoint[] = [
  { lng: 114.503, lat: 38.036, at: '2026-11-29T11:50:00Z', hash: '9c1f0a2b3d4e5f60' },
  { lng: 114.506, lat: 38.038, at: '2026-11-29T11:55:00Z' },
  { lng: 114.509, lat: 38.04, at: '2026-11-29T11:58:00Z', hash: 'c8d4e1f0a9b2c3d4' },
  { lng: 114.511, lat: 38.042, at: '2026-11-29T11:59:00Z', hash: 'a1b2c3d4e5f60718' },
]

const trackResult = (points: readonly TrackPoint[] = TRACK_POINTS): TrackResult => ({
  orderId: ORDER,
  points: [...points],
  hash: 'c8d4e1f0a9b2c3d4',
  chainHead: points[0]?.hash ?? null,
  chainTail: 'c8d4e1f0a9b2c3d4',
  nextCursor: null,
  hasMore: false,
})

/** 实时位置:默认坐标与历史末点错开,便于区分「历史点」与「轮询追加点」 */
const location = (overrides: Partial<RiderRealtimeLocation> = {}): RiderRealtimeLocation => ({
  orderId: ORDER,
  riderName: '张*明',
  vehicleType: 'E_BIKE',
  lng: 114.512,
  lat: 38.043,
  updatedAt: new Date(Date.now()).toISOString(),
  ...overrides,
})

interface ServerOverrides {
  readonly track?: () => TransportAdapterResponse | Promise<TransportAdapterResponse>
  readonly location?: (seq: number) => TransportAdapterResponse | Promise<TransportAdapterResponse>
}

/**
 * 默认假服务:`track` 回 4 个历史点,`location` 每次向东挪 0.001。
 * 处理函数拿到的是「已由 `request()` 拼好」的请求地址与该方法地址的第几次调用。
 */
const createDefaultServer = (overrides: ServerOverrides = {}): DeliveryFakeTransport =>
  createDeliveryTransport((call, seq) => {
    if (call.url.endsWith('/track')) {
      return overrides.track === undefined ? okBody(trackResult()) : overrides.track()
    }
    return overrides.location === undefined
      ? okBody(location({ lng: 114.512 + (seq - 1) * 0.001 }))
      : overrides.location(seq)
  })

/** 假定时器下的微任务冲刷(一次取数要穿「端点函数 → request() → 适配器 → 解信封」几层) */
const flushMicrotasks = async (): Promise<void> => {
  for (let index = 0; index < 100; index += 1) await Promise.resolve()
}

/** 手动 resolve 的 promise:用来断言卸载后在途结果被丢弃 */
const deferred = <T>(): { readonly promise: Promise<T>; readonly resolve: (value: T) => void } => {
  let resolvePromise: ((value: T) => void) | null = null
  const promise = new Promise<T>((resolve) => {
    resolvePromise = resolve
  })
  return {
    promise,
    resolve: (value: T) => resolvePromise?.(value),
  }
}

/** 装好假传输再建控制器:页面取数走真接口,单测只在传输层替身 */
const createController = (
  fake: DeliveryFakeTransport,
  options: { readonly orderId?: string } = {},
): LogisticsController => {
  fake.install()
  return createLogisticsController({ orderId: options.orderId ?? ORDER })
}

/** 已绘轨迹的「快照」:只取对外可见的四个字段,用于断言既有轨迹点没被改写 */
const snapshotTrail = (
  points: readonly { readonly key: string; readonly lng: number; readonly lat: number; readonly at: string }[],
) => points.map((point) => ({ key: point.key, lng: point.lng, lat: point.lat, at: point.at }))

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(BASE))
})

afterEach(() => {
  vi.useRealTimers()
  // 撤掉假适配器:不把替身漏给同进程的其它用例
  setTransportAdapter(null)
})

describe('历史轨迹一次拉全', () => {
  it('首次进入只拉一次轨迹:按契约路径 GET …/track,把返回的全部轨迹点绘出', async () => {
    const server = createDefaultServer()
    const controller = createController(server)

    controller.onShow()
    await flushMicrotasks()

    // 先 track 再 rider-location:同一可见期各一次,且都是 GET 真接口
    expect(server.urls).toEqual([TRACK_URL, LOCATION_URL])
    expect(server.calls.map((call) => call.method)).toEqual(['GET', 'GET'])
    expect(controller.trackRequests.value).toBe(1)
    expect(controller.historyState.value).toBe('ready')
    // 4 个历史点全部绘出,轮询点追加成第 5 个
    expect(controller.trail).toHaveLength(5)
    expect(controller.trail.slice(0, 4).map((point) => point.lng)).toEqual([
      114.503, 114.506, 114.509, 114.511,
    ])
    expect(controller.trail[0]?.hash).toBe('9c1f0a2b3d4e5f60')
    expect(controller.trail[1]?.hash).toBeNull()
    expect(controller.phase.value).toBe('ready')
  })

  it('切后台再回前台、继续轮询都不再拉第二次轨迹', async () => {
    const server = createDefaultServer()
    const controller = createController(server)

    controller.onShow()
    await flushMicrotasks()
    expect(server.trackCalls()).toBe(1)

    controller.onHide()
    await vi.advanceTimersByTimeAsync(30_000)
    await flushMicrotasks()
    expect(server.trackCalls()).toBe(1)

    controller.onShow()
    await flushMicrotasks()
    expect(server.trackCalls()).toBe(1)

    await vi.advanceTimersByTimeAsync(2_000)
    await flushMicrotasks()
    expect(server.trackCalls()).toBe(1)
    expect(server.locationCalls()).toBeGreaterThan(1)
    expect(controller.trackRequests.value).toBe(1)
  })

  it('历史轨迹失败不阻塞实时位置:页面仍就绪并可继续轮询', async () => {
    const server = createDefaultServer({ track: () => networkDown() })
    const controller = createController(server)

    controller.onShow()
    await flushMicrotasks()

    expect(controller.historyState.value).toBe('failed')
    expect(controller.phase.value).toBe('ready')
    expect(controller.trail).toHaveLength(1)
    expect(controller.marker.value).not.toBeNull()

    await vi.advanceTimersByTimeAsync(2_000)
    await flushMicrotasks()
    expect(controller.trail).toHaveLength(2)
  })
})

describe('轮询只追加,不覆盖已绘轨迹点', () => {
  it('轮询追加不覆盖已绘点:轨迹数组不换、既有轨迹点一分不改、标记坐标随之变化', async () => {
    const server = createDefaultServer()
    const controller = createController(server)

    controller.onShow()
    await flushMicrotasks()

    const trailRef = controller.trail
    const drawnBefore = snapshotTrail(controller.trail)
    const markerBefore = controller.marker.value
    const mapId = controller.mapId

    await vi.advanceTimersByTimeAsync(2_000)
    await flushMicrotasks()

    // 只追加一个点;数组实例与既有 5 个点原样保留
    expect(controller.trail).toBe(trailRef)
    expect(controller.trail).toHaveLength(drawnBefore.length + 1)
    expect(snapshotTrail(controller.trail.slice(0, drawnBefore.length))).toEqual(drawnBefore)
    expect(controller.trail[drawnBefore.length]?.lng).toBeCloseTo(114.513, 5)

    // 标记坐标变了,地图实例 id 没变(更新是平移不是重建)
    expect(controller.marker.value?.lng).toBeCloseTo(114.513, 5)
    expect(controller.marker.value).not.toEqual(markerBefore)
    expect(controller.mapId).toBe(mapId)
    expect(controller.mapId).toBe('trackMap')
  })

  it('同一坐标的重复帧不往轨迹里叠点,但最后位置仍更新', async () => {
    const server = createDefaultServer({ location: () => okBody(location()) })
    const controller = createController(server)

    controller.onShow()
    await flushMicrotasks()
    expect(controller.trail).toHaveLength(5)

    await vi.advanceTimersByTimeAsync(2_000)
    await flushMicrotasks()

    expect(controller.trail).toHaveLength(5)
    expect(controller.requests.value).toBe(2)
  })
})

describe('随页面生命周期启停轮询', () => {
  it('切后台后推进 30s 不发请求,回前台立即恢复并继续轮询', async () => {
    const server = createDefaultServer()
    const controller = createController(server)

    controller.onShow()
    await flushMicrotasks()
    expect(server.locationCalls()).toBe(1)
    expect(controller.phase.value).toBe('ready')

    // 切后台:隐藏即停,不再排下一次
    controller.onHide()
    await vi.advanceTimersByTimeAsync(30_000)
    await flushMicrotasks()
    expect(server.locationCalls()).toBe(1)

    // 回前台:立即刷新一次,再按 2s 间隔继续
    controller.onShow()
    await flushMicrotasks()
    expect(server.locationCalls()).toBe(2)

    await vi.advanceTimersByTimeAsync(2_000)
    await flushMicrotasks()
    expect(server.locationCalls()).toBe(3)
  })

  it('卸载后不再请求,在途结果也不写回', async () => {
    const pending = deferred<TransportAdapterResponse>()
    const server = createDefaultServer({ location: () => pending.promise })
    const controller = createController(server)

    controller.onShow()
    await flushMicrotasks()
    expect(server.locationCalls()).toBe(1)

    controller.onUnload()
    pending.resolve(okBody(location()))
    await flushMicrotasks()
    expect(controller.position.value).toBeNull()

    await vi.advanceTimersByTimeAsync(30_000)
    await flushMicrotasks()
    expect(server.locationCalls()).toBe(1)
  })

  it('缺 orderId 时不发请求(轨迹也不拉),只标记缺参', async () => {
    const server = createDefaultServer()
    const controller = createController(server, { orderId: '' })

    controller.onShow()
    await flushMicrotasks()

    expect(controller.missingOrder.value).toBe(true)
    expect(server.urls).toHaveLength(0)
  })

  it('onLoad 换单时重置上一单的位置与轨迹,并按可见状态重新加载', async () => {
    const server = createDefaultServer()
    const controller = createController(server, { orderId: '' })

    // onShow 先到、onLoad 后到:拿到 orderId 后立即补一次加载
    controller.onShow()
    await flushMicrotasks()
    expect(server.urls).toHaveLength(0)

    controller.load('D-1')
    await flushMicrotasks()
    expect(controller.orderId.value).toBe('D-1')
    expect(controller.trail).toHaveLength(5)
    expect(server.urls[0]).toBe('/delivery/orders/D-1/track')
    expect(server.trackCalls()).toBe(1)

    // 换单:旧位置 / 旧轨迹不跨单复用,新单重新拉一次历史轨迹
    controller.load('D-2')
    await flushMicrotasks()
    expect(controller.orderId.value).toBe('D-2')
    expect(controller.trail).toHaveLength(5)
    expect(controller.position.value).not.toBeNull()
    expect(server.trackCalls()).toBe(2)
    expect(server.urls).toContain('/delivery/orders/D-2/track')
  })

  it('换单竞态:旧单在途的历史轨迹响应不写进新单(G5)', async () => {
    const pending = deferred<TransportAdapterResponse>()
    const server = createDeliveryTransport((call, seq) => {
      if (call.url === '/delivery/orders/D-1/track') return pending.promise
      if (call.url.endsWith('/track')) return okBody(trackResult())
      return okBody(location({ lng: 114.512 + (seq - 1) * 0.001 }))
    })
    const controller = createController(server, { orderId: 'D-1' })

    controller.onShow()
    await flushMicrotasks()
    // D-1 的轨迹还在途
    expect(server.trackCalls()).toBe(1)
    expect(controller.historyState.value).toBe('loading')

    controller.load('D-2')
    await flushMicrotasks()
    expect(controller.orderId.value).toBe('D-2')
    const trailAfterSwitch = controller.trail.length
    expect(trailAfterSwitch).toBeGreaterThan(0)

    // 旧单响应迟到:不得把上一单的历史点线程进新单
    pending.resolve(okBody(trackResult()))
    await flushMicrotasks()

    expect(controller.orderId.value).toBe('D-2')
    expect(controller.trail).toHaveLength(trailAfterSwitch)
    expect(controller.historyState.value).toBe('ready')
  })

  it('换单竞态:旧单在途的实时位置响应不写进新单(G5)', async () => {
    const pending = deferred<TransportAdapterResponse>()
    const server = createDeliveryTransport((call, seq) => {
      if (call.url === '/delivery/orders/D-1/rider-location') return pending.promise
      if (call.url.endsWith('/track')) return okBody(trackResult())
      return okBody(location({ lng: 114.512 + (seq - 1) * 0.001 }))
    })
    const controller = createController(server, { orderId: 'D-1' })

    controller.onShow()
    await flushMicrotasks()
    // D-1 的位置还在途
    expect(server.locationCalls()).toBe(1)
    expect(controller.position.value).toBeNull()

    controller.load('D-2')
    await flushMicrotasks()
    const positionAfterSwitch = controller.position.value
    expect(positionAfterSwitch).not.toBeNull()

    // 旧单响应迟到:坐标不能覆盖新单
    pending.resolve(okBody(location({ lng: 116.404, lat: 39.915 })))
    await flushMicrotasks()

    expect(controller.position.value).toEqual(positionAfterSwitch)
    expect(controller.orderId.value).toBe('D-2')
  })
})

describe('断流保留最后位置与更新时间递增', () => {
  it('连续失败后最后位置仍在,「更新于 x 秒前」按 0 → 1 → 10 递增,恢复后归零', async () => {
    let failing = false
    const server = createDefaultServer({
      location: () => (failing ? networkDown() : okBody(location())),
    })
    const controller = createController(server)

    controller.onShow()
    await flushMicrotasks()
    expect(controller.updatedAgoText.value).toBe('更新于 0 秒前')
    expect(controller.stale.value).toBe(false)

    failing = true
    await vi.advanceTimersByTimeAsync(1_000)
    await flushMicrotasks()
    expect(controller.updatedAgoText.value).toBe('更新于 1 秒前')
    expect(controller.position.value).not.toBeNull()

    // 2s 时第一次轮询失败:进入断流,但最后位置与计时都还在
    await vi.advanceTimersByTimeAsync(1_000)
    await flushMicrotasks()
    expect(controller.stale.value).toBe(true)
    expect(controller.staleText.value).toContain('已保留最后位置')
    expect(controller.delivered.value).toBe(false)
    expect(controller.unavailable.value).toBe(false)

    await vi.advanceTimersByTimeAsync(8_000)
    await flushMicrotasks()
    expect(controller.updatedAgoText.value).toBe('更新于 10 秒前')
    expect(controller.position.value).not.toBeNull()
    expect(controller.position.value?.lng).toBe(114.512)
    // 断流期间不清空地图:5 个已绘点原样保留
    expect(controller.trail).toHaveLength(5)

    // 恢复:位置与时间都更新
    failing = false
    await vi.advanceTimersByTimeAsync(2_000)
    await flushMicrotasks()
    expect(controller.stale.value).toBe(false)
    expect(controller.updatedAgoText.value).toBe('更新于 0 秒前')
  })
})

describe('送达即切断(R10:与网络失败不混为一谈)', () => {
  it('422 + 3007 后停止请求、清空上一次经纬度、保留已绘轨迹、文案含「本单已结束，位置已停止共享」', async () => {
    let cutOff = false
    const server = createDefaultServer({
      location: (seq) =>
        cutOff
          ? failBody(422, 3007, '状态不允许该操作', { reason: 'LOCATION_NOT_VISIBLE' })
          : okBody(location({ lng: 114.512 + (seq - 1) * 0.001 })),
    })
    const controller = createController(server)

    controller.onShow()
    await flushMicrotasks()
    await vi.advanceTimersByTimeAsync(2_000)
    await flushMicrotasks()
    expect(controller.trail).toHaveLength(6)
    expect(controller.position.value?.lng).toBeCloseTo(114.513, 5)

    cutOff = true
    await vi.advanceTimersByTimeAsync(2_000)
    await flushMicrotasks()

    expect(controller.phase.value).toBe('delivered')
    expect(controller.delivered.value).toBe(true)
    expect(controller.deliveredText).toContain('本单已结束，位置已停止共享')
    // R10:服务端不返回最后一次位置 → 页面不得再渲染上一次的经纬度
    expect(controller.position.value).toBeNull()
    expect(controller.coordinateText.value).toBe('')
    expect(controller.updatedAtText.value).toBe('')
    expect(controller.riderLabel.value).toBe('')
    expect(controller.marker.value).toBeNull()
    // 已绘轨迹(历史存证 + 配送中收到的点)保留:它表示走过的路径,不是「当前位置」
    expect(controller.trail).toHaveLength(6)
    expect(controller.stale.value).toBe(false)

    const callsAtCutOff = server.urls.length
    await vi.advanceTimersByTimeAsync(30_000)
    await flushMicrotasks()
    expect(server.urls).toHaveLength(callsAtCutOff)
  })

  it('首帧就收到 3007 时也进入送达终态(无位置但提示正确,且不再拉实时位置)', async () => {
    const server = createDefaultServer({
      track: () => failBody(422, 3007, '状态不允许该操作', { reason: 'LOCATION_NOT_VISIBLE' }),
    })
    const controller = createController(server)

    controller.onShow()
    await flushMicrotasks()

    expect(controller.phase.value).toBe('delivered')
    expect(controller.position.value).toBeNull()
    expect(controller.trail).toHaveLength(0)
    expect(controller.dataState.value).toBe('ready')
    expect(server.locationCalls()).toBe(0)
  })

  it('网络失败不当作送达:没有位置时显示「位置暂不可用」并继续轮询,恢复后自动就绪', async () => {
    let down = true
    const server = createDefaultServer({
      location: (seq) =>
        down ? networkDown() : okBody(location({ lng: 114.512 + (seq - 1) * 0.001 })),
    })
    const controller = createController(server)

    controller.onShow()
    await flushMicrotasks()

    expect(controller.delivered.value).toBe(false)
    expect(controller.phase.value).toBe('ready')
    expect(controller.unavailable.value).toBe(true)
    expect(controller.unavailableText).toBe('位置暂不可用')
    expect(controller.position.value).toBeNull()

    // 继续轮询:2s 后再失败一次
    await vi.advanceTimersByTimeAsync(2_000)
    await flushMicrotasks()
    expect(server.locationCalls()).toBe(2)
    expect(controller.delivered.value).toBe(false)

    down = false
    await vi.advanceTimersByTimeAsync(2_000)
    await flushMicrotasks()
    expect(controller.unavailable.value).toBe(false)
    expect(controller.delivered.value).toBe(false)
    expect(controller.position.value).not.toBeNull()
  })

  it('5xx 也按「位置暂不可用」处理:不进送达终态,继续轮询', async () => {
    let failing = true
    const server = createDefaultServer({
      location: () =>
        failing ? failBody(503, 5002, '服务暂时不可用') : okBody(location()),
    })
    const controller = createController(server)

    controller.onShow()
    await flushMicrotasks()

    expect(controller.delivered.value).toBe(false)
    expect(controller.unavailable.value).toBe(true)
    expect(controller.dataState.value).toBe('ready')

    failing = false
    await vi.advanceTimersByTimeAsync(2_000)
    await flushMicrotasks()
    expect(controller.unavailable.value).toBe(false)
    expect(controller.position.value).not.toBeNull()
  })
})

describe('200 + data:null(位置暂不可用):不是错误态、也不是送达终态(P-09 实测)', () => {
  it('rider-location 回 200 + data:null:页面保持 ready、显示「位置暂不可用」并继续轮询', async () => {
    const server = createDefaultServer({ location: () => okBody(null) })
    const controller = createController(server)

    controller.onShow()
    await flushMicrotasks()

    // 关键:200 + 空数据不是服务错误 —— 不进 error / delivered,也不写失败文案
    expect(controller.phase.value).toBe('ready')
    expect(controller.dataState.value).toBe('ready')
    expect(controller.failureMessage.value).toBe('')
    expect(controller.delivered.value).toBe(false)
    expect(controller.unavailable.value).toBe(true)
    expect(controller.unavailableText).toBe('位置暂不可用')
    expect(controller.position.value).toBeNull()

    // 继续轮询:2s 后再取一次,状态不变
    await vi.advanceTimersByTimeAsync(2_000)
    await flushMicrotasks()
    expect(server.locationCalls()).toBe(2)
    expect(controller.phase.value).toBe('ready')
    expect(controller.unavailable.value).toBe(true)
  })

  it('先有位置再回 data:null:保留最后位置并标断流,不整页报错', async () => {
    let empty = false
    const server = createDefaultServer({
      location: () => (empty ? okBody(null) : okBody(location())),
    })
    const controller = createController(server)

    controller.onShow()
    await flushMicrotasks()
    expect(controller.position.value).not.toBeNull()

    empty = true
    await vi.advanceTimersByTimeAsync(2_000)
    await flushMicrotasks()

    expect(controller.phase.value).toBe('ready')
    expect(controller.stale.value).toBe(true)
    expect(controller.unavailable.value).toBe(false)
    expect(controller.position.value).not.toBeNull()
    expect(controller.failureMessage.value).toBe('')
  })

  it('空轨迹(points: [])不算失败:historyState=ready、trackPointCount=0、页面仍 ready', async () => {
    const server = createDefaultServer({
      track: () => okBody(trackResult([])),
      location: () => okBody(null),
    })
    const controller = createController(server)

    controller.onShow()
    await flushMicrotasks()

    expect(controller.historyState.value).toBe('ready')
    expect(controller.trackPointCount.value).toBe(0)
    expect(controller.trail).toHaveLength(0)
    expect(controller.phase.value).toBe('ready')
    expect(controller.dataState.value).toBe('ready')
    expect(controller.delivered.value).toBe(false)
  })
})

describe('首屏业务错误与权限', () => {
  it('首帧业务错误落错误态且不再自动轮询,重试后恢复(轨迹不重复拉)', async () => {
    let failing = true
    const server = createDefaultServer({
      location: () => (failing ? failBody(404, 3006, '配送订单不存在') : okBody(location())),
    })
    const controller = createController(server)

    controller.onShow()
    await flushMicrotasks()
    expect(controller.phase.value).toBe('error')
    expect(controller.dataState.value).toBe('error')
    expect(controller.errorKind.value).toBe('service')
    expect(controller.failureMessage.value).toBe('配送订单不存在')

    await vi.advanceTimersByTimeAsync(30_000)
    await flushMicrotasks()
    expect(server.locationCalls()).toBe(1)

    failing = false
    controller.retry()
    await flushMicrotasks()
    expect(controller.phase.value).toBe('ready')
    expect(controller.position.value).not.toBeNull()
    expect(controller.historyState.value).toBe('ready')
    expect(controller.requests.value).toBe(2)
    expect(server.trackCalls()).toBe(1)
  })

  it('2002 无权限落无权限态(历史轨迹被拦也不继续拉位置),原因来自 describeRequestError', async () => {
    const server = createDefaultServer({
      track: () => failBody(403, 2002, '无权访问该订单'),
    })
    const controller = createController(server)

    controller.onShow()
    await flushMicrotasks()

    expect(controller.phase.value).toBe('forbidden')
    expect(controller.dataState.value).toBe('forbidden')
    expect(controller.permissionReason.value).toBe('无权访问该订单')
    expect(server.locationCalls()).toBe(0)
  })

  it('非本单买家查实时位置:403 + 2002 落无权限态,30s 后不再发位置请求(G2)', async () => {
    const server = createDefaultServer({
      location: () => failBody(403, 2002, '无权查看该订单的位置'),
    })
    const controller = createController(server)

    controller.onShow()
    await flushMicrotasks()

    expect(controller.phase.value).toBe('forbidden')
    expect(controller.dataState.value).toBe('forbidden')
    expect(controller.permissionReason.value).toBe('无权查看该订单的位置')
    // 位置被拦:不显示任何位置,也不继续轮询(轨迹已就绪,但只有轨迹不算「当前位置」)
    expect(server.locationCalls()).toBe(1)
    expect(controller.position.value).toBeNull()

    await vi.advanceTimersByTimeAsync(30_000)
    await flushMicrotasks()
    expect(server.locationCalls()).toBe(1)
  })
})

describe('P-09 已转真接口,不再依赖演示通道', () => {
  it('DEMO_ROUTES 收敛为空:演示通道不再覆盖任何 operation,也不再登记 P-09 演示块', () => {
    expect(DEMO_ROUTES).toHaveLength(0)
    expect(DEMO_ROUTE_META).toHaveLength(0)
    expect(DEMO_BLOCKS).toHaveLength(0)
    expect(DEMO_BLOCKS.map((block) => block.id)).not.toContain('P-09')
  })

  it('请求路径与契约模板逐字一致:进入 GET …/track、轮询 GET …/rider-location', async () => {
    const server = createDefaultServer()
    const controller = createController(server)

    controller.onShow()
    await flushMicrotasks()

    expect(server.urls).toEqual([TRACK_URL, LOCATION_URL])
    expect(server.calls.every((call) => call.method === 'GET')).toBe(true)
    // 进入时一次拉全:不带 cursor / limit 分段参数(design D3)
    expect(server.urls[0]).not.toContain('?')
    expect(server.urls[0]).toBe('/delivery/orders/D-2026090801/track')
    expect(server.urls[1]).toBe('/delivery/orders/D-2026090801/rider-location')
  })

  it('riderName 缺失时按缺省文案处理:只说「骑手」,不显示占位假名,也不把页面判为失败', async () => {
    const server = createDefaultServer({
      location: () => okBody(location({ riderName: undefined })),
    })
    const controller = createController(server)

    controller.onShow()
    await flushMicrotasks()

    expect(controller.phase.value).toBe('ready')
    expect(controller.position.value?.riderName).toBe('')
    expect(controller.riderLabel.value).toBe('骑手')
    expect(controller.riderLabel.value).not.toContain('演示')
    expect(controller.unavailable.value).toBe(false)
    expect(controller.delivered.value).toBe(false)
  })
})
