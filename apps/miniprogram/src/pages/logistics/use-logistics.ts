/**
 * P-09 实时物流页的状态机(任务 3.5;R8:逻辑在 `.ts`,`.vue` 只装配;R15 轮询口径)。
 *
 * 四条页面语义:
 * 1. **位置平移更新**:以首个位置为原点算示意坐标,新位置只改标记的 left/top 与轨迹数组,
 *    地图容器(`MAP_LAYER_ID`)与已有轨迹点不重建(`applyLocation`);
 * 2. **送达即切断**:服务端返回 422 + 3007(`LOCATION_NOT_VISIBLE`)即进入 `delivered`,
 *    清掉轮询与「更新于 x 秒前」定时器,保留最后位置并显示 `DELIVERED_NOTICE`;
 * 3. **断流不清空**:非终态失败(网络 / 超时 / 5xx)保留 `position`,标记 `stale`,继续轮询;
 *    `elapsedSeconds` 由独立的 1s 定时器推进,所以「更新于 x 秒前」会随时间递增;
 * 4. **随页面生命周期启停**:`onShow` 启动(回前台立即刷新一次),`onHide` / `onUnload` 停止;
 *    卸载后在途结果不再写回,也不再排下一次请求。
 *
 * 定时器口径:轮询与「x 秒前」各至多一个 `setTimeout`,隐藏 / 卸载 / 送达时全部清空,
 * 因此单测可以在假定时器下直接断言「推进 30s 请求数不变」。
 *
 * 契约里没有 status / orderStatus 字段,本状态机不补这两个字段;送达只由服务端切断位置表达。
 */

import { computed, reactive, ref } from 'vue'
import type { ComputedRef, Ref } from 'vue'
import { describeRequestError } from '../../request'
import { readDataChannelStatus } from '../../demo'
import {
  DELIVERED_NOTICE,
  ELAPSED_TICK_MS,
  MAP_LAYER_ID,
  POLL_INTERVAL_MS,
  STALE_NOTICE,
  TRAIL_LIMIT,
  fetchRiderLocation,
  formatUpdatedAgo,
  isLocationCutOff,
  secondsSince,
  toMarkerPoint,
  toPositionView,
} from './logistics-data'
import type {
  GeoPoint,
  LogisticsDataDeps,
  LogisticsRequest,
  MarkerPoint,
  RiderPositionView,
  RiderRealtimeLocation,
  TrailPoint,
} from './logistics-data'

/** 页面阶段:idle → loading → ready(断流仍为 ready)→ delivered;失败落 error / forbidden */
export type LogisticsPhase = 'idle' | 'loading' | 'ready' | 'delivered' | 'error' | 'forbidden'

/** 四态容器状态名(与 `DataState.vue` 的 `DataStateName` 同值;本页不用空态) */
export type LogisticsDataState = 'loading' | 'ready' | 'error' | 'forbidden'

/** 错误态只区分「网络」与「服务」两类文案(与 `DataState` 的 `errorKind` 同值) */
export type LogisticsErrorKind = 'network' | 'service'

/** 一次失败落到页面上的三件事 */
export interface LogisticsFailureView {
  readonly state: 'error' | 'forbidden'
  readonly errorKind: LogisticsErrorKind
  readonly message: string
}

/**
 * 异常 → 失败视图。文案一律取 `describeRequestError`(未认证 / 限流 / 服务端信封 message 同源),
 * 403 / 2002 走无权限态,传输层 / 超时走网络态,其余走服务态。
 */
export const toFailureView = (error: unknown): LogisticsFailureView => {
  const copy = describeRequestError(error)
  if (copy.kind === 'forbidden') {
    return { state: 'forbidden', errorKind: 'service', message: copy.message }
  }
  const errorKind: LogisticsErrorKind =
    copy.kind === 'network' || copy.kind === 'timeout' ? 'network' : 'service'
  return { state: 'error', errorKind, message: copy.message }
}

/** 页面装配依赖(单测注入假请求 / 假时间 / 演示开关;生产走统一请求层与演示通道状态) */
export interface LogisticsControllerOptions {
  readonly orderId?: string
  readonly request?: LogisticsRequest
  readonly now?: () => number
  readonly isDemo?: () => boolean
  readonly pollIntervalMs?: number
  readonly tickIntervalMs?: number
}

/** 状态机对外形状:逻辑层持 ref,页面解构后交给模板自动解包 */
export interface LogisticsController {
  readonly phase: Ref<LogisticsPhase>
  readonly dataState: ComputedRef<LogisticsDataState>
  readonly orderId: Ref<string>
  readonly missingOrder: ComputedRef<boolean>
  /** 演示通道是否开启(P-09 属 5 处演示数据块之一;开启时渲染 DemoBadge) */
  readonly isDemo: boolean
  /** 最后收到的位置;断流 / 送达都不清空 */
  readonly position: Ref<RiderPositionView | null>
  /** 首个位置(平移原点);不随更新改变 */
  readonly origin: Ref<GeoPoint | null>
  /** 示意地图容器标识:整页不变,用于断言「没有整页重建」 */
  readonly mapLayerId: string
  readonly marker: ComputedRef<MarkerPoint | null>
  readonly trail: readonly TrailPoint[]
  readonly elapsedSeconds: Ref<number>
  readonly updatedAgoText: ComputedRef<string>
  readonly delivered: ComputedRef<boolean>
  readonly deliveredText: string
  readonly stale: Ref<boolean>
  readonly staleText: ComputedRef<string>
  readonly riderLabel: ComputedRef<string>
  readonly vehicleLabel: ComputedRef<string>
  readonly coordinateText: ComputedRef<string>
  readonly updatedAtText: ComputedRef<string>
  readonly errorKind: ComputedRef<LogisticsErrorKind>
  readonly permissionReason: ComputedRef<string>
  readonly failureMessage: ComputedRef<string>
  /** 已发出的位置请求数(诊断 / 单测用) */
  readonly requests: Ref<number>
  readonly load: (nextOrderId: string) => void
  readonly retry: () => void
  readonly onShow: () => void
  readonly onHide: () => void
  readonly onUnload: () => void
}

export const createLogisticsController = (
  options: LogisticsControllerOptions = {},
): LogisticsController => {
  const deps: LogisticsDataDeps = options.request === undefined ? {} : { request: options.request }
  const now = options.now ?? Date.now
  const pollIntervalMs = options.pollIntervalMs ?? POLL_INTERVAL_MS
  const tickIntervalMs = options.tickIntervalMs ?? ELAPSED_TICK_MS
  const isDemo = (options.isDemo ?? (() => readDataChannelStatus().isDemo))()

  const orderId = ref(options.orderId?.trim() ?? '')
  const phase = ref<LogisticsPhase>('idle')
  const position = ref<RiderPositionView | null>(null)
  const origin = ref<GeoPoint | null>(null)
  const trail = reactive<TrailPoint[]>([])
  const elapsedSeconds = ref(0)
  const stale = ref(false)
  const failure = ref<LogisticsFailureView | null>(null)
  const requests = ref(0)

  /** 同一时刻至多一个轮询定时器与一个「x 秒前」定时器 */
  let pollTimer: ReturnType<typeof setTimeout> | null = null
  let tickTimer: ReturnType<typeof setTimeout> | null = null
  /** 页面当前是否可见:隐藏期间不排新请求 */
  let visible = false
  /** 页面已卸载:不再排期、不再写状态 */
  let destroyed = false
  /** 一次取数在途:避免 onShow 与定时器同时触发时并发请求 */
  let inFlight = false

  const missingOrder = computed(() => orderId.value === '')
  const delivered = computed(() => phase.value === 'delivered')

  const clearPollTimer = (): void => {
    if (pollTimer !== null) {
      clearTimeout(pollTimer)
      pollTimer = null
    }
  }

  const clearTickTimer = (): void => {
    if (tickTimer !== null) {
      clearTimeout(tickTimer)
      tickTimer = null
    }
  }

  const clearTimers = (): void => {
    clearPollTimer()
    clearTickTimer()
  }

  /** 断流时「更新于 x 秒前」的秒数;送达后冻结,不再有意义地增长 */
  const refreshElapsed = (): void => {
    const current = position.value
    elapsedSeconds.value =
      current === null || delivered.value ? 0 : secondsSince(current.updatedAt, now())
  }

  const startTickTimer = (): void => {
    if (tickTimer !== null || destroyed || !visible || delivered.value || position.value === null) {
      return
    }
    tickTimer = setTimeout(() => {
      tickTimer = null
      if (destroyed || !visible || delivered.value) return
      refreshElapsed()
      startTickTimer()
    }, tickIntervalMs)
  }

  const schedulePoll = (): void => {
    clearPollTimer()
    if (destroyed || !visible || missingOrder.value || phase.value !== 'ready') return
    pollTimer = setTimeout(() => {
      pollTimer = null
      void fetchOnce()
    }, pollIntervalMs)
  }

  /**
   * 收到一帧位置:替换「最后位置」、追加轨迹点、刷新标记坐标与「x 秒前」。
   * 注意这里没有清空 `trail`、没有改 `origin`、没有换 `mapLayerId`:更新是平移不是重建。
   */
  const applyLocation = (location: RiderRealtimeLocation): void => {
    const view = toPositionView(location)
    if (origin.value === null) origin.value = { lng: view.lng, lat: view.lat }
    const point: TrailPoint = {
      key: `${view.updatedAt}-${requests.value}`,
      ...toMarkerPoint(origin.value, view),
      lng: view.lng,
      lat: view.lat,
      updatedAt: view.updatedAt,
    }
    position.value = view
    trail.push(point)
    if (trail.length > TRAIL_LIMIT) trail.splice(0, trail.length - TRAIL_LIMIT)
    phase.value = 'ready'
    stale.value = false
    failure.value = null
    refreshElapsed()
    startTickTimer()
  }

  /** 送达终态:停止轮询与计时,保留最后位置,只换提示 */
  const markDelivered = (): void => {
    phase.value = 'delivered'
    stale.value = false
    failure.value = null
    clearTimers()
  }

  const fetchOnce = async (): Promise<void> => {
    if (destroyed || inFlight || missingOrder.value || delivered.value) return
    inFlight = true
    requests.value += 1
    try {
      const location = await fetchRiderLocation(orderId.value, deps)
      if (destroyed) return
      applyLocation(location)
    } catch (error) {
      if (destroyed) return
      // 契约终态:非配送中不可见实时位置 → 送达切断
      if (isLocationCutOff(error)) {
        markDelivered()
        return
      }
      const view = toFailureView(error)
      // 还没有任何位置可保留,或明确无权限:落四态,不把空地图当「断流」
      if (position.value === null || view.state === 'forbidden') {
        phase.value = view.state
        failure.value = view
        clearTimers()
        return
      }
      stale.value = true
    } finally {
      inFlight = false
      if (!destroyed && visible && phase.value === 'ready') schedulePoll()
    }
  }

  /** 页面显示(首次与回前台):立即刷新一次,再按间隔轮询 */
  const onShow = (): void => {
    if (destroyed) return
    visible = true
    if (missingOrder.value || delivered.value) return
    if (phase.value === 'idle' || phase.value === 'error' || phase.value === 'forbidden') {
      phase.value = 'loading'
      failure.value = null
    }
    startTickTimer()
    clearPollTimer()
    void fetchOnce()
  }

  /** 页面隐藏:先停两个定时器;在途结果仍可写回最后位置,但不会再排请求 */
  const onHide = (): void => {
    visible = false
    clearTimers()
  }

  /** 页面卸载:清定时器并让在途结果失效 */
  const onUnload = (): void => {
    destroyed = true
    visible = false
    clearTimers()
  }

  /** 四态容器的重试:只在非终态可用 */
  const retry = (): void => {
    if (destroyed || missingOrder.value || delivered.value) return
    phase.value = 'loading'
    failure.value = null
    visible = true
    clearPollTimer()
    void fetchOnce()
  }

  /** `onLoad` 的 query → 订单号;换单时重置本页会话状态(不跨单复用旧位置) */
  const load = (nextOrderId: string): void => {
    if (destroyed) return
    const normalized = nextOrderId.trim()
    if (normalized === orderId.value) return
    orderId.value = normalized
    origin.value = null
    position.value = null
    trail.splice(0, trail.length)
    elapsedSeconds.value = 0
    stale.value = false
    failure.value = null
    phase.value = 'idle'
    clearTimers()
    if (visible && normalized !== '') onShow()
  }

  const dataState = computed<LogisticsDataState>(() => {
    if (phase.value === 'idle' || phase.value === 'loading') return 'loading'
    if (phase.value === 'error' || phase.value === 'forbidden') return phase.value
    return 'ready'
  })

  return {
    phase,
    dataState,
    orderId,
    missingOrder,
    isDemo,
    position,
    origin,
    mapLayerId: MAP_LAYER_ID,
    marker: computed(() =>
      position.value === null || origin.value === null
        ? null
        : toMarkerPoint(origin.value, position.value),
    ),
    trail,
    elapsedSeconds,
    updatedAgoText: computed(() => formatUpdatedAgo(elapsedSeconds.value)),
    delivered,
    deliveredText: DELIVERED_NOTICE,
    stale,
    staleText: computed(() => (stale.value ? STALE_NOTICE : '')),
    riderLabel: computed(() => {
      const current = position.value
      if (current === null) return ''
      return current.riderName === '' ? '骑手' : `骑手 ${current.riderName}`
    }),
    vehicleLabel: computed(() => position.value?.vehicleLabel ?? ''),
    coordinateText: computed(() => position.value?.coordinateText ?? ''),
    updatedAtText: computed(() => position.value?.updatedAtText ?? ''),
    errorKind: computed(() => failure.value?.errorKind ?? 'service'),
    permissionReason: computed(() =>
      failure.value?.state === 'forbidden' ? failure.value.message : '',
    ),
    failureMessage: computed(() => failure.value?.message ?? ''),
    requests,
    load,
    retry,
    onShow,
    onHide,
    onUnload,
  }
}
