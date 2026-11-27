/**
 * 监管端信用总览页(R-04 · 路由 `/supervise/credit`)页面本体
 * (openspec 变更 add-supervise-pages · 任务 3.1 / 3.2;
 * spec「信用总览」的两个 Scenario、design.md D2)。
 *
 * 页面只做组合:页头 h1「信用总览」与版心交给 `@minsheng/ui` 的 `PageLayout`,
 * 列表区域交给特征目录的 `CreditOverview`:
 * - 主体清单经 CRED-02 分页取回(每页 20 个主体),四态由统一容器承载;
 * - 本页主体分数经 CRED-12 按 6 并发聚合,单条失败只让该行进入错误态(D2);
 * - 分档与语义色只经 `@minsheng/ui` 的 CreditScore(内部用 `@minsheng/shared` 的
 *   `getCreditTier` 与 `CREDIT_TIER_TONE`),页面内不写任何分档阈值(任务 3.2);
 * - 数据级受限只在局部表达(任务 5.1):单主体 `getScores` 返回 forbidden 时该行显示
 *   `RestrictedNotice`(原因 + traceId),其余行照常;列表请求被拒时只替换列表区域,
 *   页头「信用总览」仍在,不整页拦截。
 *
 * 不承担:
 * - 路由注册 / 导航接入(由接线组统一登记 `R-04 → 本组件`);
 * - 写操作(本页只读)。
 */
import { PageLayout } from '@minsheng/ui'
import { CreditOverview } from '../features/supervise/credit'
import type { CreditLoaders } from '../features/supervise/credit'

/** 页面标题:任务书页名「信用总览」(R-04),与导航文案同源 */
const PAGE_TITLE = '信用总览'

export interface SuperviseCreditPageProps {
  /** 取数注入(测试 / 联调替身);缺省走端点函数的生产分支 */
  readonly loaders?: CreditLoaders
}

/**
 * R-04 信用总览:页头 + 分页列表 + 行级信用分聚合。
 *
 * 直接 render 即可工作(取数经查询层,不依赖路由参数);接线组把它登记到
 * `/supervise/credit` 时无需 props。
 */
export function SuperviseCreditPage({ loaders }: SuperviseCreditPageProps) {
  return (
    <PageLayout title={PAGE_TITLE} testId="supervise-credit-page">
      <CreditOverview loaders={loaders} />
    </PageLayout>
  )
}

export default SuperviseCreditPage