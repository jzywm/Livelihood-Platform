/**
 * delivery(配送:报价 / 下单 / 订单 / 骑手 / 运营调度)服务端点函数 ——
 * openspec/changes/add-frontend-api-layer 任务 3.13。
 *
 * 覆盖 `services/delivery/docs/openapi.yaml` 的全部 operation,一个 operation 对应一个具名导出函数;
 * 函数名由 `src/internal/naming.ts` 的 `deriveEndpointNames` 机械派生(design.md D3),
 * `nameOverrides` 保持空表(本服务无一命中覆写):
 *
 *   POST   /delivery/quote                            createQuote
 *   GET    /delivery/orders                           listOrders
 *   POST   /delivery/orders                           createOrders
 *   GET    /delivery/orders/{orderId}                 getOrders
 *   GET    /delivery/orders/{orderId}/track           getOrdersTrack
 *   GET    /delivery/orders/{orderId}/rider-location  getOrdersRiderLocation
 *   POST   /delivery/orders/{orderId}/urge            urgeOrders
 *   POST   /delivery/orders/{orderId}/confirm         confirmOrders
 *   GET    /delivery/orders/{orderId}/refund          getOrdersRefund
 *   GET    /delivery/orders/merchant                  listOrdersMerchant
 *   POST   /delivery/orders/{orderId}/accept          acceptOrders
 *   POST   /delivery/orders/{orderId}/reject          rejectOrders
 *   POST   /delivery/orders/{orderId}/progress        progressOrders
 *   POST   /delivery/orders/{orderId}/transfer        transferOrders
 *   GET    /delivery/rider/tasks                      listRiderTasks
 *   POST   /delivery/rider/tasks/{orderId}/accept     acceptRiderTasks
 *   GET    /delivery/rider/orders/{orderId}           getRiderOrders
 *   POST   /delivery/rider/orders/{orderId}/status    statusRiderOrders
 *   POST   /delivery/rider/location                   createRiderLocation
 *   PUT    /delivery/rider/online-status              updateRiderOnlineStatus
 *   GET    /delivery/rider/profile                    listRiderProfile
 *   PUT    /delivery/rider/profile                    updateRiderProfile
 *   GET    /delivery/ops/overview                     listOpsOverview
 *   GET    /delivery/ops/orders                       listOpsOrders
 *   POST   /delivery/ops/orders/{orderId}/assign      assignOpsOrders
 *   POST   /delivery/ops/orders/{orderId}/reassign    reassignOpsOrders
 *   POST   /delivery/ops/orders/{orderId}/cancel      cancelOpsOrders
 *   POST   /delivery/ops/orders/{orderId}/restore     restoreOpsOrders
 *   GET    /delivery/ops/alerts                       listOpsAlerts
 *   POST   /delivery/ops/alerts/{alertId}/resolve     resolveOpsAlerts
 *   GET    /delivery/ops/riders                       listOpsRiders
 *   POST   /delivery/ops/riders                       createOpsRiders
 *   GET    /delivery/ops/riders/candidates            listOpsRidersCandidates
 *   GET    /delivery/ops/riders/{riderId}             getOpsRiders
 *   PUT    /delivery/ops/riders/{riderId}             updateOpsRiders
 *   POST   /delivery/ops/riders/{riderId}/status      statusOpsRiders
 *   POST   /delivery/ops/riders/{riderId}/verify      verifyOpsRiders
 *   GET    /delivery/ops/riders/locations             listOpsRidersLocations
 *
 * 调用契约(spec「接口端点模块的组织与调用契约」):
 * - 入参出参类型全部取自生成物:`ApiData<'/delivery/…', 'get'>` / `ApiBody<'/delivery/…', 'post'>` /
 *   `delivery.paths[…]['parameters']['query']`,不手写同形 DTO(与契约同名的手写类型会被门禁阻断);
 * - 一律经 `request()` 发请求(唯一数据访问层),不自带传输、判码、重试或错误处理;
 *   信封在 `request()` 内解开,故返回值就是 `Envelope.data`,调用方不必再判 `code`;
 * - GET 走 `query`、写操作走 `body`,路径参数(`{orderId}` / `{alertId}` / `{riderId}`)
 *   手工拼进 URL —— 契约路径里的花括号只是类型键,不是真实地址;
 * - 分页沿用契约的 `page` / `pageSize`,轨迹分段沿用 `cursor` / `limit`,页面不自造查询键;
 * - 契约声明 `Idempotency-Key` 的 4 条写操作(下单 / 骑手抢单 / 运营派单 / 改派)支持并**原样透传**
 *   `idempotencyKey`,键由意图层生成(见 `src/idempotency.ts` D7);本模块不生成兜底键、
 *   不在重放时换新键。契约未声明该头的写操作不接收该参数。
 *
 * 派生名与契约语义的出入只登记在任务书 NEEDS 里,不在本文件造特例:如 `listRiderProfile`
 * 实为「骑手本人档案(单项)」、`getOrders` 是「单个配送订单详情」、`createQuote` 是「配送费报价」。
 *
 * 传输能力边界:`GET /delivery/orders/{orderId}/rider-location` 契约允许
 * `Accept: text/event-stream` 的内容协商,本模块只实现默认的一次性 JSON 取数;
 * SSE 推送需传输层新增流式能力,归属后续变更(见 NEEDS)。
 */

import type { delivery } from '../../generated'
import type { ApiBody, ApiData } from '../../internal/api-types'
import { request } from '../../request'

/**
 * 本服务的契约命名空间随端点函数一起从包根导出(complete-miniprogram-consumer 7.1):
 * 端侧写 `import type { delivery } from '@minsheng/api-client'`,再取 `delivery.components` /
 * `delivery.paths`,不再深导入 `src/generated/delivery`。
 */
export type * from '../../generated/delivery'

/** 本服务的契约 `paths` 类型(端点函数 Path 参数的来源;服务前缀 delivery 已含在其中) */
export type ContractPaths = delivery.paths

/**
 * 契约声明 `Idempotency-Key` 的 delivery 写操作选项。
 *
 * 覆盖下单、骑手抢单、运营派单、运营改派四条路径:键由意图层(`src/idempotency.ts`)生成,
 * 本模块只做透传 —— 不生成兜底键、不在重试时换新键(同键重放由后端返回首次结果)。
 */
export interface DeliveryWriteOptions {
  /** `Idempotency-Key`;缺省时按契约口径交给传输层,资金/并发敏感链路 MUST 显式给出 */
  readonly idempotencyKey?: string
}

// ── 查询参数类型:一律取生成物,不另写 DTO ──────────────────────────────────────

/** 消费端配送订单列表(分页 + 状态筛选) */
type OrdersQuery = NonNullable<delivery.paths['/delivery/orders']['get']['parameters']['query']>

/** 商户端配送订单列表(分页 + 状态筛选) */
type OrdersMerchantQuery = NonNullable<
  delivery.paths['/delivery/orders/merchant']['get']['parameters']['query']
>

/** 骑手轨迹分段查询(游标 + 每段点数) */
type OrdersTrackQuery = NonNullable<
  delivery.paths['/delivery/orders/{orderId}/track']['get']['parameters']['query']
>

/** 骑手任务列表(任务范围 + 分页) */
type RiderTasksQuery = NonNullable<
  delivery.paths['/delivery/rider/tasks']['get']['parameters']['query']
>

/** 运营全量配送订单(分页 + 状态筛选) */
type OpsOrdersQuery = NonNullable<delivery.paths['/delivery/ops/orders']['get']['parameters']['query']>

/** 异常预警列表(分页 + 异常类型筛选) */
type OpsAlertsQuery = NonNullable<delivery.paths['/delivery/ops/alerts']['get']['parameters']['query']>

/** 运力管理骑手列表(分页 + 在线状态 / 车型筛选) */
type OpsRidersQuery = NonNullable<delivery.paths['/delivery/ops/riders']['get']['parameters']['query']>

/** 派单候选骑手(`orderId` 必填,契约要求按待派单订单取候选) */
type OpsRidersCandidatesQuery = NonNullable<
  delivery.paths['/delivery/ops/riders/candidates']['get']['parameters']['query']
>

// ── 报价与下单(L-01,X-08 服务端计价) ─────────────────────────────────────────

/**
 * 配送费报价与范围校验(线框 S-29):POST /delivery/quote。
 *
 * 超范围时 `deliverable=false` 且带 `reason`,前端据此禁用提交、提示更换地址;
 * 范围内返回配送费与预计送达分钟数。金额与取货点由服务端计算,请求体无金额字段。
 * 只读计算、无副作用,契约未声明幂等键。
 */
export const createQuote = (
  body: ApiBody<'/delivery/quote', 'post'>,
): Promise<ApiData<'/delivery/quote', 'post'>> =>
  request<ApiData<'/delivery/quote', 'post'>>('/delivery/quote', { method: 'POST', body })

/**
 * 我的配送订单列表(线框 S-30):GET /delivery/orders。
 *
 * 状态筛选 Tab + 分页;仅本人可见(2002 由后端拦截)。列表项已含状态徽章与金额所需的字段。
 */
export const listOrders = (
  query: OrdersQuery = {},
): Promise<ApiData<'/delivery/orders', 'get'>> =>
  request<ApiData<'/delivery/orders', 'get'>>('/delivery/orders', { method: 'GET', query })

/**
 * 配送下单(线框 S-29):POST /delivery/orders。
 *
 * 超范围由后端以 422 + 1003 拦截(前端据 `createQuote` 提前禁用提交);结算与退款复用 SETTLE,
 * 本服务不建第二套结算。「重复提交」敏感(资金相关),契约强制 `Idempotency-Key`,
 * 键由意图层给出并透传,同键重放返回首次结果(code=3008 幂等键冲突)。
 */
export const createOrders = (
  body: ApiBody<'/delivery/orders', 'post'>,
  options: DeliveryWriteOptions = {},
): Promise<ApiData<'/delivery/orders', 'post'>> =>
  request<ApiData<'/delivery/orders', 'post'>>('/delivery/orders', {
    method: 'POST',
    body,
    idempotencyKey: options.idempotencyKey,
  })

// ── 订单详情 / 轨迹 / 实时位置 / 售后(L-02、L-06、L-08) ─────────────────────

/**
 * 配送订单详情 + 状态时间轴(线框 S-31):GET /delivery/orders/{orderId}。
 *
 * 仅当事方 / 运营可见(2002),订单不存在 → 404/3006。骑手实时位置与轨迹走 `getOrdersTrack`。
 */
export const getOrders = (orderId: string): Promise<ApiData<'/delivery/orders/{orderId}', 'get'>> =>
  request<ApiData<'/delivery/orders/{orderId}', 'get'>>(`/delivery/orders/${orderId}`, {
    method: 'GET',
  })

/**
 * 骑手位置与轨迹存证查询(线框 S-31 地图):GET /delivery/orders/{orderId}/track。
 *
 * 分段加载(抽稀 10m / 每段 200 点),用上一段返回的 `nextCursor` 续取,`hasMore=false` 即到底;
 * 轨迹点带哈希存证(复用 P-02,只增不改),按 R-03 分级授权。
 */
export const getOrdersTrack = (
  orderId: string,
  query: OrdersTrackQuery = {},
): Promise<ApiData<'/delivery/orders/{orderId}/track', 'get'>> =>
  request<ApiData<'/delivery/orders/{orderId}/track', 'get'>>(
    `/delivery/orders/${orderId}/track`,
    { method: 'GET', query },
  )

/**
 * 骑手实时位置(买家可见、配送中授权、送达即切断):GET /delivery/orders/{orderId}/rider-location。
 *
 * 数据源为骑手端 `createRiderLocation` 心跳(Redis,30s~60s)。契约同时支持
 * `Accept: text/event-stream` 的内容协商;本函数只取默认的一次性 JSON,SSE 推送见模块注释与 NEEDS。
 * 非配送中 → 3007 + `data.reason=LOCATION_NOT_VISIBLE`。
 */
export const getOrdersRiderLocation = (
  orderId: string,
): Promise<ApiData<'/delivery/orders/{orderId}/rider-location', 'get'>> =>
  request<ApiData<'/delivery/orders/{orderId}/rider-location', 'get'>>(
    `/delivery/orders/${orderId}/rider-location`,
    { method: 'GET' },
  )

/**
 * 催单(消费者 / 运营共用):POST /delivery/orders/{orderId}/urge。
 *
 * 催单留痕审计;非配送中状态 → 3007。契约未声明 `Idempotency-Key`,故不接收该参数。
 */
export const urgeOrders = (
  orderId: string,
): Promise<ApiData<'/delivery/orders/{orderId}/urge', 'post'>> =>
  request<ApiData<'/delivery/orders/{orderId}/urge', 'post'>>(
    `/delivery/orders/${orderId}/urge`,
    { method: 'POST' },
  )

/**
 * 确认收货(已送达 → 已完成,线框 S-31 操作区):POST /delivery/orders/{orderId}/confirm。
 *
 * 仅消费者本人可确认(2002),非已送达状态 → 3007。契约未声明 `Idempotency-Key`。
 */
export const confirmOrders = (
  orderId: string,
): Promise<ApiData<'/delivery/orders/{orderId}/confirm', 'post'>> =>
  request<ApiData<'/delivery/orders/{orderId}/confirm', 'post'>>(
    `/delivery/orders/${orderId}/confirm`,
    { method: 'POST' },
  )

/**
 * 退款进度查询(取消页轮询,数据源自 SETTLE):GET /delivery/orders/{orderId}/refund。
 *
 * 与 `CancelResult.refund` 同构;权威数据在 SETTLE(I-04 分账反向),本服务只读透传、不建退款体系。
 * 无退款记录 → 404。轮询由查询层控制,本函数只做一次取数。
 */
export const getOrdersRefund = (
  orderId: string,
): Promise<ApiData<'/delivery/orders/{orderId}/refund', 'get'>> =>
  request<ApiData<'/delivery/orders/{orderId}/refund', 'get'>>(
    `/delivery/orders/${orderId}/refund`,
    { method: 'GET' },
  )

// ── 商户端订单管理(M-40,L-03) ────────────────────────────────────────────────

/**
 * 商户配送订单列表(线框 M-40):GET /delivery/orders/merchant。
 *
 * 状态筛选 + 分页,列表项额外带 `deadlineAt`(超时倒计时);仅本商户可见(2002)。
 */
export const listOrdersMerchant = (
  query: OrdersMerchantQuery = {},
): Promise<ApiData<'/delivery/orders/merchant', 'get'>> =>
  request<ApiData<'/delivery/orders/merchant', 'get'>>('/delivery/orders/merchant', {
    method: 'GET',
    query,
  })

/**
 * 商家接单(待接单 → 商户备货):POST /delivery/orders/{orderId}/accept。
 *
 * 二次确认后调用;仅本商户可接(2002),非待接单状态 → 3007。
 * 超时未接由系统自动拒单转运营调度,不在此接口。
 */
export const acceptOrders = (
  orderId: string,
): Promise<ApiData<'/delivery/orders/{orderId}/accept', 'post'>> =>
  request<ApiData<'/delivery/orders/{orderId}/accept', 'post'>>(
    `/delivery/orders/${orderId}/accept`,
    { method: 'POST' },
  )

/**
 * 商家拒单(留痕计入信用 A-07):POST /delivery/orders/{orderId}/reject。
 *
 * `reason` 必填;非待接单状态 → 3007。契约未声明 `Idempotency-Key`,故不接收该参数。
 */
export const rejectOrders = (
  orderId: string,
  body: ApiBody<'/delivery/orders/{orderId}/reject', 'post'>,
): Promise<ApiData<'/delivery/orders/{orderId}/reject', 'post'>> =>
  request<ApiData<'/delivery/orders/{orderId}/reject', 'post'>>(
    `/delivery/orders/${orderId}/reject`,
    { method: 'POST', body },
  )

/**
 * 备货 / 出餐状态上报(线框 M-40 操作区):POST /delivery/orders/{orderId}/progress。
 *
 * `action` 取 `PREPARE`(备货中)或 `READY`(出餐完成、待取货);仅本商户可上报(2002),
 * 状态不允许 → 3007。
 */
export const progressOrders = (
  orderId: string,
  body: ApiBody<'/delivery/orders/{orderId}/progress', 'post'>,
): Promise<ApiData<'/delivery/orders/{orderId}/progress', 'post'>> =>
  request<ApiData<'/delivery/orders/{orderId}/progress', 'post'>>(
    `/delivery/orders/${orderId}/progress`,
    { method: 'POST', body },
  )

/**
 * 请求取货 / 转运营调度(线框 M-40 操作区):POST /delivery/orders/{orderId}/transfer。
 *
 * 只把订单转给运营端人工派单,`status` 保持 `READY`;「待派单 / 已派单」由 `riderId` 是否为空判定。
 * 仅本商户可操作(2002),订单不处于待取货阶段 → 3007 + `data.reason=STATUS_NOT_ALLOWED`。
 */
export const transferOrders = (
  orderId: string,
): Promise<ApiData<'/delivery/orders/{orderId}/transfer', 'post'>> =>
  request<ApiData<'/delivery/orders/{orderId}/transfer', 'post'>>(
    `/delivery/orders/${orderId}/transfer`,
    { method: 'POST' },
  )

// ── 骑手端(D-01 ~ D-03,L-02 / L-05 / L-07 / L-08) ───────────────────────────

/**
 * 骑手任务列表(线框 D-01):GET /delivery/rider/tasks。
 *
 * `scope` 取 `PENDING`(待接)或 `ACTIVE`(进行中),缺省全量;仅骑手本人可见(2002)。
 * 派单按车型匹配(L-07),任务只推给车辆类型满足要求的骑手。
 */
export const listRiderTasks = (
  query: RiderTasksQuery = {},
): Promise<ApiData<'/delivery/rider/tasks', 'get'>> =>
  request<ApiData<'/delivery/rider/tasks', 'get'>>('/delivery/rider/tasks', {
    method: 'GET',
    query,
  })

/**
 * 骑手接单 / 抢单(车型与载重匹配校验,线框 D-01):POST /delivery/rider/tasks/{orderId}/accept。
 *
 * 仅接受 `READY` 且 `riderId` 为空的公开任务;已派单 → 3007 + `data.reason=STATUS_NOT_ALLOWED`;
 * 车型/载重不满足 → 3007 + `data.reason=VEHICLE_MISMATCH`。抢单是并发敏感操作,
 * 契约强制 `Idempotency-Key`,由意图层给出并透传。
 */
export const acceptRiderTasks = (
  orderId: string,
  options: DeliveryWriteOptions = {},
): Promise<ApiData<'/delivery/rider/tasks/{orderId}/accept', 'post'>> =>
  request<ApiData<'/delivery/rider/tasks/{orderId}/accept', 'post'>>(
    `/delivery/rider/tasks/${orderId}/accept`,
    { method: 'POST', idempotencyKey: options.idempotencyKey },
  )

/**
 * 骑手任务详情(线框 D-02):GET /delivery/rider/orders/{orderId}。
 *
 * 取货点 / 配送点坐标 + 货件规格 + 车型要求 + 导航参数(`navMode`:电动车=BIKE、汽车=DRIVE),
 * 前端据此拼地图开放平台 URI 唤起导航;仅当事骑手 / 运营可见(2002)。
 */
export const getRiderOrders = (
  orderId: string,
): Promise<ApiData<'/delivery/rider/orders/{orderId}', 'get'>> =>
  request<ApiData<'/delivery/rider/orders/{orderId}', 'get'>>(
    `/delivery/rider/orders/${orderId}`,
    { method: 'GET' },
  )

/**
 * 骑手取货 / 送达一键上报(线框 D-02 底部主按钮):POST /delivery/rider/orders/{orderId}/status。
 *
 * `action` 取 `PICKUP`(已取货)或 `DELIVERED`(已送达),服务端校验 GPS 围栏;
 * 位置校验失败 → 3007 + `data.reason=GEOFENCE_FAILED`;仅当事骑手(2002)。
 */
export const statusRiderOrders = (
  orderId: string,
  body: ApiBody<'/delivery/rider/orders/{orderId}/status', 'post'>,
): Promise<ApiData<'/delivery/rider/orders/{orderId}/status', 'post'>> =>
  request<ApiData<'/delivery/rider/orders/{orderId}/status', 'post'>>(
    `/delivery/rider/orders/${orderId}/status`,
    { method: 'POST', body },
  )

/**
 * 骑手位置心跳上报(D-02 后台自动):POST /delivery/rider/location。
 *
 * 写入 Redis 实时位置(供买家 `getOrdersRiderLocation` 与运营调度看板读取),
 * 同时由服务端按时间戳 + 哈希写入轨迹存证链(只增不改)。配送中自动上报(30s~60s),
 * 由骑手端定时器驱动,不是用户点击 —— 调用频次与仅终端限流由调用方控制。
 */
export const createRiderLocation = (
  body: ApiBody<'/delivery/rider/location', 'post'>,
): Promise<ApiData<'/delivery/rider/location', 'post'>> =>
  request<ApiData<'/delivery/rider/location', 'post'>>('/delivery/rider/location', {
    method: 'POST',
    body,
  })

/**
 * 骑手在线 / 离线切换(线框 D-01 在线开关):PUT /delivery/rider/online-status。
 *
 * `status` 取 `ONLINE` / `OFFLINE`;`DELIVERING` 由配送中派生,不由此接口写入。
 * 仅骑手本人可调用(2002)。(待确认:是否允许骑手自切换在线状态 —— 契约已开此口。)
 */
export const updateRiderOnlineStatus = (
  body: ApiBody<'/delivery/rider/online-status', 'put'>,
): Promise<ApiData<'/delivery/rider/online-status', 'put'>> =>
  request<ApiData<'/delivery/rider/online-status', 'put'>>('/delivery/rider/online-status', {
    method: 'PUT',
    body,
  })

/**
 * 骑手本人档案(线框 D-03):GET /delivery/rider/profile。
 *
 * 车辆类型 / 车牌 / 最大载重与容积 / 健康证 / 履约率速览;本人可见完整信息(2002,他人仅脱敏)。
 * 派生名按「集合查询」规则得到 `listRiderProfile`,语义上是单项档案(见 NEEDS)。
 */
export const listRiderProfile = (): Promise<ApiData<'/delivery/rider/profile', 'get'>> =>
  request<ApiData<'/delivery/rider/profile', 'get'>>('/delivery/rider/profile', { method: 'GET' })

/**
 * 骑手更新车辆信息(切换车型 / 车牌 / 载重):PUT /delivery/rider/profile。
 *
 * 车型切换直接影响派单匹配(L-07),更新后按新车型参与任务分发;车牌等敏感字段密文存储(R-07);
 * 仅本人可改(2002)。
 */
export const updateRiderProfile = (
  body: ApiBody<'/delivery/rider/profile', 'put'>,
): Promise<ApiData<'/delivery/rider/profile', 'put'>> =>
  request<ApiData<'/delivery/rider/profile', 'put'>>('/delivery/rider/profile', {
    method: 'PUT',
    body,
  })

// ── 运营端:工作台 / 订单调度(O-01 ~ O-03,L-04 / L-06) ─────────────────────

/**
 * 配送运营工作台今日总览(线框 O-01):GET /delivery/ops/overview。
 *
 * 订单量 / 履约率 / 异常数 / 在线运力 + 待办(待派单 / 超时 / 偏航);`/ops` 仅运营角色可见(2002)。
 */
export const listOpsOverview = (): Promise<ApiData<'/delivery/ops/overview', 'get'>> =>
  request<ApiData<'/delivery/ops/overview', 'get'>>('/delivery/ops/overview', { method: 'GET' })

/**
 * 运营全量配送订单(线框 O-02):GET /delivery/ops/orders。
 *
 * 按状态筛选并分页;处置动作(派单 / 改派 / 取消 / 催单)各自独立接口、留痕可审计。需运营角色(2002)。
 */
export const listOpsOrders = (
  query: OpsOrdersQuery = {},
): Promise<ApiData<'/delivery/ops/orders', 'get'>> =>
  request<ApiData<'/delivery/ops/orders', 'get'>>('/delivery/ops/orders', { method: 'GET', query })

/**
 * 运营强派(派单即进入配送中,线框 O-02 / O-03):POST /delivery/ops/orders/{orderId}/assign。
 *
 * 前置:订单 `READY` 且 `riderId` 为空;已派单 → 3007 + `data.reason=DISPATCH_CONFLICT`
 * (前端提示「已改派,请刷新」)。不引入自动派单算法,人工按车型 / 距离 / 负载选人。
 * 契约强制 `Idempotency-Key`,由意图层给出并透传。
 */
export const assignOpsOrders = (
  orderId: string,
  body: ApiBody<'/delivery/ops/orders/{orderId}/assign', 'post'>,
  options: DeliveryWriteOptions = {},
): Promise<ApiData<'/delivery/ops/orders/{orderId}/assign', 'post'>> =>
  request<ApiData<'/delivery/ops/orders/{orderId}/assign', 'post'>>(
    `/delivery/ops/orders/${orderId}/assign`,
    { method: 'POST', body, idempotencyKey: options.idempotencyKey },
  )

/**
 * 运营改派(线框 O-02):POST /delivery/ops/orders/{orderId}/reassign。
 *
 * 仅 `DELIVERING` 可改派,其他状态 → 3007 + `data.reason=STATUS_NOT_ALLOWED`;更换骑手并留痕审计。
 * 契约强制 `Idempotency-Key`:同键重放返回首次结果,同键不同意图 → 3008。
 */
export const reassignOpsOrders = (
  orderId: string,
  body: ApiBody<'/delivery/ops/orders/{orderId}/reassign', 'post'>,
  options: DeliveryWriteOptions = {},
): Promise<ApiData<'/delivery/ops/orders/{orderId}/reassign', 'post'>> =>
  request<ApiData<'/delivery/ops/orders/{orderId}/reassign', 'post'>>(
    `/delivery/ops/orders/${orderId}/reassign`,
    { method: 'POST', body, idempotencyKey: options.idempotencyKey },
  )

/**
 * 运营取消订单(线框 O-02):POST /delivery/ops/orders/{orderId}/cancel。
 *
 * 取消原因必填,退款进度复用 SETTLE(本服务不建退款体系);需二次确认 + 留痕审计;
 * 已取消 / 已完成 → 3007。契约未声明 `Idempotency-Key`。
 */
export const cancelOpsOrders = (
  orderId: string,
  body: ApiBody<'/delivery/ops/orders/{orderId}/cancel', 'post'>,
): Promise<ApiData<'/delivery/ops/orders/{orderId}/cancel', 'post'>> =>
  request<ApiData<'/delivery/ops/orders/{orderId}/cancel', 'post'>>(
    `/delivery/ops/orders/${orderId}/cancel`,
    { method: 'POST', body },
  )

/**
 * 异常订单恢复(ABNORMAL → READY / DELIVERING):POST /delivery/ops/orders/{orderId}/restore。
 *
 * 目标状态由 `targetStatus` 指定,写 `RESTORE` 事件留痕;非 `ABNORMAL` → 3007 +
 * `data.reason=STATUS_NOT_ALLOWED`;需运营角色(2002)。
 */
export const restoreOpsOrders = (
  orderId: string,
  body: ApiBody<'/delivery/ops/orders/{orderId}/restore', 'post'>,
): Promise<ApiData<'/delivery/ops/orders/{orderId}/restore', 'post'>> =>
  request<ApiData<'/delivery/ops/orders/{orderId}/restore', 'post'>>(
    `/delivery/ops/orders/${orderId}/restore`,
    { method: 'POST', body },
  )

/**
 * 配送异常预警列表(线框 O-03):GET /delivery/ops/alerts。
 *
 * 超时 / 偏航 / 异常停留自动预警,按类型筛选并分页;预警只推送线索、由人工处置(C8);需运营角色。
 */
export const listOpsAlerts = (
  query: OpsAlertsQuery = {},
): Promise<ApiData<'/delivery/ops/alerts', 'get'>> =>
  request<ApiData<'/delivery/ops/alerts', 'get'>>('/delivery/ops/alerts', { method: 'GET', query })

/**
 * 异常预警处置(OPEN → RESOLVED):POST /delivery/ops/alerts/{alertId}/resolve。
 *
 * `resolution` 取 `HANDLED`(已处置)或 `FALSE_ALARM`(误报),`reason` 必填;
 * 仅 `OPEN` 可处置,否则 3007 + `data.reason=STATUS_NOT_ALLOWED`;需运营角色(2002)。
 */
export const resolveOpsAlerts = (
  alertId: string,
  body: ApiBody<'/delivery/ops/alerts/{alertId}/resolve', 'post'>,
): Promise<ApiData<'/delivery/ops/alerts/{alertId}/resolve', 'post'>> =>
  request<ApiData<'/delivery/ops/alerts/{alertId}/resolve', 'post'>>(
    `/delivery/ops/alerts/${alertId}/resolve`,
    { method: 'POST', body },
  )

// ── 运营端:运力管理(O-04,L-05) ──────────────────────────────────────────────

/**
 * 运力管理 · 骑手列表(线框 O-04):GET /delivery/ops/riders。
 *
 * 实名 / 健康证 / 履约率 / 在线状态,按在线状态与车型筛选并分页;需运营角色(2002)。
 */
export const listOpsRiders = (
  query: OpsRidersQuery = {},
): Promise<ApiData<'/delivery/ops/riders', 'get'>> =>
  request<ApiData<'/delivery/ops/riders', 'get'>>('/delivery/ops/riders', { method: 'GET', query })

/**
 * 运营代建骑手档案(线框 O-04):POST /delivery/ops/riders。
 *
 * 创建后进入待核验状态;骑手本人只能维护车辆(见 `updateRiderProfile`);
 * CRED 为信用权威、本服务只读同步;需运营角色(2002)。契约未声明 `Idempotency-Key`。
 */
export const createOpsRiders = (
  body: ApiBody<'/delivery/ops/riders', 'post'>,
): Promise<ApiData<'/delivery/ops/riders', 'post'>> =>
  request<ApiData<'/delivery/ops/riders', 'post'>>('/delivery/ops/riders', {
    method: 'POST',
    body,
  })

/**
 * 派单候选骑手(线框 O-03 派单辅助):GET /delivery/ops/riders/candidates。
 *
 * 按待派单订单的取货点返回候选:距离、当前负载、车型匹配、在线状态,供运营人工选择
 * (不引入自动派单算法);`orderId` 为契约必填查询参数;需运营角色(2002)。
 */
export const listOpsRidersCandidates = (
  query: OpsRidersCandidatesQuery,
): Promise<ApiData<'/delivery/ops/riders/candidates', 'get'>> =>
  request<ApiData<'/delivery/ops/riders/candidates', 'get'>>('/delivery/ops/riders/candidates', {
    method: 'GET',
    query,
  })

/**
 * 骑手档案详情(线框 O-04 查看档案):GET /delivery/ops/riders/{riderId}。
 *
 * 实名 / 健康证 / 背景核验 / 信用档案(履约率、超时、投诉);需运营角色(2002)。
 */
export const getOpsRiders = (
  riderId: string,
): Promise<ApiData<'/delivery/ops/riders/{riderId}', 'get'>> =>
  request<ApiData<'/delivery/ops/riders/{riderId}', 'get'>>(`/delivery/ops/riders/${riderId}`, {
    method: 'GET',
  })

/**
 * 运营维护骑手车辆 / 资质(线框 O-04):PUT /delivery/ops/riders/{riderId}。
 *
 * `CAR` 车型必须提供 `vehicleNo`(契约 `if/then` + 服务端校验);实名 / 健康证 / 背景核验
 * 走 `verifyOpsRiders`;需运营角色(2002)。
 */
export const updateOpsRiders = (
  riderId: string,
  body: ApiBody<'/delivery/ops/riders/{riderId}', 'put'>,
): Promise<ApiData<'/delivery/ops/riders/{riderId}', 'put'>> =>
  request<ApiData<'/delivery/ops/riders/{riderId}', 'put'>>(`/delivery/ops/riders/${riderId}`, {
    method: 'PUT',
    body,
  })

/**
 * 骑手停用 / 启用(线框 O-04):POST /delivery/ops/riders/{riderId}/status。
 *
 * `action` 取 `DISABLE` / `ENABLE`;停用需二次确认并留痕;需运营角色(2002)。
 */
export const statusOpsRiders = (
  riderId: string,
  body: ApiBody<'/delivery/ops/riders/{riderId}/status', 'post'>,
): Promise<ApiData<'/delivery/ops/riders/{riderId}/status', 'post'>> =>
  request<ApiData<'/delivery/ops/riders/{riderId}/status', 'post'>>(
    `/delivery/ops/riders/${riderId}/status`,
    { method: 'POST', body },
  )

/**
 * 骑手实名 / 健康证 / 背景核验结果回写(线框 O-04):POST /delivery/ops/riders/{riderId}/verify。
 *
 * `verifyType` 取 REALNAME / HEALTH_CERT / BACKGROUND,`result` 取 PASSED / REJECTED,
 * 健康证可带 `validTo`;核验变更写留痕事件;CRED 为信用权威;需运营角色(2002)。
 */
export const verifyOpsRiders = (
  riderId: string,
  body: ApiBody<'/delivery/ops/riders/{riderId}/verify', 'post'>,
): Promise<ApiData<'/delivery/ops/riders/{riderId}/verify', 'post'>> =>
  request<ApiData<'/delivery/ops/riders/{riderId}/verify', 'post'>>(
    `/delivery/ops/riders/${riderId}/verify`,
    { method: 'POST', body },
  )

/**
 * 骑手实时位置(调度看板地图,线框 O-03):GET /delivery/ops/riders/locations。
 *
 * 在线骑手实时位置一屏可见(订单热力 + 骑手位置);位置按 R-03 分级授权、最小化展示;
 * 需运营角色(2002)。契约未提供筛选与分页参数,取全量在线骑手。
 */
export const listOpsRidersLocations = (): Promise<
  ApiData<'/delivery/ops/riders/locations', 'get'>
> =>
  request<ApiData<'/delivery/ops/riders/locations', 'get'>>('/delivery/ops/riders/locations', {
    method: 'GET',
  })