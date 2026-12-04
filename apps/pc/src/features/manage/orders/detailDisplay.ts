/**
 * 订单详情与时间轴的展示口径(openspec 变更 complete-trade-service · 任务 8.1 / 8.2;
 * spec「下单收货信息」「履约时效自动流转」、design.md D9 与 Risks)。
 *
 * 本文件是纯函数 + 常量:不依赖 React、不发起请求,页面与用例共用同一份口径,
 * 不出现第二套「谁能看收货信息」「系统动作怎么写文案」的判定。
 *
 * 四条硬约束(逐条对得上本变更的 spec / design):
 * 1. **收货信息只给买家视角**:契约 `OrderDetail` 的 `receiverName` / `receiverPhone` /
 *    `receiverAddress` 是下单快照,R-03 规定仅买家本人可见;后端对非买家本人直接
 *    `403 + 2002`(`services/trade/.../OrderAccess#requireBuyer`)。因此非买家视角
 *    MUST NOT 渲染这三项,也 MUST NOT 用占位符假装「有字段但被遮」——整块收货信息不出现。
 * 2. **`split` 是展示口径**,不是执行结果(design.md D9):只展示应分金额与服务费,
 *    文案里 MUST NOT 出现「已分账 / 已结算」。`split.status` 恒 `PENDING` 是契约留的
 *    可扩展位,不拿来暗示「等待分账」。
 * 3. **`REFUNDING` 是裁剪版终态**(design.md Risks):文案按「售后处理中(裁剪版无自动退款)」,
 *    MUST NOT 写成「退款中,请等待」——裁剪版没有会自动到来的退款。
 * 4. **系统动作与普通事件区分文案**(spec「履约时效自动流转」):超时关单与自动确认由
 *    `actorRole = OPERATOR` 标记,时间轴上单独给标题与「系统动作」徽标,并写明触发条件;
 *    `note` 有值时以服务端写的原因为准,不自拟第二条原因。
 */
import { formatMoney } from '@minsheng/shared'
import type { Role } from '@minsheng/shared'
import type { RequestState } from '@minsheng/api-client'
import type { OrderDetail, OrderEvents } from './data'
import { orderStatusLabel } from './display'

/** 详情里的订单块(契约 `OrderDetail`) */
export type OrderDetailInfo = NonNullable<OrderDetail['order']>
/** 详情里的托管块(契约 `EscrowInfo`) */
export type OrderEscrowInfo = NonNullable<OrderDetail['escrow']>
/** 详情里的应分金额块(契约 `SplitInfo`) */
export type OrderSplitInfo = NonNullable<OrderDetail['split']>
/** 时间轴元素(契约 `OrderEvent`) */
export type OrderEventItem = OrderEvents['events'][number]
/** 托管状态枚举(契约 `EscrowStatus`) */
export type EscrowStatusValue = OrderEscrowInfo['status']
/** 事件操作者角色(契约 `ActorRole`) */
export type ActorRoleValue = OrderEventItem['actorRole']

// ── 视角:收货信息可见性 ─────────────────────────────────────────────────────

/**
 * 查看订单的视角:
 * - `buyer`:买家视角(当前会话持有 `CONSUMER`),收货信息可渲染;
 * - `counterparty`:非买家视角(经营端查看他人订单),收货信息整块不渲染。
 */
export type OrderPerspective = 'buyer' | 'counterparty'

export const ORDER_PERSPECTIVE_BUYER: OrderPerspective = 'buyer'
export const ORDER_PERSPECTIVE_COUNTERPARTY: OrderPerspective = 'counterparty'

/**
 * 由当前会话角色集合判视角:持有 `CONSUMER` 即买家视角。
 *
 * 为什么按角色而不是按订单字段猜:契约 `OrderDetail` 只有脱敏后的 `buyerName` / `sellerName`,
 * 没有买家账号标识,前端无法逐单判断「我是不是这单买家」;而详情端点本身是**仅买家本人**
 * (`403 + 2002`),所以「会话有没有买家身份」既是最小充分判据,也不会越权——真正返回什么
 * 由后端决定,前端只决定「拿到之后能不能展示收货信息」。
 */
export function resolveOrderPerspective(roles: readonly Role[]): OrderPerspective {
  return roles.includes('CONSUMER') ? ORDER_PERSPECTIVE_BUYER : ORDER_PERSPECTIVE_COUNTERPARTY
}

/** 订单是否带收货快照(三项任一有值);契约里三项可选,空串视为没有 */
export function hasReceiverSnapshot(order: OrderDetailInfo): boolean {
  return [order.receiverName, order.receiverPhone, order.receiverAddress].some(
    (value) => typeof value === 'string' && value.trim() !== '',
  )
}

/**
 * 是否渲染收货信息:**买家视角**且订单确实带快照。
 *
 * 两个条件同时成立才渲染:
 * - 视角守卫在前(非买家视角不看,哪怕响应里意外带了字段);
 * - 快照缺省时整块不出现,不渲染「收货人:—」这类占位(前端也不暗示「有个被遮住的地址」)。
 */
export function shouldShowReceiverInfo(
  perspective: OrderPerspective,
  order: OrderDetailInfo,
): boolean {
  return perspective === ORDER_PERSPECTIVE_BUYER && hasReceiverSnapshot(order)
}

// ── 详情 403 + 2002:仅买家本人可见(Ruling E / P-46)────────────────────────

/** 详情因「仅买家本人」被拒时的标题:说清是什么、为什么,不与通用错误混用 */
export const DETAIL_BUYER_ONLY_TITLE = '详情仅买家本人可查看（P-46）'
/** 拒因说明:同时告诉用户还剩下什么能看到(时间轴对买卖双方与监管可读) */
export const DETAIL_BUYER_ONLY_HINT =
  '订单详情（含收货信息与订单金额）只对买家本人开放；状态时间轴对买卖双方与监管可读，可在下方查看。'

/**
 * 是否命中「详情仅买家本人」这一支(而不是网络 / 5xx 的通用错误)。
 *
 * 判据来自 `@minsheng/api-client` 的请求态:后端返回 `403 + 2002` 时,`fromError` 把它
 * 归成 `forbidden` 态(业务码随信封解包后不再随态携带,故只认态 + 视角)。
 * 只在**非买家视角**成立:买家视角下的 forbidden 属异常,仍由四态容器按无权限呈现。
 */
export function isBuyerOnlyForbidden(
  perspective: OrderPerspective,
  state: RequestState<unknown>,
): boolean {
  return perspective !== ORDER_PERSPECTIVE_BUYER && state.status === 'forbidden'
}

// ── 托管状态 ─────────────────────────────────────────────────────────────────

/**
 * 托管状态文案(契约 `EscrowStatus` 三值)。
 *
 * 措辞避开「分账 / 结算」字样:本裁剪版没有执行方,托管只表达钱的去向
 * (冻结 → 放款给卖方 / 退回买家),不暗示任何平台侧清算动作。
 */
const ESCROW_STATUS_LABEL: Readonly<Record<EscrowStatusValue, string>> = {
  FROZEN: '资金托管中（货款已冻结，待验收后放款给卖方）',
  RELEASED: '已放款（货款已支付给卖方）',
  REFUNDED: '已退回买家',
}

/** 托管状态文案;调用方保证入参是契约枚举 */
export const escrowStatusLabel = (status: EscrowStatusValue): string =>
  ESCROW_STATUS_LABEL[status]

// ── 应分金额(展示口径,design.md D9)────────────────────────────────────────

/** 应分金额字段的中文标签:货款归卖方、服务费归平台,两者相加即订单总额 */
export const SPLIT_GOODS_LABEL = '应分金额（元）'
export const SPLIT_FEE_LABEL = '服务费（元）'

/**
 * 展示口径说明(design.md D9 原文口径 + 裁剪事实):
 * MUST NOT 出现「已分账 / 已结算」,也不写「等待分账完成」——没有执行方,等待不会结束。
 */
export const SPLIT_DISPLAY_NOTE =
  '展示口径：按本单费率计算的应分金额，不是资金执行结果；执行方已随裁剪移除，金额仅供参考。'

/** 应分金额(卖方货款);空值由 shared 的 formatMoney 统一转占位符,不渲染 0 */
export const formatSplitGoodsAmount = (split: OrderSplitInfo): string =>
  formatMoney(split.goodsAmount)

/** 服务费(平台);同上 */
export const formatSplitFeeAmount = (split: OrderSplitInfo): string =>
  formatMoney(split.feeAmount)

// ── 时间轴:操作者与系统动作 ─────────────────────────────────────────────────

/** 操作者角色文案(契约 `ActorRole` 六值,沿用 ACC 六方角色词) */
const ACTOR_ROLE_LABEL: Readonly<Record<ActorRoleValue, string>> = {
  CONSUMER: '买家',
  MERCHANT: '卖家',
  SUPPLIER: '供应商',
  WORKER: '劳动者',
  REGULATOR: '监管方',
  OPERATOR: '系统（平台自动执行）',
}

/** 操作者角色文案 */
export const actorRoleLabel = (role: ActorRoleValue): string => ACTOR_ROLE_LABEL[role]

/** 系统动作徽标:时间轴上与普通事件区分的第一层标识 */
export const ORDER_SYSTEM_ACTION_BADGE = '系统动作'

/** 两个系统动作(契约 `OrderEvent.actorRole = OPERATOR` 且落到对应终态) */
export type OrderSystemAction = 'auto-close' | 'auto-accept'

/** 超时关单的标题与原因(spec「超时未支付自动关单」:15 分钟阈值) */
export const AUTO_CLOSE_TITLE = '系统自动关单'
export const AUTO_CLOSE_REASON = '超过 15 分钟未支付，系统自动关闭订单'
/** 超期未验收自动确认的标题与原因(spec「超期未验收自动确认」:48h 阈值) */
export const AUTO_ACCEPT_TITLE = '系统自动确认'
export const AUTO_ACCEPT_REASON = '超过 48 小时未验收，系统自动确认收货并放款给卖方'
/** 未命中两个终态的 OPERATOR 事件:仍是系统动作,但不冒充具体原因 */
export const SYSTEM_EVENT_TITLE = '系统动作'

/** 一条时间轴事件渲染所需的全部口径 */
export interface OrderEventPresentation {
  /** `system` = 系统动作(差异化文案 + 徽标);`participant` = 买卖双方/监管的普通事件 */
  readonly kind: 'system' | 'participant'
  /** 命中的系统动作;普通事件与未命中终态的系统事件为 null */
  readonly systemAction: OrderSystemAction | null
  /** 事件标题(系统动作给动作名,普通事件给事件后的订单状态文案) */
  readonly title: string
  /** 操作者文案 */
  readonly actorLabel: string
  /** 原因说明:优先服务端 `note`,缺省时系统动作给固定原因;普通事件可空 */
  readonly note: string | null
}

/** `note` 归一化:空串 / 纯空白视为没有说明,不渲染「说明:」空壳 */
const normalizeNote = (note: string | null | undefined): string | null => {
  if (typeof note !== 'string') return null
  const trimmed = note.trim()
  return trimmed === '' ? null : trimmed
}

/** 系统动作判定:OPERATOR 落到 `CLOSED` = 超时关单,落到 `COMPLETED` = 自动确认 */
const systemActionOf = (status: OrderEventItem['status']): OrderSystemAction | null => {
  if (status === 'CLOSED') return 'auto-close'
  if (status === 'COMPLETED') return 'auto-accept'
  return null
}

/**
 * 把一条契约事件翻译成时间轴文案。
 *
 * 差异化在两层:
 * - 标题:`系统自动关单` / `系统自动确认` vs 普通事件的状态文案(`已关闭` / `已完成`…);
 * - 原因:系统动作缺省给出触发条件(15 分钟 / 48 小时),普通事件不自拟原因。
 * 服务端写了 `note` 时一律以它为准(spec 要求系统动作写明原因,后端已落库)。
 */
export function describeOrderEvent(event: OrderEventItem): OrderEventPresentation {
  const actorLabel = actorRoleLabel(event.actorRole)
  const note = normalizeNote(event.note)

  if (event.actorRole !== 'OPERATOR') {
    return {
      kind: 'participant',
      systemAction: null,
      title: orderStatusLabel(event.status),
      actorLabel,
      note,
    }
  }

  const systemAction = systemActionOf(event.status)
  if (systemAction === 'auto-close') {
    return {
      kind: 'system',
      systemAction,
      title: AUTO_CLOSE_TITLE,
      actorLabel,
      note: note ?? AUTO_CLOSE_REASON,
    }
  }
  if (systemAction === 'auto-accept') {
    return {
      kind: 'system',
      systemAction,
      title: AUTO_ACCEPT_TITLE,
      actorLabel,
      note: note ?? AUTO_ACCEPT_REASON,
    }
  }
  return {
    kind: 'system',
    systemAction: null,
    title: SYSTEM_EVENT_TITLE,
    actorLabel,
    note,
  }
}