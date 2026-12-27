/**
 * P-09 地图承载层单测(任务 3.4 / 4.2;design D7 / docs/design/12 §6.2)。
 *
 * 覆盖:业务坐标 → 地图坐标、marker / polyline / include-points 的入参、
 * translateMarker 请求的三个固定参数(§6.2)、「没有 uni 时降级不报错」,
 * 以及任务 4.2 新增的「收货点 marker + 骑手→收货点连线」「无收货点只画骑手」。
 */

import { afterEach, describe, expect, it } from 'vitest'
import {
  DROPOFF_MARKER_ID,
  RIDER_MARKER_ID,
  TRACK_MAP_ID,
  TRACK_POLYLINE_COLOR,
  TRACK_POLYLINE_WIDTH,
  TRANSLATE_DURATION_MS,
  resolveMapContext,
  toDeliveryMarkers,
  toDropoffMarker,
  toIncludePoints,
  toMapLatLng,
  toRiderDropoffPolyline,
  toRiderMarkers,
  toTrackPolyline,
  toTranslateRequest,
  translateRiderMarker,
} from './map-marker'
import type { TranslateMarkerOptions } from './map-marker'
import type { GeoPoint } from './logistics-data'
import { resetRuntimeForTest, setRuntimeForTest } from '../../runtime/uni'

const points: readonly GeoPoint[] = [
  { lng: 114.503, lat: 38.036 },
  { lng: 114.506, lat: 38.038 },
  { lng: 114.511, lat: 38.042 },
]

afterEach(() => {
  resetRuntimeForTest()
})

describe('业务坐标 → 地图入参', () => {
  it('地图实例 id 与 translateMarker 的时长 / 折线样式取自设计文档', () => {
    expect(TRACK_MAP_ID).toBe('trackMap')
    expect(RIDER_MARKER_ID).toBe(1)
    expect(TRANSLATE_DURATION_MS).toBe(1800)
    expect(TRACK_POLYLINE_COLOR).toBe('#1677ffCC')
    expect(TRACK_POLYLINE_WIDTH).toBe(6)
  })

  it('经纬度只换字段名:lng/lat → longitude/latitude', () => {
    expect(toMapLatLng({ lng: 114.5, lat: 38.04 })).toEqual({
      latitude: 38.04,
      longitude: 114.5,
    })
  })

  it('没有已知位置时不放标记;有位置时只放一个骑手标记', () => {
    expect(toRiderMarkers(null)).toEqual([])
    expect(toRiderMarkers({ lng: 114.5, lat: 38.04 })).toEqual([
      { id: 1, latitude: 38.04, longitude: 114.5 },
    ])
  })

  it('轨迹点少于两个画不出线段:返回空数组而不是猜一条线', () => {
    expect(toTrackPolyline([])).toEqual([])
    expect(toTrackPolyline([points[0] as GeoPoint])).toEqual([])
  })

  it('轨迹折线按已绘顺序给出全部点,样式取 §6.2', () => {
    const polyline = toTrackPolyline(points)

    expect(polyline).toHaveLength(1)
    expect(polyline[0]?.color).toBe('#1677ffCC')
    expect(polyline[0]?.width).toBe(6)
    expect(polyline[0]?.arrowLine).toBe(true)
    expect(polyline[0]?.points).toEqual([
      { latitude: 38.036, longitude: 114.503 },
      { latitude: 38.038, longitude: 114.506 },
      { latitude: 38.042, longitude: 114.511 },
    ])
  })

  it('include-points = 已绘轨迹 + 当前标记(视野自适应,不手算缩放)', () => {
    expect(toIncludePoints({ lng: 114.512, lat: 38.043 }, points)).toHaveLength(4)
    expect(toIncludePoints(null, points)).toHaveLength(3)
    expect(toIncludePoints({ lng: 114.512, lat: 38.043 }, [])).toEqual([
      { latitude: 38.043, longitude: 114.512 },
    ])
  })

  it('平移请求固定 markerId / duration / autoRotate,目标坐标为标记新位置', () => {
    expect(toTranslateRequest({ lng: 114.512, lat: 38.043 })).toEqual({
      markerId: 1,
      destination: { latitude: 38.043, longitude: 114.512 },
      duration: 1800,
      autoRotate: true,
    })
  })
})

describe('收货点标记与骑手 -> 收货点连线(任务 4.2;design D7)', () => {
  const rider: GeoPoint = { lng: 114.512, lat: 38.043 }
  const dropoff: GeoPoint = { lng: 114.6, lat: 38.1 }

  it('两个 marker + 一条线:骑手与收货点各落一个标记,并连一条骑手→收货点的线', () => {
    // markerId 固定且互不相同:translateMarker 只认骑手那一个
    expect(DROPOFF_MARKER_ID).toBe(2)
    expect(DROPOFF_MARKER_ID).not.toBe(RIDER_MARKER_ID)

    expect(toDeliveryMarkers(rider, dropoff)).toEqual([
      { id: 1, latitude: 38.043, longitude: 114.512 },
      { id: 2, latitude: 38.1, longitude: 114.6 },
    ])

    const line = toRiderDropoffPolyline(rider, dropoff)
    expect(line).toHaveLength(1)
    // 点序 = 骑手在前、收货点在后,arrowLine 由它指出方向
    expect(line[0]?.points).toEqual([
      { latitude: 38.043, longitude: 114.512 },
      { latitude: 38.1, longitude: 114.6 },
    ])
    expect(line[0]?.color).toBe(TRACK_POLYLINE_COLOR)
    expect(line[0]?.width).toBe(TRACK_POLYLINE_WIDTH)
    expect(line[0]?.arrowLine).toBe(true)
  })

  it('无收货点只画骑手:markers 只有一个,连线为空(不画半截线)', () => {
    expect(toDropoffMarker(null)).toEqual([])
    expect(toDeliveryMarkers(rider, null)).toHaveLength(1)
    expect(toDeliveryMarkers(rider, null)).toEqual(toRiderMarkers(rider))
    expect(toRiderDropoffPolyline(rider, null)).toEqual([])
  })

  it('骑手位置缺失时只画收货点,连线同样为空', () => {
    expect(toDeliveryMarkers(null, dropoff)).toEqual([
      { id: 2, latitude: 38.1, longitude: 114.6 },
    ])
    expect(toRiderDropoffPolyline(null, dropoff)).toEqual([])
    expect(toDeliveryMarkers(null, null)).toEqual([])
  })

  it('两点重合:include-points 不重复返回同一点,标记仍按两个 id 各落一个', () => {
    const sameSpot: GeoPoint = { lng: 114.512, lat: 38.043 }

    expect(toIncludePoints(rider, [], sameSpot)).toEqual([
      { latitude: 38.043, longitude: 114.512 },
    ])
    // 有轨迹时轨迹点照旧全保留,只去掉「骑手 / 收货点」这一对重复点
    expect(toIncludePoints(rider, points, sameSpot)).toHaveLength(points.length + 1)
    expect(toDeliveryMarkers(rider, sameSpot)).toHaveLength(2)
  })

  it('收货点缺失时 toIncludePoints 只有骑手一点', () => {
    expect(toIncludePoints(rider, [], null)).toEqual([
      { latitude: 38.043, longitude: 114.512 },
    ])
    // 不传第三个参数 = 旧调用口径,行为与 3.4 完全一致
    expect(toIncludePoints(rider, [])).toEqual([{ latitude: 38.043, longitude: 114.512 }])
  })

  it('配送中:include-points 同时包含骑手与收货点,不因新增 marker 而丢视野', () => {
    const include = toIncludePoints(rider, points, dropoff)

    expect(include).toHaveLength(points.length + 2)
    expect(include).toContainEqual({ latitude: 38.043, longitude: 114.512 })
    expect(include).toContainEqual({ latitude: 38.1, longitude: 114.6 })
  })

  it('送达即切断:收货点缺席时收货点标记与连线一并消失,骑手标记与已绘轨迹不受影响', () => {
    expect(toDeliveryMarkers(null, null)).toEqual([])
    expect(toRiderDropoffPolyline(null, null)).toEqual([])
    // 已绘轨迹仍在:送达只切位置与收货点,不清空轨迹
    expect(toTrackPolyline(points)).toHaveLength(1)
    expect(toIncludePoints(null, points, null)).toHaveLength(points.length)
  })
})

describe('地图上下文解析与平移调用', () => {
  it('没有 uni / 没有 createMapContext 时返回 null,平移返回 false(不抛错)', () => {
    expect(resolveMapContext()).toBeNull()
    expect(translateRiderMarker(null, { lng: 114.5, lat: 38.04 })).toBe(false)
  })

  it('有 uni.createMapContext 时按实例 id 解析,并调用 translateMarker', () => {
    const calls: TranslateMarkerOptions[] = []
    const mapIds: string[] = []
    setRuntimeForTest({
      createMapContext: (mapId: string) => {
        mapIds.push(mapId)
        return { translateMarker: (options: TranslateMarkerOptions) => calls.push(options) }
      },
    })

    const context = resolveMapContext()
    expect(mapIds).toEqual(['trackMap'])
    expect(translateRiderMarker(context, { lng: 114.512, lat: 38.043 })).toBe(true)
    expect(calls).toEqual([
      {
        markerId: 1,
        destination: { latitude: 38.043, longitude: 114.512 },
        duration: 1800,
        autoRotate: true,
      },
    ])
  })

  it('地图 API 抛错时按 false 处理,页面不因此崩', () => {
    setRuntimeForTest({
      createMapContext: () => ({
        translateMarker: () => {
          throw new Error('map not ready')
        },
      }),
    })

    expect(translateRiderMarker(resolveMapContext(), { lng: 114.5, lat: 38.04 })).toBe(false)
  })
})
