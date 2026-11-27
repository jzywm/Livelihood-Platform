/**
 * 监管工作台(R-01 · 路由 `/supervise`)页面本体 —— openspec 变更
 * `add-supervise-workbench-page` · 任务 2.1 ~ 2.4;
 * spec Requirement「四页入口概览」「只读边界」「计数与落地页同一口径」
 * 「单指标失败只降级该卡」「下钻保留筛选条件」,design.md D1 / D3 / D4 / D6。
 *
 * 页面只做装配(D1):
 * 1. 页面壳:页头 h1「监管工作台」与版心交给 `@minsheng/ui` 的 `PageLayout`,页面内不写
 *    版心宽度、标题字号;
 * 2. 四卡网格:四张入口卡各消费 `features/supervise/workbench/` 的一份独立查询状态,
 *    卡名 / 口径说明 / 下钻 `href` 全部取自 `metricModel.ts` 的 `SUPERVISE_METRICS`
 *    (Ruling H),页面内不出现第二份口径文案或 `/supervise...` 路径字面量;
 * 3. 页级四态(2.3):
 *    - 加载:四路都还没返回时,页面顶部给「正在加载」说明,同时每张卡各自显示自己的加载态;
 *    - 无权限:四路全部 403 / 2002 时,给页面级无权限结论 + 返回入口,不呈现四个空卡;
 *    - 空:四卡计数全部为 0 时,给「没有待处理事项」结论条,四卡照常保留
 *      (data 为 0 不摘掉四个页面入口,design.md D7);
 *    - 错误:工作台没有单一列表,按 spec「单指标失败只降级该卡」落在各卡
 *      「失败原因 + 重试」,页面不整页进入错误态。
 *
 * 只读边界(2.4 / ADR-001):监管端定位是「看 + 核验」,本页 MUST NOT 出现处置、下发核查单、
 * 调整榜单等写操作入口,也 MUST NOT 呈现预警列表或处置闭环——页面只渲染四张只读入口卡。
 *
 * 四段状态彼此独立(Ruling J):任一卡 pending / error / forbidden 只影响该卡;
 * 只有「四路全无权限」聚合成整页结论;「四卡全 0」只加一条结论提示,四卡与下钻入口照常
 * (Ruling J / design.md D7)。
 *
 * 为什么不注册路由:任务 3.1 统一在 `routes/pages.ts` 登记 pageId `R-01` → 本组件的映射,
 * 本文件只负责页面本体,不碰路由表(写域约束)。
 */
import type { CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { ROLE_HOME_ROUTE } from '@minsheng/shared'
import { PageLayout, designTokens } from '@minsheng/ui'
import { CONSUMER_HOME_PATH, SUPERVISE_WORKBENCH_PATH } from '../routes/paths'
import { selectRole, useSessionStore } from '../stores/sessionStore'
import { useWorkbenchMetrics } from '../features/supervise/workbench/data'
import type { WorkbenchLoaders } from '../features/supervise/workbench/data'
import { SUPERVISE_METRICS } from '../features/supervise/workbench/metricModel'
import type { SuperviseMetricKey } from '../features/supervise/workbench/metricModel'
import { WorkbenchMetricCard } from '../features/supervise/workbench/WorkbenchMetricCard'
import type { UseApiQueryResult } from '../query'

/** 页面标题:spec 要求的唯一 h1「监管工作台」 */
const PAGE_TITLE = '监管工作台'

/** 返回入口文案:落到消费端根 `/` 时写「返回首页」,避免「返回工作台」指向首页(design D7) */
const RETURN_HOME_LABEL = '返回首页'
/** 返回入口文案:落到其他角色的工作台落地页时写「返回工作台」 */
const RETURN_WORKBENCH_LABEL = '返回工作台'

/** 四卡网格:窄屏自动折行,列宽只给最小可读宽度,间距取令牌 */
const METRIC_GRID_STYLE: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
  gap: designTokens.space['4'],
  alignItems: 'stretch',
}

/** 页面级状态说明:只在「整页同态」时出现,卡片区自己的加载 / 降级表达仍由卡片承担 */
const PAGE_STATUS_STYLE: CSSProperties = {
  margin: 0,
  padding: `${designTokens.space['2']} ${designTokens.space['3']}`,
  border: `1px solid ${designTokens.color.border}`,
  borderRadius: designTokens.radius.md,
  background: designTokens.color.bgContainer,
  color: designTokens.color.textSecondary,
  fontSize: designTokens.fontSize.sm,
}

/** 无权限态里的返回入口:与状态说明同一行的强调色链接 */
const RETURN_LINK_STYLE: CSSProperties = {
  marginLeft: designTokens.space['2'],
  color: designTokens.color.primary,
}

export interface SuperviseWorkbenchPageProps {
  /** 取数注入(测试 / 联调替身);缺省走端点函数的生产分支 */
  readonly loaders?: WorkbenchLoaders
}

/**
 * 页面级返回入口(落点 + 文案)。
 *
 * 落点口径(Ruling I / design.md D7):指向当前角色的落地页 `ROLE_HOME_ROUTE[role]`
 * (`@minsheng/shared`),不在页面写路径字面量。
 *
 * 例外:纯监管身份的落地页就是本页(`ROLE_HOME_ROUTE[REGULATOR] === '/supervise'`),
 * 四路同时 403 时若回落地页会绕回同一页,不构成有效出口。此时退回仓库既有的
 * 「无权限 → 返回首页」出口 `CONSUMER_HOME_PATH`(`DataStateBoundary` 的 forbidden
 * 缺省动作与 `ForbiddenPage` 的返回入口都指向它),让监管身份离开本前缀。
 *
 * 文案随落点变化(design.md D7):落到 `/` 时写「返回首页」,落到其他工作台时写
 * 「返回工作台」——不允许出现「返回工作台」指向首页这种文案与落点不符的表达。
 */
export interface WorkbenchReturnEntry {
  /** 落点:当前角色落地页;纯监管身份退回消费端根 `/` */
  readonly href: string
  /** 文案:随落点变化,见上方口径 */
  readonly label: string
}

function returnEntryOf(role: ReturnType<typeof selectRole>): WorkbenchReturnEntry {
  if (role === null) {
    return { href: CONSUMER_HOME_PATH, label: RETURN_HOME_LABEL }
  }
  const home = ROLE_HOME_ROUTE[role]
  if (home === SUPERVISE_WORKBENCH_PATH) {
    return { href: CONSUMER_HOME_PATH, label: RETURN_HOME_LABEL }
  }
  return { href: home, label: RETURN_WORKBENCH_LABEL }
}

/**
 * R-01 监管工作台:四张只读入口卡 + 页级四态。
 *
 * 四路查询由 `useWorkbenchMetrics` 并行发起,本页只把每张卡与它自己的查询状态配对;
 * 不 `await`、不聚合,慢的一路只影响自己那张卡(Risks 第 1 条)。
 */
export function SuperviseWorkbenchPage({ loaders }: SuperviseWorkbenchPageProps) {
  const metrics = useWorkbenchMetrics(loaders)
  const role = useSessionStore(selectRole)

  /**
   * 指标键 → 本卡查询状态。用 `Record<SuperviseMetricKey, ...>` 约束:
   * `metricModel.ts` 新增一张卡而这里漏配时,typecheck 直接失败,不会静默少渲染一张卡。
   */
  const queryByKey = {
    certExpiring: metrics.expiringCerts,
    trustedSubjects: metrics.trustedSubjects,
    fundsPending: metrics.pendingReconcile,
    rankingEntries: metrics.rankingEntries,
  } satisfies Record<SuperviseMetricKey, UseApiQueryResult<number>>

  const cards = SUPERVISE_METRICS.map((metric) => ({ metric, query: queryByKey[metric.key] }))
  const states = cards.map(({ query }) => query.state)

  /** 四路都还在取数:整页还没有任何可读值,给一句加载说明(每张卡另有自己的加载态) */
  const allLoading = states.every((state) => state.status === 'loading')
  /** 四路查询全部无权限:整页给无权限结论,不呈现四个空卡(spec Scenario「全部无权限」) */
  const allForbidden = states.every((state) => state.status === 'forbidden')
  /**
   * 四卡计数全为 0:在网格上方给「没有待处理事项」结论条,四卡照常渲染 0 与下钻入口
   * (design.md D7:结论由提示条承担,入口由四卡承担,data 清零不摘掉四个页面入口)。
   * 只按「四路都成功且都为 0」判定——加载中 / 失败 / 无权限都不得被误判成「没有待办」。
   */
  const allZero = states.every((state) => state.status === 'success' && state.data === 0)

  /**
   * 只有「四路全无权限」让页级结论替代四卡网格(spec「全部无权限」:不呈现四个空卡);
   * 全 0 只加提示条,网格照常(Ruling J / design.md D7)。
   */
  const showMetricGrid = !allForbidden
  const returnEntry = returnEntryOf(role)

  return (
    <PageLayout title={PAGE_TITLE} testId="supervise-workbench-page">
      {allLoading ? (
        <p role="status" data-testid="supervise-workbench-loading" style={PAGE_STATUS_STYLE}>
          正在加载监管工作台指标…
        </p>
      ) : null}
      {allForbidden ? (
        <p role="alert" data-testid="supervise-workbench-forbidden" style={PAGE_STATUS_STYLE}>
          当前账号无权限查看监管工作台的数据，请联系管理员开通权限。
          <Link to={returnEntry.href} style={RETURN_LINK_STYLE}>
            {returnEntry.label}
          </Link>
        </p>
      ) : null}
      {allZero ? (
        <p role="status" data-testid="supervise-workbench-empty" style={PAGE_STATUS_STYLE}>
          当前没有待处理事项。
        </p>
      ) : null}

      {showMetricGrid ? (
        <div data-testid="supervise-workbench-metrics" style={METRIC_GRID_STYLE}>
          {cards.map(({ metric, query }) => (
            <WorkbenchMetricCard
              key={metric.key}
              metric={metric}
              state={query.state}
              onRetry={query.retry}
            />
          ))}
        </div>
      ) : null}
    </PageLayout>
  )
}

export default SuperviseWorkbenchPage