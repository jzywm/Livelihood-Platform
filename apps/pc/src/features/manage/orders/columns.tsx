/**
 * 订单列表列定义(openspec 变更 add-manage-backoffice-pages · 任务 5.2;
 * design.md D1「页面不直接写表格列数组,列由工厂产出」)。
 *
 * 字段一律取契约 `OrderItem` 已有字段(`packages/api-client/src/generated/trade.d.ts:1229-1252`):
 * 订单号 / 商品 / 对方 / 订单总额 / 状态 / 下单时间;状态文案来自本地映射(shared 无 trade 域),
 * 操作列交给 `OrderActions`。本文件不自造「收货人」「物流单号」等契约没有的列。
 *
 * 详情入口(openspec 变更 complete-trade-service · 任务 8.1):列表契约没有收货信息、托管状态与
 * `split`,也不含事件时间轴,这三块只能经 `getOrders` / `getOrdersEvents` 按单读取;故列表保留
 * 一个「详情」入口(与商品页同一形态),点开由 `OrderDetailDrawer` 按需请求,列表渲染期间
 * 不逐行预取(禁止 N+1)。路由不归本页,入口不产生新路由。
 */
import {
  TEXT_PLACEHOLDER,
  createActionColumn,
  createAmountColumn,
  createTextColumn,
} from '@minsheng/ui'
import type { DataColumn } from '@minsheng/ui'
import { formatDateTime } from '@minsheng/shared'
import type { OrderActionOutcome } from './actions'
import { OrderActions } from './OrderActions'
import type { OrderListItem } from './data'
import { orderStatusLabel } from './display'

/** 操作列需要的页面回调:动作结果统一交回页面(提示 + 刷新) */
export interface OrderColumnsOptions {
  readonly onOutcome: (outcome: OrderActionOutcome) => void
  /** 打开某单的详情(页面据此按需请求 `getOrders` / `getOrdersEvents`) */
  readonly onViewDetail: (order: OrderListItem) => void
}

/**
 * 生成订单列表列。操作列三项动作始终渲染:能否点击由订单状态决定,
 * 禁用原因由 `OrderActions` 一并呈现(父 agent 裁决:禁用态 + 原因,不隐藏)。
 */
export function createOrderColumns(options: OrderColumnsOptions): DataColumn<OrderListItem>[] {
  const { onOutcome, onViewDetail } = options

  return [
    createTextColumn<OrderListItem>({
      key: 'orderId',
      title: '订单号',
      getValue: (order) => order.orderId,
    }),
    createTextColumn<OrderListItem>({
      key: 'itemName',
      title: '商品',
      getValue: (order) => order.itemName,
    }),
    createTextColumn<OrderListItem>({
      key: 'counterpartName',
      title: '对方',
      getValue: (order) => order.counterpartName,
    }),
    createAmountColumn<OrderListItem>({
      key: 'totalAmount',
      title: '订单总额',
      getValue: (order) => order.totalAmount,
    }),
    {
      key: 'status',
      title: '状态',
      render: (order) => (
        <span data-testid={`order-status-${order.orderId}`}>{orderStatusLabel(order.status)}</span>
      ),
    },
    {
      key: 'createdAt',
      title: '下单时间',
      render: (order) =>
        order.createdAt === '' ? TEXT_PLACEHOLDER : formatDateTime(order.createdAt),
    },
    // 详情入口:打开抽屉按需读取订单详情与事件时间轴(列表不预取,避免 N+1)
    createActionColumn<OrderListItem>({
      key: 'detail',
      title: '详情',
      width: 88,
      render: (order) => (
        <button
          type="button"
          data-testid="order-detail-open"
          aria-label={`查看订单详情：${order.orderId}`}
          onClick={() => onViewDetail(order)}
        >
          详情
        </button>
      ),
    }),
    createActionColumn<OrderListItem>({
      key: 'actions',
      title: '操作',
      width: 260,
      render: (order) => <OrderActions order={order} onOutcome={onOutcome} />,
    }),
  ]
}