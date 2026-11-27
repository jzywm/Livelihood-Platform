/**
 * 画像管理页 · 操作审计分区（openspec 变更 add-profile-management-page · 任务 3.4；
 * spec `platform-frontend-profile` Requirement「审计与来源可查」+ Scenario「审计分页可翻页」；
 * design.md D2「五分区单页锚点」、D3「取数与变更：复用既有 query keys」、D5「不伪造数据」）。
 *
 * 本文件自包含（父裁决 R1：一个分区独占一个文件，不新建共享取数模块）：
 * - 读 `GET /profile/audit`（端点函数 `profile.listAudit`），`page` / `pageSize` 由查询层
 *   `useApiPagedQuery` 并进既有键 `queryKeys.profile.listAudit`（design D3：分页参数进查询键，
 *   每页各自缓存）；
 * - 三列对齐契约 `AuditItem`：操作类型（`action` 五枚举 → 中文）、操作时间（`at` 经
 *   `@minsheng/shared` 的 `formatDateTime` 转东八区到秒）、操作明细（`detail`，缺值走统一占位符）；
 * - 翻页：上一页 / 下一页 + 「第 N 页 / 每页 M 条 / 共 T 条」。页码与每页条数取查询层返回值，
 *   总数取响应 `total`——不按当前页行数推算；
 * - 越界页（翻过最后一页）落**可解释的空态**并给「回到第 1 页」，不崩、不空白。
 *
 * 「翻页保持筛选条件」的落地口径：契约 `GET /profile/audit` 只有 `page` / `pageSize` 两个分页
 * 参数（`accountId` 只是越权自检参数，响应不回显、不参与筛选），故没有可携带的筛选条件；
 * 判据落在「分页参数不漂移」——每次请求只有 `page` 变化、`pageSize` 恒定（见交付 DEVIATION）。
 *
 * MUST NOT 写死任何审计记录（design.md D5）：记录全部来自接口；空态只说明「没有记录」，
 * 不造占位行、不把失败伪装成空态（失败由四态容器的错误态表达）。
 */
import type { CSSProperties } from 'react'
import { profile } from '@minsheng/api-client'
import { formatDateTime } from '@minsheng/shared'
import { SectionTitle, Table, TEXT_PLACEHOLDER, designTokens, toAntdColumns } from '@minsheng/ui'
import type { DataColumn } from '@minsheng/ui'
import { DataStateBoundary } from '../../../components/DataStateBoundary'
import { queryKeys, useApiPagedQuery } from '../../../query'

/** 分区锚点与结构标识（页面锚点导航、版式用例共用同一口径，不另写第二份） */
export const AUDIT_SECTION_ID = 'section-audit'

/** 分区标题：逐字取 tasks 1.3 的括注口径（父裁决 R2），不得改写成同义词 */
export const AUDIT_SECTION_TITLE = '操作审计'

/**
 * 每页条数：审计明细是短句，5 条一屏可完整核对；契约 `pageSize` 只限上限 100（无下限），
 * 取小值让「翻页」在记录不多时也成立（越界页另有空态表达）。
 */
export const AUDIT_PAGE_SIZE = 5

/** 三列：骨架屏列数取同一常量，保证加载态与数据态同构（内容到达不位移） */
const AUDIT_COLUMNS_COUNT = 3

/** 分区内部节奏：标题与内容之间取间距令牌，不写像素字面量 */
const SECTION_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['4'],
}

/** 翻页行样式：令牌间距，纵向居中 */
const PAGER_STYLE: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: designTokens.space['3'],
}

/** 端点返回类型：审计分页结构取自生成物，不手写同形 DTO */
type AuditPage = Awaited<ReturnType<typeof profile.listAudit>>

/** 单条审计记录：`AuditPage.list` 的元素类型（`list` 在生成物里是可选字段） */
type AuditItem = NonNullable<AuditPage['list']>[number]

/**
 * 契约 `AuditItem.action` 的五个枚举 → 中文（services/profile/docs/openapi.yaml 的 `AuditItem`）。
 * 用 `Record` 逐项列全：契约新增枚举时这里编译期就红，不做静默兜底。
 */
const ACTION_LABELS: Record<AuditItem['action'], string> = {
  VIEW: '查看',
  UPDATE: '修改',
  AUTH: '授权',
  OPT_OUT: '关闭个性化',
  DELETE: '删除',
}

/** 本页记录：`list` 为可选字段，这里兜底空数组，缺字段时不至于崩在渲染期 */
const rowsOf = (page: AuditPage): AuditItem[] => page.list ?? []

/** 空页判定：翻过最后一页 / 暂无记录都算「本页没有记录」，交给四态容器表达为空态 */
const isAuditPageEmpty = (page: AuditPage): boolean => rowsOf(page).length === 0

/** 明细文本：契约 `detail` 可选，缺值（含空串）走统一占位符，不渲染空白单元格 */
const detailOf = (item: AuditItem): string =>
  item.detail === undefined || item.detail === '' ? TEXT_PLACEHOLDER : item.detail

/**
 * 三列列定义：走 `@minsheng/ui` 的列 DSL（页面不接触底层表格库的列类型）。
 * 时间列要时分秒，日期列工厂固定 `YYYY-MM-DD`，故按 `columns.tsx` 的既定口径
 * 用 `render` + `formatDateTime` 自己写。
 */
const AUDIT_COLUMNS: readonly DataColumn<AuditItem>[] = [
  {
    key: 'action',
    title: '操作类型',
    render: (item) => (
      <span data-testid="audit-action" data-action={item.action}>
        {ACTION_LABELS[item.action]}
      </span>
    ),
  },
  {
    key: 'at',
    title: '操作时间',
    render: (item) => (
      <time data-testid="audit-at" dateTime={item.at}>
        {formatDateTime(item.at)}
      </time>
    ),
  },
  {
    key: 'detail',
    title: '操作明细',
    render: (item) => <span data-testid="audit-detail">{detailOf(item)}</span>,
  },
]

/**
 * 取数 + 四态 + 翻页：与其它分区同一口径，取数经查询层（应用根节点提供 `QueryClientProvider`），
 * 组件内不出现 request / fetch。
 */
function AuditBoard() {
  const { state, data, page, pageSize, nextPage, previousPage, hasPreviousPage, setPage, retry } =
    useApiPagedQuery<AuditPage>({
      queryKey: queryKeys.profile.listAudit,
      query: (params) => profile.listAudit({ page: params.page, pageSize: params.pageSize }),
      pageSize: AUDIT_PAGE_SIZE,
      isEmpty: isAuditPageEmpty,
    })

  /** 是否翻过了最后一页：决定空态文案与「回到第 1 页」入口（第 1 页为空说明确实没有记录） */
  const beyondLastPage = page > 1

  return (
    <>
      <DataStateBoundary
        state={state}
        label="操作审计记录"
        testId="profile-audit"
        shape={{ rows: AUDIT_PAGE_SIZE, columns: AUDIT_COLUMNS_COUNT, header: true }}
        onRetry={retry}
        errorTitle="审计记录加载失败"
        emptyTitle={beyondLastPage ? '这一页没有更多审计记录' : '暂无操作审计记录'}
        emptyDescription={
          beyondLastPage
            ? '审计记录只到上一页，可回到第 1 页重新查看。'
            : '查看、修改、授权、关闭个性化或删除画像后，操作会在这里留痕。'
        }
        emptyAction={
          beyondLastPage ? (
            <button type="button" onClick={() => setPage(1)}>
              回到第 1 页
            </button>
          ) : undefined
        }
      >
        {(auditPage) => (
          <Table<AuditItem>
            rowKey="auditId"
            size="small"
            columns={toAntdColumns(AUDIT_COLUMNS)}
            dataSource={rowsOf(auditPage)}
            pagination={false}
          />
        )}
      </DataStateBoundary>

      {/* 翻页只调用查询层的动作（自身不发请求）；页码 / 页大小 / 总数都取查询层与服务端返回值 */}
      {data === undefined ? null : (
        <div data-testid="profile-audit-pager" style={PAGER_STYLE}>
          <button type="button" onClick={previousPage} disabled={!hasPreviousPage}>
            上一页
          </button>
          <span data-testid="profile-audit-page-info">
            {`第 ${page} 页 / 每页 ${pageSize} 条 / 共 ${data.total} 条`}
          </span>
          <button type="button" onClick={nextPage}>
            下一页
          </button>
        </div>
      )}
    </>
  )
}

export function AuditSection() {
  return (
    <section
      id={AUDIT_SECTION_ID}
      data-testid={AUDIT_SECTION_ID}
      aria-label={AUDIT_SECTION_TITLE}
      style={SECTION_STYLE}
    >
      <SectionTitle>{AUDIT_SECTION_TITLE}</SectionTitle>
      <AuditBoard />
    </section>
  )
}

export default AuditSection
