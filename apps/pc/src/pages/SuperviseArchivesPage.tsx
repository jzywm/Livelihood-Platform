/**
 * R-02「全量档案核验」页面 —— openspec 变更 add-supervise-pages · 任务 1.1 / 1.2 / 1.3;
 * spec Requirement「全量档案核验列表」的两个 Scenario(临期证照可辨识 / 筛选组合生效);
 * design.md D4(行点击抽屉复用 `ArchiveCard`,不新建详情页)。
 * 另承接 openspec 变更 add-supervise-workbench-page · 任务 3.2「地址栏参数 → 初始筛选」
 * (design.md D4:首屏读一次地址栏作为筛选初值,之后筛选变化写回地址栏;不做 URL → state 的
 * 回同步,与 M-01 `ManageOrdersPage` 每次 render 从 searchParams 派生的写法不同)。
 *
 * 页面只做装配:
 * - 筛选:行业 / 证照状态 / 关键词三项,交给 `FilterBar`(受控);证照状态下拉的选项由
 *   契约枚举 `CERT_STATUS_VALUES` 逐条生成,页面不重抄枚举;
 * - 地址栏:首次渲染读一次 `?certStatus=`,合法枚举作为证照状态初值,缺省 / 非法值按未筛选
 *   处理(`parseCertStatusParam`);此后证照状态变化仍写回地址栏,使工作台「证照临期」卡的
 *   下钻可回溯。`industry` / `keyword` 不在下钻口径内,仍只保存在页面状态;
 * - 列表:取数经 `useMerchantsAuditQuery`(CRED-3 + 查询层 `useApiPagedQuery`),四态交给
 *   `DataStateBoundary`(首次加载失败即列表区域态);每页条数由数据层给定;
 * - 服务端拒绝(业务码 2002):列表请求被拒时只把列表区域换成 `RestrictedNotice`(原因 +
 *   traceId),页头与筛选仍在;抽屉档案被拒时只在抽屉内呈现受限表达,列表与行保持可见
 *   (任务 5.1,spec「监管越权分层与整页拦截分离」);
 * - 分页:页码唯一来源是查询层(筛选条件变化时查询层把页码归 1),页面不自存页码,
 *   因此「筛选变化 → 页码重置」不可能被页面层的第二份状态覆盖;
 * - 行点击:交给 `DataTable` 的 `detail` 槽位,内容为 `AuditArchiveDrawer`(证照 / 处罚 / 抽检
 *   三分区,数据取自 CRED-4 的 `archive`),抽屉内四态局部呈现,不整页拦截;
 * - 路由登记 / 导航归 G6,本页不写路径字面量、不注册路由。
 */
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  DataTable,
  FilterBar,
  PageLayout,
  Pagination,
  SectionTitle,
  designTokens,
} from '@minsheng/ui'
import type { FilterItem, FilterOption } from '@minsheng/ui'
import { DataStateBoundary } from '../components/DataStateBoundary'
import {
  AuditArchiveDrawer,
  CERT_STATUS_QUERY_KEY,
  CERT_STATUS_VALUES,
  createMerchantAuditColumns,
  isCertStatus,
  parseCertStatusParam,
  resolveCertStatus,
  useMerchantsAuditQuery,
} from '../features/supervise/archives'
import type { CertStatusValue, MerchantAuditItem } from '../features/supervise/archives'
import {
  RestrictedNotice,
  describeRestrictionState,
} from '../features/supervise/shared'

/** 页面标题:路由注册表 R-02 的页面名(`routes/registry.ts:280`,唯一 `h1`) */
const PAGE_TITLE = '全量档案核验'

/** 列表区域的区域名与结构标识:四态切换时容器不换,断言据此取同一节点 */
const LIST_LABEL = '档案核验列表'
const LIST_TEST_ID = 'supervise-archives-list'

/** 错误态标题槽位:kind → 文案映射仍由四态容器负责 */
const ERROR_TITLE = '核验列表加载失败'

/** 空态标题 / 说明槽位:本页的「成功但无数据」表达 */
const EMPTY_TITLE = '没有符合条件的档案'
const EMPTY_DESCRIPTION = '放宽行业、证照状态或关键词后重试'

/** 证照状态筛选下拉的选项:空值项表示「不筛」,其余逐条取自契约枚举 */
const CERT_STATUS_OPTIONS: readonly FilterOption[] = [
  { value: '', label: '全部' },
  ...CERT_STATUS_VALUES.map((status) => ({
    value: status,
    label: resolveCertStatus(status).label,
  })),
]

/** 三个筛选项:key 与页面状态同名,也是变更回调回传的键 */
const FILTER_ITEMS: readonly FilterItem[] = [
  { key: 'industry', label: '行业', type: 'text' },
  { key: 'certStatus', label: '证照状态', type: 'select', options: CERT_STATUS_OPTIONS },
  { key: 'keyword', label: '关键词', type: 'text' },
]

/** 筛选条上方的说明:行业与证照状态均按服务端筛选,不在前端二次过滤 */
const HINT_STYLE = {
  margin: 0,
  fontSize: designTokens.fontSize.sm,
  lineHeight: designTokens.lineHeight.bodySmall,
  color: designTokens.color.textSecondary,
} as const

/** 把下拉的字符串值收窄为契约枚举;空值 / 未知值视为「不筛」 */
function selectedCertStatus(value: string): CertStatusValue | undefined {
  return isCertStatus(value) ? value : undefined
}

export function SuperviseArchivesPage() {
  // 地址栏是证照状态下钻的唯一入口:工作台「证照临期」卡带 `?certStatus=EXPIRING` 落地
  const [searchParams, setSearchParams] = useSearchParams()

  // 三个筛选条件:受控状态;页码不在此保存(唯一来源在查询层)
  const [industry, setIndustry] = useState('')
  // 证照状态初值只在首次渲染从地址栏读一次(design D4):合法枚举生效,缺省 / 非法值按不筛
  const [certStatus, setCertStatus] = useState<string>(() =>
    parseCertStatusParam(searchParams.get(CERT_STATUS_QUERY_KEY)),
  )
  const [keyword, setKeyword] = useState('')

  const list = useMerchantsAuditQuery({
    industry,
    certStatus: selectedCertStatus(certStatus),
    keyword,
  })

  const total = list.data?.total ?? 0
  // 分页出现条件:成功态且服务端 total 超过一页(不按当前页条数估算)
  const showPagination = list.state.status === 'success' && total > list.pageSize

  // 列表请求被服务端拒绝(业务码 2002):只把列表区域换成受限表达,页头与筛选仍在,
  // 不整页拦截;原因 / traceId 取原始 ApiError,缺原始错误时用 state.message 兜底。
  const restriction =
    list.state.status === 'forbidden'
      ? describeRestrictionState(list.state.message, list.restrictedError)
      : undefined

  /**
   * 证照状态写回地址栏(design D4「筛选变化仍写回地址栏」):
   * 合法枚举写成 `certStatus=<值>`;空串(「全部」/ 重置)则删掉参数,避免界面已清空、
   * 地址栏还留着旧筛选的两份真相。其余筛选项不在下钻口径内,不写入地址栏。
   */
  const writeCertStatusToUrl = (value: string) => {
    const next = new URLSearchParams(searchParams)
    if (isCertStatus(value)) next.set(CERT_STATUS_QUERY_KEY, value)
    else next.delete(CERT_STATUS_QUERY_KEY)
    setSearchParams(next)
  }

  const handleFilterChange = (key: string, value: string) => {
    // 只改筛选;页码由查询层在参数指纹变化时归 1,页面不自存第二份页码
    if (key === 'industry') setIndustry(value)
    else if (key === 'certStatus') {
      setCertStatus(value)
      writeCertStatusToUrl(value)
    } else if (key === 'keyword') setKeyword(value)
  }

  const handleResetFilter = () => {
    setIndustry('')
    setCertStatus('')
    setKeyword('')
    // 重置同样落到地址栏:清掉 `?certStatus=`,否则刷新后会回到旧筛选
    writeCertStatusToUrl('')
  }

  return (
    <PageLayout title={PAGE_TITLE} testId="supervise-archives-page">
      <SectionTitle>档案核验列表</SectionTitle>
      <p style={HINT_STYLE}>
        按行业、证照状态与关键词筛选辖区全量商户档案；临期与过期证照以状态徽章标注。
      </p>

      <FilterBar
        items={FILTER_ITEMS}
        values={{ industry, certStatus, keyword }}
        onChange={handleFilterChange}
        onReset={handleResetFilter}
        label="筛选"
        testId="supervise-archives-filter"
      />

      {restriction === undefined ? (
        <DataStateBoundary
          state={list.state}
          label={LIST_LABEL}
          testId={LIST_TEST_ID}
          shape={{ rows: list.pageSize }}
          onRetry={list.retry}
          errorTitle={ERROR_TITLE}
          emptyTitle={EMPTY_TITLE}
          emptyDescription={EMPTY_DESCRIPTION}
          emptyAction={
            <button type="button" onClick={handleResetFilter}>
              清除筛选条件
            </button>
          }
        >
          {(pageData) => (
            <DataTable<MerchantAuditItem>
              columns={createMerchantAuditColumns()}
              dataSource={pageData.list ?? []}
              rowKey={(item) => item.merchantId}
              testId="supervise-archives-table"
              detail={(item) => (
                <AuditArchiveDrawer merchantId={item.merchantId} subject={item.name} />
              )}
              detailTitle={(item) => `${item.name} 档案`}
              pager={
                showPagination ? (
                  <nav aria-label="核验列表分页" data-testid="supervise-archives-pagination">
                    <Pagination
                      current={list.page}
                      pageSize={list.pageSize}
                      total={total}
                      // 每页条数由数据层固定(契约未给页面级切换入口),故不显示页大小切换器
                      showSizeChanger={false}
                      onChange={(page) => list.setPage(page)}
                    />
                  </nav>
                ) : undefined
              }
            />
          )}
        </DataStateBoundary>
      ) : (
        // 服务端拒绝:只替换列表区域,页头 / 筛选 / 其余页面结构保持原位(任务 5.1)
        <section aria-label={LIST_LABEL} data-testid={LIST_TEST_ID} data-state="forbidden">
          <RestrictedNotice subject={LIST_LABEL} restriction={restriction} />
        </section>
      )}
    </PageLayout>
  )
}

export default SuperviseArchivesPage