/**
 * M-41 经营端「秒杀活动配置」页(openspec 变更 add-manage-backoffice-pages · 任务 6.1 / 6.2;
 * spec Requirement「秒杀活动配置」两个 Scenario,design.md D1 / D2 / D4 / D6 / D7)。
 *
 * 页面职责:
 * 1. 列表与进行状态(6.1):经 `useSeckillActivities` 取 PRD-6 列表,四态交给
 *    `DataStateBoundary`,筛选用 `FilterBar`,列由 `createSeckillColumns` 工厂产出;
 *    已抢比例取契约 `soldRatio`,缺字段渲染占位符,不臆造;
 * 2. 新建 / 编辑(6.2):表单交给 `SeckillActivityEditor`,字段只取契约 `SeckillActivity`
 *    已有字段;编辑时 `ONGOING` / `ENDED` 的库存输入禁用并写明原因;
 * 3. 时间区间冲突:表单提交前用冲突基线做 `[startAt, endAt)` 比对。基线由
 *    `useSeckillConflictBaseline` 取数:契约默认查询(进行中 + 预告)与 `ENDED` 查询两轮合并、
 *    按 `actId` 去重并逐页取全量(有明确翻页上限);重叠即阻止提交并提示,不静默覆盖、不发写请求;
 * 4. 写开关(D4 / D7):`PROD_WRITE_ENABLED === false` 时,无冲突提交只展示
 *    「服务端尚未实现,本次提交不会生效」,MUST NOT 发写请求;真实写提交做成可注入依赖
 *    (`submitSeckillActivity`),开关打开前不调用。冲突校验先于该开关执行,
 *    `时间重叠被拒绝` 场景因此不依赖任何写端点即可验收。
 *
 * 路由不归本页(任务 7.1 登记 pageId M-41);本文件只导出组件。
 * 写表单的意图键由 `SeckillActivityEditor` 内的 `useIntentKey` 给出,经提交上下文透传(D6)。
 */
import { useState } from 'react'
import {
  DataTable,
  FilterBar,
  PageLayout,
  Pagination,
  SectionTitle,
  designTokens,
} from '@minsheng/ui'
import { DataStateBoundary } from '../components/DataStateBoundary'
import { SeckillActivityEditor } from '../features/manage/seckill/SeckillActivityEditor'
import type {
  SeckillDraft,
  SeckillSubmitContext,
} from '../features/manage/seckill/SeckillActivityEditor'
import { createSeckillColumns } from '../features/manage/seckill/columns'
import {
  PROD_WRITE_DISABLED_NOTICE,
  PROD_WRITE_ENABLED,
  SECKILL_BASELINE_MAX_PAGES,
  SECKILL_BASELINE_PAGE_SIZE,
  SECKILL_PAGE_SIZE,
  useSeckillActivities,
  useSeckillConflictBaseline,
} from '../features/manage/seckill/data'
import type { SeckillActivity } from '../features/manage/seckill/data'
import {
  SECKILL_STATUS_FILTER_OPTIONS,
  isSeckillActivityStatus,
} from '../features/manage/seckill/display'

/** 列表区域的区域名与结构标识:四态切换时容器不换(S-01 同款) */
const LIST_LABEL = '秒杀活动列表'
const LIST_TEST_ID = 'seckill-list'

/** 错误态标题槽位:kind → 文案映射仍由四态容器负责 */
const ERROR_TITLE = '活动列表加载失败'

/** 分页出现条件:用服务端 total 判断,不按当前页条数估算 */
const PAGINATION_LABEL = '活动列表分页'

/** 新建 / 编辑表单的打开状态 */
type EditorState =
  | { readonly mode: 'create' }
  | { readonly mode: 'edit'; readonly activity: SeckillActivity }

const hintStyle = {
  margin: 0,
  fontSize: designTokens.fontSize.sm,
  lineHeight: designTokens.lineHeight.bodySmall,
  color: designTokens.color.textSecondary,
} as const

const toolbarStyle = {
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: designTokens.space['3'],
} as const

const primaryButtonStyle = {
  padding: `${designTokens.space['2']} ${designTokens.space['4']}`,
  border: 'none',
  borderRadius: designTokens.radius.md,
  background: designTokens.color.primary,
  color: designTokens.color.textOnPrimary,
  fontSize: designTokens.fontSize.md,
  cursor: 'pointer',
} as const

const noticeStyle = {
  margin: 0,
  padding: `${designTokens.space['2']} ${designTokens.space['3']}`,
  border: `1px solid ${designTokens.color.warning}`,
  borderRadius: designTokens.radius.md,
  background: designTokens.color.bgContainer,
  color: designTokens.color.text,
  fontSize: designTokens.fontSize.sm,
} as const

/**
 * 页面可注入依赖(测试注入写提交桩,断言开关为 false 时零调用)。
 *
 * 真实写提交在 PROD admin 端点补齐后接入;意图键仍由表单内的 `useIntentKey` 给出(D6),
 * 这里只把「写传输动作」做成可注入,避免测试只能断言文案。
 */
export interface ManageSeckillPageProps {
  readonly submitSeckillActivity?: (draft: SeckillDraft, intentKey: string) => void
}

export function ManageSeckillPage({ submitSeckillActivity }: ManageSeckillPageProps = {}) {
  const [statusFilter, setStatusFilter] = useState('')
  const [page, setPage] = useState(1)
  const [editor, setEditor] = useState<EditorState | null>(null)
  const [writeNotice, setWriteNotice] = useState<string | null>(null)

  const queryStatus = isSeckillActivityStatus(statusFilter) ? statusFilter : undefined
  const list = useSeckillActivities({ status: queryStatus, page, pageSize: SECKILL_PAGE_SIZE })

  // 冲突基线:默认查询(进行中 + 预告)+ ENDED 查询,逐页取全量后按 actId 去重
  const baseline = useSeckillConflictBaseline()
  const baselineActivities: readonly SeckillActivity[] = baseline.data?.activities ?? []

  const successPage = list.state.status === 'success' ? list.state.data : undefined
  const total = list.data?.total ?? 0
  const showPagination = successPage !== undefined && total > SECKILL_PAGE_SIZE

  const openCreate = () => {
    setWriteNotice(null)
    setEditor({ mode: 'create' })
  }

  const openEdit = (activity: SeckillActivity) => {
    setWriteNotice(null)
    setEditor({ mode: 'edit', activity })
  }

  const closeEditor = () => {
    setEditor(null)
  }

  const handleFilterChange = (_key: string, value: string) => {
    setStatusFilter(isSeckillActivityStatus(value) ? value : '')
    // 筛选变化回第 1 页:与查询层的筛选指纹归 1 保持同一口径
    setPage(1)
  }

  const handleResetFilter = () => {
    setStatusFilter('')
    setPage(1)
  }

  /**
   * 表单通过全部校验(含时间区间冲突)后才会走到这里。
   * 冲突校验已经在编辑器内先于本函数执行,故本函数只负责写开关:
   * 开关为 false 时只说明「服务端尚未实现,本次提交不会生效」,不发任何写请求;
   * 开关为 true 时才把它交给可注入的写提交依赖(测试注入桩,断言零调用)。
   */
  const handleEditorSubmit = (draft: SeckillDraft, context: SeckillSubmitContext) => {
    setWriteNotice(null)
    if (!PROD_WRITE_ENABLED) {
      setWriteNotice(PROD_WRITE_DISABLED_NOTICE)
      return
    }
    submitSeckillActivity?.(draft, context.intentKey)
  }

  return (
    <PageLayout title="秒杀活动配置" testId="manage-seckill-page">
      <SectionTitle>活动列表</SectionTitle>
      <p style={hintStyle}>
        缺省展示进行中与预告；已结束活动需在状态筛选中显式选择（PRD-6）。
      </p>

      {baseline.data?.truncated === true ? (
        <p role="status" data-testid="seckill-baseline-truncated" style={noticeStyle}>
          冲突基线超过 {SECKILL_BASELINE_MAX_PAGES * SECKILL_BASELINE_PAGE_SIZE}
          条，仅取前 {SECKILL_BASELINE_MAX_PAGES * SECKILL_BASELINE_PAGE_SIZE}
          条参与重叠校验，请联系管理员核对。
        </p>
      ) : null}

      <div style={toolbarStyle}>
        <FilterBar
          items={[
            {
              key: 'status',
              label: '活动状态',
              type: 'select',
              options: SECKILL_STATUS_FILTER_OPTIONS,
            },
          ]}
          values={{ status: statusFilter }}
          onChange={handleFilterChange}
          onReset={handleResetFilter}
          label="筛选"
          testId="seckill-filter"
        />
        <button type="button" onClick={openCreate} style={primaryButtonStyle}>
          新建活动
        </button>
      </div>

      {editor === null ? null : (
        <SeckillActivityEditor
          key={editor.mode === 'edit' ? editor.activity.actId : 'create'}
          mode={editor.mode}
          activity={editor.mode === 'edit' ? editor.activity : undefined}
          activities={baselineActivities}
          onCancel={closeEditor}
          onSubmit={handleEditorSubmit}
        />
      )}

      {writeNotice === null ? null : (
        <p role="status" data-testid="seckill-write-notice" style={noticeStyle}>
          {writeNotice}
        </p>
      )}

      <DataStateBoundary
        state={list.state}
        label={LIST_LABEL}
        testId={LIST_TEST_ID}
        shape={{ rows: SECKILL_PAGE_SIZE }}
        onRetry={list.retry}
        errorTitle={ERROR_TITLE}
        emptyTitle="还没有秒杀活动"
        emptyDescription="新建活动后可在此查看进行状态、活动库存与已抢比例"
        emptyAction={
          <button type="button" onClick={openCreate}>
            新建第一个秒杀活动
          </button>
        }
      >
        {(pageData) => (
          <DataTable
            columns={createSeckillColumns(openEdit)}
            dataSource={pageData.list ?? []}
            rowKey={(activity) => activity.actId}
            testId="seckill-table"
            pager={
              showPagination ? (
                <nav aria-label={PAGINATION_LABEL} data-testid="seckill-pagination">
                  <Pagination
                    current={page}
                    pageSize={SECKILL_PAGE_SIZE}
                    total={total}
                    showSizeChanger={false}
                    onChange={(next) => setPage(next)}
                  />
                </nav>
              ) : undefined
            }
          />
        )}
      </DataStateBoundary>
    </PageLayout>
  )
}

export default ManageSeckillPage