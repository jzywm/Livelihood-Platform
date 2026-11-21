/**
 * delivery(配送)联调 handler —— 服务无后端实现,按契约返结构合法响应(任务 5.2)。
 *
 * 覆盖:`services/delivery/docs/openapi.yaml` 的全部查询端点(用户侧订单、轨迹、
 * 骑手实时位置、退款进度、商家订单、骑手任务/详情/档案、运营总览/订单/告警/骑手/候选/位置)。
 * 网关尚未放行 delivery 路由(口径 P-05),这也是本服务最需要联调通道的原因。
 */
import { http } from 'msw'
import type { delivery } from '@minsheng/api-client'
import { apiPattern } from '../env'
import { fail, ok } from '../envelope'
import { collection, paginate } from '../paging'
import { applyScenario } from '../scenario'
import type { MockData } from '../types'

type Paths = delivery.ContractPaths
type DeliveryOrderPage = MockData<Paths, '/delivery/orders', 'get'>
type DeliveryOrderDetail = MockData<Paths, '/delivery/orders/{orderId}', 'get'>
type TrackResult = MockData<Paths, '/delivery/orders/{orderId}/track', 'get'>
type RiderRealtimeLocation = MockData<Paths, '/delivery/orders/{orderId}/rider-location', 'get'>
type RefundInfo = MockData<Paths, '/delivery/orders/{orderId}/refund', 'get'>
type MerchantOrderPage = MockData<Paths, '/delivery/orders/merchant', 'get'>
type RiderTaskPage = MockData<Paths, '/delivery/rider/tasks', 'get'>
type RiderOrderDetail = MockData<Paths, '/delivery/rider/orders/{orderId}', 'get'>
type RiderProfileDetail = MockData<Paths, '/delivery/rider/profile', 'get'>
type OpsOverview = MockData<Paths, '/delivery/ops/overview', 'get'>
type OpsOrderPage = MockData<Paths, '/delivery/ops/orders', 'get'>
type OpsAlertPage = MockData<Paths, '/delivery/ops/alerts', 'get'>
type RiderPage = MockData<Paths, '/delivery/ops/riders', 'get'>
type RiderCandidatesResult = MockData<Paths, '/delivery/ops/riders/candidates', 'get'>
type RiderDetail = MockData<Paths, '/delivery/ops/riders/{riderId}', 'get'>
type RiderLocationsResult = MockData<Paths, '/delivery/ops/riders/locations', 'get'>

type DeliveryOrderItem = NonNullable<DeliveryOrderPage['list']>[number]
type MerchantOrderItem = NonNullable<MerchantOrderPage['list']>[number]
type RiderTaskItem = NonNullable<RiderTaskPage['list']>[number]
type OpsOrderItem = NonNullable<OpsOrderPage['list']>[number]
type OpsAlertItem = NonNullable<OpsAlertPage['list']>[number]
type RiderItem = NonNullable<RiderPage['list']>[number]
type RiderCandidateItem = NonNullable<RiderCandidatesResult['riders']>[number]
type RiderLocation = NonNullable<RiderLocationsResult['riders']>[number]

/** 订单编号:各视角共用,便于从列表进详情 */
const ORDER_ID = 'dord_20260115001'

const orders: DeliveryOrderItem[] = [
  {
    orderId: ORDER_ID,
    merchantName: '张*农资',
    status: 'DELIVERING',
    totalAmount: 337,
    deliveryFee: 8,
    createdAt: '2026-01-15T02:00:00Z',
    estimatedAt: '2026-01-15T03:00:00Z',
  },
  {
    orderId: 'dord_20260114002',
    merchantName: '王*果园',
    status: 'COMPLETED',
    totalAmount: 88,
    deliveryFee: 6,
    createdAt: '2026-01-14T02:00:00Z',
    estimatedAt: '2026-01-14T03:00:00Z',
  },
]

const orderDetail: DeliveryOrderDetail = {
  orderId: ORDER_ID,
  address: '宁波市鄞州区某小区 3 幢 501',
  receiverName: '李*华',
  merchantName: '张*农资',
  items: [{ name: '有机复合肥', qty: 2 }],
  totalAmount: 337,
  deliveryFee: 8,
  status: 'DELIVERING',
  riderName: '陈*骑手',
  timeline: [
    { status: 'PENDING_PAYMENT', at: '2026-01-15T02:00:00Z' },
    { status: 'PREPARING', at: '2026-01-15T02:05:00Z' },
    { status: 'DELIVERING', at: '2026-01-15T02:30:00Z' },
  ],
  estimatedAt: '2026-01-15T03:00:00Z',
  createdAt: '2026-01-15T02:00:00Z',
}

const track: TrackResult = {
  orderId: ORDER_ID,
  points: [
    { lng: 121.5501, lat: 29.8701, at: '2026-01-15T02:31:00Z', hash: 'h1' },
    { lng: 121.5512, lat: 29.8712, at: '2026-01-15T02:41:00Z', hash: 'h2' },
  ],
  hash: 'track-hash-0001',
  chainHead: 'h1',
  chainTail: 'h2',
  nextCursor: 'cursor_2',
  hasMore: false,
}

const riderLocation: RiderRealtimeLocation = {
  orderId: ORDER_ID,
  riderName: '陈*骑手',
  vehicleType: 'E_BIKE',
  lng: 121.5512,
  lat: 29.8712,
  updatedAt: '2026-01-15T02:41:00Z',
}

const refundInfo: RefundInfo = {
  refundId: 'rfnd_20260114001',
  status: 'SUCCEEDED',
  amount: 88,
  updatedAt: '2026-01-14T08:00:00Z',
}

const merchantOrders: MerchantOrderItem[] = [
  {
    orderId: ORDER_ID,
    merchantName: '张*农资',
    status: 'DELIVERING',
    totalAmount: 337,
    deliveryFee: 8,
    createdAt: '2026-01-15T02:00:00Z',
    estimatedAt: '2026-01-15T03:00:00Z',
    deadlineAt: '2026-01-15T02:10:00Z',
  },
]

const riderTasks: RiderTaskItem[] = [
  {
    orderId: ORDER_ID,
    status: 'DELIVERING',
    pickup: { name: '张*农资仓库', lng: 121.5501, lat: 29.8701, detail: '宁波市鄞州区工业路 8 号' },
    dropoff: { name: '某小区 3 幢', lng: 121.5612, lat: 29.8812, detail: '宁波市鄞州区某小区' },
    cargo: { cargoType: 'NORMAL', weightKg: 20, volumeM3: 0.05 },
    vehicleRequired: 'E_BIKE',
    estimatedAt: '2026-01-15T03:00:00Z',
    createdAt: '2026-01-15T02:30:00Z',
  },
]

const riderOrderDetail: RiderOrderDetail = {
  ...riderTasks[0],
  receiverName: '李*华',
  receiverPhone: '138****0000',
  contact: { mode: 'VIRTUAL_NUMBER', value: '170****1234' },
  items: [{ name: '有机复合肥', qty: 2 }],
  navMode: 'BIKE',
}

const riderProfile: RiderProfileDetail = {
  riderId: 'rider_202601001',
  name: '陈*骑手',
  vehicleType: 'E_BIKE',
  vehicleNo: '浙B12345',
  maxLoadKg: 60,
  maxVolumeM3: 0.2,
  healthCertStatus: 'VALID',
  healthCertValidTo: '2027-03-31',
  backgroundCheck: 'PASSED',
  completionRate: 0.98,
  enabled: true,
}

const opsOverview: OpsOverview = {
  orderCount: 128,
  completionRate: 0.96,
  abnormalCount: 3,
  onlineRiders: 12,
  pendingAssign: 2,
  overdue: 1,
  deviation: 2,
}

const opsOrders: OpsOrderItem[] = [
  {
    orderId: ORDER_ID,
    merchantName: '张*农资',
    riderName: '陈*骑手',
    status: 'DELIVERING',
    pickup: { name: '张*农资仓库', lng: 121.5501, lat: 29.8701 },
    dropoff: { name: '某小区 3 幢', lng: 121.5612, lat: 29.8812 },
    cargo: { cargoType: 'NORMAL', weightKg: 20, volumeM3: 0.05 },
    vehicleRequired: 'E_BIKE',
    estimatedAt: '2026-01-15T03:00:00Z',
    deadlineAt: '2026-01-15T02:10:00Z',
    createdAt: '2026-01-15T02:00:00Z',
  },
]

const opsAlerts: OpsAlertItem[] = [
  {
    alertId: 'dalert_20260115001',
    orderId: ORDER_ID,
    type: 'OVERDUE',
    detail: '预计送达已超时 12 分钟',
    detectedAt: '2026-01-15T03:12:00Z',
    status: 'OPEN',
  },
]

const riders: RiderItem[] = [
  {
    riderId: 'rider_202601001',
    name: '陈*骑手',
    realnameStatus: true,
    healthCertStatus: 'VALID',
    completionRate: 0.98,
    onlineStatus: 'DELIVERING',
    enabled: true,
    vehicleType: 'E_BIKE',
    vehicleNo: '浙B12345',
    maxLoadKg: 60,
    maxVolumeM3: 0.2,
  },
  {
    riderId: 'rider_202601002',
    name: '周*骑手',
    realnameStatus: true,
    healthCertStatus: 'EXPIRING',
    completionRate: 0.9,
    onlineStatus: 'ONLINE',
    enabled: true,
    vehicleType: 'CAR',
    vehicleNo: '浙B67890',
    maxLoadKg: 300,
    maxVolumeM3: 1.2,
  },
]

const riderCandidates: RiderCandidateItem[] = [
  {
    riderId: 'rider_202601002',
    distanceKm: 1.2,
    currentLoad: 1,
    vehicleMatch: true,
    onlineStatus: 'ONLINE',
  },
]

const riderDetail: RiderDetail = {
  riderId: 'rider_202601001',
  name: '陈*骑手',
  completionRate: 0.98,
  onlineStatus: 'DELIVERING',
  enabled: true,
  healthCert: { status: 'VALID', validTo: '2027-03-31' },
  backgroundCheck: 'PASSED',
  overdueRate: 0.01,
  complaintCount: 0,
}

const riderLocations: RiderLocation[] = [
  {
    riderId: 'rider_202601002',
    name: '周*骑手',
    lng: 121.5555,
    lat: 29.8755,
    onlineStatus: 'ONLINE',
    updatedAt: '2026-01-15T03:20:00Z',
  },
]

export const deliveryHandlers = [
  // ── 用户侧 ────────────────────────────────────────────────────────────────
  http.get(apiPattern('/delivery/orders'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const page: DeliveryOrderPage = paginate(orders, request)
    return ok(page)
  }),

  http.get(apiPattern('/delivery/orders/:orderId/track'), async ({ params }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const { orderId } = params
    if (orderId !== ORDER_ID) return fail(3006, `配送单不存在:${String(orderId)}`)
    return ok(track)
  }),

  http.get(apiPattern('/delivery/orders/:orderId/rider-location'), async ({ params }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const { orderId } = params
    if (orderId !== ORDER_ID) return fail(3006, `配送单不存在:${String(orderId)}`)
    return ok(riderLocation)
  }),

  http.get(apiPattern('/delivery/orders/:orderId/refund'), async ({ params }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const { orderId } = params
    if (orderId !== 'dord_20260114002') return fail(3006, `退款单不存在:${String(orderId)}`)
    return ok(refundInfo)
  }),

  // 商家侧:必须排在 `/delivery/orders/:orderId` 之前 ——
  // 否则 `merchant` 会被当成 `:orderId` 命中详情路由(MSW 取第一个命中的 handler)。
  http.get(apiPattern('/delivery/orders/merchant'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const page: MerchantOrderPage = paginate(merchantOrders, request)
    return ok(page)
  }),

  http.get(apiPattern('/delivery/orders/:orderId'), async ({ params }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const { orderId } = params
    if (orderId !== ORDER_ID) return fail(3006, `配送单不存在:${String(orderId)}`)
    return ok(orderDetail)
  }),

  // ── 骑手侧 ────────────────────────────────────────────────────────────────
  http.get(apiPattern('/delivery/rider/tasks'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const page: RiderTaskPage = paginate(riderTasks, request)
    return ok(page)
  }),

  http.get(apiPattern('/delivery/rider/orders/:orderId'), async ({ params }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const { orderId } = params
    if (orderId !== ORDER_ID) return fail(3006, `配送单不存在:${String(orderId)}`)
    return ok(riderOrderDetail)
  }),

  http.get(apiPattern('/delivery/rider/profile'), async () => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    return ok(riderProfile)
  }),

  // ── 运营侧 ────────────────────────────────────────────────────────────────
  http.get(apiPattern('/delivery/ops/overview'), async () => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    return ok(opsOverview)
  }),

  http.get(apiPattern('/delivery/ops/orders'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const page: OpsOrderPage = paginate(opsOrders, request)
    return ok(page)
  }),

  http.get(apiPattern('/delivery/ops/alerts'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const page: OpsAlertPage = paginate(opsAlerts, request)
    return ok(page)
  }),

  http.get(apiPattern('/delivery/ops/riders/candidates'), async () => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const result: RiderCandidatesResult = { riders: collection(riderCandidates) }
    return ok(result)
  }),

  http.get(apiPattern('/delivery/ops/riders/locations'), async () => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const result: RiderLocationsResult = { riders: collection(riderLocations) }
    return ok(result)
  }),

  http.get(apiPattern('/delivery/ops/riders/:riderId'), async ({ params }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const { riderId } = params
    if (riderId !== riderDetail.riderId) return fail(3006, `骑手不存在:${String(riderId)}`)
    return ok(riderDetail)
  }),

  http.get(apiPattern('/delivery/ops/riders'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const page: RiderPage = paginate(riders, request)
    return ok(page)
  }),
]