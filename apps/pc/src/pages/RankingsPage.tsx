/**
 * 红黑榜公示页(S-04,路由 `/rankings` · M1 · shared)。
 *
 * 出处:`openspec/changes/add-rankings-page/tasks.md` 1.2、4.1、design.md D6 / D7,
 * 以及父 agent 裁决 1~4。
 *
 * 本页只做组合(design D7):
 * - `PageLayout` 提供版心与本页唯一 h1「红黑榜」;
 * - `RankingsTabs` 自持 URL 的 `type` / `listType`;
 * - `RankingsFilter` 自持 URL 的 `category`;
 * - `RankingsList` 自持 URL 的 `page` 与取数,并在内部用统一四态容器
 *   `DataStateBoundary` 承载加载 / 空 / 错误 / 无权限。
 * 页面**不读写** `type` / `listType` / `category` / `page`,也不持取数状态:URL 是唯一事实源,
 * 三者均不接 props。
 *
 * 四态容器为什么在 `RankingsList` 内(父 agent 裁决 1 的落地口径):容器需要 `state` 与
 * `retry`,而取数归列表侧(页面持状态会让 D7 的「各组件自持 URL」失效),故页面这一层的
 * 列表区域就是那一个四态容器,页面只负责把它放进版心。
 *
 * 口径(tasks 1.2 注意事项):
 * 1. 不用 `<main>`:主地标由外壳 `RootLayout` 唯一提供,页面内再包 main 会形成嵌套主地标;
 * 2. 不改 `routes/registry.ts`:S-04 登记时没有侧栏 `nav`,侧栏不高亮是预期行为;
 * 3. 不自持版心宽度或间距字面量:宽度、左右留白与区块纵向节奏全部由 `PageLayout` 提供;
 * 4. 不写角色判断:S-04 在注册表登记为 `shared`,未登录拦截在路由层完成;本变更不接路由映射,
 *    映射与守卫由 `enable-shared-pages` 交付。无权限态只由数据层 403 触发(不在页面判角色)。
 *
 * 占位说明(父 agent 裁决 2):G2 阶段的「榜单列表尚未接入…」占位 `Empty` 已删除。
 * 四态里任何一态露出占位文案都算违反 spec「四态承载不空白」,故页面不再保留占位区,
 * 列表区域完全交给 `RankingsList` 的四态容器。
 */
import { PageLayout } from '@minsheng/ui'
import { RankingsFilter } from '../features/rankings/RankingsFilter'
import { RankingsList } from '../features/rankings/RankingsList'
import { RankingsTabs } from '../features/rankings/RankingsTabs'

/** 红黑榜公示页:页头 h1「红黑榜」+ 筛选(tabs / 品类)+ 四态承载的榜单区域 */
export function RankingsPage() {
  return (
    // 版心(wide 1200 + 居中 + 令牌留白)与页头 h1 由 PageLayout 统一提供;title 即本页唯一 h1
    <PageLayout title="红黑榜" testId="rankings-page">
      {/* 主体类型与红黑榜切换:自持 URL,不接 props(design D7) */}
      <RankingsTabs />
      {/* 品类文本筛选:自持 URL,不接 props(design D5 / D7) */}
      <RankingsFilter />
      {/* 榜单区域:加载 / 空 / 错误 / 无权限 / 成功全部由列表内部的四态容器承载 */}
      <RankingsList />
    </PageLayout>
  )
}

export default RankingsPage