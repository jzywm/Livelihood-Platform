/**
 * P-09 实时物流渲染层单测(任务 3.4 / 3.5;implement-delivery-realtime 8.1 / 8.2;R10)。
 *
 * 取数口径与状态机单测一致:在传输层注入假适配器,页面调的是真接口
 * (`getOrdersTrack` / `getOrdersRiderLocation`);本文件只断言界面上看得见的部分:
 * - 历史轨迹一次绘全并进 polyline,轮询只追加(polyline 前缀不变、长度 +1);
 * - **桩地图**断言「marker 坐标变化、地图实例 id 与已绘轨迹数组不变」,且位置更新走
 *   `uni.createMapContext('trackMap').translateMarker`(design D3 / docs/design/12 §6.2);
 * - P-09 已转真接口:任何状态下都**不再**渲染「演示数据」标注(8.1);
 * - 配送中同时画骑手与收货点,位置卡片显示「距收货地址 … · 预计 … 分钟(直线估算)」;
 *   距离随轮询更新;送达(422 + 3007)后收货点 marker、连线、距离行一起移除,只留已绘轨迹(任务 4.3);
 * - 送达(422 + 3007)后显示「本单已结束,位置已停止共享」,**不再显示上一次的经纬度**与骑手标记,
 *   已绘轨迹保留;网络失败只显示「位置暂不可用」并继续轮询(R10);
 * - 断流时显示「更新于 x 秒前」与保留最后位置的提示,地图不清空;
 * - 缺 orderId 时呈现缺参面板(不是白屏、不发请求),返回动作可点。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick } from 'vue'
import { mount } from '@vue/test-utils'
import { setTransportAdapter } from '@minsheng/api-client'
import type { TransportAdapterResponse } from '@minsheng/api-client'
import LogisticsView from './LogisticsView.vue'
import { createLogisticsController } from './use-logistics'
import type { LogisticsController } from './use-logistics'
import type { RiderRealtimeLocation, TrackPoint, TrackResult } from './logistics-data'
import { TRAIL_EMPTY_DESCRIPTION, TRAIL_EMPTY_TITLE } from './logistics-data'
import type { MapMarker, MapPolyline } from './map-marker'
import { createDeliveryTransport, failBody, networkDown, okBody } from './fake-delivery-transport'
import type { DeliveryFakeHandler, DeliveryFakeTransport } from './fake-delivery-transport'

const BASE = Date.parse('2026-11-29T12:00:00Z')
const ORDER = 'D-2026090801'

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

const location = (overrides: Partial<RiderRealtimeLocation> = {}): RiderRealtimeLocation => ({
  orderId: ORDER,
  riderName: '张*明',
  vehicleType: 'E_BIKE',
  lng: 114.512,
  lat: 38.043,
  updatedAt: new Date(Date.now()).toISOString(),
  ...overrides,
})

/** 按请求地址分流:轨迹回历史点,其余(实时位置)按序号向东挪 0.001 */
const defaultHandler = (call: { readonly url: string }, seq: number): TransportAdapterResponse =>
  call.url.endsWith('/track')
    ? okBody(trackResult())
    : okBody(location({ lng: 114.512 + (seq - 1) * 0.001 }))

const flushMicrotasks = async (): Promise<void> => {
  for (let index = 0; index < 100; index += 1) await Promise.resolve()
}

/**
 * 桩地图:替换 `LogisticsMap` 组件(真实组件内部才是原生 `<map>`)。
 * 只把「地图拿到的入参」摊成 data 属性,断言坐标 / 轨迹 / 实例 id。
 */
const MapStub = defineComponent({
  name: 'LogisticsMap',
  props: {
    markers: { type: Array, default: () => [] },
    polyline: { type: Array, default: () => [] },
    includePoints: { type: Array, default: () => [] },
    target: { type: Object, default: null },
  },
  setup(props, { attrs }) {
    return () =>
      h('div', {
        class: 'map-stub',
        'data-map-layer': attrs['data-map-layer'] ?? null,
        'data-map-id': attrs['data-map-id'] ?? null,
        'data-marker-json': JSON.stringify(props.markers),
        'data-polyline-json': JSON.stringify(props.polyline),
        'data-target-json': JSON.stringify(props.target ?? null),
        'data-include-count': String((props.includePoints as unknown[]).length),
      })
  },
})

const mountView = (controller: LogisticsController) =>
  mount(LogisticsView, {
    props: { controller },
    global: { stubs: { LogisticsMap: MapStub } },
  })

const controllerFor = (
  handler: DeliveryFakeHandler,
  options: { readonly orderId?: string } = {},
): { readonly controller: LogisticsController; readonly server: DeliveryFakeTransport } => {
  const server = createDeliveryTransport(handler)
  server.install()
  const controller = createLogisticsController({ orderId: options.orderId ?? ORDER })
  return { controller, server }
}

/** 首屏加载完成后再挂载(与页面实际时序一致:onShow → 取数 → 渲染) */
const mountReady = async (
  handler: DeliveryFakeHandler = defaultHandler,
  options: { readonly orderId?: string } = {},
) => {
  const { controller, server } = controllerFor(handler, options)
  controller.onShow()
  await flushMicrotasks()
  const wrapper = mountView(controller)
  await nextTick()
  return { controller, server, wrapper }
}

const mapStub = (wrapper: ReturnType<typeof mount>) => wrapper.find('.map-stub')
const mapMarkers = (wrapper: ReturnType<typeof mount>): MapMarker[] =>
  JSON.parse(mapStub(wrapper).attributes('data-marker-json') ?? '[]') as MapMarker[]
const mapPolyline = (wrapper: ReturnType<typeof mount>): MapPolyline[] =>
  JSON.parse(mapStub(wrapper).attributes('data-polyline-json') ?? '[]') as MapPolyline[]
const mapTarget = (wrapper: ReturnType<typeof mount>) =>
  JSON.parse(mapStub(wrapper).attributes('data-target-json') ?? 'null') as {
    lng: number
    lat: number
  } | null

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(BASE))
})

afterEach(() => {
  vi.useRealTimers()
  // 撤掉假适配器:不把替身漏给同进程的其它用例
  setTransportAdapter(null)
})

describe('渲染层:历史轨迹与标记平移', () => {
  it('首屏把历史轨迹画进 polyline,骑手标记落在最后已知位置', async () => {
    const { wrapper } = await mountReady()

    const markers = mapMarkers(wrapper)
    expect(markers).toHaveLength(1)
    expect(markers[0]).toEqual({ id: 1, latitude: 38.043, longitude: 114.512 })

    const polyline = mapPolyline(wrapper)
    expect(polyline).toHaveLength(1)
    expect(polyline[0]?.color).toBe('#1677ffCC')
    expect(polyline[0]?.width).toBe(6)
    expect(polyline[0]?.arrowLine).toBe(true)
    // 4 个历史点 + 1 个轮询点,顺序与契约一致
    expect(polyline[0]?.points).toHaveLength(5)
    expect(polyline[0]?.points[0]).toEqual({ latitude: 38.036, longitude: 114.503 })
    expect(polyline[0]?.points[4]).toEqual({ latitude: 38.043, longitude: 114.512 })

    // 地图实例 id 与 include-points(视野自适应,不手算缩放)
    expect(mapStub(wrapper).attributes('data-map-id')).toBe('trackMap')
    expect(mapStub(wrapper).attributes('data-include-count')).toBe('6')
    expect(wrapper.find('[data-field="coordinate"]').text()).toContain('114.51200')
  })

  it('轮询更新:marker 坐标变化、地图实例 id 与已绘轨迹数组不变', async () => {
    const { wrapper } = await mountReady()

    const mapElement = mapStub(wrapper).element
    const mapIdBefore = mapStub(wrapper).attributes('data-map-id')
    const markersBefore = mapMarkers(wrapper)
    const targetBefore = mapTarget(wrapper)
    const polylineBefore = mapPolyline(wrapper)

    await vi.advanceTimersByTimeAsync(2_000)
    await flushMicrotasks()
    await nextTick()

    // 地图实例没被重建:同一个 DOM 节点、同一个 id
    const mapElementAfter = mapStub(wrapper).element
    expect(mapElementAfter.isSameNode(mapElement)).toBe(true)
    expect(mapStub(wrapper).attributes('data-map-id')).toBe(mapIdBefore)
    expect(mapIdBefore).toBe('trackMap')

    // marker 坐标变化(骑手标记 id 不变),交给地图的目标坐标同步变化
    const markersAfter = mapMarkers(wrapper)
    expect(markersAfter).toHaveLength(1)
    expect(markersAfter[0]?.id).toBe(markersBefore[0]?.id)
    expect(markersAfter[0]?.longitude).toBeCloseTo(114.513, 5)
    expect(markersAfter[0]?.latitude).toBe(38.043)
    expect(markersAfter).not.toEqual(markersBefore)
    expect(mapTarget(wrapper)?.lng).toBeCloseTo(114.513, 5)
    expect(mapTarget(wrapper)).not.toEqual(targetBefore)

    // 已绘轨迹数组不变:既有 5 个点原样保留,只在末尾追加 1 个
    const polylineAfter = mapPolyline(wrapper)
    expect(polylineAfter[0]?.points).toHaveLength(6)
    expect(polylineAfter[0]?.points.slice(0, 5)).toEqual(polylineBefore[0]?.points)
    expect(polylineAfter[0]?.points[5]?.longitude).toBeCloseTo(114.513, 5)
  })

  it('没有地图上下文时降级为只更新 markers,不抛错', async () => {
    const { wrapper } = await mountReady()

    await vi.advanceTimersByTimeAsync(2_000)
    await flushMicrotasks()
    await nextTick()

    expect(mapStub(wrapper).attributes('data-map-id')).toBe('trackMap')
    expect(mapMarkers(wrapper)[0]?.longitude).toBeCloseTo(114.513, 5)
  })
})

describe('渲染层:收货点与直线距离(任务 4.3)', () => {
  const DROPOFF = { detail: '裕华区 XX 路 88 号', lng: 114.52, lat: 38.05 }

  /** 配送中:轨迹回历史点,实时位置每次都带收货点与距离 */
  const deliveringHandler =
    (distanceBySeq: readonly number[]): DeliveryFakeHandler =>
    (call, seq) => {
      if (call.url.endsWith('/track')) return okBody(trackResult())
      return okBody(
        location({
          lng: 114.512 + (seq - 1) * 0.001,
          dropoff: DROPOFF,
          distanceMeters: distanceBySeq[seq - 1] ?? distanceBySeq[distanceBySeq.length - 1],
        }),
      )
    }

  it('配送中显示距离:骑手 + 收货点两个 marker、一条连线与「距收货地址…」文案', async () => {
    const { wrapper } = await mountReady(deliveringHandler([1234]))

    const distance = wrapper.find('[data-field="distance"]')
    expect(distance.exists()).toBe(true)
    // 1234 m → 1.2 km;ceil(1.234 / 15 * 60) = 5 分钟;标注「直线估算」
    expect(distance.text()).toBe('距收货地址 1.2 km · 预计 5 分钟（直线估算）')

    // 地图:骑手 marker(id=1)+ 收货点 marker(id=2)
    const markers = mapMarkers(wrapper)
    expect(markers).toHaveLength(2)
    expect(markers[0]).toEqual({ id: 1, latitude: 38.043, longitude: 114.512 })
    expect(markers[1]).toEqual({ id: 2, latitude: 38.05, longitude: 114.52 })

    // 折线:轨迹线 + 骑手 -> 收货点连线(骑手在前、收货点在后)
    const polyline = mapPolyline(wrapper)
    expect(polyline).toHaveLength(2)
    expect(polyline[0]?.points).toHaveLength(5)
    expect(polyline[1]?.points).toEqual([
      { latitude: 38.043, longitude: 114.512 },
      { latitude: 38.05, longitude: 114.52 },
    ])
    // 视野:5 个轨迹点 + 骑手 + 收货点,不手算缩放
    expect(mapStub(wrapper).attributes('data-include-count')).toBe('7')
  })

  it('轮询后距离变化:文案随新坐标更新,地图实例与已绘轨迹不重建', async () => {
    const { wrapper } = await mountReady(deliveringHandler([1234, 300]))

    const mapElement = mapStub(wrapper).element
    const trackBefore = mapPolyline(wrapper)[0]?.points
    const before = wrapper.find('[data-field="distance"]').text()
    expect(before).toBe('距收货地址 1.2 km · 预计 5 分钟（直线估算）')

    await vi.advanceTimersByTimeAsync(2_000)
    await flushMicrotasks()
    await nextTick()

    const after = wrapper.find('[data-field="distance"]').text()
    expect(after).not.toBe(before)
    // 300 m;ceil(0.3 / 15 * 60) = 2 分钟
    expect(after).toBe('距收货地址 300 m · 预计 2 分钟（直线估算）')

    // 距离更新不重建地图:同一个 DOM 节点、同一个实例 id、轨迹前缀不变
    expect(mapStub(wrapper).element.isSameNode(mapElement)).toBe(true)
    expect(mapStub(wrapper).attributes('data-map-id')).toBe('trackMap')
    const polylineAfter = mapPolyline(wrapper)
    expect(polylineAfter[0]?.points).toHaveLength(6)
    expect(polylineAfter[0]?.points.slice(0, 5)).toEqual(trackBefore)
    expect(polylineAfter[1]?.points[0]).toEqual({ latitude: 38.043, longitude: 114.513 })
  })

  it('送达后距离消失:收货点 marker、连线与距离行一起移除,只留已绘轨迹', async () => {
    let cutOff = false
    const { wrapper } = await mountReady((call, seq) => {
      if (call.url.endsWith('/track')) return okBody(trackResult())
      if (cutOff) {
        return failBody(422, 3007, '状态不允许该操作', { reason: 'LOCATION_NOT_VISIBLE' })
      }
      return okBody(
        location({
          lng: 114.512 + (seq - 1) * 0.001,
          dropoff: DROPOFF,
          distanceMeters: 1234,
        }),
      )
    })

    await vi.advanceTimersByTimeAsync(2_000)
    await flushMicrotasks()
    await nextTick()
    // 切断前:两个 marker、两条线(轨迹 + 连线)、距离行都在
    expect(wrapper.find('[data-field="distance"]').exists()).toBe(true)
    expect(mapMarkers(wrapper)).toHaveLength(2)
    expect(mapPolyline(wrapper)).toHaveLength(2)

    cutOff = true
    await vi.advanceTimersByTimeAsync(2_000)
    await flushMicrotasks()
    await nextTick()

    expect(wrapper.find('[data-state="delivered"]').exists()).toBe(true)
    // 距离行随位置卡片整块消失(不留「距离 --」),收货点 marker 与连线一并移除
    expect(wrapper.find('[data-field="distance"]').exists()).toBe(false)
    expect(wrapper.find('[data-field="coordinate"]').exists()).toBe(false)
    expect(mapMarkers(wrapper)).toHaveLength(0)
    // 只留已绘轨迹:一条折线、6 个点(4 历史 + 2 轮询)
    expect(mapPolyline(wrapper)).toHaveLength(1)
    expect(mapPolyline(wrapper)[0]?.points).toHaveLength(6)
    expect(wrapper.find('[data-field="trail-count"]').text()).toContain('6 个轨迹点')
    expect(mapStub(wrapper).attributes('data-include-count')).toBe('6')
  })
})

describe('渲染层:P-09 已转真接口,不再有演示标注', () => {
  it('就绪态不渲染「演示数据」标注(取数走真接口)', async () => {
    const { wrapper } = await mountReady()

    expect(wrapper.find('.demo-badge').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('演示数据')
    expect(wrapper.find('.data-state').attributes('data-state')).toBe('ready')
  })

  it('加载态与错误态也不渲染标注', async () => {
    const never = new Promise<never>(() => {})
    const { controller } = controllerFor(() => never)
    controller.onShow()
    await flushMicrotasks()

    const loading = mountView(controller)
    await nextTick()

    expect(loading.find('.data-state').attributes('data-state')).toBe('loading')
    expect(loading.find('.demo-badge').exists()).toBe(false)

    const { wrapper: failed } = await mountReady(() => failBody(404, 3006, '配送订单不存在'))
    expect(failed.find('.data-state').attributes('data-state')).toBe('error')
    expect(failed.find('.demo-badge').exists()).toBe(false)
  })
})

describe('渲染层:送达终态与断流', () => {
  it('送达后显示终态文案,不再显示上一次的经纬度与骑手,已绘轨迹保留(R10)', async () => {
    let cutOff = false
    const { wrapper } = await mountReady((call, seq) => {
      if (call.url.endsWith('/track')) return okBody(trackResult())
      if (cutOff) {
        return failBody(422, 3007, '状态不允许该操作', { reason: 'LOCATION_NOT_VISIBLE' })
      }
      return okBody(location({ lng: 114.512 + (seq - 1) * 0.001 }))
    })

    await vi.advanceTimersByTimeAsync(2_000)
    await flushMicrotasks()
    await nextTick()
    expect(wrapper.find('[data-field="coordinate"]').exists()).toBe(true)

    cutOff = true
    await vi.advanceTimersByTimeAsync(2_000)
    await flushMicrotasks()
    await nextTick()

    const delivered = wrapper.find('[data-state="delivered"]')
    expect(delivered.exists()).toBe(true)
    expect(delivered.text()).toContain('本单已结束，位置已停止共享')

    // R10:服务端不再返回位置 → 页面不再渲染上一次的经纬度 / 更新时间 / 骑手标记
    expect(wrapper.find('[data-field="coordinate"]').exists()).toBe(false)
    expect(wrapper.find('[data-field="updated-at"]').exists()).toBe(false)
    expect(wrapper.find('[data-field="rider"]').exists()).toBe(false)
    expect(wrapper.find('[data-field="updated-ago"]').exists()).toBe(false)
    expect(mapMarkers(wrapper)).toHaveLength(0)

    // 已绘轨迹(历史存证 + 配送中收到的点)保留
    expect(mapPolyline(wrapper)[0]?.points).toHaveLength(6)
    expect(wrapper.find('[data-field="trail-count"]').text()).toContain('6 个轨迹点')
  })

  it('首帧即送达时显示终态文案,地图空态改为「位置共享已结束」', async () => {
    const { wrapper } = await mountReady(() =>
      failBody(422, 3007, '状态不允许该操作', { reason: 'LOCATION_NOT_VISIBLE' }),
    )

    expect(wrapper.find('[data-state="delivered"]').exists()).toBe(true)
    expect(wrapper.find('[data-field="map-empty"]').text()).toContain('位置共享已结束')
    expect(wrapper.find('.map-stub').exists()).toBe(false)
  })

  it('首帧网络失败显示「位置暂不可用」,不显示送达终态,并继续轮询(R10)', async () => {
    let down = true
    const { wrapper } = await mountReady((call, seq) => {
      if (down) return networkDown()
      if (call.url.endsWith('/track')) return okBody(trackResult())
      return okBody(location({ lng: 114.512 + (seq - 1) * 0.001 }))
    })

    expect(wrapper.find('[data-state="delivered"]').exists()).toBe(false)
    expect(wrapper.find('[data-field="unavailable"]').text()).toBe('位置暂不可用')
    expect(wrapper.find('[data-field="map-empty"]').text()).toContain('位置暂不可用')

    down = false
    await vi.advanceTimersByTimeAsync(2_000)
    await flushMicrotasks()
    await nextTick()
    expect(wrapper.find('[data-field="unavailable"]').exists()).toBe(false)
    expect(mapMarkers(wrapper)).toHaveLength(1)
  })

  it('断流时显示「更新于 x 秒前」与保留最后位置的提示,标记与轨迹不清空', async () => {
    let failing = false
    const { wrapper } = await mountReady((call) => {
      if (call.url.endsWith('/track')) return okBody(trackResult())
      if (failing) return networkDown()
      return okBody(location())
    })

    const polylineBefore = mapPolyline(wrapper)
    failing = true
    await vi.advanceTimersByTimeAsync(2_000)
    await flushMicrotasks()
    await nextTick()

    expect(mapMarkers(wrapper)).toHaveLength(1)
    expect(wrapper.find('[data-field="stale"]').text()).toContain('已保留最后位置')
    expect(wrapper.find('[data-field="updated-ago"]').text()).toBe('更新于 2 秒前')
    expect(mapPolyline(wrapper)).toEqual(polylineBefore)
  })
})

describe('渲染层:空轨迹与位置暂不可用(不是错误态,P-09 实测)', () => {
  it('历史轨迹 points:[] → 出现「暂无轨迹」空态,页面不落错误态、不出现「换个筛选条件」', async () => {
    const { wrapper } = await mountReady((call) =>
      call.url.endsWith('/track') ? okBody(trackResult([])) : okBody(location()),
    )

    const empty = wrapper.find('[data-field="trail-empty"]')
    expect(empty.exists()).toBe(true)
    expect(empty.attributes('data-state')).toBe('empty')
    expect(empty.find('.data-state__title').text()).toBe(TRAIL_EMPTY_TITLE)
    expect(empty.find('.data-state__desc').text()).toContain(TRAIL_EMPTY_DESCRIPTION)
    expect(wrapper.text()).toContain('暂无轨迹')

    // 200 + 空轨迹是空态而不是服务故障:整页仍是 ready,也没有错误文案
    expect(wrapper.find('.data-state').attributes('data-state')).toBe('ready')
    expect(wrapper.find('.data-state__panel--error').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('服务暂时不可用')
    expect(wrapper.text()).not.toContain('请求失败')
    expect(wrapper.text()).not.toContain('换个筛选条件')
    // 有实时位置时地图照常渲染:空态只说明「无历史轨迹」,不吞掉当前定位
    expect(wrapper.find('.map-stub').exists()).toBe(true)
  })

  it('rider-location 200 + data:null:位置区提示「位置暂不可用」,整页仍就绪', async () => {
    const { wrapper } = await mountReady((call) =>
      call.url.endsWith('/track') ? okBody(trackResult([])) : okBody(null),
    )

    // 位置区(页头)显式提示「位置暂不可用」,地图位沿用同一句话
    expect(wrapper.find('[data-field="unavailable"]').text()).toBe('位置暂不可用')
    expect(wrapper.find('[data-field="map-empty"]').text()).toContain('位置暂不可用')
    // 整页不是错误态:显示的是「暂无轨迹」空态 + 位置提示,没有服务故障面板
    expect(wrapper.find('.data-state').attributes('data-state')).toBe('ready')
    expect(wrapper.find('.data-state__panel--error').exists()).toBe(false)
    expect(wrapper.find('.data-state__retry').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('服务暂时不可用')
    expect(wrapper.find('[data-field="trail-empty"]').exists()).toBe(true)
  })
})

describe('渲染层:缺参兜底', () => {
  it('缺 orderId 时呈现缺参面板,不拉轨迹也不拉位置,返回动作可点', async () => {
    const { controller, server } = controllerFor(defaultHandler, { orderId: '' })
    controller.onShow()
    await flushMicrotasks()

    const wrapper = mountView(controller)
    await nextTick()

    expect(wrapper.find('[data-state="missing-param"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('缺少订单参数')
    expect(server.urls).toHaveLength(0)

    await wrapper.find('.logistics__missing-action').trigger('click')
    expect(wrapper.emitted('back')).toHaveLength(1)
  })
})
