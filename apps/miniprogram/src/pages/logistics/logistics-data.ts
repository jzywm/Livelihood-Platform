/**
 * P-09 实时物流页的数据面(任务 3.5;spec「实时物流页」;R8:逻辑落在 `.ts`,`.vue` 只装配)。
 *
 * 契约唯一来源:`services/delivery/docs/openapi.yaml`
 * - `GET /delivery/orders/{orderId}/rider-location` → `RiderRealtimeLocation`
 *   (`orderId` / `lng` / `lat` / `updatedAt` 必填,`riderName` / `vehicleType` 可选);
 * - 该 path 的 422 响应:code 3007,`data.reason=LOCATION_NOT_VISIBLE`(非配送中不可见实时位置)。
 *
 * **契约没有 `status` / `orderStatus` / `ts` 字段**,所以送达终态不能靠前端自造状态字段判断:
 * 服务端在订单送达(或取消)后拒绝再返回位置,前端据此(3007)停止轮询并显示
 * 「配送完成,位置已停止共享」。这与契约「配送中授权、送达即切断」的口径一致。
 *
 * 本文件只做「契约类型 → 展示视图」、纯几何换算与路径拼接,不引入契约外字段。
 */

import { ApiError } from '@minsheng/api-client'
import type { delivery } from '@minsheng/api-client/src/generated'
import { request } from '../../request'
import type { RequestOptions } from '../../request'
import type { RawQuery } from '../../router'

/** 契约出参:骑手实时位置(`RiderRealtimeLocation`) */
export type RiderRealtimeLocation = delivery.components['schemas']['RiderRealtimeLocation']

/** 契约枚举:车型(E_BIKE 电动车 / CAR 汽车) */
export type VehicleType = delivery.components['schemas']['VehicleType']

/** 业务 path 模板(与 docs/02 §十 一致;实际请求把 `{orderId}` 换成订单号) */
export const RIDER_LOCATION_PATH = '/delivery/orders/{orderId}/rider-location'

/** 拼接真实请求路径(路径参数只在这里替换一次,页面不硬编码服务前缀) */
export const riderLocationPath = (orderId: string): string =>
  `/delivery/orders/${orderId}/rider-location`

/** 请求注入点:生产走统一请求层,单测注入假函数 */
export type LogisticsRequest = <T>(path: string, options?: RequestOptions) => Promise<T>

/** 取数依赖:只暴露一个可注入的 `request` */
export interface LogisticsDataDeps {
  readonly request?: LogisticsRequest
}

const resolveRequest = (deps: LogisticsDataDeps): LogisticsRequest => deps.request ?? request

/* ────────────────────────── 展示视图(字段全部来自契约) ────────────────────────── */

/** 骑手位置展示视图:数值取契约字段,字符串只做格式化 */
export interface RiderPositionView {
  readonly orderId: string
  /** 骑手姓名(脱敏);契约可缺省,缺省时为空串,由页面决定是否展示 */
  readonly riderName: string
  /** 车型中文;契约可缺省,缺省时为空串 */
  readonly vehicleLabel: string
  readonly lng: number
  readonly lat: number
  /** 位置更新时间(ISO 8601,契约字段原值) */
  readonly updatedAt: string
  /** 经纬度展示文案(仅格式化,不新增字段) */
  readonly coordinateText: string
  /** 位置更新时间的本地时分秒展示 */
  readonly updatedAtText: string
}

const VEHICLE_TYPE_LABELS = {
  E_BIKE: '电动车',
  CAR: '汽车',
} as const satisfies Record<VehicleType, string>

/** 车型枚举 → 中文;契约缺省时不猜车型,返回空串 */
export const vehicleTypeLabel = (type: VehicleType | undefined): string =>
  type === undefined ? '' : VEHICLE_TYPE_LABELS[type]

/** 本地时分秒;非法时间原样返回,不伪造一个「现在」 */
export const formatUpdatedAt = (iso: string): string => {
  const time = Date.parse(iso)
  if (!Number.isFinite(time)) return iso
  const date = new Date(time)
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

/** 契约位置 → 展示视图 */
export const toPositionView = (location: RiderRealtimeLocation): RiderPositionView => ({
  orderId: location.orderId,
  riderName: location.riderName ?? '',
  vehicleLabel: vehicleTypeLabel(location.vehicleType),
  lng: location.lng,
  lat: location.lat,
  updatedAt: location.updatedAt,
  coordinateText: `经度 ${location.lng.toFixed(5)} · 纬度 ${location.lat.toFixed(5)}`,
  updatedAtText: formatUpdatedAt(location.updatedAt),
})

/* ────────────────────────── 「更新于 x 秒前」 ────────────────────────── */

/** 距位置更新时间已过的整秒数;未来时间与非法时间都按 0 处理,不显示负数 */
export const secondsSince = (iso: string, now: number): number => {
  const at = Date.parse(iso)
  if (!Number.isFinite(at)) return 0
  return Math.max(0, Math.floor((now - at) / 1000))
}

/** 断流时保留最后位置用的文案(spec:「更新于 x 秒前」) */
export const formatUpdatedAgo = (seconds: number): string => `更新于 ${seconds} 秒前`

/* ────────────────────────── 位置平移的示意坐标 ────────────────────────── */

/** 地球坐标(只取本页需要的两个契约字段) */
export interface GeoPoint {
  readonly lng: number
  readonly lat: number
}

/** 示意地图容器内的百分比坐标(原点在左上) */
export interface MarkerPoint {
  readonly xPercent: number
  readonly yPercent: number
}

/** 每 0.001 经度/纬度约平移 3% 容器宽度:小范围移动即可看见,又不会一步跨出画面 */
export const MARKER_PERCENT_PER_DEGREE = 3000

const MARKER_CENTER_PERCENT = 50
const MARKER_MIN_PERCENT = 12
const MARKER_MAX_PERCENT = 88

const clampPercent = (value: number): number =>
  Math.min(MARKER_MAX_PERCENT, Math.max(MARKER_MIN_PERCENT, Math.round(value * 100) / 100))

/**
 * 以首个位置为原点,把新位置换算成容器内的平移百分比。
 * 经度向东 → x 增大;纬度向北 → y 减小(屏幕坐标向下为正)。
 * 返回的是**新坐标**,调用方只更新标记的 left/top,不重建地图容器。
 */
export const toMarkerPoint = (origin: GeoPoint, target: GeoPoint): MarkerPoint => ({
  xPercent: clampPercent(
    MARKER_CENTER_PERCENT + (target.lng - origin.lng) * MARKER_PERCENT_PER_DEGREE,
  ),
  yPercent: clampPercent(
    MARKER_CENTER_PERCENT - (target.lat - origin.lat) * MARKER_PERCENT_PER_DEGREE,
  ),
})

/** 示意轨迹点:位置 + 平移坐标 + 标记键(历史点只追加、不覆盖) */
export interface TrailPoint extends MarkerPoint {
  readonly key: string
  readonly lng: number
  readonly lat: number
  readonly updatedAt: string
}

/** 示意层最多保留的轨迹点:只影响画面密度,不改变「最后位置」语义 */
export const TRAIL_LIMIT = 20

/* ────────────────────────── 页面文案与节奏 ────────────────────────── */

/** 送达终态文案(spec 原文,逐字一致) */
export const DELIVERED_NOTICE = '配送完成，位置已停止共享'

/** 断流提示:表示保留的是最后位置,不是当前没有位置 */
export const STALE_NOTICE = '位置更新中断，已保留最后位置'

/** 轮询间隔:docs/02 §十 的「2s 轮询」 */
export const POLL_INTERVAL_MS = 2000

/** 「更新于 x 秒前」的刷新间隔 */
export const ELAPSED_TICK_MS = 1000

/** 示意地图容器的稳定标识:更新位置时不得重建容器 */
export const MAP_LAYER_ID = 'logistics-map-layer'

/** 断流判据:契约 422 + code 3007(`LOCATION_NOT_VISIBLE`,非配送中不可见实时位置) */
export const LOCATION_CUT_OFF_CODE = 3007

/** 位置是否已被服务端切断(送达终态信号);只认契约里的业务码,不做文案匹配 */
export const isLocationCutOff = (error: unknown): boolean =>
  error instanceof ApiError && error.code === LOCATION_CUT_OFF_CODE

/* ────────────────────────── query 解析 ────────────────────────── */

/** 读一个非空字符串参数;数字按十进制字符串收,其余类型视为未提供 */
export const readOrderId = (raw: RawQuery = {}): string => {
  const value = raw.orderId
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return ''
}

/* ────────────────────────── 取数 ────────────────────────── */

/** 获取骑手实时位置;失败原样抛出,由状态机按 `describeRequestError` 分流 */
export const fetchRiderLocation = async (
  orderId: string,
  deps: LogisticsDataDeps = {},
): Promise<RiderRealtimeLocation> =>
  resolveRequest(deps)<RiderRealtimeLocation>(riderLocationPath(orderId))
