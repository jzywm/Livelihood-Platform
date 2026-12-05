/**
 * P-09 位置平移的视图接线(任务 3.4;spec「平移更新不重建」;design D3)。
 *
 * 只做一件事:盯住「骑手标记坐标」的变化,把**既有标记**用
 * `uni.createMapContext(mapId).translateMarker` 移到新坐标。
 * 地图实例、已绘轨迹数组都不在这里改动,所以位置更新不会重建地图或清空轨迹。
 *
 * 首次建立基线时**不发平移**:初始坐标由 `<map :markers>` 直接落位,
 * 之后的每一次变化才是「平移」。地图 API 缺失 / 抛错时静默降级(标记停在上一个位置),
 * 不影响页面其余部分。
 *
 * 为什么平移放在地图组件内部而不是页面里:小程序的 `createMapContext(mapId, this)` 是
 * **组件作用域**查找,WXML 节点属于哪个自定义组件,就得用哪个组件实例去拿上下文;
 * 页面拿不到子组件里的 `<map>`。因此 `LogisticsMap.vue` 在自己的 setup 里创建上下文并盯坐标。
 */

import { computed, getCurrentInstance, onUnmounted, watch } from 'vue'
import type { ComputedRef, WatchStopHandle } from 'vue'
import {
  TRACK_MAP_ID,
  resolveMapContext,
  toDeliveryMarkers,
  toIncludePoints,
  toRiderDropoffPolyline,
  toTrackPolyline,
  translateRiderMarker,
} from './map-marker'
import type { MapContextLike, MapLatLng, MapMarker, MapPolyline } from './map-marker'
import type { GeoPoint } from './logistics-data'

/** 平移器依赖:地图上下文来源(单测可注入桩,生产走 `uni.createMapContext`) */
export interface MarkerTranslatorOptions {
  readonly context?: () => MapContextLike | null
}

/** 平移器:无 Vue 生命周期依赖,便于单测直接调用 */
export interface MarkerTranslator {
  /** 同步一次坐标:首个坐标只记基线;之后坐标变了才平移 */
  readonly sync: (target: GeoPoint | null) => boolean
  /** 已成功请求过的平移次数(点验 / 单测用) */
  readonly translates: number
}

/**
 * 建立平移器。`context` 只在第一次需要平移时解析一次并缓存,
 * 避免每个位置帧都去拿一次地图上下文。
 */
export const createMarkerTranslator = (
  options: MarkerTranslatorOptions = {},
): MarkerTranslator => {
  const resolve = options.context ?? (() => resolveMapContext())
  let context: MapContextLike | null = null
  let last: GeoPoint | null = null
  let translates = 0

  const sync = (target: GeoPoint | null): boolean => {
    if (target === null) return false
    const previous = last
    last = target
    // 首个坐标是基线(由 markers 落位),只有「从旧坐标到新坐标」才需要平移
    if (previous === null) return false
    if (previous.lng === target.lng && previous.lat === target.lat) return false
    if (context === null) context = resolve()
    if (!translateRiderMarker(context, target)) return false
    translates += 1
    return true
  }

  return {
    sync,
    get translates() {
      return translates
    },
  }
}

/**
 * 组件内使用:按坐标变化平移既有标记,组件卸载时自动解绑。
 *
 * 传入的上下文解析器默认按 `uni.createMapContext(TRACK_MAP_ID, 当前组件实例)` 取,
 * 这样 `<map>` 即使位于自定义组件内也能被定位到(小程序的地图上下文是组件作用域)。
 */
export const useMarkerTranslator = (
  target: () => GeoPoint | null,
  options: MarkerTranslatorOptions = {},
): MarkerTranslator => {
  const instance = getCurrentInstance()
  const context =
    options.context ??
    (() => resolveMapContext(TRACK_MAP_ID, instance === null ? undefined : instance.proxy))
  const translator = createMarkerTranslator({ context })

  const stopWatch: WatchStopHandle = watch(target, (value) => translator.sync(value), {
    immediate: true,
  })

  onUnmounted(() => {
    stopWatch()
  })

  return translator
}

/** 三份地图入参的来源:都是「读当前值」的读取器(页面直接传 computed / ref 即可) */
export interface MapLayerSources {
  /** 骑手当前坐标;送达 / 尚未共享时为 null */
  readonly rider: () => GeoPoint | null
  /** 收货点坐标;契约 `dropoff` 缺失或送达后为 null */
  readonly dropoff: () => GeoPoint | null
  /** 已绘轨迹(只追加),没有点时为 `[]` */
  readonly trail: () => readonly GeoPoint[]
}

/** `<map>` 组件需要的三份入参(design D7;docs/design/12 §6.2) */
export interface MapLayers {
  readonly markers: ComputedRef<MapMarker[]>
  readonly polyline: ComputedRef<MapPolyline[]>
  readonly includePoints: ComputedRef<MapLatLng[]>
}

/**
 * 把「骑手 / 收货点 / 已绘轨迹」组合成地图组件的三份入参(任务 4.2,design D7)。
 *
 * 这里只做纯装配,不碰取数、轮询与生命周期:三份入参都是 `computed`,任一来源变化即重算,
 * 地图实例与已绘轨迹数组本身不被改动(「平移更新不重建」仍由 `useMarkerTranslator` 负责)。
 *
 * 收货点缺失(`dropoff` 为 null,含送达后服务端不再返回该字段的情况)时:
 * 标记只剩骑手、连线消失,`include-points` 退回「轨迹 + 单骑手」——即「送达即切断」在地图层的表现。
 */
export const useMapLayers = (sources: MapLayerSources): MapLayers => ({
  markers: computed(() => toDeliveryMarkers(sources.rider(), sources.dropoff())),
  polyline: computed(() => [
    ...toTrackPolyline(sources.trail()),
    ...toRiderDropoffPolyline(sources.rider(), sources.dropoff()),
  ]),
  includePoints: computed(() =>
    toIncludePoints(sources.rider(), sources.trail(), sources.dropoff()),
  ),
})