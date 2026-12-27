/**
 * P-09 地图承载层(任务 3.4;spec「平移更新不重建」;design D3;docs/design/12-实时物流方案.md §6.2)。
 *
 * 口径全部取自设计文档,不自拟数值:
 * - 地图实例 id:`trackMap`(§6.1 的 `<map id="trackMap">`、§6.2 的 `createMapContext('trackMap')`);
 * - 位置更新:`uni.createMapContext(id).translateMarker({ markerId, destination:{latitude,longitude},
 *   duration, autoRotate })`,**不直接改 markers 坐标硬跳**(§6.2 的坑);
 * - 轨迹线:`polyline: [{ points, color:'#1677ffCC', width: 6, arrowLine: true }]`(§6.2);
 * - 视野:`include-points`,**不手算缩放级别**(§6.2)。
 *
 * 本文件只做「业务坐标 → 地图组件入参」与地图上下文解析,不取数、不管轮询;
 * 地图 API 的失败一律吞掉(标记停在上一个位置,不影响页面其余部分)。
 */

import type { GeoPoint } from './logistics-data'
import { tryRuntime } from '../../runtime/uni'

/** 地图组件实例 id:与 `createMapContext` 的参数必须同一个值(§6.1 / §6.2) */
export const TRACK_MAP_ID = 'trackMap'

/** 骑手标记的 markerId:`translateMarker` 靠它指定要移动的既有标记 */
export const RIDER_MARKER_ID = 1

/**
 * 收货点标记的 markerId(design D7:骑手 marker + 收货点 marker)。
 *
 * 固定成与骑手不同的常量:`translateMarker` 只针对骑手,收货点是**不移动**的静态标记;
 * 每次重算 markers 时 id 稳定,小程序才不会把它当新标记重建。
 */
export const DROPOFF_MARKER_ID = 2

/** 平移时长(§6.2 的 `duration: 1800`) */
export const TRANSLATE_DURATION_MS = 1800

/** 轨迹线颜色与线宽(§6.2 的 `color:'#1677ffCC'`, `width: 6`) */
export const TRACK_POLYLINE_COLOR = '#1677ffCC'
export const TRACK_POLYLINE_WIDTH = 6

/** 地图组件的经纬度入参:`latitude` / `longitude` 是小程序地图的字段名 */
export interface MapLatLng {
  readonly latitude: number
  readonly longitude: number
}

/** 地图标记(只声明本页用到的字段;图标用平台默认标记,不引入图片资源) */
export interface MapMarker {
  readonly id: number
  readonly latitude: number
  readonly longitude: number
}

/** 地图折线(§6.2 的三项样式 + 点序列) */
export interface MapPolyline {
  readonly points: readonly MapLatLng[]
  readonly color: string
  readonly width: number
  readonly arrowLine: boolean
}

/** `translateMarker` 的入参(与小程序 `MapContext.translateMarker` 同形的最小集) */
export interface TranslateMarkerOptions {
  readonly markerId: number
  readonly destination: MapLatLng
  readonly duration: number
  readonly autoRotate: boolean
}

/** 地图上下文:只需要 `translateMarker` 一个能力,便于单测注入桩 */
export interface MapContextLike {
  translateMarker: (options: TranslateMarkerOptions) => void
}

/** 业务坐标 → 地图坐标(唯一一处 lng/lat → longitude/latitude 换算) */
export const toMapLatLng = (point: GeoPoint): MapLatLng => ({
  latitude: point.lat,
  longitude: point.lng,
})

/** 骑手标记:没有已知位置时不放标记(返回空数组,不猜坐标) */
export const toRiderMarkers = (target: GeoPoint | null): MapMarker[] =>
  target === null
    ? []
    : [{ id: RIDER_MARKER_ID, latitude: target.lat, longitude: target.lng }]

/**
 * 收货点标记:契约 `RiderRealtimeLocation.dropoff` 缺失(或历史脏数据坐标为空)时不放标记,
 * 与骑手位置同样「不猜坐标」。送达后服务端不再返回 `dropoff`,这里自然返回空数组。
 */
export const toDropoffMarker = (dropoff: GeoPoint | null): MapMarker[] =>
  dropoff === null
    ? []
    : [{ id: DROPOFF_MARKER_ID, latitude: dropoff.lat, longitude: dropoff.lng }]

/**
 * 地图上的全部标记:骑手在前、收货点在后(design D7「两个 marker」)。
 *
 * 两端各自缺失时只放存在的那个;都缺失时返回空数组(页面据此显示空态,而不是画空白地图)。
 * 收货点与骑手坐标完全重合时两个标记都保留:id 不同,`translateMarker` 仍只动骑手标记。
 */
export const toDeliveryMarkers = (
  rider: GeoPoint | null,
  dropoff: GeoPoint | null,
): MapMarker[] => [...toRiderMarkers(rider), ...toDropoffMarker(dropoff)]

/**
 * 「骑手 -> 收货点」连线(design D7)。点序固定为骑手在前、收货点在后,
 * 配合 `arrowLine` 指出方向;任一端缺失返回空数组(不画半截线)。
 *
 * 样式未在 design 里单独规定,这里**复用轨迹线**的常量,不自拟新的颜色 / 线宽。
 */
export const toRiderDropoffPolyline = (
  rider: GeoPoint | null,
  dropoff: GeoPoint | null,
): MapPolyline[] =>
  rider === null || dropoff === null
    ? []
    : [
        {
          points: [toMapLatLng(rider), toMapLatLng(dropoff)],
          color: TRACK_POLYLINE_COLOR,
          width: TRACK_POLYLINE_WIDTH,
          arrowLine: true,
        },
      ]

/**
 * 已绘轨迹 → 折线。少于两个点画不出线段,返回空数组(单点由页面文案承载),
 * 但**已绘点本身仍在页面轨迹数组里**,不会因为画不出线而丢点。
 */
export const toTrackPolyline = (points: readonly GeoPoint[]): MapPolyline[] =>
  points.length < 2
    ? []
    : [
        {
          points: points.map(toMapLatLng),
          color: TRACK_POLYLINE_COLOR,
          width: TRACK_POLYLINE_WIDTH,
          arrowLine: true,
        },
      ]

/**
 * 视野自适应:把标记与已绘轨迹一起交给 `include-points`(§6.2:不手算缩放)。
 *
 * `dropoff` 是本变更(design D7)新增的可选参数:给了就一并纳入视野,让新增的收货点标记
 * 不会跑到视野外;不给(或为 null)时行为与旧调用完全一致,收货点缺失即退回「轨迹 + 单骑手」。
 * 骑手与收货点坐标完全重合时只保留一个点,不把同一点塞两次。
 */
export const toIncludePoints = (
  target: GeoPoint | null,
  trail: readonly GeoPoint[],
  dropoff: GeoPoint | null = null,
): MapLatLng[] => {
  const points = trail.map(toMapLatLng)
  if (target !== null) points.push(toMapLatLng(target))
  if (dropoff === null) return points
  const coincident = target !== null && target.lng === dropoff.lng && target.lat === dropoff.lat
  if (!coincident) points.push(toMapLatLng(dropoff))
  return points
}

/** 一次平移请求:标记沿已有实例移向新坐标(不重建地图、不重建标记) */
export const toTranslateRequest = (target: GeoPoint): TranslateMarkerOptions => ({
  markerId: RIDER_MARKER_ID,
  destination: toMapLatLng(target),
  duration: TRANSLATE_DURATION_MS,
  autoRotate: true,
})

/** 小程序运行时里本页用到的那一小块 `uni`(jsdom / H5 下可能没有) */
interface MapCapableRuntime {
  createMapContext?: (mapId: string, component?: unknown) => unknown
}

/**
 * 解析地图上下文。没有 `uni`(或没有 `createMapContext`,如 H5 / 单测)时返回 null,
 * 调用方退化为「只更新 markers 数据」——页面不因此报错。
 *
 * `component` 传当前自定义组件实例:`<map>` 位于组件内时,小程序按组件作用域查找,
 * 不传实例会拿不到上下文(`resolveMapContext` 在 `LogisticsMap.vue` 里带上 `instance.proxy`)。
 */
export const resolveMapContext = (
  mapId: string = TRACK_MAP_ID,
  component?: unknown,
): MapContextLike | null => {
  const runtime = tryRuntime<MapCapableRuntime>('pages/logistics/map-marker')
  const factory = runtime?.createMapContext
  if (typeof factory !== 'function') return null
  try {
    const context = factory(mapId, component) as Partial<MapContextLike> | null | undefined
    if (context === null || context === undefined) return null
    if (typeof context.translateMarker !== 'function') return null
    return context as MapContextLike
  } catch {
    return null
  }
}

/**
 * 请求把骑手标记平移到新坐标。返回是否真的调到了 `translateMarker`:
 * 调用失败 / 无上下文都返回 false,由调用方决定是否忽略(本页忽略,保留上一位置)。
 */
export const translateRiderMarker = (
  context: MapContextLike | null,
  target: GeoPoint,
): boolean => {
  if (context === null) return false
  try {
    context.translateMarker(toTranslateRequest(target))
    return true
  } catch {
    return false
  }
}
