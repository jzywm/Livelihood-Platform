/**
 * P-09 实时物流页的状态机(任务 3.3 / 3.4;R8:逻辑在 `.ts`,`.vue` 只装配;R15 轮询口径)。
 *
 * 五条页面语义:
 * 1. **历史轨迹一次拉全**:首次可见时调一次 `GET /delivery/orders/{orderId}/track`
 *    (`@minsheng/api-client` 的 `getOrdersTrack`,真接口),
 *    把该次返回的**全部**轨迹点追加进已绘轨迹(`ensureHistory`);之后不再重复拉取
 *    (切后台再回前台、轮询都不会再发第二次),轮询回来的位置只**追加**新点;
 * 2. **位置平移更新**:`marker` 只给出新坐标,由视图层用
 *    `uni.createMapContext('trackMap').translateMarker` 移动既有标记;轨迹数组与地图实例
 *    都不重建(`applyLocation`);
 * 3. **送达即切断**:服务端返回 422 + 3007(`LOCATION_NOT_VISIBLE`)即进入 `delivered`,
 *    清掉轮询与「更新于 x 秒前」定时器,**清空最后位置**(服务端不会返回最后一次位置,页面
 *    不得再渲染上一次的经纬度),保留已绘轨迹并显示 `DELIVERED_NOTICE`;**取消与送达共用同一
 *    `422 + 3007` 闸门**,客户端不区分两者,故该文案取中性表述(不写「配送完成」);
 * 4. **断流不清空**:非终态失败(网络 / 超时 / 5xx,以及 `200 + data: null`「位置暂不可用」)
 *    保留 `position`,标记 `stale`,继续轮询;还没有任何位置时按「位置暂不可用」展示
 *    (`unavailable`)并继续轮询,这几种情况都**不是**送达终态(R10);`elapsedSeconds` 由独立的
 *    1s 定时器推进,所以「更新于 x 秒前」会随时间递增;
 * 5. **随页面生命周期启停**:`onShow` 启动(回前台立即刷新一次),`onHide` / `onUnload` 停止;
 *    卸载后在途结果不再写回,也不再排下一次请求。
 *
 * 取数口径(implement-delivery-realtime 8.2):轮询调 `getOrdersRiderLocation`(真接口),
 * 页面不再依赖演示通道(演示路由表已收敛为空),也不依赖演示数据构建器。
 *
 * 定时器口径:轮询与「x 秒前」各至多一个 `setTimeout`,隐藏 / 卸载 / 送达时全部清空,
 * 因此单测可以在假定时器下直接断言「推进 30s 请求数不变」。
 *
 * 契约里没有 status / orderStatus 字段,本状态机不补这两个字段;送达只由服务端切断位置表达。
 */

import { computed, reactive, ref } from 'vue'
import type { ComputedRef, Ref } from 'vue'
import { describeRequestError } from '../../request'
import {
  DELIVERED_NOTICE,
  ELAPSED_TICK_MS,
  POLL_INTERVAL_MS,
  STALE_NOTICE,
  fetchRiderLocation,
  fetchRiderTrack,
  formatUpdatedAgo,
  isLocationCutOff,
  isSameSpot,
  isTransientFailure,
  POSITION_UNAVAILABLE_NOTICE,
  secondsSince,
  toLocationTrailPoint,
  toPositionView,
  toTrailPoints,
} from './logistics-data'
import type {
  GeoPoint,
  RiderPositionView,
  RiderRealtimeLocation,
  TrailPoint,
} from './logistics-data'
import { TRACK_MAP_ID } from './map-marker'

/** 页面阶段:idle → loading → ready(断流仍为 ready)→ delivered;失败落 error / forbidden */
export type LogisticsPhase = 'idle' | 'loading' | 'ready' | 'delivered' | 'error' | 'forbidden'

/** 历史轨迹的加载状态:进入拉一次,失败不致命(实时位置仍可继续轮询) */
export type LogisticsHistoryState = 'idle' | 'loading' | 'ready' | 'failed'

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

/** 页面装配依赖(单测注入假时间 / 轮询节奏;取数走统一请求层的真接口,不再注入请求替身) */
export interface LogisticsControllerOptions {
  readonly orderId?: string
  readonly now?: () => number
  readonly pollIntervalMs?: number
  readonly tickIntervalMs?: number
}

/** 状态机对外形状:逻辑层持 ref,页面解构后交给模板自动解包 */
export interface LogisticsController {
  readonly phase: Ref<LogisticsPhase>
  readonly dataState: ComputedRef<LogisticsDataState>
  readonly orderId: Ref<string>
  readonly missingOrder: ComputedRef<boolean>
  /** 最后收到的位置;断流不清空,送达切断时清空(不得再渲染上一次的经纬度) */
  readonly position: Ref<RiderPositionView | null>
  /** 地图组件实例 id:`translateMarker` 与 `<map id>` 用同一个值,整页不变 */
  readonly mapId: string
  /** 骑手标记坐标(最后位置;历史轨迹只到、位置还没回来时取最后一个历史点) */
  readonly marker: ComputedRef<GeoPoint | null>
  /** 已绘轨迹:历史点 + 轮询追加点,只追加不覆盖、不裁剪 */
  readonly trail: readonly TrailPoint[]
  /** 历史轨迹加载状态(诊断 / 单测用) */
  readonly historyState: Ref<LogisticsHistoryState>
  readonly elapsedSeconds: Ref<number>
  readonly updatedAgoText: ComputedRef<string>
  readonly delivered: ComputedRef<boolean>
  readonly deliveredText: string
  readonly stale: Ref<boolean>
  readonly staleText: ComputedRef<string>
  /** 暂时取不到位置(网络 / 5xx 且还没有任何位置可保留);送达切断与它互斥 */
  readonly unavailable: Ref<boolean>
  readonly unavailableText: string
  readonly riderLabel: ComputedRef<string>
  readonly vehicleLabel: ComputedRef<string>
  readonly coordinateText: ComputedRef<string>
  readonly updatedAtText: ComputedRef<string>
  readonly errorKind: ComputedRef<LogisticsErrorKind>
  readonly permissionReason: ComputedRef<string>
  readonly failureMessage: ComputedRef<string>
  /** 已发出的实时位置请求数(诊断 / 单测用) */
  readonly requests: Ref<number>
  /** 已发出的历史轨迹请求数:进入只拉一次,因此整页会话最多每单 +1 */
  readonly trackRequests: Ref<number>
  /**
   * 历史轨迹点数(`TrackResult.points` 的长度)。
   * `0` 表示该单还没有轨迹点(`200` + `points: []`),页面据此出「暂无轨迹」空态。
   */
  readonly trackPointCount: Ref<number>
  readonly load: (nextOrderId: string) => void
  readonly retry: () => void
  readonly onShow: () => void
  readonly onHide: () => void
  readonly onUnload: () => void
}

export const createLogisticsController = (
  options: LogisticsControllerOptions = {},
): LogisticsController => {
  const now = options.now ?? Date.now
  const pollIntervalMs = options.pollIntervalMs ?? POLL_INTERVAL_MS
  const tickIntervalMs = options.tickIntervalMs ?? ELAPSED_TICK_MS

  const orderId = ref(options.orderId?.trim() ?? '')
  const phase = ref<LogisticsPhase>('idle')
  const position = ref<RiderPositionView | null>(null)
  const trail = reactive<TrailPoint[]>([])
  const historyState = ref<LogisticsHistoryState>('idle')
  const elapsedSeconds = ref(0)
  const stale = ref(false)
  const unavailable = ref(false)
  const failure = ref<LogisticsFailureView | null>(null)
  const requests = ref(0)
  const trackRequests = ref(0)
  const trackPointCount = ref(0)

  /** 同一时刻至多一个轮询定时器与一个「x 秒前」定时器 */
  let pollTimer: ReturnType<typeof setTimeout> | null = null
  let tickTimer: ReturnType<typeof setTimeout> | null = null
  /** 页面当前是否可见:隐藏期间不排新请求 */
  let visible = false
  /** 页面已卸载:不再排期、不再写状态 */
  let destroyed = false
  /**
   * 一次取数在途:避免 onShow 与定时器同时触发时并发请求。
   * 记录的是订单号而不是布尔值 —— 换单后旧单的响应不得清掉新单的在途标记。
   */
  let inFlightOrder: string | null = null
  /** 轮询追加点的序号:同坐标的连续帧也不撞键 */
  let pollSeq = 0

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

  /** 追加一个已绘轨迹点:与上一帧同坐标的重复帧不入轨迹(标记仍然跟到新坐标) */
  const appendPoint = (point: TrailPoint): boolean => {
    const last = trail[trail.length - 1]
    if (last !== undefined && isSameSpot(last, point)) return false
    trail.push(point)
    return true
  }

  /**
   * 收到一帧位置:替换「最后位置」、追加轨迹点、刷新标记坐标与「x 秒前」。
   * 注意这里没有清空 `trail`、没有重排已绘点、没有换 `mapId`:更新是平移不是重建。
   */
  const applyLocation = (location: RiderRealtimeLocation): void => {
    const view = toPositionView(location)
    position.value = view
    pollSeq += 1
    appendPoint(toLocationTrailPoint(location, pollSeq))
    phase.value = 'ready'
    stale.value = false
    unavailable.value = false
    failure.value = null
    refreshElapsed()
    startTickTimer()
  }

  /**
   * 送达终态:停止轮询与计时。
   *
   * R10:3007 表示「非配送中不再共享位置」,服务端不会返回最后一次位置,因此这里**清空**
   * 最后位置 —— 页面不得再渲染上一次的经纬度(也不把旧坐标包装成「当前位置」);
   * 已查到的轨迹点(`track` 的历史存证)保留在已绘轨迹里,它表示走过的路径而非当前位置。
   */
  const markDelivered = (): void => {
    phase.value = 'delivered'
    position.value = null
    elapsedSeconds.value = 0
    stale.value = false
    unavailable.value = false
    failure.value = null
    clearTimers()
  }

  /**
   * 进入时拉一次历史轨迹,并把返回的全部点绘出。
   *
   * 失败分流:3007 → 送达切断;2002/403 → 无权限态;其余(网络 / 5xx)不致命 →
   * 记录 `failed`,实时位置轮询继续,页面不留白。
   */
  const ensureHistory = async (): Promise<void> => {
    if (destroyed || missingOrder.value || delivered.value) return
    if (historyState.value === 'loading' || historyState.value === 'ready') return
    historyState.value = 'loading'
    trackRequests.value += 1
    // 换单竞态:请求发出前捕获订单号,回写前比对 —— `load()` 换单后旧单的在途响应必须丢弃,
    // 否则会把上一单的历史点线程进新单的已绘轨迹。
    const requested = orderId.value
    try {
      const result = await fetchRiderTrack(requested)
      if (destroyed || orderId.value !== requested) return
      const points = toTrailPoints(result)
      // 历史轨迹点数单独记一份:轮询追加点不改变「该单有没有历史轨迹」的判定
      trackPointCount.value = points.length
      for (const point of points) trail.push(point)
      historyState.value = 'ready'
    } catch (error) {
      if (destroyed || orderId.value !== requested) return
      if (isLocationCutOff(error)) {
        historyState.value = 'ready'
        markDelivered()
        return
      }
      const view = toFailureView(error)
      if (view.state === 'forbidden') {
        historyState.value = 'ready'
        phase.value = 'forbidden'
        failure.value = view
        clearTimers()
        return
      }
      historyState.value = 'failed'
    }
  }

  /**
   * 「这次没取到位置」:有最后位置就保留并标断流,没有就显示「位置暂不可用」。
   *
   * 两处共用:
   * - `200 + data: null`(服务端明确不返回位置,如非配送中)—— P-09 实测;
   * - 网络 / 超时 / 5xx 等暂时性失败(R10)。
   *
   * 两者都不是送达终态(终态只认 `422 + 3007`),也都不是整页错误:页面保持 `ready`,
   * 轮询继续(由 `fetchOnce` 的 `finally` 排下一次)。
   */
  const markPositionUnavailable = (): void => {
    unavailable.value = position.value === null
    stale.value = position.value !== null
    failure.value = null
    phase.value = 'ready'
    refreshElapsed()
    startTickTimer()
  }

  const fetchOnce = async (): Promise<void> => {
    if (destroyed || inFlightOrder !== null || missingOrder.value || delivered.value) return
    // 历史轨迹还在拉:等它落定再取实时位置,保证已绘轨迹是「历史点 + 之后的新点」
    if (historyState.value === 'loading') return
    // 换单竞态:请求发出前捕获订单号,回写前比对 —— 旧单的在途位置不得写进新单,
    // 也不得替新单排轮询。
    const requested = orderId.value
    inFlightOrder = requested
    requests.value += 1
    try {
      const location = await fetchRiderLocation(requested)
      if (destroyed || orderId.value !== requested) return
      // 200 + data:null:契约字段可空,服务端「位置暂不可用」时回空数据而不是错误码。
      // 这不是送达终态、也不是整页错误 —— 按「暂不可用」展示并继续轮询(P-09 实测)。
      if (location === null || location === undefined) {
        markPositionUnavailable()
        return
      }
      applyLocation(location)
    } catch (error) {
      if (destroyed || orderId.value !== requested) return
      // 契约终态:非配送中不可见实时位置 → 送达切断。
      // G4:取消与送达共用同一 `422+3007` 闸门,客户端不区分(都进 `delivered` 终态)。
      if (isLocationCutOff(error)) {
        markDelivered()
        return
      }
      const view = toFailureView(error)
      // 明确无权限:落无权限态,不再轮询
      if (view.state === 'forbidden') {
        phase.value = view.state
        failure.value = view
        unavailable.value = false
        clearTimers()
        return
      }
      // R10:网络 / 超时 / 5xx 只是「暂时取不到位置」,不是送达终态 ——
      // 有最后位置就保留并标断流,没有就显示「位置暂不可用」,两种情况都继续轮询
      if (isTransientFailure(error)) {
        markPositionUnavailable()
        return
      }
      // 其余(业务错误等):还有最后位置可保留就只标断流,否则落错误态可重试
      if (position.value === null) {
        phase.value = view.state
        failure.value = view
        unavailable.value = false
        clearTimers()
        return
      }
      stale.value = true
    } finally {
      if (inFlightOrder === requested) inFlightOrder = null
      // 换单后不替旧单续命:轮询由新单的 `onShow` 自己排
      if (!destroyed && visible && phase.value === 'ready' && orderId.value === requested) {
        schedulePoll()
      }
    }
  }

  /** 一次可见期内的开屏动作:先历史轨迹(只拉一次),再实时位置 */
  const openSession = async (): Promise<void> => {
    const requested = orderId.value
    await ensureHistory()
    if (destroyed || delivered.value || phase.value === 'forbidden' || !visible) return
    // 换单:本次开屏属于旧单,到此为止(新单的 `onShow` 已经另起一次开屏)
    if (orderId.value !== requested) return
    await fetchOnce()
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
    unavailable.value = false
    startTickTimer()
    clearPollTimer()
    void openSession()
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

  /** 四态容器的重试:只在非终态可用;历史轨迹失败过就一并重试 */
  const retry = (): void => {
    if (destroyed || missingOrder.value || delivered.value) return
    if (historyState.value === 'failed') historyState.value = 'idle'
    phase.value = 'loading'
    failure.value = null
    unavailable.value = false
    visible = true
    clearPollTimer()
    void openSession()
  }

  /** `onLoad` 的 query → 订单号;换单时重置本页会话状态(不跨单复用旧位置 / 旧轨迹) */
  const load = (nextOrderId: string): void => {
    if (destroyed) return
    const normalized = nextOrderId.trim()
    if (normalized === orderId.value) return
    orderId.value = normalized
    position.value = null
    trail.splice(0, trail.length)
    pollSeq = 0
    // 换单即换会话:旧单在途的取数不再算「本单在途」,新单可以立刻取数(回写仍按订单号校验)
    inFlightOrder = null
    historyState.value = 'idle'
    trackPointCount.value = 0
    elapsedSeconds.value = 0
    stale.value = false
    unavailable.value = false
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

  /**
   * 骑手标记坐标:最后位置优先;位置还没回来时退到最后一个历史轨迹点。
   * 送达切断后不再给当前标记(R10:不得再渲染上一次的经纬度),已绘轨迹本身保留。
   */
  const marker = computed<GeoPoint | null>(() => {
    if (delivered.value) return null
    const current = position.value
    if (current !== null) return { lng: current.lng, lat: current.lat }
    const last = trail[trail.length - 1]
    return last === undefined ? null : { lng: last.lng, lat: last.lat }
  })

  return {
    phase,
    dataState,
    orderId,
    missingOrder,
    position,
    mapId: TRACK_MAP_ID,
    marker,
    trail,
    historyState,
    elapsedSeconds,
    updatedAgoText: computed(() => formatUpdatedAgo(elapsedSeconds.value)),
    delivered,
    deliveredText: DELIVERED_NOTICE,
    stale,
    staleText: computed(() => (stale.value ? STALE_NOTICE : '')),
    unavailable,
    unavailableText: POSITION_UNAVAILABLE_NOTICE,
    riderLabel: computed(() => {
      // D3 / R11:`riderName` 本期不返回,缺省时只说「骑手」,不显示「演示骑手」等占位假名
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
    trackRequests,
    trackPointCount,
    load,
    retry,
    onShow,
    onHide,
    onUnload,
  }
}
