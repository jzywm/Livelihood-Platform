/**
 * P-09 地图入参组合式单测(任务 4.2;design D7)。
 *
 * 只覆盖 `useMapLayers`:把「骑手 / 收货点 / 已绘轨迹」装配成 `<map>` 的三份入参,
 * 且收货点缺失(含送达后)时退回「只画骑手 + 只留轨迹」。取数、轮询与 translateMarker
 * 不在这里断言(分别由 `use-logistics.spec.ts` 与 `LogisticsMap.spec.ts` 负责)。
 */

import { describe, expect, it } from 'vitest'
import { ref } from 'vue'
import { DROPOFF_MARKER_ID, RIDER_MARKER_ID } from './map-marker'
import type { GeoPoint } from './logistics-data'
import { useMapLayers } from './use-map-marker'

const riderSpot: GeoPoint = { lng: 114.512, lat: 38.043 }
const movedSpot: GeoPoint = { lng: 114.53, lat: 38.05 }
const dropoffSpot: GeoPoint = { lng: 114.6, lat: 38.1 }

const trail = ref<readonly GeoPoint[]>([
  { lng: 114.503, lat: 38.036 },
  { lng: 114.508, lat: 38.04 },
])
const rider = ref<GeoPoint | null>(riderSpot)
const dropoff = ref<GeoPoint | null>(dropoffSpot)

const layers = useMapLayers({
  rider: () => rider.value,
  dropoff: () => dropoff.value,
  trail: () => trail.value,
})

describe('useMapLayers:地图三份入参的装配', () => {
  it('配送中:两个 marker、轨迹线 + 骑手→收货点连线、视野含三个点', () => {
    rider.value = riderSpot
    dropoff.value = dropoffSpot

    expect(layers.markers.value.map((marker) => marker.id)).toEqual([
      RIDER_MARKER_ID,
      DROPOFF_MARKER_ID,
    ])
    expect(layers.polyline.value).toHaveLength(2)
    expect(layers.polyline.value[1]?.points).toEqual([
      { latitude: 38.043, longitude: 114.512 },
      { latitude: 38.1, longitude: 114.6 },
    ])
    expect(layers.includePoints.value).toHaveLength(4)
  })

  it('无收货点只画骑手:标记只剩骑手,折线只剩轨迹线', () => {
    rider.value = riderSpot
    dropoff.value = null

    expect(layers.markers.value).toEqual([
      { id: RIDER_MARKER_ID, latitude: 38.043, longitude: 114.512 },
    ])
    expect(layers.polyline.value).toHaveLength(1)
    expect(layers.includePoints.value).toHaveLength(3)
  })

  it('送达即切断:位置与收货点都不再返回时只剩已绘轨迹,不掉轨迹也不画空 marker', () => {
    rider.value = null
    dropoff.value = null

    expect(layers.markers.value).toEqual([])
    expect(layers.polyline.value).toHaveLength(1)
    expect(layers.includePoints.value).toHaveLength(trail.value.length)
  })

  it('随来源重算:骑手坐标变化后 marker 位置与连线终点同步更新,轨迹不受影响', () => {
    rider.value = riderSpot
    dropoff.value = dropoffSpot
    const trailBefore = layers.polyline.value[0]?.points

    rider.value = movedSpot

    expect(layers.markers.value[0]).toEqual({
      id: RIDER_MARKER_ID,
      latitude: 38.05,
      longitude: 114.53,
    })
    expect(layers.polyline.value[1]?.points[0]).toEqual({
      latitude: 38.05,
      longitude: 114.53,
    })
    // 轨迹线不因位置更新而改写(「平移更新不重建」)
    expect(layers.polyline.value[0]?.points).toEqual(trailBefore)
  })
})