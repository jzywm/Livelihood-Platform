/**
 * 经营端工作台(M-01 · 路由 `/workspace`)页面(openspec 变更 add-manage-backoffice-pages ·
 * 任务 4.1 / 4.2;spec Requirement「商户工作台概览与待办」、design.md D1 / D2 / D3 / D7)。
 *
 * 页面只做两件事:
 * 1. 经特征模块的 `useDashboardMetrics` 取四路数据(每条查询各自独立),把结果交给四张
 *    `DashboardMetricCard`;任一指标失败只降级该卡,其余卡照常渲染(D3);
 * 2. 把每张卡的「点击下钻」目标写在特征模块的口径表里(不在页面拼路径 / 查询串):
 *    待发货 → 订单页 `?status=PAID`、待验收 → 订单页 `?status=PENDING_ACCEPTANCE`、
 *    证照临期 → 证照页、信用分 → 档案页(任务 4.2)。
 *
 * 无待办不留空壳(spec Scenario):计数为 0 的待办由卡片组件整卡返回 `null`
 * (判定在 `metricModel.ts` 的 `present` 函数),页面不渲染「0 条」空卡。
 *
 * 页面级四态(任务 7.2,口径见 design.md D7):
 * - 加载:四路查询都还没返回时,页面顶部给「正在加载指标数据…」说明,不留白;
 * - 空:三类待办都成功取到且都为 0(证照不临期)时,页面明确说「当前没有待处理事项」,
 *   与「加载中」用不同 testid 区分,不出现只显示 0 条的空卡;
 * - 错误:工作台没有单一列表,按 D3 单指标失败只降级该卡;页面级断言落在错误卡的
 *   「失败原因 + 重试」,且点重试会再次发起该指标的取数(loader 被二次调用);
 * - 无权限:四路查询全部 403 / 2002 时,页面顶部给出无权限结论,各指标卡同时降级为
 *   「无权查看」,不渲染任何业务数值,也不给重试。
 *
 * 为什么不注册路由:任务 7.1 统一在 `routes/pages.ts` 登记 pageId M-01 → 本组件的映射,
 * 本页面文件只负责页面本体,不碰路由表(写域约束)。
 *
 * 商户编号(证照指标的前置条件):当前会话契约(ACC-9)没有下发「我的商户编号」,页面
 * 不臆造取值,以入参 `merchantId` 承接;为空或不合白名单(`isValidMerchantId`)时证照卡
 * 显示「商户编号未就绪、无法判断」,不发一条必然 3006 或可注入路径段的请求。
 * 缺口已写入交付 NEEDS。
 *
 * 版式:页头 h1 与版心交给 `@minsheng/ui` 的 `PageLayout`,区块标题交给 `SectionTitle`;
 * 页面内不写版心宽度 / 标题字号(与首页、监管端同口径)。
 */
import type { CSSProperties } from 'react'
import { PageLayout, SectionTitle, designTokens } from '@minsheng/ui'
import {
  DASHBOARD_DRILLDOWN,
  creditScorePresentation,
  licenseExpiringPresentation,
  pendingAcceptancePresentation,
  pendingShipmentPresentation,
} from '../features/manage/dashboard/metricModel'
import { DashboardMetricCard } from '../features/manage/dashboard/DashboardMetricCard'
import { isValidMerchantId, useDashboardMetrics } from '../features/manage/dashboard/data'
import type { DashboardLoaders } from '../features/manage/dashboard/data'

/** 指标卡网格:窄屏自动折行,列宽只给最小可读宽度,间距取令牌 */
const METRIC_GRID_STYLE: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
  gap: designTokens.space['4'],
  alignItems: 'stretch',
}

/** 分区内部:标题与内容之间取 `space['4']`(与首页 / 监管端同节奏) */
const SECTION_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['4'],
}

/**
 * 页面级状态说明:只在「整页同态」或「确实没有待办」时出现。
 * 卡片区自己的加载 / 错误 / 无权限表达仍由 `DashboardMetricCard` 承担,本说明不替代它们。
 */
const PAGE_STATUS_STYLE: CSSProperties = {
  margin: 0,
  padding: `${designTokens.space['2']} ${designTokens.space['3']}`,
  border: `1px solid ${designTokens.color.border}`,
  borderRadius: designTokens.radius.md,
  background: designTokens.color.bgContainer,
  color: designTokens.color.textSecondary,
  fontSize: designTokens.fontSize.sm,
}

export interface ManageDashboardPageProps {
  /**
   * 当前商户编号(证照指标的 CRED-5 路径参数)。
   * 缺省空串或不合白名单时:证照卡展示「商户编号未就绪」,不发请求;其余三张卡照常渲染。
   */
  readonly merchantId?: string
  /** 取数注入(测试 / 联调替身);缺省走端点函数(生产分支) */
  readonly loaders?: DashboardLoaders
}

/** M-01 经营工作台:待办与关键指标概览 + 下钻 */
export function ManageDashboardPage({ merchantId = '', loaders }: ManageDashboardPageProps) {
  const metrics = useDashboardMetrics({ merchantId }, loaders)
  // 日期只取一次:四张卡的展示在同一渲染帧内保持一致(证照临期按本地日历日判定)
  const today = new Date()

  const states = [
    metrics.pendingShipment.state,
    metrics.pendingAcceptance.state,
    metrics.licenseArchive.state,
    metrics.creditScore.state,
  ] as const

  /** 四路查询都还在取数:整页还没有任何可读值,给一句加载说明而不是留白 */
  const allLoading = states.every((state) => state.status === 'loading')
  /** 四路查询全部无权限:整页给无权限结论(各卡同时降级,不显示业务数值,也不给重试) */
  const allForbidden = states.every((state) => state.status === 'forbidden')
  /**
   * 「空」只按待办口径判定:三类待办都成功取到且都为 0(证照不临期)时,
   * 页面明确说「当前没有待处理事项」——不是把整页留白,也不是渲染 0 条空卡。
   * 信用分不是待办,不参与判空(0 分照常渲染在卡片里)。
   */
  const noPendingTodos =
    metrics.pendingShipment.state.status === 'success' &&
    pendingShipmentPresentation(metrics.pendingShipment.state.data) === null &&
    metrics.pendingAcceptance.state.status === 'success' &&
    pendingAcceptancePresentation(metrics.pendingAcceptance.state.data) === null &&
    metrics.licenseArchive.state.status === 'success' &&
    licenseExpiringPresentation(metrics.licenseArchive.state.data, today) === null

  return (
    <PageLayout title="经营工作台" testId="manage-dashboard-page">
      {allLoading ? (
        <p role="status" data-testid="manage-dashboard-loading" style={PAGE_STATUS_STYLE}>
          正在加载指标数据…
        </p>
      ) : null}
      {allForbidden ? (
        <p role="alert" data-testid="manage-dashboard-forbidden" style={PAGE_STATUS_STYLE}>
          当前账号无权查看经营工作台的指标数据，请联系管理员开通权限。
        </p>
      ) : null}
      {noPendingTodos ? (
        <p role="status" data-testid="manage-dashboard-empty" style={PAGE_STATUS_STYLE}>
          当前没有待处理事项：待发货、待验收与证照临期均为 0。
        </p>
      ) : null}

      <section aria-label="待办与指标" style={SECTION_STYLE}>
        <SectionTitle>待办与指标</SectionTitle>
        <div data-testid="manage-dashboard-metrics" style={METRIC_GRID_STYLE}>
          <DashboardMetricCard
            label="待发货"
            testId="dashboard-metric-pending-shipment"
            to={DASHBOARD_DRILLDOWN.pendingShipment}
            state={metrics.pendingShipment.state}
            onRetry={metrics.pendingShipment.retry}
            present={pendingShipmentPresentation}
          />
          <DashboardMetricCard
            label="待验收"
            testId="dashboard-metric-pending-acceptance"
            to={DASHBOARD_DRILLDOWN.pendingAcceptance}
            state={metrics.pendingAcceptance.state}
            onRetry={metrics.pendingAcceptance.retry}
            present={pendingAcceptancePresentation}
          />
          <DashboardMetricCard
            label="证照临期"
            testId="dashboard-metric-license"
            to={DASHBOARD_DRILLDOWN.license}
            state={metrics.licenseArchive.state}
            onRetry={metrics.licenseArchive.retry}
            present={(detail) => licenseExpiringPresentation(detail, today)}
            unavailableHint={
              isValidMerchantId(merchantId) ? undefined : '商户编号未就绪，暂时无法判断证照是否临期'
            }
          />
          <DashboardMetricCard
            label="信用分"
            testId="dashboard-metric-credit"
            to={DASHBOARD_DRILLDOWN.credit}
            state={metrics.creditScore.state}
            onRetry={metrics.creditScore.retry}
            present={creditScorePresentation}
          />
        </div>
      </section>
    </PageLayout>
  )
}

export default ManageDashboardPage
