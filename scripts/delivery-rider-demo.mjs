#!/usr/bin/env node
/**
 * 配送实时链路演示脚本 —— 一条命令复现「心跳刷新实时位置 → 送达即切断」。
 * 任务来源：openspec/changes/implement-delivery-realtime 任务 8.3；本变更
 * align-delivery-docs-and-add-distance 任务 5.3（端到端演示 + 每次心跳打印距收货点距离）与
 * 任务 5.2（真实 HTTP 冒烟的三条断言由本脚本承担，不另写脚本）；设计依据 design.md
 * D2（坐标必填）/ D3（骑手身份 = rider_account_id）/ D4（建单即 DELIVERING）/
 * D11（心跳 1s 去重，本脚本每 2s 一次不会被限流）/ D12（脚本直连服务端口，不经网关）。
 *
 * 跑出来的链路（每一步都断言，任一不符合即 exit 1）：
 *   ① GET  /health                                          服务就绪自检
 *   ② POST /delivery/internal/orders                        造 1 条 DELIVERING 订单（带 X-Internal-Token）
 *   ③ POST /delivery/rider/location × N（默认 12，每 2s）   沿折线推进，轨迹入链 + 刷新实时位置
 *      └ 每次心跳后 GET /delivery/orders/{orderId}/rider-location（买家视角）
 *        打印「#NN/12 距收货点 xxx m」，并在同一次响应里校验 distanceMeters 与 dropoff
 *   ④ GET  /delivery/orders/{orderId}/rider-location        送达前买家可查（心跳刷新实时位置）
 *   ⑤ POST /delivery/rider/orders/{orderId}/status          action=DELIVERED，终点在 200m 围栏内
 *   ⑥ GET  /delivery/orders/{orderId}/rider-location        送达后 422 + 3007 + LOCATION_NOT_VISIBLE
 *                                                          （响应树不含 lng/lat/dropoff/distanceMeters）
 *
 * 距离断言（任务 5.3 演示 / 5.2 真实 HTTP 冒烟的三条断言，都在本脚本内承担）：
 *   a) 配送中 distanceMeters 与「骑手坐标 ↔ 收货坐标」两点重算的 Haversine 取整值相差 ≤1 米；
 *   b) 配送中 dropoff 存在且 detail/lng/lat 三者齐全、数值等于本单收货点；
 *   c) 送达后同一查询 422 + 3007 + LOCATION_NOT_VISIBLE，且响应 JSON 树里 lng / lat / dropoff /
 *      distanceMeters 四个 key 都不存在（递归查找，不是断言为 null）；查询失败不静默跳过，直接 exit 1。
 *
 * 距离随心跳收敛的判定：最后 3 次心跳的距离单调不增（允许相等），末次距离为 0m（终点与收货点重合，
 * spec「距离为零」场景）且至少比首次小 50%，任一不满足即 exit 1 并打印首次/末次值。
 *
 * 为什么直连 8084（D12）：经网关要真实 ACC 会话与 JWT，演示环境依赖过重；服务只信任网关注入的
 * X-User-Id / X-Request-Id，直连时由本脚本自己带头，语义与网关一致（R19：缺头 → 401 + 2001）。
 *
 * 为什么折线终点必须落在送达点围栏内：POST .../status 的 DELIVERED 会按 Haversine 校验骑手最近
 * 位置与 delivery_order.address_lng/lat 的距离 ≤ DELIVERY_GEOFENCE_RADIUS_M（默认 200m），超距即
 * 422 + 3007 + GEOFENCE_FAILED 且状态不变（er.md §6.1、契约该 path 的 422 描述）。本脚本把最后一个
 * 折线点取成收货点原值，距离 0m，因此送达必然通过围栏校验。
 *
 * 幂等：tradeOrderId 用时间戳生成（uk_trade_order 唯一索引的幂等锚点），Idempotency-Key 用 UUID，
 * 重跑不会撞唯一键、也不会命中上一次的建单结果。
 *
 * 零第三方依赖：只用 node 内置能力（global fetch / crypto.randomUUID / AbortSignal.timeout），
 * 与 scripts/ 下其它 check-*.mjs 一致（仓库脚本门禁不装包）。
 *
 * 用法：
 *   node scripts/delivery-rider-demo.mjs
 *   node scripts/delivery-rider-demo.mjs --base-url http://localhost:8084 --points 12
 *     --base-url <url>   服务基址，默认 http://localhost:8084
 *     --points <n>       折线点数（含起点与终点），默认 12；演示口径要求 10 < n < 20
 *     --internal-token   覆盖 X-Internal-Token，默认取环境变量 DELIVERY_INTERNAL_TOKEN，
 *                        再缺省为 demo-internal-token（与本地起服务时的注入值一致）
 *     --interval <ms>    心跳间隔，默认 2000（必须大于 DELIVERY_HEARTBEAT_DEDUPE_SECONDS=1s，
 *                        否则会被 429 + 2004 去重拒绝）
 * 退出码：0 全链路通过；1 任一步断言失败（打印失败步骤与服务端响应体）；2 用法错误。
 */
import { randomUUID } from 'node:crypto'

/** 默认服务基址（D12：直连 DELIVERY 端口，不经网关）。 */
const DEFAULT_BASE_URL = 'http://localhost:8084'
/** 默认折线点数（任务 8.3：12 个点，多于 10 少于 20）。 */
const DEFAULT_POINTS = 12
/** 默认心跳间隔毫秒（D11：1s 去重窗口，2s 一定放行）。 */
const DEFAULT_INTERVAL_MS = 2000
/** 距离重算容差（米）：spec「相差不超过 1 米」，原因见 assertDeliveringLocation 的注释。 */
const DISTANCE_TOLERANCE_M = 1
/** 「距离随心跳收敛」要看最后几次心跳：末 3 次单调不增。 */
const CONVERGENCE_TAIL_COUNT = 3
/** 演示用固定账号（本期不建 rider_profile，骑手身份只认 delivery_order.rider_account_id，D3）。 */
const DEMO = Object.freeze({
  consumerId: 10001,
  merchantId: 'm_20260825001',
  riderAccountId: 20001,
  /** 取货点（商铺坐标快照，er.md §6.1 merchant_pickup_lng/lat）。 */
  pickup: Object.freeze({ detail: '裕华区 XX 商铺', lng: 114.5100, lat: 38.0400 }),
  /** 收货点（er.md §6.1 address_lng/lat，也是围栏校验的目标点）。 */
  address: Object.freeze({ detail: '裕华区 XX 路 88 号', lng: 114.5186, lat: 38.0452 })
})

/**
 * 解析命令行参数（只支持本脚本声明的四个开关，未知参数即用法错误）。
 *
 * @param {string[]} argv process.argv.slice(2)
 * @returns {{baseUrl: string, points: number, internalToken: string, intervalMs: number}}
 */
function parseArgs(argv) {
  const options = {
    baseUrl: process.env.DELIVERY_DEMO_BASE_URL || DEFAULT_BASE_URL,
    points: DEFAULT_POINTS,
    internalToken: process.env.DELIVERY_INTERNAL_TOKEN || 'demo-internal-token',
    intervalMs: DEFAULT_INTERVAL_MS
  }
  for (let i = 0; i < argv.length; i += 1) {
    const raw = argv[i]
    const eq = raw.indexOf('=')
    const flag = eq === -1 ? raw : raw.slice(0, eq)
    const inlineValue = eq === -1 ? undefined : raw.slice(eq + 1)
    const readValue = () => {
      if (inlineValue !== undefined) return inlineValue
      const next = argv[i + 1]
      if (next === undefined || next.startsWith('--')) {
        usageError(`${flag} 缺少取值`)
      }
      i += 1
      return next
    }
    if (flag === '--base-url') {
      options.baseUrl = readValue()
    } else if (flag === '--points') {
      options.points = Number.parseInt(readValue(), 10)
    } else if (flag === '--internal-token') {
      options.internalToken = readValue()
    } else if (flag === '--interval') {
      options.intervalMs = Number.parseInt(readValue(), 10)
    } else if (flag === '--help' || flag === '-h') {
      usageError(null)
    } else {
      usageError(`未知参数 ${flag}`)
    }
  }
  options.baseUrl = options.baseUrl.replace(/\/+$/, '')
  if (!Number.isInteger(options.points) || options.points < 3) {
    usageError(`--points 必须是 ≥3 的整数（含起点与终点），收到 ${options.points}`)
  }
  if (!Number.isInteger(options.intervalMs) || options.intervalMs < 1000) {
    usageError(`--interval 必须 ≥1000（去重窗口 1s），收到 ${options.intervalMs}`)
  }
  if (!options.internalToken) {
    usageError('X-Internal-Token 为空：传 --internal-token 或注入 DELIVERY_INTERNAL_TOKEN')
  }
  return options
}

/** 打印用法并以退出码 2 结束（用法错误与业务失败区分开，便于 CI 判读）。 */
function usageError(message) {
  if (message) console.error(`用法错误：${message}`)
  console.error('用法：node scripts/delivery-rider-demo.mjs '
    + '[--base-url http://localhost:8084] [--points 12] [--internal-token <token>] [--interval 2000]')
  process.exit(2)
}

/** 统一失败出口：打印失败步骤与服务端给的细节，然后 exit 1（不得把失败写成通过）。 */
function fail(step, error) {
  console.error(`\nFAIL [${step}] ${error instanceof Error ? error.message : String(error)}`)
  if (error instanceof Error && error.cause !== undefined) {
    console.error(`  原因：${String(error.cause)}`)
  }
  process.exit(1)
}

/** 断言相等（业务码 / HTTP 状态 / 状态枚举都用它，失败信息带期望值与实际值）。 */
function assertEqual(actual, expected, what) {
  if (actual !== expected) {
    throw new Error(`${what} 断言失败：期望 ${JSON.stringify(expected)}，实际 ${JSON.stringify(actual)}`)
  }
}

/** 睡 ms 毫秒（心跳间隔用；不用定时器循环，串行更直观）。 */
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * 发一次 HTTP 请求并解析统一信封。
 *
 * <p>不因非 2xx 抛错：本脚本要断言「422 + 3007」这类失败响应，状态码由调用方判断。
 * 网络层失败（服务没起、连不上）才抛，带 originally 原因。</p>
 *
 * @param {string} baseUrl 服务基址
 * @param {string} method HTTP 方法
 * @param {string} path 以 / 开头的路径
 * @param {{headers?: object, body?: object}} options 请求头与 JSON 请求体
 * @returns {Promise<{status: number, body: any, raw: string}>}
 */
async function call(baseUrl, method, path, options = {}) {
  const headers = { Accept: 'application/json', ...(options.headers || {}) }
  const init = { method, headers, signal: AbortSignal.timeout(15000) }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json'
    init.body = JSON.stringify(options.body)
  }
  const url = `${baseUrl}${path}`
  let response
  try {
    response = await fetch(url, init)
  } catch (cause) {
    throw new Error(`请求失败 ${method} ${url}：服务未就绪或网络不可达`, { cause })
  }
  const raw = await response.text()
  let body
  try {
    body = raw === '' ? null : JSON.parse(raw)
  } catch {
    throw new Error(`${method} ${path} 响应不是 JSON（HTTP ${response.status}）：${raw.slice(0, 300)}`)
  }
  return { status: response.status, body, raw }
}

/**
 * 生成演示折线：取货点 → 收货点的等分插值，中段加一点垂直于主方向的偏移让它像一条路线。
 * <p>端点严格取原值（t=0 / t=1 时偏移系数为 0），保证最后一个点与收货点完全重合，
 * 送达的围栏校验距离为 0m。</p>
 *
 * @param {number} count 点数（含起点与终点）
 * @returns {Array<{lng: number, lat: number}>}
 */
function buildPolyline(count) {
  const { pickup, address } = DEMO
  const dLng = address.lng - pickup.lng
  const dLat = address.lat - pickup.lat
  const length = Math.hypot(dLng, dLat) || 1
  // 垂直于主方向的单位向量（顺时针 90°），偏移幅度约为 6% 路线长度
  const normalLng = -dLat / length
  const normalLat = dLng / length
  const amplitude = length * 0.06
  const points = []
  for (let i = 0; i < count; i += 1) {
    const t = i / (count - 1)
    const bend = Math.sin(Math.PI * t) * amplitude
    const lng = pickup.lng + dLng * t + normalLng * bend
    const lat = pickup.lat + dLat * t + normalLat * bend
    // 落库列是 decimal(10,6)，先按 6 位收敛，避免浮点尾巴造成「看起来不一样」的日志
    points.push({ lng: round6(lng), lat: round6(lat) })
  }
  // 端点对齐（避免插值 + 偏移的浮点误差把终点推出围栏）
  points[0] = { lng: round6(pickup.lng), lat: round6(pickup.lat) }
  points[count - 1] = { lng: round6(address.lng), lat: round6(address.lat) }
  return points
}

/** 保留 6 位小数（对齐 decimal(10,6)）。 */
function round6(value) {
  return Math.round(value * 1e6) / 1e6
}

/**
 * 两点球面距离（Haversine，米）。
 *
 * <p>两处用途：① 日志核对最后一个折线点确实落在送达围栏内；② 在 recomputedDistanceMeters 里
 * 重算「骑手 ↔ 收货点」距离，与响应里的 distanceMeters 比对（不参与服务端判定，只做交叉校验）。</p>
 */
function haversineMeters(a, b) {
  const R = 6371000
  const toRad = (deg) => (deg * Math.PI) / 180
  const dLat = toRad(b.lat - a.lat)
  const dLng = toRad(b.lng - a.lng)
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
}

/**
 * 按服务端口径重算距离：Haversine 球面直线（地球半径 6371km）+ {@code Math.round} 取整到米。
 *
 * <p>脚本按零依赖约定自带一份实现（不 import 服务端代码）：公式与 `GeoDistance.meters(...)` 同源
 * （同一半径常量、同一 asin(min(1, …)) 夹取），入参用<b>响应里的</b>经纬度，保证比对的是同一组数。</p>
 *
 * @param {{lng: number, lat: number}} from 起点（骑手）
 * @param {{lng: number, lat: number}} to 终点（收货点）
 * @returns {number} 取整到米的距离
 */
function recomputedDistanceMeters(from, to) {
  return Math.round(haversineMeters(from, to))
}

/**
 * 递归收集一段 JSON 树里出现过的所有 key（不区分层级）。
 *
 * <p>用于「送达后响应体不含 lng/lat/dropoff/distanceMeters」：契约口径是这些字段<b>不存在</b>，
 * 不是值为 {@code null}；只查顶层会漏掉嵌套在 {@code data} 里的字段，故必须递归。</p>
 *
 * @param {any} value 已解析的 JSON
 * @param {Set<string>} [acc] 累加器（递归内部用）
 * @returns {Set<string>} 出现过的 key 集合
 */
function collectJsonKeys(value, acc = new Set()) {
  if (Array.isArray(value)) {
    for (const item of value) collectJsonKeys(item, acc)
  } else if (value !== null && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      acc.add(key)
      collectJsonKeys(child, acc)
    }
  }
  return acc
}

/** 断言一段 JSON 树里不含指定字段名（字段不存在，而非值为 null）。 */
function assertNoFieldNames(value, fieldNames, what) {
  const present = collectJsonKeys(value)
  const hit = fieldNames.filter((name) => present.has(name))
  if (hit.length > 0) {
    throw new Error(`${what} 的响应体仍含字段 ${hit.join('/')}（应为字段不存在，不是值为 null）：`
      + JSON.stringify(value).slice(0, 300))
  }
}

/** 买家视角查询骑手实时位置（送达前后都用这一个入口，保证是同一条查询）。 */
function queryRiderLocation(baseUrl, orderId) {
  return call(baseUrl, 'GET', `/delivery/orders/${orderId}/rider-location`,
    { headers: { 'X-User-Id': String(DEMO.consumerId) } })
}

/**
 * 断言「配送中」的一次买家实时位置响应，返回该次响应的距离与收货点。
 *
 * <p>覆盖 spec 的三个点：骑手经纬度=该次心跳坐标（心跳确实刷新了实时位置）、收货点
 * {@code {detail,lng,lat}} 齐全且等于本单收货点、{@code distanceMeters} 与两点重算一致。</p>
 *
 * <p><b>为什么容差是 ±1 米</b>：服务端把 {@code decimal(10,6)} 坐标转 double 后算 Haversine 再
 * {@code Math.round} 到整数米，脚本从 JSON 里读回的是同一个十进制字面量，理论上取整结果相同；
 * 但两条路径的浮点求值顺序（Jackson 反序列化 → BigDecimal.doubleValue() vs JSON.parse）在
 * 恰好 .5 米边界上可能落到相邻可表示值，使取整差 1 米；再加上取整本身固有 ≤0.5 米的误差，
 * 故按 spec「相差不超过 1 米」留 1 米容差，不用严格相等把边界抖动判成失败。</p>
 *
 * @param {any} view 响应信封的 data
 * @param {{lng: number, lat: number}} expectedPoint 该次心跳上报的坐标
 * @param {string} orderId 本单单号（响应里的 orderId 必须与之一致）
 * @param {string} step 失败信息里的步骤名
 * @returns {{distanceMeters: number, dropoff: {detail: string, lng: number, lat: number}}}
 */
function assertDeliveringLocation(view, expectedPoint, orderId, step) {
  if (view === null || view === undefined) {
    throw new Error(`${step} 返回 data=null（配送中应可见；可能是实时位置写入失败）`)
  }
  assertEqual(view.orderId, orderId, `${step} 的 data.orderId`)
  if (typeof view.updatedAt !== 'string' || view.updatedAt === '') {
    throw new Error(`${step} 的 data.updatedAt 缺失（契约必填）：${JSON.stringify(view).slice(0, 300)}`)
  }
  assertEqual(view.lng, expectedPoint.lng, `${step} 的 lng（应为该次心跳坐标）`)
  assertEqual(view.lat, expectedPoint.lat, `${step} 的 lat（应为该次心跳坐标）`)
  const dropoff = view.dropoff
  if (dropoff === null || dropoff === undefined || typeof dropoff !== 'object') {
    throw new Error(`${step} 缺少 data.dropoff（配送中必须返回收货点）：${JSON.stringify(view).slice(0, 300)}`)
  }
  if (typeof dropoff.detail !== 'string' || dropoff.detail === '') {
    throw new Error(`${step} 的 data.dropoff.detail 缺失或为空：${JSON.stringify(dropoff)}`)
  }
  if (!Number.isFinite(dropoff.lng) || !Number.isFinite(dropoff.lat)) {
    throw new Error(`${step} 的 data.dropoff 缺少数值型 lng/lat：${JSON.stringify(dropoff)}`)
  }
  assertEqual(dropoff.lng, DEMO.address.lng, `${step} 的 data.dropoff.lng（应为本单收货点）`)
  assertEqual(dropoff.lat, DEMO.address.lat, `${step} 的 data.dropoff.lat（应为本单收货点）`)
  assertEqual(dropoff.detail, DEMO.address.detail, `${step} 的 data.dropoff.detail（应为本单收货地址）`)

  const distanceMeters = view.distanceMeters
  if (distanceMeters === null || distanceMeters === undefined) {
    throw new Error(`${step} 缺少 data.distanceMeters（收货点齐全时必须返回距离）：`
      + JSON.stringify(view).slice(0, 300))
  }
  if (!Number.isInteger(distanceMeters) || distanceMeters < 0) {
    throw new Error(`${step} 的 data.distanceMeters 不是非负整数米：${JSON.stringify(distanceMeters)}`)
  }
  // 用响应里的两点坐标重算（收货点 ↔ 骑手），与服务端同一算法、同一取整口径
  const recomputed = recomputedDistanceMeters(
    { lng: dropoff.lng, lat: dropoff.lat },
    { lng: view.lng, lat: view.lat })
  if (Math.abs(distanceMeters - recomputed) > DISTANCE_TOLERANCE_M) {
    throw new Error(`${step} 的 distanceMeters=${distanceMeters} 与两点重算值 ${recomputed} 相差超过 `
      + `${DISTANCE_TOLERANCE_M} 米（骑手 ${view.lng},${view.lat} ↔ 收货点 ${dropoff.lng},${dropoff.lat}）`)
  }
  return { distanceMeters, dropoff }
}

/** 信封业务码断言：成功链路一律 code === 0。 */
function assertOk(step, response) {
  assertEqual(response.status, 200, `${step} 的 HTTP 状态`)
  assertEqual(response.body?.code, 0, `${step} 的业务码 code`)
}

/**
 * 主流程：健康自检 → 建单 → 心跳折线 → 送达前买家查询 → 送达 → 送达后买家查询。
 *
 * @param {{baseUrl: string, points: number, internalToken: string, intervalMs: number}} options
 */
async function main(options) {
  const { baseUrl, points, internalToken, intervalMs } = options
  const totalSteps = 6
  console.log(`配送实时链路演示：baseUrl=${baseUrl} 折线 ${points} 点 · 心跳间隔 ${intervalMs}ms`)
  console.log('（D12：直连服务端口，不经网关；X-User-Id 由本脚本按网关口径自注入）')
  console.log('')

  // ── ① 健康自检：先把「服务没起」和「链路断言失败」区分开 ─────────────────────
  const health = await call(baseUrl, 'GET', '/health')
  assertOk('GET /health', health)
  const healthData = health.body?.data
  assertEqual(healthData?.status, 'ok', 'GET /health 的 data.status')
  console.log(`[1/${totalSteps}] 健康自检 GET /health → 200 code=0 service=${healthData?.service} status=${healthData?.status}`)

  // ── ② 内部建单：造 1 条 DELIVERING 订单（D2 坐标必填 / D4 建单即 DELIVERING）──
  // 幂等：tradeOrderId 用时间戳 + 短随机后缀（≤64 字符），Idempotency-Key 用 UUID；重跑不撞唯一键。
  const tradeOrderId = `O-DEMO-${Date.now()}-${randomUUID().slice(0, 8)}`
  const idempotencyKey = randomUUID()
  const createBody = {
    tradeOrderId,
    consumerId: DEMO.consumerId,
    merchantId: DEMO.merchantId,
    riderAccountId: DEMO.riderAccountId,
    merchantPickup: { ...DEMO.pickup },
    address: { ...DEMO.address },
    items: [{ itemId: 'item_demo_20260901', qty: 1 }]
  }
  const created = await call(baseUrl, 'POST', '/delivery/internal/orders', {
    headers: { 'X-Internal-Token': internalToken, 'Idempotency-Key': idempotencyKey },
    body: createBody
  })
  assertOk('POST /delivery/internal/orders', created)
  const orderId = created.body?.data?.orderId
  if (typeof orderId !== 'string' || orderId === '') {
    throw new Error(`建单响应缺少 data.orderId：${created.raw.slice(0, 300)}`)
  }
  assertEqual(created.body?.data?.status, 'DELIVERING', '建单后的订单状态（D4：建单即 DELIVERING）')
  console.log(`[2/${totalSteps}] 内部建单 POST /delivery/internal/orders → 200 code=0 `
    + `orderId=${orderId} status=DELIVERING（tradeOrderId=${tradeOrderId}）`)

  // ── ③ 折线心跳：每 intervalMs 一次 POST /delivery/rider/location ────────────
  // 每 2s 一次 > DELIVERY_HEARTBEAT_DEDUPE_SECONDS(1s)，因此不会被 429 + 2004 限流（D11）。
  // 每次心跳后立刻用「买家」身份查一次实时位置并打印「距收货点 xxx m」：心跳是实时位置唯一的写入源，
  // 这条距离序列本身就是「位置在刷新、距离在收敛」的证据。查询是只读 GET，不受心跳去重窗口限制。
  const polyline = buildPolyline(points)
  console.log(`[3/${totalSteps}] 折线心跳：${points} 点，每 ${intervalMs}ms 一次 `
    + 'POST /delivery/rider/location（每次心跳后买家查询打印距收货点距离）')
  /** 每次心跳后买家查询到的距离（整数米），用于收敛判定与收尾证据。 */
  const distances = []
  let heartbeats = 0
  for (let i = 0; i < polyline.length; i += 1) {
    const point = polyline[i]
    if (i > 0) await sleep(intervalMs)
    const ack = await call(baseUrl, 'POST', '/delivery/rider/location', {
      headers: { 'X-User-Id': String(DEMO.riderAccountId) },
      body: { orderId, lng: point.lng, lat: point.lat, at: new Date().toISOString() }
    })
    assertOk(`第 ${i + 1} 次心跳`, ack)
    assertEqual(ack.body?.data?.orderId, orderId, `第 ${i + 1} 次心跳响应的 data.orderId`)
    heartbeats += 1
    const seq = String(i + 1).padStart(2, '0')
    console.log(`       #${seq}/${points} (${point.lng.toFixed(6)}, ${point.lat.toFixed(6)}) `
      + `→ 200 code=0 acceptedAt=${ack.body?.data?.acceptedAt}`)

    // 该次心跳后的买家查询：查询失败不静默跳过，打印「距离不可用」并 exit 1（口径见文件头）。
    const snapshot = await queryRiderLocation(baseUrl, orderId)
    if (snapshot.status !== 200 || snapshot.body?.code !== 0) {
      console.error(`       #${seq}/${points} 距离不可用(HTTP ${snapshot.status} `
        + `code=${snapshot.body?.code ?? 'none'})`)
      throw new Error(`第 ${i + 1} 次心跳后的买家查询失败：HTTP ${snapshot.status} `
        + `code=${snapshot.body?.code ?? 'none'} body=${snapshot.raw.slice(0, 300)}`)
    }
    // 同一份响应里断言骑手坐标=该次心跳、dropoff 齐全、distanceMeters 与两点重算一致（5.2 的前两条）
    const measured = assertDeliveringLocation(snapshot.body?.data, point, orderId,
      `第 ${i + 1} 次心跳后的买家查询`)
    distances.push(measured.distanceMeters)
    console.log(`       #${seq}/${points} 距收货点 ${measured.distanceMeters} m`)
  }

  // 距离随心跳收敛（任务 5.3）：末 3 次单调不增 + 末次 0m（终点与收货点重合 → spec「距离为零」）
  // + 末次至少比首次小 50%；不满足即 exit 1，并把首次/末次值打出来便于定位。
  const firstDistance = distances[0]
  const lastDistance = distances[distances.length - 1]
  const tail = distances.slice(-CONVERGENCE_TAIL_COUNT)
  const notMonotonic = tail.some((distance, index) => index > 0 && distance > tail[index - 1])
  if (notMonotonic) {
    throw new Error(`距离未随心跳单调不增：最后 ${tail.length} 次为 [${tail.join(', ')}] m`
      + `（首次 ${firstDistance} m，末次 ${lastDistance} m）`)
  }
  if (lastDistance !== 0) {
    throw new Error(`末次距离应为 0m（最后一个折线点与收货点重合，spec「距离为零」），实际 ${lastDistance} m`
      + `（首次 ${firstDistance} m）`)
  }
  if (lastDistance > firstDistance / 2) {
    throw new Error(`末次距离 ${lastDistance} m 未明显小于首次 ${firstDistance} m（要求至少小 50%）`)
  }
  const reductionPercent = firstDistance === 0 ? 0 : Math.round((1 - lastDistance / firstDistance) * 100)
  console.log(`       距离随心跳收敛：距收货点 ${firstDistance} m → ${lastDistance} m`
    + `（末 ${tail.length} 次 [${tail.join(', ')}] m 单调不增，末次较首次小 ${reductionPercent}%）`)

  // ── ④ 送达前买家查询：证明「心跳刷新实时位置」（也作为 422 的正向对照）────────
  const beforeDelivery = await queryRiderLocation(baseUrl, orderId)
  assertOk('送达前买家查询实时位置', beforeDelivery)
  const lastPoint = polyline[polyline.length - 1]
  const before = assertDeliveringLocation(beforeDelivery.body?.data, lastPoint, orderId,
    '送达前买家查询实时位置')
  console.log(`[4/${totalSteps}] 送达前买家查询 GET /delivery/orders/{orderId}/rider-location → `
    + `200 code=0 lng=${lastPoint.lng} lat=${lastPoint.lat} distanceMeters=${before.distanceMeters} `
    + `dropoff=${before.dropoff.detail}（心跳已刷新实时位置，收货点与距离齐全）`)

  // ── ⑤ 送达：终点在 200m 围栏内，DELIVERED 一次性推进状态 ────────────────────
  const terminalDistance = haversineMeters(lastPoint, DEMO.address)
  const delivered = await call(baseUrl, 'POST',
    `/delivery/rider/orders/${orderId}/status`,
    {
      headers: { 'X-User-Id': String(DEMO.riderAccountId) },
      body: { action: 'DELIVERED' }
    })
  assertOk('POST /delivery/rider/orders/{orderId}/status', delivered)
  assertEqual(delivered.body?.data?.status, 'DELIVERED', '送达后的订单状态')
  console.log(`[5/${totalSteps}] 送达上报 POST /delivery/rider/orders/{orderId}/status `
    + `{action:DELIVERED} → 200 code=0 status=DELIVERED`
    + `（终点距送达点 ${terminalDistance.toFixed(1)}m ≤ 围栏 200m）`)

  // ── ⑥ 送达后买家查询：422 + 3007 + reason=LOCATION_NOT_VISIBLE（R10 送达即切断）──
  // 5.2 第三条断言：响应体不含 lng / lat / dropoff / distanceMeters —— 是「字段不存在」，
  // 不是「值为 null」；字段可能在任意层级，故递归查 key（assertNoFieldNames）。
  const afterDelivery = await queryRiderLocation(baseUrl, orderId)
  assertEqual(afterDelivery.status, 422, '送达后买家查询的 HTTP 状态')
  assertEqual(afterDelivery.body?.code, 3007, '送达后买家查询的业务码 code')
  assertEqual(afterDelivery.body?.data?.reason, 'LOCATION_NOT_VISIBLE',
    '送达后买家查询的 data.reason')
  assertNoFieldNames(afterDelivery.body, ['lng', 'lat', 'dropoff', 'distanceMeters'],
    '送达后买家查询')
  console.log(`[6/${totalSteps}] 送达后买家查询 GET /delivery/orders/{orderId}/rider-location → `
    + `422 code=3007 reason=${afterDelivery.body?.data?.reason}`
    + '（已切断，响应树不含 lng/lat/dropoff/distanceMeters）')
  console.log('')

  // ── 收尾：任务 8.3 / 5.3 的固定收尾行（次数按实际打印，并附距离收敛证据）──────
  console.log(`${heartbeats} 次心跳 + 1 次送达 + 距离随心跳收敛`)
  console.log(`  距收货点 ${firstDistance} m → ${lastDistance} m`
    + `（末 ${tail.length} 次单调不增，末次较首次小 ${reductionPercent}%）`)
  console.log(`订单 ${orderId}：心跳 ${heartbeats} 次全 200，送达 1 次 200，`
    + '送达后买家查询 422+3007/LOCATION_NOT_VISIBLE（响应树不含 lng/lat/dropoff/distanceMeters）')
}

try {
  const options = parseArgs(process.argv.slice(2))
  await main(options)
} catch (error) {
  fail('链路断言', error)
}