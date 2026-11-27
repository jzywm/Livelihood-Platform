/**
 * 信用总览列表区域(openspec 变更 add-supervise-pages · 任务 3.1 / 3.2;
 * spec「信用总览」、design.md D2)。
 *
 * 本组件负责「列表区域」这一层:
 * - 经 `./data.ts` 取本页主体清单(CRED-02),四态交统一容器 `DataStateBoundary` 承载;
 * - 成功态把本页主体交给 `CreditScoresTable`,由它按 6 并发聚合 CRED-12 并逐行呈现(D2);
 * - 分页只改查询层的页码,不重新发明分页口径;每页主体数固定 20(D2)。
 *
 * 不承担:路由 / 页面注册(由接线组统一登记)、分档阈值(唯一来源是 `@minsheng/shared`,
 * 展示走 `@minsheng/ui` 的 CreditScore)。列表请求被拒绝时只把本区域换成受限表达
 * (任务 5.1),页头与页面其余部分仍在。
 */
import type { CSSProperties } from 'react'
import { Pagination, designTokens } from '@minsheng/ui'
import { DataStateBoundary } from '../../../components/DataStateBoundary'
import { RestrictedNotice, describeRestrictionState } from '../shared'
import { CREDIT_PAGE_SIZE, DEFAULT_CREDIT_LOADERS, useCreditSubjects } from './data'
import type { CreditLoaders } from './data'
import { CreditScoresTable } from './CreditScoresTable'
import type { MerchantSubjectPage } from './aggregate'

/** 区域名:四态容器提供唯一地标,页面不再另包同名 section(避免同名地标嵌套) */
const REGION_LABEL = '信用总览列表'

/** 区域结构标识:加载 / 成功切换时容器节点不换,断言据此取同一区域 */
const REGION_TEST_ID = 'supervise-credit-list'

/** 骨架列数:与成功态列定义一致(主体 / 信用分与维度构成) */
const TABLE_COLUMN_COUNT = 2

/** 成功态纵向节奏:表格与分页之间只取令牌间距 */
const REGION_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['4'],
}

/** 分页右对齐 */
const PAGER_STYLE: CSSProperties = { display: 'flex', justifyContent: 'flex-end' }

/** 分页结构标识 */
const PAGER_TEST_ID = 'supervise-credit-pagination'

export interface CreditOverviewProps {
  /** 取数注入(测试 / 联调替身);缺省走两个端点函数的生产分支 */
  readonly loaders?: CreditLoaders
}

/**
 * 信用总览列表区域:分页列表 + 行级分数聚合。
 *
 * `total` 只认服务端返回值,不在前端按当前页条数估算;`total <= 0` 时容器已落空态,
 * 不会走到分页控件。
 */
export function CreditOverview({ loaders = DEFAULT_CREDIT_LOADERS }: CreditOverviewProps) {
  const subjects = useCreditSubjects({ loadSubjects: loaders.loadSubjects })

  // 列表请求被服务端拒绝(业务码 2002):只把列表区域换成受限表达,页头仍在,不整页拦截;
  // reason / traceId 取原始 ApiError(查询层封装只保留 message),缺原始错误时用 state.message 兜底。
  const restriction =
    subjects.state.status === 'forbidden'
      ? describeRestrictionState(subjects.state.message, subjects.restrictedError)
      : undefined

  if (restriction !== undefined) {
    return (
      <section aria-label={REGION_LABEL} data-testid={REGION_TEST_ID} data-state="forbidden">
        <RestrictedNotice subject={REGION_LABEL} restriction={restriction} />
      </section>
    )
  }

  const renderSuccess = (page: MerchantSubjectPage) => (
    <div style={REGION_STYLE}>
      <CreditScoresTable page={page} loadScore={loaders.loadScore} />
      {page.total > 0 ? (
        <div data-testid={PAGER_TEST_ID} style={PAGER_STYLE}>
          <Pagination
            current={subjects.page}
            pageSize={subjects.pageSize}
            total={page.total}
            // 每页主体数由 D2 定死 20,不开放页大小切换(避免出现第二套分页口径)
            showSizeChanger={false}
            onChange={(nextPage) => subjects.setPage(nextPage)}
          />
        </div>
      ) : null}
    </div>
  )

  return (
    <DataStateBoundary
      state={subjects.state}
      label={REGION_LABEL}
      testId={REGION_TEST_ID}
      // 加载骨架与成功态同构:表头 + 20 行 × 2 列,数据到达不换容器、不发生结构位移
      shape={{ rows: CREDIT_PAGE_SIZE, columns: TABLE_COLUMN_COUNT, header: true }}
      onRetry={subjects.retry}
    >
      {renderSuccess}
    </DataStateBoundary>
  )
}

export default CreditOverview