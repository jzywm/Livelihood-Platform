/**
 * P-09 实时物流页的数据面(任务 3.3 / 3.5;spec「实时物流页」;R8:逻辑落在 `.ts`,`.vue` 只装配)。
 *
 * 契约唯一来源:`services/delivery/docs/openapi.yaml`
 * - `GET /delivery/orders/{orderId}/track` → `TrackResult`
 *   (`orderId` / `points` 必填,点字段 `lng` / `lat` / `at` 必填、`hash` 可选;
 *   `hash` / `chainHead` / `chainTail` / `nextCursor` / `hasMore` 可选);
 *   历史轨迹**进入时只拉一次**(spec / design D3),本页不跟随 `nextCursor` 再拉分段。
 * - `GET /delivery/orders/{orderId}/rider-location` → `RiderRealtimeLocation`
 *   (`orderId` / `lng` / `lat` / `updatedAt` 必填,`riderName` / `vehicleType` 可选,
 *   `dropoff` / `distanceMeters` 可选且仅配送中返回);
 * - 该 path 的 422 响应:code 3007,`data.reason=LOCATION_NOT_VISIBLE`(非配送中不可见实时位置)。
 *
 * **契约没有 `status` / `orderStatus` / `ts` 字段**,所以终态不能靠前端自造状态字段判断:
 * 服务端在订单送达**或取消**后拒绝再返回位置,前端据此(3007)停止轮询并显示
 * 「本单已结束,位置已停止共享」。这与契约「配送中授权、送达即切断」的口径一致。
 *
 * **文案为何取中性**:取消与送达共用同一 `422 + 3007`(`LOCATION_NOT_VISIBLE`)闸门,客户端
 * 不区分两者,因此终态文案不得写死「配送完成」(对已取消的订单不成立)。
 *
 * 本文件只做「契约类型 → 展示视图」、时间展示(委托 `@minsheng/shared` 的东八区统一口径)与路径拼接,
 * 不引入契约外字段,
 * 也不自算平面坐标(坐标口径由 `map-marker.ts` 交给小程序地图组件)。
 *
 * 取数口径(implement-delivery-realtime 8.2):进入时调一次 `getOrdersTrack`、轮询
 * `getOrdersRiderLocation`,两者都是 `@minsheng/api-client` 里**既有**的端点函数(本期不新增端点),
 * 不再经过演示通道,也不依赖任何演示数据构建器。`riderName` 在本期服务侧不返回(D3),
 * 因此视图按缺省处理(空串),页面据此显示缺省文案而不是占位假名。
 */

import { formatDateTimeMinute } from '@minsheng/shared'
import { ApiError, delivery as deliveryApi } from '@minsheng/api-client'
import type { delivery } from '@minsheng/api-client'
import type { RawQuery } from '../../router'

/** 契约出参:骑手实时位置(`RiderRealtimeLocation`) */
export type RiderRealtimeLocation = delivery.components['schemas']['RiderRealtimeLocation']

/** 契约枚举:车型(E_BIKE 电动车 / CAR 汽车) */
export type VehicleType = delivery.components['schemas']['VehicleType']

/** 契约出参:历史轨迹(`TrackResult`) */
export type TrackResult = delivery.components['schemas']['TrackResult']

/** 契约出参:单个轨迹点(`TrackPoint`) */
export type TrackPoint = delivery.components['schemas']['TrackPoint']

/** 业务 path 模板(与 docs/02 §十 一致;实际请求把 `{orderId}` 换成订单号) */
export const RIDER_LOCATION_PATH = '/delivery/orders/{orderId}/rider-location'

/** 历史轨迹的 path 模板(同一契约来源,同样只在这里替换路径参数) */
export const TRACK_PATH = '/delivery/orders/{orderId}/track'

/** 拼接真实请求路径(路径参数只在这里替换一次,页面不硬编码服务前缀) */
export const riderLocationPath = (orderId: string): string =>
  `/delivery/orders/${orderId}/rider-location`

/** 拼接历史轨迹请求路径(首次进入拉一次,不带 `cursor` / `limit`) */
export const trackPath = (orderId: string): string => `/delivery/orders/${orderId}/track`



/* ────────────────────────── 展示视图(字段全部来自契约) ────────────────────────── */

/** 收货点展示视图:与契约 `dropoff` 同形(`detail` / `lng` / `lat`),不增不减、不做权限判断 */
export interface DropoffPoint {
  readonly detail: string
  readonly lng: number
  readonly lat: number
}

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
  /** 收货点(契约 `dropoff` 原样透传);缺失或为 `null` 时为 null,由视图决定不渲染 */
  readonly dropoff: DropoffPoint | null
  /** 骑手到收货点的直线距离文案(如 `123 m` / `1.2 km`);无距离时为 null,由视图决定不渲染 */
  readonly distanceText: string | null
  /** 距离对应的 ETA 文案(如 `预计 6 分钟（直线估算）`);无距离时为 null */
  readonly etaText: string | null
  /**
   * 位置更新时间的展示文案 `YYYY-MM-DD HH:mm`(东八区)。
   * 与订单、商品、我的共用 `@minsheng/shared` 的同一口径,保证同一时间跨页一致(design D2)。
   */
  readonly updatedAtText: string
}

/** 距离单位换算(契约 `distanceMeters` 为米) */
const METERS_PER_KM = 1000

/** ETA 估算速度(design D4:电动车保守速度 15 km/h,不区分车型、不接路况) */
const ESTIMATED_SPEED_KM_PER_H = 15

const VEHICLE_TYPE_LABELS = {
  E_BIKE: '电动车',
  CAR: '汽车',
} as const satisfies Record<VehicleType, string>

/** 车型枚举 → 中文;契约缺省时不猜车型,返回空串 */
export const vehicleTypeLabel = (type: VehicleType | undefined): string =>
  type === undefined ? '' : VEHICLE_TYPE_LABELS[type]

/** 契约 `dropoff` → 展示视图;缺失 / null 时不臆造,返回 null(权限由服务端 403/422 保证) */
export const toDropoffView = (
  dropoff: RiderRealtimeLocation['dropoff'],
): DropoffPoint | null =>
  dropoff === undefined || dropoff === null
    ? null
    : { detail: dropoff.detail, lng: dropoff.lng, lat: dropoff.lat }

/**
 * 骑手到收货点的直线距离文案(spec「收货点与距离展示」/ design D4)。
 *
 * - 距离缺失(`null` / `undefined`)或非法(负数 / 非有限数)→ `null`,由视图决定不渲染;
 * - `< 1000 m` → 整数米,如 `123 m`;
 * - `>= 1000 m` → 保留一位小数的千米,如 `1.2 km`(四舍五入到 0.1 km)。
 *
 * 只消费服务端算好的 `distanceMeters`,不在端侧重算 Haversine(design D2)。
 */
export const formatDistance = (distanceMeters: number | null | undefined): string | null => {
  if (distanceMeters === null || distanceMeters === undefined) return null
  if (!Number.isFinite(distanceMeters) || distanceMeters < 0) return null
  const meters = Math.round(distanceMeters)
  if (meters < METERS_PER_KM) return `${meters} m`
  const kilometers = Math.round(meters / 100) / 10
  return `${kilometers.toFixed(1)} km`
}

/**
 * 直线 ETA 的分钟数:`ceil(distance / (15 km/h))`,最少 1 分钟(design D4)。
 *
 * 距离缺失或非法时为 `null`,与 `formatDistance` 的 null 口径保持一致。
 */
export const estimateEtaMinutes = (
  distanceMeters: number | null | undefined,
): number | null => {
  if (distanceMeters === null || distanceMeters === undefined) return null
  if (!Number.isFinite(distanceMeters) || distanceMeters < 0) return null
  const minutes = (distanceMeters / METERS_PER_KM / ESTIMATED_SPEED_KM_PER_H) * 60
  return Math.max(1, Math.ceil(minutes))
}

/** ETA 文案:固定标注「直线估算」,不写「预计送达时间」(design D4) */
export const formatEta = (distanceMeters: number | null | undefined): string | null => {
  const minutes = estimateEtaMinutes(distanceMeters)
  return minutes === null ? null : `预计 ${minutes} 分钟（直线估算）`
}

/**
 * 契约位置 → 展示视图。
 *
 * `updatedAtText` 走 `@minsheng/shared` 的 `formatDateTimeMinute`(openspec
 * fix-miniprogram-page-defects design D2):输出东八区 `YYYY-MM-DD HH:mm`,与订单、商品、我的
 * 同一口径,同一时间跨页显示一致;非法 / 空值降级为 `DATE_PLACEHOLDER`,不伪造「现在」。
 */
export const toPositionView = (location: RiderRealtimeLocation): RiderPositionView => ({
  orderId: location.orderId,
  riderName: location.riderName ?? '',
  vehicleLabel: vehicleTypeLabel(location.vehicleType),
  lng: location.lng,
  lat: location.lat,
  updatedAt: location.updatedAt,
  coordinateText: `经度 ${location.lng.toFixed(5)} · 纬度 ${location.lat.toFixed(5)}`,
  dropoff: toDropoffView(location.dropoff),
  distanceText: formatDistance(location.distanceMeters),
  etaText: formatEta(location.distanceMeters),
  updatedAtText: formatDateTimeMinute(location.updatedAt),
})

/* ────────────────────────── 已绘轨迹点(只追加,不覆盖) ────────────────────────── */

/** 地球坐标(只取本页需要的两个契约字段) */
export interface GeoPoint {
  readonly lng: number
  readonly lat: number
}

/**
 * 已绘轨迹点:历史点来自 `TrackResult.points`(`at` / `hash` 取契约字段),
 * 轮询追加的点来自 `RiderRealtimeLocation`(`at` 取 `updatedAt`,没有存证哈希故为 null)。
 */
export interface TrailPoint {
  /** 稳定键:历史点按契约顺序编号,轮询点按到达序号编号;用于地图 polyline / 单测断言 */
  readonly key: string
  readonly lng: number
  readonly lat: number
  /** 轨迹点时间(ISO 8601,契约字段原值) */
  readonly at: string
  /** 历史点的存证哈希;轮询位置没有该字段时为 null(不臆造) */
  readonly hash: string | null
}

/** 契约历史轨迹 → 已绘轨迹点(全部点,一条不丢;只追加到页面轨迹数组) */
export const toTrailPoints = (result: TrackResult): TrailPoint[] =>
  result.points.map((point, index) => ({
    key: `track-${index}-${point.at}`,
    lng: point.lng,
    lat: point.lat,
    at: point.at,
    hash: point.hash ?? null,
  }))

/** 轮询位置 → 已绘轨迹点(`seq` 由调用方递增,保证同坐标的连续帧也不撞键) */
export const toLocationTrailPoint = (
  location: RiderRealtimeLocation,
  seq: number,
): TrailPoint => ({
  key: `poll-${seq}-${location.updatedAt}`,
  lng: location.lng,
  lat: location.lat,
  at: location.updatedAt,
  hash: null,
})

/** 同一点判定(坐标完全相同):用于过滤重复帧,避免在轨迹上叠一个零长度线段 */
export const isSameSpot = (a: GeoPoint, b: GeoPoint): boolean => a.lng === b.lng && a.lat === b.lat

/* ────────────────────────── 「更新于 x 秒前」 ────────────────────────── */

/** 距位置更新时间已过的整秒数;未来时间与非法时间都按 0 处理,不显示负数 */
export const secondsSince = (iso: string, now: number): number => {
  const at = Date.parse(iso)
  if (!Number.isFinite(at)) return 0
  return Math.max(0, Math.floor((now - at) / 1000))
}

/** 断流时保留最后位置用的文案(spec:「更新于 x 秒前」) */
export const formatUpdatedAgo = (seconds: number): string => `更新于 ${seconds} 秒前`

/* ────────────────────────── 页面文案与节奏 ────────────────────────── */

/** 终态文案(送达与取消共用同一 `422 + 3007` 闸门,故取中性表述,不写「配送完成」) */
export const DELIVERED_NOTICE = '本单已结束，位置已停止共享'

/** 断流提示:表示保留的是最后位置,不是当前没有位置 */
export const STALE_NOTICE = '位置更新中断，已保留最后位置'

/** 轮询间隔:docs/02 §十 的「2s 轮询」 */
export const POLL_INTERVAL_MS = 2000

/** 「更新于 x 秒前」的刷新间隔 */
export const ELAPSED_TICK_MS = 1000

/** 断流判据:契约 422 + code 3007(`LOCATION_NOT_VISIBLE`,非配送中不可见实时位置) */
export const LOCATION_CUT_OFF_CODE = 3007

/** 位置是否已被服务端切断(送达终态信号);只认契约里的业务码,不做文案匹配 */
export const isLocationCutOff = (error: unknown): boolean =>
  error instanceof ApiError && error.code === LOCATION_CUT_OFF_CODE

/** 「位置暂不可用」文案(R10:网络 / 5xx 类失败与「送达切断」不得混为一谈) */
export const POSITION_UNAVAILABLE_NOTICE = '位置暂不可用'

/**
 * 历史轨迹为空(`200` + `points: []`)时的空态文案。
 *
 * 这是「该单还没有轨迹点」,不是服务故障:P-09 实测里空轨迹被通用错误态吞掉,
 * 用户看到「服务暂时不可用 / 请求失败」。文案由页面显式传给 `DataState`(design D6),
 * MUST NOT 借用默认的「暂无内容 / 换个筛选条件」—— 本页根本没有筛选控件。
 */
export const TRAIL_EMPTY_TITLE = '暂无轨迹'
export const TRAIL_EMPTY_DESCRIPTION =
  '该订单暂无历史轨迹点，骑手位置更新后会自动绘出；稍后再看即可'

/**
 * 是否「暂时取不到位置」:网络 / 超时 / 5xx。
 *
 * 这类失败**不是**送达终态:页面按「位置暂不可用」展示并继续轮询;
 * 只有 `isLocationCutOff`(422 + 3007)才是「送达即切断」的终态信号。
 */
export const isTransientFailure = (error: unknown): boolean => {
  if (!(error instanceof ApiError)) return false
  if (error.kind === 'network' || error.kind === 'timeout') return true
  return (error.status ?? 0) >= 500
}

/* ────────────────────────── query 解析 ────────────────────────── */

/** 读一个非空字符串参数;数字按十进制字符串收,其余类型视为未提供 */
export const readOrderId = (raw: RawQuery = {}): string => {
  const value = raw.orderId
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return ''
}

/* ────────────────────────── 取数(真接口) ────────────────────────── */

/**
 * 获取骑手实时位置:`delivery.getOrdersRiderLocation` → `GET /delivery/orders/{orderId}/rider-location`
 * (implement-delivery-realtime 8.2:走 `@minsheng/api-client` 的既有端点函数,不经演示通道)。
 *
 * 失败原样抛出(`ApiError`),由状态机按 `isLocationCutOff` / `describeRequestError` 分流;
 * 本页不自造状态字段、不做假数据兜底,也不显示占位骑手名。
 */
export const fetchRiderLocation = (orderId: string): Promise<RiderRealtimeLocation> =>
  deliveryApi.getOrdersRiderLocation(orderId)

/**
 * 获取历史轨迹(进入时拉一次):`delivery.getOrdersTrack` → `GET /delivery/orders/{orderId}/track`
 * (同一组既有端点函数,本页不新增端点)。
 *
 * 契约给了 `cursor` / `limit` 与 `hasMore` / `nextCursor` 供分段加载,但 spec「历史轨迹一次拉全」
 * 与 design D3 都把本页口径定成**进入时一次请求、把该次返回的点全部绘出**,因此这里不带
 * `cursor`(取第一段)、也不递归拉后续段;若后续要支持分段回放,需先改 spec 口径。
 */
export const fetchRiderTrack = (orderId: string): Promise<TrackResult> =>
  deliveryApi.getOrdersTrack(orderId)
