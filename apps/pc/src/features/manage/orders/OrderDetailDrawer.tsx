/**
 * 订单详情 + 时间轴抽屉(openspec 变更 complete-trade-service · 任务 8.1 / 8.2)。
 *
 * 为什么是抽屉而不是新路由(路由归属按既有约定处理):
 * - 注册表与路由树归 `apps/pc/src/routes/**` 所有,本组写域不含它;
 * - 经营端同页的既有做法就是「列表 + 详情抽屉」(商品上架管理页的 `ProductSpecDrawer`),
 *   订单页沿用同一形态,不另造 `/manage/orders/:orderId` 路由体系;
 * - 抽屉只在选中某一行时打开,**列表渲染期间不发逐行请求**(禁止 N+1),
 *   `orderId` 为空时两个查询层 `enabled = false`。
 *
 * 两个数据区域各自吃四态(与 S-01 同款):
 * 1. 订单详情:`useOrderDetail(orderId)` → 契约 `OrderDetailResult`(`order` / `escrow` / `split`)。
 *    - **收货信息只在买家视角且响应确实带快照时渲染**(`shouldShowReceiverInfo`):
 *      非买家视角整块不出现、不渲染占位(R-03);
 *    - **Ruling E / P-46**:后端详情是「仅买家本人」,经营端查看他人订单会拿到 `403 + 2002`。
 *      该分支 MUST NOT 落进通用错误态(「稍后重试」重试也不会成功),改由
 *      `BuyerOnlyDetailNotice` 给「详情仅买家本人可查看（P-46）」说明,且**时间轴照常渲染**
 *      (时间轴对买卖双方与监管可读);网络 / 5xx 仍走四态容器的通用错误态,两种态不混;
 *    - 托管状态按 `EscrowStatus` 三值给中文,不提「分账 / 结算」;
 *    - `split` 按 design.md D9 只作展示口径:应分金额 / 服务费 / 固定说明,
 *      文案里 MUST NOT 出现「已分账 / 已结算」。
 * 2. 订单时间轴:`useOrderEvents(orderId)` → 契约 `OrderEventsResult`(按 `occurredAt` 升序)。
 *    - 系统动作(`actorRole = OPERATOR` 的自动关单 / 自动确认)用 `describeOrderEvent` 给的
 *      差异化标题 + 「系统动作」徽标,与买卖双方的普通事件在文案上可区分(任务 8.2);
 *    - `events` 为空数组是合法结果(契约:无事件回空数组),给固定说明,不留空白。
 */
import type { ReactNode } from 'react'
import { Drawer, designTokens } from '@minsheng/ui'
import { formatDateTime, formatMoney } from '@minsheng/shared'
import { DataStateBoundary } from '../../../components/DataStateBoundary'
import type { OrderDetail, OrderListItem } from './data'
import { useOrderDetail, useOrderEvents } from './data'
import {
  DETAIL_BUYER_ONLY_HINT,
  DETAIL_BUYER_ONLY_TITLE,
  ORDER_SYSTEM_ACTION_BADGE,
  SPLIT_DISPLAY_NOTE,
  SPLIT_FEE_LABEL,
  SPLIT_GOODS_LABEL,
  describeOrderEvent,
  escrowStatusLabel,
  formatSplitFeeAmount,
  formatSplitGoodsAmount,
  isBuyerOnlyForbidden,
  shouldShowReceiverInfo,
} from './detailDisplay'
import type { OrderDetailInfo, OrderEventItem, OrderPerspective } from './detailDisplay'
import { orderStatusLabel } from './display'

/** 抽屉宽:详情 + 时间轴两栏纵向排布,内容含长地址,取 UI 规范 360~400 档之上 */
const DRAWER_WIDTH = 480

/** 两个区域之间的间距:一律取令牌,不写裸数值 */
const CONTENT_STYLE = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['5'],
} as const

const FIELD_LIST_STYLE = {
  display: 'grid',
  gridTemplateColumns: 'auto 1fr',
  gap: designTokens.space['2'],
  margin: 0,
} as const

const SECTION_STYLE = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['2'],
} as const

const SECTION_TITLE_STYLE = {
  margin: 0,
  fontSize: designTokens.fontSize.md,
  color: designTokens.color.text,
} as const

const BODY_STYLE = {
  margin: 0,
  fontSize: designTokens.fontSize.sm,
  lineHeight: designTokens.lineHeight.bodySmall,
  color: designTokens.color.textSecondary,
} as const

/** 系统动作徽标:与普通事件区分的第一层标识(文字承载语义,颜色只是辅助) */
const SYSTEM_BADGE_STYLE = {
  display: 'inline-block',
  padding: `0 ${designTokens.space['1']}`,
  borderRadius: designTokens.radius.tag,
  color: designTokens.color.warning,
  background: designTokens.color.warningBg,
  fontSize: designTokens.fontSize.sm,
} as const

const TIMELINE_STYLE = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['3'],
  listStyle: 'none',
  margin: 0,
  padding: 0,
} as const

const EVENT_HEAD_STYLE = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: designTokens.space['2'],
} as const

/** 单行「字段名 / 取值」;`testId` 只给需要断言的字段 */
function Field({
  label,
  children,
  testId,
}: {
  readonly label: string
  readonly children: ReactNode
  readonly testId?: string
}) {
  return (
    <>
      <dt>{label}</dt>
      <dd data-testid={testId} style={{ margin: 0 }}>
        {children}
      </dd>
    </>
  )
}

/** 收货信息:只在买家视角渲染(调用方先过 `shouldShowReceiverInfo`),三项逐条展示 */
function ReceiverInfo({ order }: { readonly order: OrderDetailInfo }) {
  return (
    <section data-testid="order-receiver" aria-label="收货信息" style={SECTION_STYLE}>
      <h3 style={SECTION_TITLE_STYLE}>收货信息</h3>
      <dl style={FIELD_LIST_STYLE}>
        <Field label="收货人" testId="order-receiver-name">
          {order.receiverName}
        </Field>
        <Field label="联系电话" testId="order-receiver-phone">
          {order.receiverPhone}
        </Field>
        <Field label="收货地址" testId="order-receiver-address">
          {order.receiverAddress}
        </Field>
      </dl>
    </section>
  )
}

/** 订单主体字段:取契约 `OrderDetail` 已有字段,不自造「物流单号」等契约没有的项 */
function OrderBaseFields({ order }: { readonly order: OrderDetailInfo }) {
  return (
    <dl style={FIELD_LIST_STYLE} data-testid="order-detail-fields">
      <Field label="订单号" testId="order-detail-order-id">
        {order.orderId}
      </Field>
      <Field label="商品" testId="order-detail-item-name">
        {order.itemName}
      </Field>
      <Field label="数量" testId="order-detail-qty">
        {order.qty}
      </Field>
      <Field label="订单总额（元）" testId="order-detail-total-amount">
        {formatMoney(order.totalAmount)}
      </Field>
      <Field label="订单状态" testId="order-detail-status">
        {orderStatusLabel(order.status)}
      </Field>
      <Field label="下单时间" testId="order-detail-created-at">
        {formatDateTime(order.createdAt)}
      </Field>
      {order.shippedAt === undefined ? null : (
        <Field label="发货时间" testId="order-detail-shipped-at">
          {formatDateTime(order.shippedAt)}
        </Field>
      )}
      {order.acceptedAt === undefined ? null : (
        <Field label="验收时间" testId="order-detail-accepted-at">
          {formatDateTime(order.acceptedAt)}
        </Field>
      )}
    </dl>
  )
}

/** 详情区渲染:订单字段 + (按视角)收货信息 + 托管状态 + 应分金额展示口径 */
function OrderDetailBody({
  detail,
  perspective,
}: {
  readonly detail: OrderDetail
  readonly perspective: OrderPerspective
}) {
  const order = detail.order
  if (order === undefined) {
    return (
      <p data-testid="order-detail-empty" style={BODY_STYLE}>
        该订单没有返回明细
      </p>
    )
  }

  const escrow = detail.escrow
  const split = detail.split

  return (
    <div style={SECTION_STYLE}>
      <OrderBaseFields order={order} />

      {/* R-03:非买家视角不渲染收货信息(整块不出现,也不渲染占位) */}
      {shouldShowReceiverInfo(perspective, order) ? <ReceiverInfo order={order} /> : null}

      <section data-testid="order-escrow" aria-label="托管状态" style={SECTION_STYLE}>
        <h3 style={SECTION_TITLE_STYLE}>托管状态</h3>
        {escrow === undefined ? (
          <p data-testid="order-escrow-empty" style={BODY_STYLE}>
            该订单暂无托管信息
          </p>
        ) : (
          <dl style={FIELD_LIST_STYLE}>
            <Field label="托管状态" testId="order-escrow-status">
              {escrowStatusLabel(escrow.status)}
            </Field>
            <Field label="托管金额（元）" testId="order-escrow-amount">
              {formatMoney(escrow.amount)}
            </Field>
            <Field label="托管单号" testId="order-escrow-id">
              {escrow.escrowId}
            </Field>
          </dl>
        )}
      </section>

      <section data-testid="order-split" aria-label="应分金额" style={SECTION_STYLE}>
        <h3 style={SECTION_TITLE_STYLE}>应分金额（展示口径）</h3>
        {split === undefined ? (
          <p data-testid="order-split-empty" style={BODY_STYLE}>
            该订单暂无应分金额
          </p>
        ) : (
          <dl style={FIELD_LIST_STYLE}>
            <Field label={SPLIT_GOODS_LABEL} testId="split-goods-amount">
              {formatSplitGoodsAmount(split)}
            </Field>
            <Field label={SPLIT_FEE_LABEL} testId="split-fee-amount">
              {formatSplitFeeAmount(split)}
            </Field>
          </dl>
        )}
        {/* design.md D9:口径说明随字段常驻,不出现「已分账 / 已结算」 */}
        <p data-testid="split-note" style={BODY_STYLE}>
          {SPLIT_DISPLAY_NOTE}
        </p>
      </section>
    </div>
  )
}

/**
 * 「详情仅买家本人」的专属表达(Ruling E / P-46)。
 *
 * 经营端查看他人订单时,后端按 `P-46` 对详情返回 `403 + 2002`。它不是网络故障、也不是
 * 「加载失败」,所以 MUST NOT 落进通用错误态(那是「稍后重试」的语义,重试永远不会成功);
 * 这里给一句明确说明 + 说明还剩下什么可看,时间轴区域在下方照常渲染。
 */
function BuyerOnlyDetailNotice() {
  return (
    <section
      aria-label="订单详情"
      data-testid="order-detail"
      data-state="forbidden"
      data-reason="buyer-only"
      style={SECTION_STYLE}
    >
      <h3 style={SECTION_TITLE_STYLE} data-testid="order-detail-buyer-only">
        {DETAIL_BUYER_ONLY_TITLE}
      </h3>
      <p style={BODY_STYLE}>{DETAIL_BUYER_ONLY_HINT}</p>
    </section>
  )
}

/** 时间轴:逐条渲染;系统动作带徽标与差异化标题,普通事件给状态文案 */
function OrderTimeline({ events }: { readonly events: readonly OrderEventItem[] }) {
  if (events.length === 0) {
    return (
      <p data-testid="order-timeline-empty" style={BODY_STYLE}>
        该订单暂无状态事件
      </p>
    )
  }

  return (
    <ol data-testid="order-timeline-list" style={TIMELINE_STYLE}>
      {events.map((event) => {
        const presentation = describeOrderEvent(event)
        return (
          <li
            key={event.eventId}
            data-testid="order-event"
            data-kind={presentation.kind}
            data-system-action={presentation.systemAction ?? undefined}
          >
            <div style={EVENT_HEAD_STYLE}>
              <strong data-testid="order-event-title">{presentation.title}</strong>
              {presentation.kind === 'system' ? (
                <span data-testid="order-event-system-badge" style={SYSTEM_BADGE_STYLE}>
                  {ORDER_SYSTEM_ACTION_BADGE}
                </span>
              ) : null}
              <span data-testid="order-event-time" style={BODY_STYLE}>
                {formatDateTime(event.occurredAt)}
              </span>
            </div>
            <p data-testid="order-event-actor" style={BODY_STYLE}>
              操作方：{presentation.actorLabel}
            </p>
            {presentation.note === null ? null : (
              <p data-testid="order-event-note" style={BODY_STYLE}>
                说明：{presentation.note}
              </p>
            )}
          </li>
        )
      })}
    </ol>
  )
}

export interface OrderDetailDrawerProps {
  /** 当前查看的订单;`null` 表示抽屉关闭 */
  readonly order: OrderListItem | null
  /** 查看视角:决定收货信息是否渲染(买家视角才渲染) */
  readonly perspective: OrderPerspective
  /** 关闭抽屉(选中态由页面保留) */
  readonly onClose: () => void
}

export function OrderDetailDrawer({ order, perspective, onClose }: OrderDetailDrawerProps) {
  // hook 调用顺序恒定:抽屉关闭时 orderId 为空串,两个查询层 `enabled = false`,不发请求
  const orderId = order?.orderId ?? ''
  const detail = useOrderDetail(orderId)
  const events = useOrderEvents(orderId)

  return (
    <Drawer
      open={order !== null}
      onClose={onClose}
      title={order === null ? undefined : `订单详情：${order.orderId}`}
      testId="order-detail-drawer"
      width={DRAWER_WIDTH}
    >
      {order === null ? null : (
        <div style={CONTENT_STYLE}>
          {/*
            详情区:Ruling E —— 非买家视角的 403 走「仅买家本人可查看（P-46）」专属表达,
            其余(list / 买家视角的 forbidden / 网络 / 5xx)仍交给四态容器,两种态不混。
          */}
          {isBuyerOnlyForbidden(perspective, detail.state) ? (
            <BuyerOnlyDetailNotice />
          ) : (
            <DataStateBoundary
              state={detail.state}
              label="订单详情"
              testId="order-detail"
              shape={{ rows: 6, columns: 2 }}
              onRetry={detail.retry}
              errorTitle="订单详情加载失败"
              notFoundTitle="订单不存在"
            >
              {(data) => <OrderDetailBody detail={data} perspective={perspective} />}
            </DataStateBoundary>
          )}

          <DataStateBoundary
            state={events.state}
            label="订单时间轴"
            testId="order-timeline"
            shape={{ rows: 3, columns: 2 }}
            onRetry={events.retry}
            errorTitle="订单时间轴加载失败"
          >
            {(data) => <OrderTimeline events={data.events} />}
          </DataStateBoundary>
        </div>
      )}
    </Drawer>
  )
}

export default OrderDetailDrawer