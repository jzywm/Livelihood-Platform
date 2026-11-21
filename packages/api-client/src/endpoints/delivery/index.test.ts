import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { delivery } from '../../generated'
import type { ApiBody, ApiData } from '../../internal/api-types'
import { deriveEndpointNames } from '../../internal/naming'
import { API_CODE_SUCCESS, setTransportAdapter } from '../../request'
import type { TransportAdapterConfig } from '../../transport'
import * as deliveryEndpoints from './index'

/**
 * delivery 端点模块(任务 3.13)的表驱动用例:每个 operation 一条
 * 「路径 / 方法 / 参数正确 + 返回值经 request() 解包」的断言。
 *
 * 三条口径与 `src/internal/endpoint-usage.test.ts` 一致:
 * - 假 adapter 是传输层既有注入点(`setTransportAdapter`),生产代码不这样做;
 * - 断言假 adapter 收到的 URL / 方法 / 请求体 / 幂等键,再断言函数返回值等于信封里的 `data`
 *   (信封解包只发生在 `request()`,端点函数不自带第二套解包);
 * - 契约路径里的 `{orderId}` / `{alertId}` / `{riderId}` 只是类型键,故每条用例都断言真实 URL 不含 `{`。
 *
 * 返回值样例与请求体样例的类型全部取自生成物(`ApiData` / `ApiBody` / `delivery.components`),
 * 不手写同形结构 —— 样例写错字段在 `tsc` 阶段就失败,这也是「契约改了端点跟着改」的证据。
 *
 * 本机受限 shell 里 vitest 起不来(esbuild spawn EPERM),用例按仓库既有写法编写,
 * 由 `pnpm run test:coverage` 在正常环境执行(见任务书 EVIDENCE)。
 */

interface RecordedCall {
  readonly url: string
  readonly method?: string
  readonly data?: string
  readonly headers: Readonly<Record<string, string>>
}

interface AdapterResult {
  readonly status: number
  readonly data: unknown
}

/** 假 adapter 收到的调用记录(每个用例开始清空) */
let calls: RecordedCall[] = []

/** 成功信封里的 `data`,由各用例指定 */
let payload: unknown = null

/** 非空时让假 adapter 返回失败信封,用于断言业务码错误照常上抛 */
let failure: { readonly code: number; readonly message: string } | null = null

const testAdapter = async (config: TransportAdapterConfig): Promise<AdapterResult> => {
  calls.push({
    url: config.url,
    method: config.method,
    data: config.data,
    headers: { ...config.headers },
  })
  if (failure !== null) {
    return { status: 200, data: { code: failure.code, message: failure.message, data: null } }
  }
  return {
    status: 200,
    data: { code: API_CODE_SUCCESS, message: 'ok', data: payload },
  }
}

beforeEach(() => {
  calls = []
  payload = null
  failure = null
  setTransportAdapter(testAdapter)
})

afterEach(() => {
  setTransportAdapter(null)
})

// ── 固定标识:路径参数替换用 ───────────────────────────────────────────────────

const ORDER_ID = 'DO-20260115-0001'
const ALERT_ID = 'AL-20260115-0001'
const RIDER_ID = 'RDR-20260115-0001'
const RIDER_CAR_ID = 'RDR-20260115-0002'

// ── 请求体固定样例:类型取自生成物,写错字段在编译期就失败 ──────────────────────

const quoteBody: ApiBody<'/delivery/quote', 'post'> = {
  address: { lng: 114.51, lat: 38.04, detail: '裕华区 XX 路 88 号' },
  merchantId: 'm_20260825001',
  items: [{ itemId: 'item_20260825001', qty: 2 }],
  cargo: { cargoType: 'OVERSIZED', weightKg: 120, volumeM3: 1.5 },
}

const orderCreateBody: ApiBody<'/delivery/orders', 'post'> = {
  address: { lng: 114.51, lat: 38.04, detail: '裕华区 XX 路 88 号' },
  receiverName: '李*',
  receiverPhone: '138****5678',
  merchantId: 'm_20260825001',
  items: [{ itemId: 'item_20260825001', qty: 2 }],
  cargo: { cargoType: 'NORMAL', weightKg: 8 },
  remark: '放门口即可',
}

const orderRejectBody: ApiBody<'/delivery/orders/{orderId}/reject', 'post'> = {
  reason: '食材不足，无法出餐',
}

const orderProgressBody: ApiBody<'/delivery/orders/{orderId}/progress', 'post'> = {
  action: 'READY',
}

const riderOrderStatusBody: ApiBody<'/delivery/rider/orders/{orderId}/status', 'post'> = {
  action: 'PICKUP',
}

const riderLocationBody: ApiBody<'/delivery/rider/location', 'post'> = {
  orderId: ORDER_ID,
  lng: 114.5123,
  lat: 38.0412,
  at: '2026-01-15T10:31:00Z',
}

const riderOnlineStatusBody: ApiBody<'/delivery/rider/online-status', 'put'> = {
  status: 'ONLINE',
}

const riderProfileBody: ApiBody<'/delivery/rider/profile', 'put'> = {
  vehicleType: 'CAR',
  vehicleNo: '冀A12345',
  maxLoadKg: 500,
  maxVolumeM3: 2.5,
}

const opsAssignBody: ApiBody<'/delivery/ops/orders/{orderId}/assign', 'post'> = {
  riderId: RIDER_ID,
}

const opsReassignBody: ApiBody<'/delivery/ops/orders/{orderId}/reassign', 'post'> = {
  riderId: RIDER_CAR_ID,
  reason: '原骑手车辆故障，改派汽车运力',
}

const opsCancelBody: ApiBody<'/delivery/ops/orders/{orderId}/cancel', 'post'> = {
  reason: '商户无法出餐，与用户协商取消',
}

const opsRestoreBody: ApiBody<'/delivery/ops/orders/{orderId}/restore', 'post'> = {
  targetStatus: 'READY',
  reason: '定位异常已排除，恢复待取货',
}

const opsAlertResolveBody: ApiBody<'/delivery/ops/alerts/{alertId}/resolve', 'post'> = {
  resolution: 'HANDLED',
  reason: '已电话联系骑手，正在按新路线配送',
}

const opsRiderCreateBody: ApiBody<'/delivery/ops/riders', 'post'> = {
  name: '王*五',
  mobile: '13800000001',
  vehicleType: 'E_BIKE',
  maxLoadKg: 100,
  maxVolumeM3: 0.8,
}

const opsRiderUpdateBody: ApiBody<'/delivery/ops/riders/{riderId}', 'put'> = {
  vehicleType: 'CAR',
  vehicleNo: '冀A54321',
  maxLoadKg: 600,
  maxVolumeM3: 3,
}

const opsRiderStatusBody: ApiBody<'/delivery/ops/riders/{riderId}/status', 'post'> = {
  action: 'DISABLE',
  reason: '健康证过期未补交',
}

const opsRiderVerifyBody: ApiBody<'/delivery/ops/riders/{riderId}/verify', 'post'> = {
  verifyType: 'HEALTH_CERT',
  result: 'PASSED',
  validTo: '2027-01-15',
}

// ── 响应 data 固定样例:同样取生成物类型,保证解包后的形状与契约一致 ────────────

const orderItem: delivery.components['schemas']['DeliveryOrderItem'] = {
  orderId: ORDER_ID,
  merchantName: 'XX 食材',
  status: 'DELIVERING',
  totalAmount: 506,
  deliveryFee: 6,
  createdAt: '2026-01-15T10:30:00Z',
  estimatedAt: '2026-01-15T11:05:00Z',
}

const orderPage: ApiData<'/delivery/orders', 'get'> = {
  list: [orderItem],
  total: 1,
  page: 1,
  pageSize: 20,
}

const quoteResult: ApiData<'/delivery/quote', 'post'> = {
  deliverable: true,
  deliveryFee: 12,
  estimatedMinutes: 35,
  vehicleRequired: 'CAR',
}

const orderSubmitResult: ApiData<'/delivery/orders', 'post'> = {
  orderId: ORDER_ID,
  status: 'PENDING_ACCEPT',
  deliveryFee: 6,
  estimatedAt: '2026-01-15T11:05:00Z',
}

const orderDetail: ApiData<'/delivery/orders/{orderId}', 'get'> = {
  orderId: ORDER_ID,
  address: '裕华区 XX 路 88 号',
  receiverName: '李*',
  merchantName: 'XX 食材',
  items: [{ name: '土豆', qty: 2 }],
  totalAmount: 506,
  deliveryFee: 6,
  status: 'DELIVERING',
  riderName: '王*五',
  timeline: [
    { status: 'READY', at: '2026-01-15T10:35:00Z' },
    { status: 'DELIVERING', at: '2026-01-15T10:40:00Z' },
  ],
  estimatedAt: '2026-01-15T11:05:00Z',
  createdAt: '2026-01-15T10:30:00Z',
}

const trackResult: ApiData<'/delivery/orders/{orderId}/track', 'get'> = {
  orderId: ORDER_ID,
  points: [
    { lng: 114.5123, lat: 38.0412, at: '2026-01-15T10:41:00Z', hash: 'a3f2b1c0' },
    { lng: 114.5131, lat: 38.0419, at: '2026-01-15T10:41:30Z', hash: 'b4e3c2d1' },
  ],
  hash: '9c8d7e6f5a4b3c2d',
  chainHead: '0x1a2b3c',
  chainTail: null,
  nextCursor: 'CUR-2',
  hasMore: true,
}

const riderRealtimeLocation: ApiData<'/delivery/orders/{orderId}/rider-location', 'get'> = {
  orderId: ORDER_ID,
  riderName: '王*五',
  vehicleType: 'E_BIKE',
  lng: 114.5123,
  lat: 38.0412,
  updatedAt: '2026-01-15T10:41:00Z',
}

const urgeResult: ApiData<'/delivery/orders/{orderId}/urge', 'post'> = {
  orderId: ORDER_ID,
  urgedAt: '2026-01-15T10:45:00Z',
}

const confirmResult: ApiData<'/delivery/orders/{orderId}/confirm', 'post'> = {
  orderId: ORDER_ID,
  status: 'COMPLETED',
}

const refundInfo: delivery.components['schemas']['RefundInfo'] = {
  refundId: 'RF-20260115-0001',
  status: 'PROCESSING',
  amount: 506,
  updatedAt: '2026-01-15T11:00:00Z',
}

const merchantOrderPage: ApiData<'/delivery/orders/merchant', 'get'> = {
  list: [{ ...orderItem, status: 'PREPARING', deadlineAt: '2026-01-15T10:50:00Z' }],
  total: 1,
  page: 1,
  pageSize: 20,
}

const acceptResult: ApiData<'/delivery/orders/{orderId}/accept', 'post'> = {
  orderId: ORDER_ID,
  status: 'PREPARING',
}

const rejectResult: ApiData<'/delivery/orders/{orderId}/reject', 'post'> = {
  orderId: ORDER_ID,
  status: 'CANCELLED',
}

const progressResult: ApiData<'/delivery/orders/{orderId}/progress', 'post'> = {
  orderId: ORDER_ID,
  status: 'READY',
}

const transferResult: ApiData<'/delivery/orders/{orderId}/transfer', 'post'> = {
  orderId: ORDER_ID,
  status: 'READY',
}

const riderTaskItem: delivery.components['schemas']['RiderTaskItem'] = {
  orderId: ORDER_ID,
  status: 'READY',
  pickup: { name: 'XX 食材（万达店）', lng: 114.5101, lat: 38.0402, detail: '裕华区 XX 路 88 号' },
  dropoff: { name: '恒大华府 3 号楼', lng: 114.5215, lat: 38.0455 },
  cargo: { cargoType: 'OVERSIZED', weightKg: 120, volumeM3: 1.5 },
  vehicleRequired: 'CAR',
  estimatedAt: '2026-01-15T11:05:00Z',
  createdAt: '2026-01-15T10:30:00Z',
}

const riderTaskPage: ApiData<'/delivery/rider/tasks', 'get'> = {
  list: [riderTaskItem],
  total: 1,
  page: 1,
  pageSize: 20,
}

const riderAcceptResult: ApiData<'/delivery/rider/tasks/{orderId}/accept', 'post'> = {
  orderId: ORDER_ID,
  status: 'DELIVERING',
}

const riderOrderDetail: ApiData<'/delivery/rider/orders/{orderId}', 'get'> = {
  ...riderTaskItem,
  status: 'DELIVERING',
  receiverName: '李*',
  receiverPhone: '138****5678',
  contact: { mode: 'VIRTUAL_NUMBER', value: '虚拟号 400-000-0000 转 1234' },
  items: [{ name: '土豆', qty: 2 }],
  navMode: 'DRIVE',
}

const riderOrderStatusResult: ApiData<'/delivery/rider/orders/{orderId}/status', 'post'> = {
  orderId: ORDER_ID,
  status: 'DELIVERING',
}

const riderLocationAck: ApiData<'/delivery/rider/location', 'post'> = {
  orderId: ORDER_ID,
  acceptedAt: '2026-01-15T10:41:00Z',
}

const riderOnlineStatusResult: ApiData<'/delivery/rider/online-status', 'put'> = {
  riderId: RIDER_ID,
  onlineStatus: 'ONLINE',
  updatedAt: '2026-01-15T10:20:00Z',
}

const riderProfileDetail: delivery.components['schemas']['RiderProfileDetail'] = {
  riderId: RIDER_ID,
  name: '王*五',
  vehicleType: 'CAR',
  vehicleNo: '冀A12345',
  maxLoadKg: 500,
  maxVolumeM3: 2.5,
  healthCertStatus: 'VALID',
  healthCertValidTo: '2027-01-15',
  backgroundCheck: 'PASSED',
  completionRate: 0.98,
  enabled: true,
}

const opsOverview: ApiData<'/delivery/ops/overview', 'get'> = {
  orderCount: 128,
  completionRate: 0.96,
  abnormalCount: 3,
  onlineRiders: 12,
  pendingAssign: 4,
  overdue: 2,
  deviation: 1,
}

const opsOrderItem: delivery.components['schemas']['OpsOrderItem'] = {
  orderId: ORDER_ID,
  merchantName: 'XX 食材',
  status: 'READY',
  createdAt: '2026-01-15T10:30:00Z',
  pickup: { name: 'XX 食材（万达店）', lng: 114.5101, lat: 38.0402 },
  dropoff: { name: '恒大华府 3 号楼', lng: 114.5215, lat: 38.0455 },
  cargo: { cargoType: 'NORMAL', weightKg: 8 },
  vehicleRequired: 'E_BIKE',
  estimatedAt: '2026-01-15T11:05:00Z',
  deadlineAt: '2026-01-15T10:50:00Z',
}

const opsOrderPage: ApiData<'/delivery/ops/orders', 'get'> = {
  list: [opsOrderItem],
  total: 1,
  page: 1,
  pageSize: 20,
}

const opsAssignResult: ApiData<'/delivery/ops/orders/{orderId}/assign', 'post'> = {
  orderId: ORDER_ID,
  riderId: RIDER_ID,
  status: 'DELIVERING',
}

const opsCancelResult: ApiData<'/delivery/ops/orders/{orderId}/cancel', 'post'> = {
  orderId: ORDER_ID,
  status: 'CANCELLED',
  refund: refundInfo,
}

const opsRestoreResult: ApiData<'/delivery/ops/orders/{orderId}/restore', 'post'> = {
  orderId: ORDER_ID,
  status: 'READY',
}

const opsAlertItem: delivery.components['schemas']['OpsAlertItem'] = {
  alertId: ALERT_ID,
  orderId: ORDER_ID,
  type: 'OVERDUE',
  detail: '预计送达已超时 15 分钟',
  detectedAt: '2026-01-15T11:20:00Z',
  status: 'OPEN',
}

const opsAlertPage: ApiData<'/delivery/ops/alerts', 'get'> = {
  list: [opsAlertItem],
  total: 1,
  page: 1,
  pageSize: 20,
}

const opsAlertResolveResult: ApiData<'/delivery/ops/alerts/{alertId}/resolve', 'post'> = {
  alertId: ALERT_ID,
  status: 'RESOLVED',
  resolvedAt: '2026-01-15T11:25:00Z',
}

const riderItem: delivery.components['schemas']['RiderItem'] = {
  riderId: RIDER_ID,
  name: '王*五',
  realnameStatus: true,
  healthCertStatus: 'VALID',
  completionRate: 0.98,
  onlineStatus: 'ONLINE',
  enabled: true,
  vehicleType: 'E_BIKE',
  vehicleNo: '冀A12345',
  maxLoadKg: 100,
  maxVolumeM3: 0.8,
}

const riderPage: ApiData<'/delivery/ops/riders', 'get'> = {
  list: [riderItem],
  total: 1,
  page: 1,
  pageSize: 20,
}

const riderDetail: delivery.components['schemas']['RiderDetail'] = {
  ...riderItem,
  healthCert: { status: 'VALID', validTo: '2027-01-15' },
  backgroundCheck: 'PASSED',
  overdueRate: 0.02,
  complaintCount: 0,
}

const riderCandidatesResult: ApiData<'/delivery/ops/riders/candidates', 'get'> = {
  riders: [
    {
      riderId: RIDER_ID,
      distanceKm: 1.2,
      currentLoad: 1,
      vehicleMatch: true,
      onlineStatus: 'ONLINE',
    },
  ],
}

const riderStatusResult: ApiData<'/delivery/ops/riders/{riderId}/status', 'post'> = {
  riderId: RIDER_ID,
  enabled: false,
}

const riderLocationsResult: ApiData<'/delivery/ops/riders/locations', 'get'> = {
  riders: [
    {
      riderId: RIDER_ID,
      name: '王*五',
      lng: 114.5123,
      lat: 38.0412,
      onlineStatus: 'DELIVERING',
      currentOrderId: ORDER_ID,
      vehicleType: 'E_BIKE',
      updatedAt: '2026-01-15T10:41:00Z',
    },
  ],
}

// ── 契约声明 `Idempotency-Key` 的写操作:幂等键形态取自 `newIdempotencyKey` ─────

const ORDER_IDEMPOTENCY_KEY = 'delivery.order:11111111-2222-4333-8444-555555555555'
const RIDER_ACCEPT_IDEMPOTENCY_KEY = 'delivery.accept:66666666-7777-4888-8999-000000000000'
const ASSIGN_IDEMPOTENCY_KEY = 'delivery.assign:aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const REASSIGN_IDEMPOTENCY_KEY = 'delivery.reassign:22222222-3333-4444-8555-666666666666'

interface EndpointCase {
  /** 端点函数名;同时用于「导出函数齐备」的断言 */
  readonly name: keyof typeof deliveryEndpoints
  /** 用例标题 */
  readonly title: string
  /** 契约路径(动态段保留 `{param}`),用于核对函数名确实由派生器产出 */
  readonly path: string
  readonly method: 'GET' | 'POST' | 'PUT'
  /** 期望的完整 URL(含查询串) */
  readonly url: string
  /** 期望请求体(仅写操作);`undefined` 表示无请求体 */
  readonly body?: unknown
  /** 期望透传的幂等键(仅契约声明 `Idempotency-Key` 的写操作) */
  readonly idempotencyKey?: string
  /** 信封 data 与期望返回值 */
  readonly data: unknown
  readonly run: () => Promise<unknown>
}

const cases: EndpointCase[] = [
  {
    name: 'createQuote',
    title: 'createQuote:POST /delivery/quote,报价入参进请求体',
    path: '/delivery/quote',
    method: 'POST',
    url: '/delivery/quote',
    body: quoteBody,
    data: quoteResult,
    run: () => deliveryEndpoints.createQuote(quoteBody),
  },
  {
    name: 'listOrders',
    title: 'listOrders:GET /delivery/orders,分页与状态筛选进入查询串',
    path: '/delivery/orders',
    method: 'GET',
    url: '/delivery/orders?page=1&pageSize=20&status=DELIVERING',
    data: orderPage,
    run: () =>
      deliveryEndpoints.listOrders({ page: 1, pageSize: 20, status: 'DELIVERING' }),
  },
  {
    name: 'createOrders',
    title: 'createOrders:POST /delivery/orders,请求体 + 幂等键透传',
    path: '/delivery/orders',
    method: 'POST',
    url: '/delivery/orders',
    body: orderCreateBody,
    idempotencyKey: ORDER_IDEMPOTENCY_KEY,
    data: orderSubmitResult,
    run: () =>
      deliveryEndpoints.createOrders(orderCreateBody, { idempotencyKey: ORDER_IDEMPOTENCY_KEY }),
  },
  {
    name: 'getOrders',
    title: 'getOrders:GET /delivery/orders/{orderId},路径参数替换',
    path: '/delivery/orders/{orderId}',
    method: 'GET',
    url: `/delivery/orders/${ORDER_ID}`,
    data: orderDetail,
    run: () => deliveryEndpoints.getOrders(ORDER_ID),
  },
  {
    name: 'getOrdersTrack',
    title: 'getOrdersTrack:GET /delivery/orders/{orderId}/track,游标与每段点数进入查询串',
    path: '/delivery/orders/{orderId}/track',
    method: 'GET',
    url: `/delivery/orders/${ORDER_ID}/track?cursor=CUR-1&limit=200`,
    data: trackResult,
    run: () => deliveryEndpoints.getOrdersTrack(ORDER_ID, { cursor: 'CUR-1', limit: 200 }),
  },
  {
    name: 'getOrdersRiderLocation',
    title: 'getOrdersRiderLocation:GET /delivery/orders/{orderId}/rider-location,路径参数替换',
    path: '/delivery/orders/{orderId}/rider-location',
    method: 'GET',
    url: `/delivery/orders/${ORDER_ID}/rider-location`,
    data: riderRealtimeLocation,
    run: () => deliveryEndpoints.getOrdersRiderLocation(ORDER_ID),
  },
  {
    name: 'urgeOrders',
    title: 'urgeOrders:POST /delivery/orders/{orderId}/urge,无请求体',
    path: '/delivery/orders/{orderId}/urge',
    method: 'POST',
    url: `/delivery/orders/${ORDER_ID}/urge`,
    data: urgeResult,
    run: () => deliveryEndpoints.urgeOrders(ORDER_ID),
  },
  {
    name: 'confirmOrders',
    title: 'confirmOrders:POST /delivery/orders/{orderId}/confirm,无请求体',
    path: '/delivery/orders/{orderId}/confirm',
    method: 'POST',
    url: `/delivery/orders/${ORDER_ID}/confirm`,
    data: confirmResult,
    run: () => deliveryEndpoints.confirmOrders(ORDER_ID),
  },
  {
    name: 'getOrdersRefund',
    title: 'getOrdersRefund:GET /delivery/orders/{orderId}/refund,退款进度只读透传',
    path: '/delivery/orders/{orderId}/refund',
    method: 'GET',
    url: `/delivery/orders/${ORDER_ID}/refund`,
    data: refundInfo,
    run: () => deliveryEndpoints.getOrdersRefund(ORDER_ID),
  },
  {
    name: 'listOrdersMerchant',
    title: 'listOrdersMerchant:GET /delivery/orders/merchant,分页与状态筛选进入查询串',
    path: '/delivery/orders/merchant',
    method: 'GET',
    url: '/delivery/orders/merchant?page=1&pageSize=20&status=PREPARING',
    data: merchantOrderPage,
    run: () =>
      deliveryEndpoints.listOrdersMerchant({ page: 1, pageSize: 20, status: 'PREPARING' }),
  },
  {
    name: 'acceptOrders',
    title: 'acceptOrders:POST /delivery/orders/{orderId}/accept,商户接单',
    path: '/delivery/orders/{orderId}/accept',
    method: 'POST',
    url: `/delivery/orders/${ORDER_ID}/accept`,
    data: acceptResult,
    run: () => deliveryEndpoints.acceptOrders(ORDER_ID),
  },
  {
    name: 'rejectOrders',
    title: 'rejectOrders:POST /delivery/orders/{orderId}/reject,拒单原因进请求体',
    path: '/delivery/orders/{orderId}/reject',
    method: 'POST',
    url: `/delivery/orders/${ORDER_ID}/reject`,
    body: orderRejectBody,
    data: rejectResult,
    run: () => deliveryEndpoints.rejectOrders(ORDER_ID, orderRejectBody),
  },
  {
    name: 'progressOrders',
    title: 'progressOrders:POST /delivery/orders/{orderId}/progress,备货/出餐动作进请求体',
    path: '/delivery/orders/{orderId}/progress',
    method: 'POST',
    url: `/delivery/orders/${ORDER_ID}/progress`,
    body: orderProgressBody,
    data: progressResult,
    run: () => deliveryEndpoints.progressOrders(ORDER_ID, orderProgressBody),
  },
  {
    name: 'transferOrders',
    title: 'transferOrders:POST /delivery/orders/{orderId}/transfer,转运营调度',
    path: '/delivery/orders/{orderId}/transfer',
    method: 'POST',
    url: `/delivery/orders/${ORDER_ID}/transfer`,
    data: transferResult,
    run: () => deliveryEndpoints.transferOrders(ORDER_ID),
  },
  {
    name: 'listRiderTasks',
    title: 'listRiderTasks:GET /delivery/rider/tasks,任务范围与分页进入查询串',
    path: '/delivery/rider/tasks',
    method: 'GET',
    url: '/delivery/rider/tasks?scope=PENDING&page=1&pageSize=20',
    data: riderTaskPage,
    run: () =>
      deliveryEndpoints.listRiderTasks({ scope: 'PENDING', page: 1, pageSize: 20 }),
  },
  {
    name: 'acceptRiderTasks',
    title: 'acceptRiderTasks:POST /delivery/rider/tasks/{orderId}/accept,抢单 + 幂等键透传',
    path: '/delivery/rider/tasks/{orderId}/accept',
    method: 'POST',
    url: `/delivery/rider/tasks/${ORDER_ID}/accept`,
    idempotencyKey: RIDER_ACCEPT_IDEMPOTENCY_KEY,
    data: riderAcceptResult,
    run: () =>
      deliveryEndpoints.acceptRiderTasks(ORDER_ID, {
        idempotencyKey: RIDER_ACCEPT_IDEMPOTENCY_KEY,
      }),
  },
  {
    name: 'getRiderOrders',
    title: 'getRiderOrders:GET /delivery/rider/orders/{orderId},路径参数替换',
    path: '/delivery/rider/orders/{orderId}',
    method: 'GET',
    url: `/delivery/rider/orders/${ORDER_ID}`,
    data: riderOrderDetail,
    run: () => deliveryEndpoints.getRiderOrders(ORDER_ID),
  },
  {
    name: 'statusRiderOrders',
    title: 'statusRiderOrders:POST /delivery/rider/orders/{orderId}/status,取货/送达动作进请求体',
    path: '/delivery/rider/orders/{orderId}/status',
    method: 'POST',
    url: `/delivery/rider/orders/${ORDER_ID}/status`,
    body: riderOrderStatusBody,
    data: riderOrderStatusResult,
    run: () => deliveryEndpoints.statusRiderOrders(ORDER_ID, riderOrderStatusBody),
  },
  {
    name: 'createRiderLocation',
    title: 'createRiderLocation:POST /delivery/rider/location,心跳坐标进请求体',
    path: '/delivery/rider/location',
    method: 'POST',
    url: '/delivery/rider/location',
    body: riderLocationBody,
    data: riderLocationAck,
    run: () => deliveryEndpoints.createRiderLocation(riderLocationBody),
  },
  {
    name: 'updateRiderOnlineStatus',
    title: 'updateRiderOnlineStatus:PUT /delivery/rider/online-status,在线状态进请求体',
    path: '/delivery/rider/online-status',
    method: 'PUT',
    url: '/delivery/rider/online-status',
    body: riderOnlineStatusBody,
    data: riderOnlineStatusResult,
    run: () => deliveryEndpoints.updateRiderOnlineStatus(riderOnlineStatusBody),
  },
  {
    name: 'listRiderProfile',
    title: 'listRiderProfile:GET /delivery/rider/profile,无参数',
    path: '/delivery/rider/profile',
    method: 'GET',
    url: '/delivery/rider/profile',
    data: riderProfileDetail,
    run: () => deliveryEndpoints.listRiderProfile(),
  },
  {
    name: 'updateRiderProfile',
    title: 'updateRiderProfile:PUT /delivery/rider/profile,车辆信息进请求体',
    path: '/delivery/rider/profile',
    method: 'PUT',
    url: '/delivery/rider/profile',
    body: riderProfileBody,
    data: riderProfileDetail,
    run: () => deliveryEndpoints.updateRiderProfile(riderProfileBody),
  },
  {
    name: 'listOpsOverview',
    title: 'listOpsOverview:GET /delivery/ops/overview,无参数',
    path: '/delivery/ops/overview',
    method: 'GET',
    url: '/delivery/ops/overview',
    data: opsOverview,
    run: () => deliveryEndpoints.listOpsOverview(),
  },
  {
    name: 'listOpsOrders',
    title: 'listOpsOrders:GET /delivery/ops/orders,分页与状态筛选进入查询串',
    path: '/delivery/ops/orders',
    method: 'GET',
    url: '/delivery/ops/orders?page=1&pageSize=20&status=READY',
    data: opsOrderPage,
    run: () => deliveryEndpoints.listOpsOrders({ page: 1, pageSize: 20, status: 'READY' }),
  },
  {
    name: 'assignOpsOrders',
    title: 'assignOpsOrders:POST /delivery/ops/orders/{orderId}/assign,请求体 + 幂等键透传',
    path: '/delivery/ops/orders/{orderId}/assign',
    method: 'POST',
    url: `/delivery/ops/orders/${ORDER_ID}/assign`,
    body: opsAssignBody,
    idempotencyKey: ASSIGN_IDEMPOTENCY_KEY,
    data: opsAssignResult,
    run: () =>
      deliveryEndpoints.assignOpsOrders(ORDER_ID, opsAssignBody, {
        idempotencyKey: ASSIGN_IDEMPOTENCY_KEY,
      }),
  },
  {
    name: 'reassignOpsOrders',
    title: 'reassignOpsOrders:POST /delivery/ops/orders/{orderId}/reassign,请求体 + 幂等键透传',
    path: '/delivery/ops/orders/{orderId}/reassign',
    method: 'POST',
    url: `/delivery/ops/orders/${ORDER_ID}/reassign`,
    body: opsReassignBody,
    idempotencyKey: REASSIGN_IDEMPOTENCY_KEY,
    data: opsAssignResult,
    run: () =>
      deliveryEndpoints.reassignOpsOrders(ORDER_ID, opsReassignBody, {
        idempotencyKey: REASSIGN_IDEMPOTENCY_KEY,
      }),
  },
  {
    name: 'cancelOpsOrders',
    title: 'cancelOpsOrders:POST /delivery/ops/orders/{orderId}/cancel,取消原因进请求体',
    path: '/delivery/ops/orders/{orderId}/cancel',
    method: 'POST',
    url: `/delivery/ops/orders/${ORDER_ID}/cancel`,
    body: opsCancelBody,
    data: opsCancelResult,
    run: () => deliveryEndpoints.cancelOpsOrders(ORDER_ID, opsCancelBody),
  },
  {
    name: 'restoreOpsOrders',
    title: 'restoreOpsOrders:POST /delivery/ops/orders/{orderId}/restore,目标状态进请求体',
    path: '/delivery/ops/orders/{orderId}/restore',
    method: 'POST',
    url: `/delivery/ops/orders/${ORDER_ID}/restore`,
    body: opsRestoreBody,
    data: opsRestoreResult,
    run: () => deliveryEndpoints.restoreOpsOrders(ORDER_ID, opsRestoreBody),
  },
  {
    name: 'listOpsAlerts',
    title: 'listOpsAlerts:GET /delivery/ops/alerts,异常类型筛选进入查询串',
    path: '/delivery/ops/alerts',
    method: 'GET',
    url: '/delivery/ops/alerts?page=1&pageSize=20&type=OVERDUE',
    data: opsAlertPage,
    run: () => deliveryEndpoints.listOpsAlerts({ page: 1, pageSize: 20, type: 'OVERDUE' }),
  },
  {
    name: 'resolveOpsAlerts',
    title: 'resolveOpsAlerts:POST /delivery/ops/alerts/{alertId}/resolve,处置结果进请求体',
    path: '/delivery/ops/alerts/{alertId}/resolve',
    method: 'POST',
    url: `/delivery/ops/alerts/${ALERT_ID}/resolve`,
    body: opsAlertResolveBody,
    data: opsAlertResolveResult,
    run: () => deliveryEndpoints.resolveOpsAlerts(ALERT_ID, opsAlertResolveBody),
  },
  {
    name: 'listOpsRiders',
    title: 'listOpsRiders:GET /delivery/ops/riders,在线状态与车型筛选进入查询串',
    path: '/delivery/ops/riders',
    method: 'GET',
    url: '/delivery/ops/riders?page=1&pageSize=20&onlineStatus=ONLINE&vehicleType=E_BIKE',
    data: riderPage,
    run: () =>
      deliveryEndpoints.listOpsRiders({
        page: 1,
        pageSize: 20,
        onlineStatus: 'ONLINE',
        vehicleType: 'E_BIKE',
      }),
  },
  {
    name: 'createOpsRiders',
    title: 'createOpsRiders:POST /delivery/ops/riders,代建档案进请求体',
    path: '/delivery/ops/riders',
    method: 'POST',
    url: '/delivery/ops/riders',
    body: opsRiderCreateBody,
    data: riderDetail,
    run: () => deliveryEndpoints.createOpsRiders(opsRiderCreateBody),
  },
  {
    name: 'listOpsRidersCandidates',
    title: 'listOpsRidersCandidates:GET /delivery/ops/riders/candidates,orderId 为必填查询参数',
    path: '/delivery/ops/riders/candidates',
    method: 'GET',
    url: `/delivery/ops/riders/candidates?orderId=${ORDER_ID}`,
    data: riderCandidatesResult,
    run: () => deliveryEndpoints.listOpsRidersCandidates({ orderId: ORDER_ID }),
  },
  {
    name: 'getOpsRiders',
    title: 'getOpsRiders:GET /delivery/ops/riders/{riderId},路径参数替换',
    path: '/delivery/ops/riders/{riderId}',
    method: 'GET',
    url: `/delivery/ops/riders/${RIDER_ID}`,
    data: riderDetail,
    run: () => deliveryEndpoints.getOpsRiders(RIDER_ID),
  },
  {
    name: 'updateOpsRiders',
    title: 'updateOpsRiders:PUT /delivery/ops/riders/{riderId},车辆信息进请求体',
    path: '/delivery/ops/riders/{riderId}',
    method: 'PUT',
    url: `/delivery/ops/riders/${RIDER_ID}`,
    body: opsRiderUpdateBody,
    data: riderDetail,
    run: () => deliveryEndpoints.updateOpsRiders(RIDER_ID, opsRiderUpdateBody),
  },
  {
    name: 'statusOpsRiders',
    title: 'statusOpsRiders:POST /delivery/ops/riders/{riderId}/status,停用/启用动作进请求体',
    path: '/delivery/ops/riders/{riderId}/status',
    method: 'POST',
    url: `/delivery/ops/riders/${RIDER_ID}/status`,
    body: opsRiderStatusBody,
    data: riderStatusResult,
    run: () => deliveryEndpoints.statusOpsRiders(RIDER_ID, opsRiderStatusBody),
  },
  {
    name: 'verifyOpsRiders',
    title: 'verifyOpsRiders:POST /delivery/ops/riders/{riderId}/verify,核验结果进请求体',
    path: '/delivery/ops/riders/{riderId}/verify',
    method: 'POST',
    url: `/delivery/ops/riders/${RIDER_ID}/verify`,
    body: opsRiderVerifyBody,
    data: riderDetail,
    run: () => deliveryEndpoints.verifyOpsRiders(RIDER_ID, opsRiderVerifyBody),
  },
  {
    name: 'listOpsRidersLocations',
    title: 'listOpsRidersLocations:GET /delivery/ops/riders/locations,无参数',
    path: '/delivery/ops/riders/locations',
    method: 'GET',
    url: '/delivery/ops/riders/locations',
    data: riderLocationsResult,
    run: () => deliveryEndpoints.listOpsRidersLocations(),
  },
]

describe('delivery 端点模块:一个 operation 一个具名导出函数', () => {
  const exportedFunctions = Object.entries(deliveryEndpoints)
    .filter(([, value]) => typeof value === 'function')
    .map(([name]) => name)
    .sort()

  it('导出函数数为契约 operation 数(38),且与表驱动用例一一对应', () => {
    expect(exportedFunctions).toHaveLength(38)
    expect(exportedFunctions).toHaveLength(cases.length)
    expect(new Set(exportedFunctions).size).toBe(38)
    expect(exportedFunctions).toEqual(cases.map((testCase) => testCase.name).sort())
  })

  it('函数名全部由命名派生器给出(未手写映射、未登记 nameOverrides)', () => {
    const derived = deriveEndpointNames(
      cases.map((testCase) => ({ method: testCase.method, path: testCase.path })),
    )
    expect(derived.map((endpoint) => endpoint.name)).toEqual(cases.map((testCase) => testCase.name))
    expect(derived.every((endpoint) => !endpoint.overridden)).toBe(true)
  })
})

describe('delivery 端点:路径 / 方法 / 参数正确 + 返回值经 request() 解包', () => {
  it.each(cases)('$title', async (testCase) => {
    payload = testCase.data

    const result = await testCase.run()

    expect(calls).toHaveLength(1)
    const [call] = calls
    // 契约路径里的 `{param}` 只是类型键:真实地址必须已替换
    expect(call.url).not.toContain('{')
    expect(call.url).toBe(testCase.url)
    expect(call.method?.toUpperCase()).toBe(testCase.method)

    if (testCase.body === undefined) {
      expect(call.data).toBeUndefined()
    } else {
      expect(JSON.parse(call.data ?? 'null')).toEqual(testCase.body)
    }

    // 信封在 request() 内解开:返回的就是 data,不是 Envelope
    expect(result).toEqual(testCase.data)
    expect(result).not.toHaveProperty('code')
  })
})

describe('delivery 端点:契约声明 Idempotency-Key 的写操作', () => {
  const idempotentCases = cases.filter((testCase) => testCase.idempotencyKey !== undefined)

  it('四条写操作(下单 / 抢单 / 派单 / 改派)都显式透传调用方给的幂等键', async () => {
    expect(idempotentCases.map((testCase) => testCase.name).sort()).toEqual([
      'acceptRiderTasks',
      'assignOpsOrders',
      'createOrders',
      'reassignOpsOrders',
    ])

    for (const testCase of idempotentCases) {
      calls = []
      payload = testCase.data

      await testCase.run()

      expect(calls[0].headers['Idempotency-Key']).toBe(testCase.idempotencyKey)
    }
  })

  it('同一幂等键重复调用时原样透传,端点层不换新键', async () => {
    payload = orderSubmitResult

    await deliveryEndpoints.createOrders(orderCreateBody, {
      idempotencyKey: ORDER_IDEMPOTENCY_KEY,
    })
    await deliveryEndpoints.createOrders(orderCreateBody, {
      idempotencyKey: ORDER_IDEMPOTENCY_KEY,
    })

    expect(calls).toHaveLength(2)
    expect(calls[0].headers['Idempotency-Key']).toBe(ORDER_IDEMPOTENCY_KEY)
    expect(calls[1].headers['Idempotency-Key']).toBe(ORDER_IDEMPOTENCY_KEY)
  })

  it('契约未声明幂等键的写操作不接收该参数(函数元数不含 options)', () => {
    for (const name of [
      'createQuote',
      'rejectOrders',
      'progressOrders',
      'createRiderLocation',
      'updateRiderOnlineStatus',
      'cancelOpsOrders',
      'restoreOpsOrders',
      'resolveOpsAlerts',
      'createOpsRiders',
      'statusOpsRiders',
      'verifyOpsRiders',
    ] as const) {
      expect(deliveryEndpoints[name].length).toBeLessThanOrEqual(2)
    }
  })

  it('业务码错误照常上抛,端点层不做第二套错误处理', async () => {
    failure = { code: 3007, message: '当前状态不允许该操作' }

    await expect(
      deliveryEndpoints.acceptRiderTasks(ORDER_ID, {
        idempotencyKey: RIDER_ACCEPT_IDEMPOTENCY_KEY,
      }),
    ).rejects.toThrow('当前状态不允许该操作')
  })
})

describe('delivery 端点:查询参数缺省', () => {
  it('列表端点缺省时不带查询串(分页由调用方按需给)', async () => {
    payload = orderPage

    await deliveryEndpoints.listOrders()

    expect(calls[0].url).toBe('/delivery/orders')
  })

  it('轨迹端点只给路径参数时 URL 不带查询串', async () => {
    payload = trackResult

    await deliveryEndpoints.getOrdersTrack(ORDER_ID)

    expect(calls[0].url).toBe(`/delivery/orders/${ORDER_ID}/track`)
  })

  it('运营预警列表缺省时不带查询串', async () => {
    payload = opsAlertPage

    await deliveryEndpoints.listOpsAlerts()

    expect(calls[0].url).toBe('/delivery/ops/alerts')
  })
})