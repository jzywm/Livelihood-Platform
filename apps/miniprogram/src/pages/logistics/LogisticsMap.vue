<template>
  <map
    id="trackMap"
    class="logistics-map"
    :markers="markers"
    :polyline="polyline"
    :include-points="includePoints"
  />
</template>

<script setup lang="ts">
/**
 * P-09 的地图组件(任务 3.4;design D3 / docs/design/12 §6.2)。
 *
 * 两件事:
 * 1. 渲染原生 `<map>`:实例 id 固定 `trackMap`,与 `uni.createMapContext('trackMap')` 同一个值;
 *    标记 / 折线 / 视野都由父层按契约坐标算好传进来,本组件不取数、不改坐标;
 * 2. 位置更新只调用 `translateMarker` 平移既有标记 —— 不重建地图、不改 markers 数据来源。
 *
 * 为什么平移在这里而不是页面里:小程序的 `createMapContext` 是组件作用域查找,
 * `<map>` 在本组件内,就必须用本组件实例去拿上下文(见 `use-map-marker.ts`)。
 *
 * 单独成组件还带来一个测试便利:jsdom 里 `<map>` 是 HTML 原生标签、无法按组件桩替换,
 * 页面单测因此可以用桩地图断言「markers 坐标变化、实例 id 与 polyline 轨迹不变」。
 */
import type { GeoPoint } from './logistics-data'
import type { MapLatLng, MapMarker, MapPolyline } from './map-marker'
import { useMarkerTranslator } from './use-map-marker'

const props = defineProps<{
  readonly markers: readonly MapMarker[]
  readonly polyline: readonly MapPolyline[]
  readonly includePoints: readonly MapLatLng[]
  /** 骑手标记目标坐标;变化时把既有标记平移过去 */
  readonly target: GeoPoint | null
}>()

useMarkerTranslator(() => props.target)
</script>

<style scoped>
.logistics-map {
  width: 100%;
  height: 520rpx;
  border-radius: 24rpx;
}
</style>