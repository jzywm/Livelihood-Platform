/**
 * 演示通道的路由表(任务 1.6;spec「契约导出的演示数据与标注」;design.md D3)。
 *
 * 一条路由 = 一个契约 operation:`方法 + 契约路径模板` → 契约 schema 的出参。
 * 演示通道与真实传输**同签名**(都是 `@minsheng/api-client` 的 `TransportAdapter`):
 * 命中本表就返回一封与后端同形的信封(`code / message / data / traceId / timestamp`),
 * 未命中则交回传真实适配器,因此「活动列表走真接口、抢购走演示」可以同页共存,
 * 页面调用方代码零改动即可在两条通道之间切换(见 `index.ts`)。
 *
 * 口径:
 * - 出参一律经 `data.ts` 的构建器生成,构建器带契约返回类型 → 字段多写/少写编译期即失败;
 * - 失败只使用契约里已有的业务码与文案(3007「状态不允许该操作」、3006「对象不存在」、
 *   1001「参数缺失」,均取自 `services/trade/docs/openapi.yaml` 的 responses 示例),不自造错误码;
 * - **不改库存**:演示数据不递减 `remainingStock`、不出现库存回补字段(联调口径 P-30 / P-33);
 * - 「不得记为联调通过」:每条路由都带 `block` 与 `DEMO_ROUTE_META`,汇总时按块标「未联调」。
 */

import {
  DEMO_DEFAULT_PAGE_SIZE,
  DEMO_MAX_PAGE_SIZE,
  nextDemoOrderId,
  nextDemoReviewId,
  nextDemoSequence,
  nextDemoVoucher,
  nowIso,
  readDemoDataState,
  toAcceptResult,
  toCreatedOrderDetail,
  toItemReviewPage,
  toItemReviewView,
  toOrderDetailResult,
  toOrderEvents,
  toOrderEventsResult,
  toOrderItem,
  toOrderSubmitResult,
  toPayResult,
  toRiderLocation,
  toSeckillOrderResult,
  toTradeReviewResult,
} from './data'
import type {
  AcceptRequest,
  OrderCreateRequest,
  OrderDetail,
  OrderEvent,
  SeckillOrderRequest,
  TradeReviewRequest,
} from './contract'

/** 依赖演示数据的 5 处页面(tasks.md 任务 3.1~3.5 的编号) */
export type DemoBlockId = 'P-09' | 'P-11' | 'P-12' | 'P-13' | 'P-14'

/** 一个演示数据块的汇总元信息 */
export interface DemoBlockMeta {
  readonly id: DemoBlockId
  /** 页面名(取自 tasks.md 的任务标题) */
  readonly title: string
  /**
   * 联调状态:演示数据块一律 `NOT_INTEGRATED`(spec「不得记为联调通过」)。
   * TRADE / DELIVERY 落地后由后续变更改为真实联调结论,本组不得改写这一项。
   */
  readonly integration: 'NOT_INTEGRATED'
}

/** 5 处演示数据块:汇总本端交付状态时按这张表标「未联调」 */
export const DEMO_BLOCKS: readonly DemoBlockMeta[] = [
  { id: 'P-09', title: '实时物流', integration: 'NOT_INTEGRATED' },
  { id: 'P-11', title: '秒杀会场(抢购两步)', integration: 'NOT_INTEGRATED' },
  { id: 'P-12', title: '下单确认', integration: 'NOT_INTEGRATED' },
  { id: 'P-13', title: '我的订单', integration: 'NOT_INTEGRATED' },
  { id: 'P-14', title: '评价', integration: 'NOT_INTEGRATED' },
]

/** 演示信封的链路标识:进请求日志后一眼区分「演示 / 真实」,不含任何令牌 */
export const DEMO_TRACE_ID = 'demo-3f2a1b9c8d7e6f50'

/** 演示通道返回给传输层的一次响应(与 `TransportAdapterResponse` 同形) */
export interface DemoResponse {
  readonly status: number
  readonly data: unknown
}

/** 路由处理器的入参:路径参数 / 查询串 / 已解析的请求体 */
export interface DemoRouteContext {
  readonly params: Readonly<Record<string, string>>
  readonly query: URLSearchParams
  readonly body: unknown
}

/** 一条契约 operation 的演示路由 */
export interface DemoRoute {
  readonly block: DemoBlockId
  readonly method: 'GET' | 'POST'
  /** 契约路径模板(路径参数写成 `{param}`,与 openapi 一致) */
  readonly path: string
  /** 出参 schema 名(点验清单直接引用) */
  readonly schema: string
  /** 契约文件(仓库相对路径) */
  readonly contract: string
  readonly respond: (context: DemoRouteContext) => DemoResponse
}

/** 路由的对外元信息(不含处理器,用于交付汇总与点验清单) */
export interface DemoRouteMeta {
  readonly block: DemoBlockId
  readonly method: 'GET' | 'POST'
  readonly path: string
  readonly schema: string
  readonly contract: string
}

const TRADE_CONTRACT = 'services/trade/docs/openapi.yaml'
const DELIVERY_CONTRACT = 'services/delivery/docs/openapi.yaml'
const PROD_CONTRACT = 'services/prod/docs/openapi.yaml'

/** 契约已有的失败形态(码与文案都取自 openapi responses 示例,不自造) */
const STATE_NOT_ALLOWED = { status: 422, code: 3007, message: '状态不允许该操作' } as const
const OBJECT_NOT_FOUND = { status: 404, code: 3006, message: '对象不存在' } as const
const PARAM_MISSING = { status: 400, code: 1001, message: '参数缺失' } as const

/** 成功信封:与后端 `Envelope` 同形,`traceId` 用演示标识 */
const ok = (data: unknown): DemoResponse => ({
  status: 200,
  data: {
    code: 0,
    message: 'ok',
    data,
    traceId: DEMO_TRACE_ID,
    timestamp: nowIso(),
  },
})

/** 失败信封:业务码非 0,由请求层统一翻译成 `ApiError` */
const fail = (shape: {
  readonly status: number
  readonly code: number
  readonly message: string
}): DemoResponse => ({
  status: shape.status,
  data: {
    code: shape.code,
    message: shape.message,
    data: null,
    traceId: DEMO_TRACE_ID,
    timestamp: nowIso(),
  },
})

/** 请求体只接受 JSON 对象;其余形态按「参数缺失」返回,不抛异常打断调用方 */
const readBody = <T>(body: unknown): T | null =>
  typeof body === 'object' && body !== null ? (body as T) : null

/** 正整数查询参数:缺省 / 非法值回退默认值(与契约 `page` / `pageSize` 语义一致) */
const readPositiveInt = (raw: string | null, fallback: number): number => {
  if (raw === null || raw.trim() === '') return fallback
  const parsed = Number(raw)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback
}

/** 订单状态类型(取自契约 `OrderDetail.status`) */
type OrderStatus = OrderDetail['status']

/** 追加一条状态事件(取消 / 支付 / 验收都会留痕,时间轴因此可回放) */
const appendEvent = (
  orderId: string,
  status: OrderStatus,
  actorRole: OrderEvent['actorRole'],
): void => {
  const state = readDemoDataState()
  const events = state.events.get(orderId) ?? []
  events.push({
    eventId: `evt_demo_${nextDemoSequence()}`,
    orderId,
    status,
    actorRole,
    occurredAt: nowIso(),
    note: null,
  })
  state.events.set(orderId, events)
}

/** 读订单;不存在时返回 null,由各处理器统一回 3006 */
const readOrder = (orderId: string): OrderDetail | null =>
  readDemoDataState().orders.get(orderId) ?? null

/** 5 处演示数据块对应的契约 operation(顺序 = 匹配优先级,具体路径在前) */
export const DEMO_ROUTES: readonly DemoRoute[] = [
  // ── P-09 实时物流:骑手当前位置(配送中可见、送达即切断由真实服务端保证)──
  {
    block: 'P-09',
    method: 'GET',
    path: '/delivery/orders/{orderId}/rider-location',
    schema: 'RiderRealtimeLocation',
    contract: DELIVERY_CONTRACT,
    respond: ({ params }) => ok(toRiderLocation(params.orderId ?? '')),
  },

  // ── P-11 抢购第一步:扣活动库存 → 一次性秒杀凭证(不代建单,页面拿凭证走第二步)──
  {
    block: 'P-11',
    method: 'POST',
    path: '/prod/seckill/activities/{actId}/order',
    schema: 'SeckillOrderResult',
    contract: PROD_CONTRACT,
    respond: ({ params, body }) => {
      const input = readBody<SeckillOrderRequest>(body)
      if (input === null || typeof input.quantity !== 'number') return fail(PARAM_MISSING)
      return ok(toSeckillOrderResult(params.actId ?? '', nextDemoVoucher()))
    },
  },

  // ── P-12 模拟支付:待支付 → 已付款(重复支付幂等返回首次 paidAt)──
  {
    block: 'P-12',
    method: 'POST',
    path: '/trade/orders/{orderId}/pay',
    schema: 'PayResult',
    contract: TRADE_CONTRACT,
    respond: ({ params }) => {
      const orderId = params.orderId ?? ''
      const order = readOrder(orderId)
      if (order === null) return fail(OBJECT_NOT_FOUND)

      const state = readDemoDataState()
      if (order.status === 'PAID') {
        // D6:已支付重复调用幂等成功,返回与首次相同的 paidAt,不改写时间
        return ok(toPayResult(orderId, state.paidAt.get(orderId) ?? nowIso()))
      }
      if (order.status !== 'PENDING_PAYMENT') return fail(STATE_NOT_ALLOWED)

      const paidAt = nowIso()
      state.paidAt.set(orderId, paidAt)
      state.orders.set(orderId, { ...order, status: 'PAID' })
      appendEvent(orderId, 'PAID', 'CONSUMER')
      return ok(toPayResult(orderId, paidAt))
    },
  },

  // ── P-13 取消订单:仅待支付可取消;不体现库存回补(P-30:只登记未实现)──
  {
    block: 'P-13',
    method: 'POST',
    path: '/trade/orders/{orderId}/cancel',
    schema: 'OrderView',
    contract: TRADE_CONTRACT,
    respond: ({ params }) => {
      const orderId = params.orderId ?? ''
      const order = readOrder(orderId)
      if (order === null) return fail(OBJECT_NOT_FOUND)
      if (order.status !== 'PENDING_PAYMENT') return fail(STATE_NOT_ALLOWED)

      const closed: OrderDetail = { ...order, status: 'CLOSED' }
      readDemoDataState().orders.set(orderId, closed)
      appendEvent(orderId, 'CLOSED', 'CONSUMER')
      return ok(closed)
    },
  },

  // ── P-13 确认收货:已发货 / 待验收可操作(P-34 两跳);非全拒放款,全拒退款 ──
  {
    block: 'P-13',
    method: 'POST',
    path: '/trade/orders/{orderId}/accept',
    schema: 'AcceptResult',
    contract: TRADE_CONTRACT,
    respond: ({ params, body }) => {
      const orderId = params.orderId ?? ''
      const order = readOrder(orderId)
      if (order === null) return fail(OBJECT_NOT_FOUND)

      const input = readBody<AcceptRequest>(body)
      if (input === null) return fail(PARAM_MISSING)
      // 口径 P-34:DELIVERY 建单回调未落地 → `SHIPPED → PENDING_ACCEPTANCE` 没有系统动作可触发,
      // 故 accept 在同事务内两跳推进(`SHIPPED → PENDING_ACCEPTANCE → COMPLETED`,拒绝分支直接
      // 置 `REFUNDING`),`SHIPPED` 与 `PENDING_ACCEPTANCE` 均受理;DELIVERY 回调补齐后删除
      // `SHIPPED` 兼容分支,恢复「仅 `PENDING_ACCEPTANCE` 可验收」的单跳校验。
      if (order.status !== 'PENDING_ACCEPTANCE' && order.status !== 'SHIPPED') {
        return fail(STATE_NOT_ALLOWED)
      }

      const accepted = input.result !== 'FULL_REJECT'
      const nextStatus: OrderStatus = accepted ? 'COMPLETED' : 'REFUNDING'
      readDemoDataState().orders.set(orderId, {
        ...order,
        status: nextStatus,
        ...(accepted ? { acceptedAt: nowIso() } : {}),
      })
      appendEvent(orderId, nextStatus, 'CONSUMER')
      return ok(toAcceptResult(orderId, accepted))
    },
  },

  // ── P-14 评价:仅已完成订单可提交(页面层还要把入口置灰,不是点击后弹错)──
  {
    block: 'P-14',
    method: 'POST',
    path: '/trade/orders/{orderId}/review',
    schema: 'TradeReviewResult',
    contract: TRADE_CONTRACT,
    respond: ({ params, body }) => {
      const orderId = params.orderId ?? ''
      const order = readOrder(orderId)
      if (order === null) return fail(OBJECT_NOT_FOUND)
      if (order.status !== 'COMPLETED') return fail(STATE_NOT_ALLOWED)

      const input = readBody<TradeReviewRequest>(body)
      if (input === null || typeof input.rating !== 'number') return fail(PARAM_MISSING)

      const reviewId = nextDemoReviewId()
      const state = readDemoDataState()
      const reviews = state.reviews.get(order.itemId) ?? []
      reviews.push(toItemReviewView(reviewId, orderId, input.rating, input.comment ?? '', nowIso()))
      state.reviews.set(order.itemId, reviews)
      return ok(toTradeReviewResult(reviewId))
    },
  },

  // ── P-11 第二步 / P-12 建单:必须带 Idempotency-Key(由调用方/意图层给,演示通道不校验)──
  //    block 记在 P-12:P-11 抢购第二步复用同一条 operation(带 seckillVoucher 建单),不重复登记
  {
    block: 'P-12',
    method: 'POST',
    path: '/trade/orders',
    schema: 'OrderSubmitResult',
    contract: TRADE_CONTRACT,
    respond: ({ body }) => {
      const input = readBody<OrderCreateRequest>(body)
      if (input === null || typeof input.itemId !== 'string' || typeof input.qty !== 'number') {
        return fail(PARAM_MISSING)
      }
      const orderId = nextDemoOrderId()
      readDemoDataState().orders.set(
        orderId,
        toCreatedOrderDetail(orderId, {
          itemId: input.itemId,
          qty: input.qty,
          ...(input.remark === undefined ? {} : { remark: input.remark }),
        }),
      )
      return ok(toOrderSubmitResult(orderId))
    },
  },

  // ── P-13 订单列表:按状态筛选 + 分页;页大小夹到契约上限 100 ──
  {
    block: 'P-13',
    method: 'GET',
    path: '/trade/orders',
    schema: 'OrderPage',
    contract: TRADE_CONTRACT,
    respond: ({ query }) => {
      const status = query.get('status')
      const all = [...readDemoDataState().orders.values()].filter(
        (order) => status === null || status === '' || order.status === status,
      )
      const page = readPositiveInt(query.get('page'), 1)
      const pageSize = Math.min(
        readPositiveInt(query.get('pageSize'), DEMO_DEFAULT_PAGE_SIZE),
        DEMO_MAX_PAGE_SIZE,
      )
      const start = (page - 1) * pageSize
      return ok({
        list: all.slice(start, start + pageSize).map(toOrderItem),
        total: all.length,
        page,
        pageSize,
      })
    },
  },

  // ── P-13 订单详情:订单 + 托管(+ 已完成订单的分账)──
  {
    block: 'P-13',
    method: 'GET',
    path: '/trade/orders/{orderId}',
    schema: 'OrderDetailResult',
    contract: TRADE_CONTRACT,
    respond: ({ params }) => {
      const order = readOrder(params.orderId ?? '')
      if (order === null) return fail(OBJECT_NOT_FOUND)
      return ok(toOrderDetailResult(order))
    },
  },

  // ── P-13 状态时间轴:按 occurredAt 升序,无事件时为空数组 ──
  {
    block: 'P-13',
    method: 'GET',
    path: '/trade/orders/{orderId}/events',
    schema: 'OrderEventsResult',
    contract: TRADE_CONTRACT,
    respond: ({ params }) => {
      const orderId = params.orderId ?? ''
      const order = readOrder(orderId)
      if (order === null) return fail(OBJECT_NOT_FOUND)
      const events = readDemoDataState().events.get(orderId) ?? toOrderEvents(order)
      return ok(toOrderEventsResult(orderId, events))
    },
  },

  // ── P-14 评价回显:PROD 只读聚合(写入在 TRADE,读不到就是空聚合)──
  {
    block: 'P-14',
    method: 'GET',
    path: '/prod/items/{itemId}/reviews',
    schema: 'ItemReviewPage',
    contract: PROD_CONTRACT,
    respond: ({ params, query }) => {
      const itemId = params.itemId ?? ''
      const reviews = readDemoDataState().reviews.get(itemId) ?? []
      const page = readPositiveInt(query.get('page'), 1)
      const pageSize = Math.min(
        readPositiveInt(query.get('pageSize'), DEMO_DEFAULT_PAGE_SIZE),
        DEMO_MAX_PAGE_SIZE,
      )
      return ok(toItemReviewPage(itemId, reviews, page, pageSize))
    },
  },
]

/** 路由元信息:交付汇总 / 点验清单用它把 5 处标「未联调」 */
export const DEMO_ROUTE_META: readonly DemoRouteMeta[] = DEMO_ROUTES.map(
  ({ block, method, path, schema, contract }) => ({ block, method, path, schema, contract }),
)

// ── 路径匹配 ───────────────────────────────────────────────────────────────────

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

interface CompiledRoute {
  readonly route: DemoRoute
  readonly matcher: RegExp
  readonly names: readonly string[]
}

/**
 * 契约路径模板 → 匹配器。
 * - 路径参数段(`{orderId}`)匹配一个非空路径段;
 * - 允许前面带 base URL 的路径前缀(`VITE_API_BASE_URL` 可能是 `https://host/api/v1`);
 * - 允许末尾多一个斜杠。
 */
const compileRoute = (route: DemoRoute): CompiledRoute => {
  const names: string[] = []
  const source = route.path
    .split('/')
    .map((segment) => {
      const matched = /^\{([A-Za-z][A-Za-z0-9]*)\}$/.exec(segment)
      if (matched === null) return escapeRegExp(segment)
      names.push(matched[1] as string)
      return '([^/?#]+)'
    })
    .join('/')
  return { route, matcher: new RegExp(`^.*${source}/?$`), names }
}

const COMPILED_ROUTES: readonly CompiledRoute[] = DEMO_ROUTES.map(compileRoute)

/** 去掉协议与主机,只留路径部分(日志与匹配都用它,避免把主机写进日志) */
export const toRequestPath = (url: string): string => {
  const withoutOrigin = url.replace(/^[a-zA-Z][a-zA-Z\d+.-]*:\/\/[^/]+/, '')
  const cut = withoutOrigin.search(/[?#]/)
  return cut === -1 ? withoutOrigin : withoutOrigin.slice(0, cut)
}

/** 查询串 → `URLSearchParams`(无查询串时为空表) */
const toQuery = (url: string): URLSearchParams => {
  const index = url.indexOf('?')
  return new URLSearchParams(index === -1 ? '' : url.slice(index + 1))
}

/** 一次命中的路由与解析出的路径参数 / 查询串 */
export interface DemoRouteMatch {
  readonly route: DemoRoute
  readonly params: Readonly<Record<string, string>>
  readonly query: URLSearchParams
}

/**
 * 按「方法 + 请求 URL」找演示路由。
 * 未命中返回 null(调用方据此回落到真实传输),让真实接口与演示数据可以同页共存。
 */
export const matchDemoRoute = (method: string, url: string): DemoRouteMatch | null => {
  const normalizedMethod = method.trim().toUpperCase()
  const path = toRequestPath(url)
  const query = toQuery(url)

  for (const compiled of COMPILED_ROUTES) {
    if (compiled.route.method !== normalizedMethod) continue
    const matched = compiled.matcher.exec(path)
    if (matched === null) continue

    const params: Record<string, string> = {}
    compiled.names.forEach((name, index) => {
      const raw = matched[index + 1] ?? ''
      params[name] = decodeURIComponent(raw)
    })
    return { route: compiled.route, params, query }
  }
  return null
}
