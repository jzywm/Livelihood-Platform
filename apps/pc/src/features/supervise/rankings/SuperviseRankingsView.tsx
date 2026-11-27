/**
 * 监管端红黑榜公示查询视图(R-22,路由 `/supervise/rankings`
 * · openspec/changes/add-supervise-pages tasks 4.1 / 4.2,design.md D3)。
 *
 * 复用优先(design D3 / 父 agent 裁决 2):榜单呈现、筛选与取数优先**原样复用**
 * `features/rankings` 的组件与数据 hook,本目录不复制任何一份榜单呈现,也不给筛选件加 props——
 * 它们本来就自持地址栏(消费者端 `RankingsPage` 不传 props),监管端只换标题文案,
 * 装配顺序与消费者端一致:
 *   1. `RankingsTabs`  ——自持 URL 的 `type` / `listType`;
 *   2. `RankingsFilter`——自持 URL 的 `category`;
 *   3. `SuperviseRankingsList`——本目录的榜单区域容器:取数复用 `useRedblackList`、呈现复用
 *      `RankingsItems` / `RankingsPagination` 与同一份空态文案,只额外接管 forbidden 的局部受限表达
 *      (消费者端容器与 `features/rankings/**` 不在本组写域,原因见该文件与交付 DEVIATION)。
 *
 * 4.2「榜单与筛选与地址栏同步」:三处都以 `useSearchParams` 为唯一状态源——切换榜单类型 /
 * 主体类型 / 品类时把参数写入地址栏(push),浏览器后退即回到上一组筛选;列表侧再按同一组
 * 参数取数。监管端容器沿用同一套 URL↔页码同步口径,不在 URL 之外记第二份筛选状态。
 *
 * 只读硬约束(tasks 4.1 / 父 agent 裁决 6):本视图只把标题文案改为「公示查询」,
 * MUST NOT 新增任何新增 / 撤销 / 复核 / 编辑 / 删除入口——连 disabled 的写按钮也不放
 * (CRED-14 是只读接口,前端无需、也不得造写入口)。标题取 `SUPERVISE_RANKINGS_TITLE`
 * 这一唯一文案出口。
 *
 * 数据级受限(任务 5.1):榜单请求被服务端拒绝时只把榜单区域换成 `RestrictedNotice`,
 * 页头 h1 与两组筛选仍在,不整页拦截;为此榜单区域由 `./SuperviseRankingsList` 组装
 * (取数仍复用 `features/rankings` 的 `useRedblackList`,见该文件与交付 DEVIATION)。
 *
 * 版心与唯一 h1 由 `PageLayout` 提供:本视图不自造 `<main>`、不写宽度 / 间距字面量;
 * 子节点原样放入,不额外包一层 div(否则会打断 `PageLayout` 的区块纵向节奏)。
 *
 * 不在本组范围:页面注册与路由接线(G6)。
 */
import { PageLayout } from '@minsheng/ui'
import { RankingsFilter } from '../../rankings/RankingsFilter'
import { RankingsTabs } from '../../rankings/RankingsTabs'
import { SuperviseRankingsList } from './SuperviseRankingsList'
import { SUPERVISE_RANKINGS_PAGE_TEST_ID, SUPERVISE_RANKINGS_TITLE } from './copy'

/** 监管端红黑榜公示查询视图:版心 + 页头 h1「红黑榜公示查询」+ 复用的筛选与榜单区域 */
export function SuperviseRankingsView() {
  return (
    // 版心(wide 1200 + 居中 + 令牌留白)与页头 h1 由 PageLayout 统一提供;title 即本页唯一 h1
    <PageLayout title={SUPERVISE_RANKINGS_TITLE} testId={SUPERVISE_RANKINGS_PAGE_TEST_ID}>
      {/* 主体类型与红黑榜切换:原样复用,URL 自持(4.2) */}
      <RankingsTabs />
      {/* 品类文本筛选:原样复用,URL 自持(4.2) */}
      <RankingsFilter />
      {/* 榜单区域:四态 / 受限表达与取数都在监管端容器内,本视图不做二次包装、不转发筛选值 */}
      <SuperviseRankingsList />
    </PageLayout>
  )
}

export default SuperviseRankingsView