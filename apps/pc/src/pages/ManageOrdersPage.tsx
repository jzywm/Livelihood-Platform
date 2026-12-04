/**
 * M-25 经营端「订单处理」页(openspec 变更 add-manage-backoffice-pages · 任务 5.2;
 * spec Requirement「订单处理」两个 Scenario,design.md D1 / D2 / D6 / D8)。
 *
 * 页面职责:
 * 1. 状态筛选(地址栏唯一真相):`status` 从 URL 读取并作为取数筛选,工作台 4.2 的
 *    `/manage/orders?status=PAID`、`?status=PENDING_ACCEPTANCE` 因此可直接下钻;
 *    筛选变化时删掉 URL 里的 `page`(页码归 1),翻页也只写 URL,不在组件里存第二份页码。
 * 2. 四态 + 分页沿用 S-01 写法:四态由 `DataStateBoundary` 承担,列由工厂产出,
 *    分页只在服务端 `total > pageSize` 时渲染。
 * 3. 行内动作由 `OrderActions` 按订单状态给出可用性(禁用态 + 原因),写操作经意图键(D6);
 *    结果提示在本页统一呈现,并带订单号与状态,便于与列表核对。
 * 4. 3007(订单状态已变更 / 重复取消)按 D8 处理:刷新列表 + 文案「订单状态已变更，已刷新列表」,
 *    MUST NOT 再提示一次「取消成功」。
 *
 * 详情与时间轴入口(openspec 变更 complete-trade-service · 任务 8.1 / 8.2):
 * - 列表每行给一个「详情」按钮,点开由 `OrderDetailDrawer` **按需**请求
 *   `trade.getOrders`(订单 + 托管 + `split`)与 `trade.getOrdersEvents`(事件时间轴);
 *   列表渲染期间不发起任何逐单请求(N+1 禁止),关闭抽屉即回到列表;
 * - 订单处理页是经营端(卖家侧)入口,默认视角是**非买家视角**,收货信息整块不渲染;
 *   视角由当前会话角色经 `resolveOrderPerspective` 判定(持有 `CONSUMER` 才是买家视角),
 *   这是 R-03 在前端的唯一开关;
 * - **路由不归本页**(任务 7.1):详情不做成新路由,沿用商品页「列表 + 详情抽屉」的既有形态,
 *   本文件只导出组件,路径常量取 `routes/paths.ts` 的 `MANAGE_ORDERS_PATH`。
 */
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  DataTable,
  FilterBar,
  PageLayout,
  Pagination,
  designTokens,
} from '@minsheng/ui'
import type { FilterItem } from '@minsheng/ui'
import { DataStateBoundary } from '../components/DataStateBoundary'
import { normalizePage } from '../query'
import { selectRoles, useSessionStore } from '../stores'
import type { OrderActionOutcome } from '../features/manage/orders/actions'
import { createOrderColumns } from '../features/manage/orders/columns'
import { ORDER_PAGE_SIZE, useOrdersQuery } from '../features/manage/orders/data'
import type { OrderListItem } from '../features/manage/orders/data'
import { resolveOrderPerspective } from '../features/manage/orders/detailDisplay'
import { OrderDetailDrawer } from '../features/manage/orders/OrderDetailDrawer'
import {
  ORDER_STATUS_ALL,
  ORDER_STATUS_FILTER_OPTIONS,
  isOrderStatus,
} from '../features/manage/orders/display'

/** 页面结构标识(与路由解耦:只用于断言) */
const PAGE_TEST_ID = 'manage-orders-page'
/** 列表区域名与结构标识:四态切换时容器不换 */
const LIST_LABEL = '订单列表'
const LIST_TEST_ID = 'orders-list'
/** 错误态标题槽位:kind → 提示的映射仍由四态容器负责 */
const ERROR_TITLE = '订单列表加载失败'
/** 分页区域名 */
const PAGINATION_LABEL = '订单列表分页'

/** 状态筛选项:值取契约枚举,「全部状态」为空串(即不带 status 参数) */
const STATUS_FILTER_ITEMS: readonly FilterItem[] = [
  {
    key: 'status',
    label: '订单状态',
    type: 'select',
    options: ORDER_STATUS_FILTER_OPTIONS,
  },
]

const HINT = '动作按订单状态开放：待付款仅可取消，已付款可发货，待验收可验收；点「详情」查看订单详情与状态时间轴。'

const hintStyle = {
  margin: 0,
  fontSize: designTokens.fontSize.sm,
  lineHeight: designTokens.lineHeight.bodySmall,
  color: designTokens.color.textSecondary,
} as const

/** 结果提示的语气色:成功用信息色,状态已变更/未知用预警色,失败用错误色 */
const NOTICE_COLOR: Readonly<Record<OrderActionOutcome['kind'], string>> = {
  success: designTokens.color.success,
  'state-changed': designTokens.color.warning,
  unknown: designTokens.color.warning,
  failed: designTokens.color.error,
}

export function ManageOrdersPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [notice, setNotice] = useState<OrderActionOutcome | null>(null)
  /** 详情抽屉当前查看的订单;`null` 表示抽屉关闭 */
  const [detailOrder, setDetailOrder] = useState<OrderListItem | null>(null)

  // 视角(任务 8.2):持有 CONSUMER 才是买家视角,才允许渲染收货信息(R-03)。
  // 经营端页面默认是非买家视角 —— 后端对非买家本人读详情直接 403 + 2002,前端不越权展示。
  const roles = useSessionStore(selectRoles)
  const perspective = resolveOrderPerspective(roles)

  // status 只认契约枚举:非法值(手改地址栏 / 历史链接)按未筛选处理,不发给端点
  const rawStatus = searchParams.get('status')
  const status = isOrderStatus(rawStatus) ? rawStatus : undefined
  // 页码同样以地址栏为准;缺省 / 非法值归 1(只在非默认页时写回 URL,与 S-01 一致)
  const page = normalizePage(Number(searchParams.get('page') ?? ''))

  const { state, data, retry } = useOrdersQuery({ status, page, pageSize: ORDER_PAGE_SIZE })

  const successPage = state.status === 'success' ? state.data : undefined
  const total = data?.total ?? 0
  const showPagination = successPage !== undefined && total > ORDER_PAGE_SIZE

  /**
   * 筛选变化:写回 URL 并删掉 page(页码归 1)。
   * 用 push(不替换历史)让「筛选前 / 筛选后」都可从浏览器前进后退恢复。
   */
  const handleStatusChange = (_key: string, value: string): void => {
    const next = new URLSearchParams(searchParams)
    if (isOrderStatus(value)) next.set('status', value)
    else next.delete('status')
    next.delete('page')
    setSearchParams(next)
  }

  /** 翻页只写 URL;第 1 页不写 page,保持地址栏简洁 */
  const handlePageChange = (nextPage: number): void => {
    const next = new URLSearchParams(searchParams)
    if (nextPage <= 1) next.delete('page')
    else next.set('page', String(nextPage))
    setSearchParams(next)
  }

  /**
   * 写操作结果:先提示,再按结果刷新列表。
   * - success / state-changed / unknown 都刷新:后两者要靠服务端数据纠正界面;
   * - failed 不刷新:明确失败不冒充「结果有变」。
   * 提示文案由动作区给出(含订单号与状态),本页不复制第二份文案。
   */
  const handleOutcome = (outcome: OrderActionOutcome): void => {
    setNotice(outcome)
    if (outcome.kind !== 'failed') retry()
  }

  return (
    <PageLayout title="订单处理" testId={PAGE_TEST_ID}>
      <p style={hintStyle}>{HINT}</p>

      <FilterBar
        items={STATUS_FILTER_ITEMS}
        values={{ status: status ?? ORDER_STATUS_ALL }}
        onChange={handleStatusChange}
        onReset={() => handleStatusChange('status', ORDER_STATUS_ALL)}
        label="筛选"
        testId="orders-filter"
      />

      {notice === null ? null : (
        <p
          role={notice.kind === 'failed' ? 'alert' : 'status'}
          data-testid="order-write-notice"
          data-kind={notice.kind}
          data-action={notice.action}
          style={{
            margin: 0,
            padding: `${designTokens.space['2']} ${designTokens.space['3']}`,
            border: `1px solid ${NOTICE_COLOR[notice.kind]}`,
            borderRadius: designTokens.radius.md,
            background: designTokens.color.bgContainer,
            color: designTokens.color.text,
            fontSize: designTokens.fontSize.sm,
          }}
        >
          {notice.message}
        </p>
      )}

      <DataStateBoundary
        state={state}
        label={LIST_LABEL}
        testId={LIST_TEST_ID}
        shape={{ rows: ORDER_PAGE_SIZE }}
        onRetry={retry}
        errorTitle={ERROR_TITLE}
        emptyTitle="还没有订单"
        emptyDescription="当前筛选下没有订单，可切换订单状态查看其他订单"
      >
        {(pageData) => (
          <DataTable
            columns={createOrderColumns({
              onOutcome: handleOutcome,
              onViewDetail: setDetailOrder,
            })}
            dataSource={pageData.list ?? []}
            rowKey={(order) => order.orderId}
            testId="orders-table"
            pager={
              showPagination ? (
                <nav aria-label={PAGINATION_LABEL} data-testid="orders-pagination">
                  <Pagination
                    current={page}
                    pageSize={ORDER_PAGE_SIZE}
                    total={total}
                    showSizeChanger={false}
                    onChange={handlePageChange}
                  />
                </nav>
              ) : undefined
            }
          />
        )}
      </DataStateBoundary>

      {/* 详情 + 时间轴:仅选中某行时打开并按单请求,列表渲染期间不发逐行请求(任务 8.1) */}
      <OrderDetailDrawer
        order={detailOrder}
        perspective={perspective}
        onClose={() => setDetailOrder(null)}
      />
    </PageLayout>
  )
}

export default ManageOrdersPage