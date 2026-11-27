/**
 * R-11 监管端「资金流水审计」页(openspec 变更 add-supervise-pages · 任务 2.1 / 2.2;
 * spec Requirement「资金审计与对账」的两个 Scenario;design.md D5)。
 *
 * 页面职责(只装配,不写请求、不写列数组、不自写脱敏):
 * 1. 流水列表(2.1):经 `useFundsAudit` 取 ACC-17「资金流水审计」(按页),四态交给
 *    `DataStateBoundary`,筛选用 `FilterBar`(时间区间 + 对账状态),列由 `createFundsColumns` 产出;
 *    金额列右对齐、数字等宽、空值占位由列工厂与列 DSL 保证(不在页面另写一套);
 * 2. 导出(2.2):按**当前筛选的全部命中**取数(`fetchAllFundsAudit` 循环翻页取满 `total`,
 *    复用查询层与同一查询键),再在前端拼 CSV(`buildFundsAuditCsv`);文件头含生成时间、
 *    筛选条件与命中总数,关联商户与收付款账户经统一脱敏后落盘;下载用 Blob + `<a download>`,
 *    不发任何请求(design.md D5)。任一分页失败或取到 0 行都**不落盘**,并给出可读拒绝原因;
 * 3. 页码:列表由查询层持有(`useFundsAudit` 返回的 `page` / `setPage`),页面不另立一份页码状态,
 *    因此筛选变化时页码归 1 只有一处实现(查询层的筛选指纹);导出不复用当前页,按全量命中重新取;
 * 4. 筛选输入的非法日期 / 起止颠倒不静默:`filters.ts` 给出提示文案,页面在筛选条下方原样呈现;
 * 5. 地址栏下钻(变更 add-supervise-workbench-page · 任务 3.3 / design.md D4):**首次渲染**读一次
 *    `?reconcileStatus=`(PENDING / RECONCILED / DIFF),合法值成为对账状态初值;缺失 / 非法按
 *    「未筛选」处理(与 M-01 的 `?status=` 先例同口径:非法值不发给端点)。之后对账状态筛选变化
 *    **写回地址栏**(合法值 `set`、清空 / 重置 `delete`),与 R-02 / M-01 同一「地址栏是唯一来源」
 *    口径;回写只镜像既有受控状态,不改变取数结果与分页。日期区间等其余筛选**不进地址栏**。
 *
 * 不在本页范围内(父 agent 裁决 2 / 4):
 * - 路由与导航接线属 G6;本文件只导出组件,不引用 `routes/**`;
 * - 数据级受限表达(任务 5.1):列表请求被服务端拒绝(业务码 2002)时,只把列表区域换成
 *   `RestrictedNotice`(原因 + traceId),页头、筛选与导出入口仍在;契约 ACC-17 没有行级受限
 *   信号(无 restricted / masked / 分级字段),故本页按区域级实现,见交付 DEVIATION。
 */
import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import {
  DataTable,
  FilterBar,
  PageLayout,
  Pagination,
  SectionTitle,
  designTokens,
} from '@minsheng/ui'
import { DataStateBoundary } from '../components/DataStateBoundary'
import { createFundsColumns } from '../features/supervise/funds/columns'
import {
  FUNDS_AUDIT_PAGE_SIZE,
  fetchAllFundsAudit,
  useFundsAudit,
} from '../features/supervise/funds/data'
import { RECONCILE_STATUS_FILTER_OPTIONS } from '../features/supervise/funds/display'
import {
  buildFundsAuditCsv,
  downloadFundsAuditCsv,
  fundsAuditExportFileName,
} from '../features/supervise/funds/export'
import {
  EMPTY_FUNDS_FILTER_VALUES,
  FUNDS_FILTER_KEYS,
  describeFundsFilterIssues,
  resolveInitialFundsFilterValues,
  toFundsAuditFilters,
  toReconcileStatusParam,
} from '../features/supervise/funds/filters'
import type { FundsFilterValues } from '../features/supervise/funds/filters'
import {
  RestrictedNotice,
  describeRestrictionState,
} from '../features/supervise/shared'

/** 页面标题:注册表 R-11 的页面名(全页唯一 h1) */
const PAGE_TITLE = '资金流水审计'

/** 列表区域的区域名与结构标识:四态切换时容器不换(S-01 同款) */
const LIST_LABEL = '资金流水审计列表'
const LIST_TEST_ID = 'supervise-funds-list'

/** 错误态标题槽位:kind → 文案映射仍由四态容器负责 */
const ERROR_TITLE = '流水列表加载失败'

/** 空态文案:说清为什么空 */
const EMPTY_TITLE = '没有符合条件的流水'
const EMPTY_DESCRIPTION = '可调整时间范围或对账状态后重新查询。'

/** 分页区域的区域名 */
const PAGINATION_LABEL = '流水列表分页'

/** 导出按钮文案(导出内容 = 当前筛选的全部命中,不只是当前页) */
const EXPORT_LABEL = '导出当前筛选结果'

/** 导出进行中的按钮文案:避免重复点击触发第二次全量翻页 */
const EXPORTING_LABEL = '正在导出…'

/** 时间筛选的输入口径提示(FilterBar 只有文本控件,见 filters.ts 文件头) */
const FILTER_HINT = '时间筛选按日期填写（YYYY-MM-DD，东八区）；格式不符或起止颠倒时以筛选条下方提示为准。'

/** 取数为 0 行时的拒绝文案:不落下一个只有表头的空文件 */
const EXPORT_EMPTY_ERROR = '当前筛选没有可导出的流水'

/** 导出取数失败时的兜底文案(服务端原因优先用错误自身的 message) */
const EXPORT_FAILED_ERROR = '导出失败，请稍后重试'

const HINT_STYLE = {
  margin: 0,
  fontSize: designTokens.fontSize.sm,
  lineHeight: designTokens.lineHeight.bodySmall,
  color: designTokens.color.textSecondary,
} as const

const TOOLBAR_STYLE = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: designTokens.space['3'],
} as const

const EXPORT_BUTTON_STYLE = {
  padding: `${designTokens.space['2']} ${designTokens.space['4']}`,
  border: `1px solid ${designTokens.color.primary}`,
  borderRadius: designTokens.radius.md,
  background: designTokens.color.bgContainer,
  color: designTokens.color.primary,
  fontSize: designTokens.fontSize.md,
  cursor: 'pointer',
} as const

const NOTICE_STYLE = {
  margin: 0,
  padding: `${designTokens.space['2']} ${designTokens.space['3']}`,
  border: `1px solid ${designTokens.color.warning}`,
  borderRadius: designTokens.radius.md,
  background: designTokens.color.bgContainer,
  color: designTokens.color.text,
  fontSize: designTokens.fontSize.sm,
  listStyle: 'none',
} as const

const ERROR_STYLE = {
  ...NOTICE_STYLE,
  border: `1px solid ${designTokens.color.error}`,
} as const

/** 筛选项定义:键与契约参数同名,文案由页面给(组件库不提供日期型控件) */
const FILTER_ITEMS = [
  { key: FUNDS_FILTER_KEYS.from, label: '开始日期', type: 'text' as const },
  { key: FUNDS_FILTER_KEYS.to, label: '结束日期', type: 'text' as const },
  {
    key: FUNDS_FILTER_KEYS.reconcileStatus,
    label: '对账状态',
    type: 'select' as const,
    options: RECONCILE_STATUS_FILTER_OPTIONS,
  },
]

export function SuperviseFundsPage() {
  /** 应用查询客户端:导出复用查询层取数(与列表同一个键根),不新造请求管道 */
  const client = useQueryClient()
  /**
   * 地址栏(任务 3.3 / design D4):**只在首次渲染**读一次 `?reconcileStatus=` 作为筛选初值;
   * 之后的对账状态变化再**写回**同一参数。读用 `useState` 的惰性初值实现「一次性」,写只镜像
   * 既有受控状态——因此不会出现「地址栏每次 render 都覆盖 state」的循环。
   */
  const [searchParams, setSearchParams] = useSearchParams()
  /** 筛选项的受控字符串值;查询参数由 `toFundsAuditFilters` 收窄后交给数据层 */
  const [filterValues, setFilterValues] = useState<FundsFilterValues>(() =>
    resolveInitialFundsFilterValues(searchParams.get(FUNDS_FILTER_KEYS.reconcileStatus)),
  )
  /** 导出失败 / 空结果的可读拒绝原因;`null` 表示没有错误 */
  const [exportError, setExportError] = useState<string | null>(null)
  /** 导出在途:禁用按钮,避免重复点击各拉一遍全量 */
  const [exporting, setExporting] = useState(false)

  const filters = toFundsAuditFilters(filterValues)
  const filterIssues = describeFundsFilterIssues(filterValues)
  const list = useFundsAudit(filters)

  const pageTotal = list.data?.total ?? 0
  // 分页出现条件:用服务端 total 判断,不按当前页条数估算
  const showPagination = list.state.status === 'success' && pageTotal > list.pageSize
  // 没有命中就不导出(避免只有表头的空文件);加载中 / 失败态同样不可导出
  const canExport = list.state.status === 'success' && pageTotal > 0 && !exporting

  // 列表请求被服务端拒绝(业务码 2002):只把列表区域换成受限表达,页头 / 筛选 / 导出入口仍在,
  // 不整页拦截;原因 / traceId 取原始 ApiError,缺原始错误时用 state.message 兜底(任务 5.1)。
  const restriction =
    list.state.status === 'forbidden'
      ? describeRestrictionState(list.state.message, list.restrictedError)
      : undefined

  /**
   * 把对账状态镜像到地址栏(design D4「之后筛选变化仍写回地址栏」,与 R-02 / M-01 同口径):
   * - 合法值 `set`,清空 / 重置 / 非法值 `delete`(未筛选 = 地址栏不留该参数);
   * - **只动 `reconcileStatus`**:其余查询参数原样保留,日期区间等本页其它筛选不进地址栏;
   * - 用 push(默认行为)让浏览器前进后退能回到上一次筛选,与 M-01 的订单页一致。
   */
  const writeReconcileStatusParam = (value: string): void => {
    const next = new URLSearchParams(searchParams)
    const param = toReconcileStatusParam(value)
    if (param === undefined) next.delete(FUNDS_FILTER_KEYS.reconcileStatus)
    else next.set(FUNDS_FILTER_KEYS.reconcileStatus, param)
    setSearchParams(next)
  }

  const handleFilterChange = (key: string, value: string) => {
    // 只更新受控值;页码归 1 由查询层的筛选指纹负责(页面不写第二份页码状态)
    setFilterValues((current) => ({ ...current, [key]: value }))
    setExportError(null)
    // 只有对账状态进地址栏(下钻参数);日期区间变化不动 URL
    if (key === FUNDS_FILTER_KEYS.reconcileStatus) writeReconcileStatusParam(value)
  }

  const handleResetFilter = () => {
    setFilterValues(EMPTY_FUNDS_FILTER_VALUES)
    setExportError(null)
    // 重置等同于「不筛对账状态」:地址栏里的下钻参数一并删掉,不留过期筛选
    writeReconcileStatusParam('')
  }

  /**
   * 导出当前筛选结果:先按同一筛选循环翻页取满全部命中,再前端拼 CSV → 统一脱敏 → 落盘。
   * 取数失败、取到 0 行、条数与命中总数不一致时都不落盘,并把原因呈现出来。
   */
  const handleExport = async (): Promise<void> => {
    if (!canExport) return
    setExportError(null)
    setExporting(true)
    try {
      const rows = await fetchAllFundsAudit(filters, client)
      if (rows.length === 0) {
        setExportError(EXPORT_EMPTY_ERROR)
        return
      }
      const generatedAt = new Date()
      const csv = buildFundsAuditCsv(rows, { filters, generatedAt })
      downloadFundsAuditCsv(csv, fundsAuditExportFileName(generatedAt))
    } catch (error) {
      setExportError(error instanceof Error && error.message !== '' ? error.message : EXPORT_FAILED_ERROR)
    } finally {
      setExporting(false)
    }
  }

  return (
    <PageLayout title={PAGE_TITLE} testId="supervise-funds-page">
      <SectionTitle>流水审计</SectionTitle>
      <p style={HINT_STYLE}>{FILTER_HINT}</p>

      <div style={TOOLBAR_STYLE}>
        <FilterBar
          items={FILTER_ITEMS}
          values={filterValues}
          onChange={handleFilterChange}
          onReset={handleResetFilter}
          label="筛选"
          testId="supervise-funds-filter"
        />
        <button
          type="button"
          onClick={() => {
            void handleExport()
          }}
          disabled={!canExport}
          style={EXPORT_BUTTON_STYLE}
          data-testid="supervise-funds-export"
        >
          {exporting ? EXPORTING_LABEL : EXPORT_LABEL}
        </button>
      </div>

      {/* 筛选输入的非法日期 / 起止颠倒:原样提示,不静默忽略 */}
      {filterIssues.length === 0 ? null : (
        <ul role="status" data-testid="supervise-funds-filter-notice" style={NOTICE_STYLE}>
          {filterIssues.map((issue) => (
            <li key={issue}>{issue}</li>
          ))}
        </ul>
      )}

      {/* 导出的拒绝原因:取数失败 / 0 行 / 未取全,一律不落盘 */}
      {exportError === null ? null : (
        <p role="alert" data-testid="supervise-funds-export-error" style={ERROR_STYLE}>
          {exportError}
        </p>
      )}

      {restriction === undefined ? (
        <DataStateBoundary
          state={list.state}
          label={LIST_LABEL}
          testId={LIST_TEST_ID}
          shape={{ rows: FUNDS_AUDIT_PAGE_SIZE }}
          onRetry={list.retry}
          errorTitle={ERROR_TITLE}
          emptyTitle={EMPTY_TITLE}
          emptyDescription={EMPTY_DESCRIPTION}
        >
          {(pageData) => (
            <DataTable
              columns={createFundsColumns()}
              dataSource={pageData.list ?? []}
              rowKey={(flow) => flow.flowId}
              testId="supervise-funds-table"
              pager={
                showPagination ? (
                  <nav aria-label={PAGINATION_LABEL} data-testid="supervise-funds-pagination">
                    <Pagination
                      current={list.page}
                      pageSize={list.pageSize}
                      total={pageTotal}
                      showSizeChanger={false}
                      onChange={(next) => list.setPage(next)}
                    />
                  </nav>
                ) : undefined
              }
            />
          )}
        </DataStateBoundary>
      ) : (
        // 服务端拒绝:只替换列表区域,页头 / 筛选 / 导出入口保持原位(任务 5.1)
        <section aria-label={LIST_LABEL} data-testid={LIST_TEST_ID} data-state="forbidden">
          <RestrictedNotice subject={LIST_LABEL} restriction={restriction} />
        </section>
      )}
    </PageLayout>
  )
}

export default SuperviseFundsPage