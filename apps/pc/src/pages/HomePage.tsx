/**
 * G-03 首页(消费工作台 · 角色化落地,路由 `/` · M1 · P-05)页面。
 * 出处:
 * - openspec/changes/add-frontend-home-page/tasks.md 2.1(六模块分区 + 城市标题区)、
 *   2.2 页面级收口(页头与内容区收口;complete-frontend-visual-baseline 任务 3.3 起改由 PageLayout 承载);
 *   该变更 5.1 的「问一问挂载位」已由 add-assistant-dock 任务 2.4 从本页移除
 * - openspec/changes/add-frontend-home-page/design.md D7(页面落 pages/HomePage.tsx,模块落 features/home/)
 * - apps/docs/线框图/01-全局公共区-M1.md G-03:主内容区自上而下 = 城市标题区「石家庄 · 民生甄选」
 *   → 页内搜索框 → 快捷入口四枚 → 优质小店榜单 → 今日提醒 → 今日推荐
 *
 * 壳装配口径(任务 2.2 的页面级收口):AppHeader / SideNav 已由 add-frontend-shell-components
 * 变更在 RootLayout 装配完成(顶栏与侧栏全应用只渲染一次),本页只收页头 h1;问一问挂载位
 * 已由 add-assistant-dock 任务 2.4 移交 RootLayout 的全局助手浮窗(features/assistant/
 * AssistantDock),页面内不再挂载助手入口——否则首页会出现两个重叠入口。
 * 搜索/扫码等全局槽位按 RootLayout 口径「无后台能力不接线」缺省。
 *
 * 版式容器选型(complete-frontend-visual-baseline · 任务 3.3;design.md D7):
 * - 首页没有页头主操作槽(页内搜索与快捷入口均为导航行为,spec「快捷入口首屏直达」;
 *   页内唯一的主色按钮是页内搜索提交,03 §2.1「一页一个主色按钮」,已在 HomeSearchBar
 *   模块内),按 D7「需要页头操作槽用 PageContainer,纯版式用 PageLayout」选 **PageLayout**;
 * - 版心(最大宽度 1200 + 居中 + 令牌左右留白)与页头 h1 由 `@minsheng/ui` 的 PageLayout
 *   统一提供,本页不再声明任何版心宽度常量(spec Scenario「页面内不再出现版心常量」);
 * - 城市标题「石家庄 · 民生甄选」经 PageLayout 的 `title` 渲染为 h1——heading 的 role 与
 *   名称不变,router.test 的 heading 断言原样保住;
 * - 外层保留 wrapper section(aria-label 逐字「城市标题」),既是 router.test 的六分区
 *   地标之一,也让 h1 与整页内容仍落在这个地标内——六分区地标一个不少。
 *
 * 页面级版式(add-frontend-home-first-screen · 任务 3.1 / 3.2;design.md D5/D6):
 * - D5「只做结构内的版式」:六分区结构、各分区 aria-label、卡片 data-testid、空态文案与
 *   跳转目标一律不动;本页只做 **样式层 + 区块标题**。
 * - D6「令牌优先」:间距 / 字号 / 颜色一律取 `designTokens`(颜色不写裸色值,主色由唯一
 *   载体裁定后自动生效);版心宽度由 PageLayout 承载,页面内不再有布局宽度常量;榜单卡
 *   最小列宽(网格断点未登记进令牌)仍以具名常量声明并注明「待补令牌」。
 * - 版式三件事:① 版心 = 最大宽度 + 居中 + 左右留白(由 PageLayout 提供,h1 与分区同一
 *   版心、左对齐);② 区块节奏 = 分区之间 `space['8']`、标题与内容之间 `space['4']`;
 *   ③ 标题层级 = h1(城市标题,PageLayout)→ h2(分区,`SectionTitle`)→ h3(卡内,由各卡
 *   自身渲染),不跳档(spec Scenario「区块标题可辨识」)。
 *
 * 区块标题口径(spec「页面版式由统一容器提供」:页面 MUST NOT 重复实现区块标题样式):
 * - 三个区块标题(快捷入口 / 优质小店榜单 / 今日推荐商品)一律用 `@minsheng/ui` 导出的
 *   `SectionTitle`(PageLayout.tsx:81),它渲染 `<h2>` 并自带 H2 档 18/26·600
 *   (字号取 `designTokens.fontSize.xl`、行高取令牌层 H2 档,UI设计规范.md:137);
 * - 本页不声明任何标题字号 / 字重 / 行高声明(原先自写的那份标题样式常量已整体删除),
 *   标题文本与所在 aria-label 分区逐字未变。
 *
 * 模块装配(主会话集成,对应任务 4.1/4.4/4.6 交付物):
 * - 页内搜索与快捷入口(4.1):纯导航模块;QuickEntries 的「查真伪」扫码接线缝
 *   (onScanVerify)此处缺省——壳变更已交付,但其口径为「无后台能力不接线」(RootLayout
 *   的 AppHeader onScan 槽位同样缺省),全局扫码处理器待扫码后台能力就绪后由壳层统一接线。
 * - 优质小店卡(4.4,CIVIC-17 mock 先行,口径 P-11):分区另有放心供应商卡(4.3,
 *   TRACE-02)与红黑榜卡(4.2,CRED-14),两者待取数通道(add-frontend-api-layer)交付后接入。
 * - 今日提醒(4.5,TICKET-02):待取数通道交付,分区暂占位;任务 1.3 起整块挂在开关之后
 *   (关闭态连分区地标一起不渲染,见下「交付面收缩」)。
 * - 今日推荐商品(4.6,PROD-11 mock 先行,口径 P-12):模块自带 DataStateBoundary
 *   的 section(aria-label「今日推荐商品」),本页不再包同名分区,避免同名地标。
 *
 * 交付面收缩(trim-pc-to-delivered-scope 任务 1.3,design D2/D5):
 * - 三个数据区整块挂在开关 `PC_CONSUMER_OFFSCOPE_ENTRIES`(features/home/offScopeEntries.ts)
 *   之后:今日提醒整个 `<section aria-label="今日提醒">`、放心供应商卡(TRACE 已裁)、
 *   优质小店卡(CIVIC 已裁)。关闭态三卡网格 `data-testid="home-ranking-grid"` 也不渲染,
 *   榜单区改单卡(红黑榜 CRED-14)——分区标题「优质小店榜单」不变,只缩内容;
 * - 组件内部一律不动逻辑,只在本页做条件渲染;开关打开即恢复三卡 + 网格 + 提醒条。
 *   因此本页分区地标由六区变五区(城市标题 / 页内搜索 / 快捷入口 / 优质小店榜单 / 今日推荐商品),
 *   对应 HomePage.test.tsx 与 router.test.tsx 的分区断言同步。
 * 鉴权:本页不做任何角色判断(spec「首页访问与鉴权引导」:任一角色已登录均可渲染,
 * 页面不因角色拒绝渲染),未登录拦截由路由层 RequireAuth 完成(routes/router.tsx 的 / 守卫)。
 *
 * 会话接入(任务 3.1 / ACC-09):本页页面级调用一次 useAccountProfile(),消费 `/acc/me`
 * 并把角色与用户标识回填到 sessionStore。之所以落页面而非应用根,是因 `App.tsx` /
 * `RootLayout` 属在途壳变更(add-frontend-shell-components / refactor-multi-end-routing)
 * 范围,本任务不改壳;角色一旦写入 store,RootLayout 的场景切换与侧栏会经 permissionStore
 * 的订阅镜像自动更新,无需页面再做角色判断(详见 features/home/useAccountProfile.ts 文件头)。
 */
import type { CSSProperties } from 'react'
import { PageLayout, SectionTitle, designTokens } from '@minsheng/ui'
import { useAccountProfile } from '../features/home/useAccountProfile'
import { HomeSearchBar } from '../features/home/HomeSearchBar'
import { QuickEntries } from '../features/home/QuickEntries'
import { RecommendedProducts } from '../features/home/RecommendedProducts'
import { PC_CONSUMER_OFFSCOPE_ENTRIES } from '../features/home/offScopeEntries'
import { RecommendedShopsCard } from '../features/home/RecommendedShopsCard'
import { RedBlackCard } from '../features/home/RedBlackCard'
import { TodayReminder } from '../features/home/TodayReminder'
import { TrustedSuppliersCard } from '../features/home/TrustedSuppliersCard'

/**
 * 榜单卡最小列宽。**待补令牌**:网格断点未登记在令牌层,沿用既有自适应口径 280px
 * (线框 G-03 三卡横排,窄屏自动折行);补档后改为令牌取值。
 */
const RANKING_CARD_MIN_WIDTH = '280px'

/**
 * 区块节奏(任务 3.1):分区之间一律 `space['8']`(32px),不再用裸 16 像素内边距这类散落魔数;
 * 纵向排布 + gap 让「分区之间」只有一个尺度来源。
 */
const CONTENT_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['8'],
}

/** 单个分区:标题 → 内容纵向排布,标题与内容的间距取 `space['4']`(16px) */
const SECTION_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['4'],
}

/*
 * 区块标题(任务 3.2,h2 档)由 `@minsheng/ui` 的 `SectionTitle` 统一提供:字号 18px、行高
 * 26px、字重 600,取自令牌层的 H2 字号与行高档,对应
 * `apps/docs/UI设计规范.md:137` 的 H2「区块标题 18/26 600」。**本页 MUST NOT 再自写区块
 * 标题样式**(spec「页面版式由统一容器提供」);层级 h1(城市标题)→ h2(SectionTitle)→ h3(卡内)。
 */

/**
 * 三张榜单卡并列:窄屏自动折行(线框 G-03 三卡横排;壳布局定宽前按最小列宽自适应)。
 * 间距与页面其余节奏同源(令牌 `space['4']`),只给布局属性,颜色/圆角由各卡自身取。
 */
const RANKING_GRID_STYLE: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: `repeat(auto-fit, minmax(${RANKING_CARD_MIN_WIDTH}, 1fr))`,
  gap: designTokens.space['4'],
  alignItems: 'stretch',
}

/** G-03 首页:城市标题 + 页内搜索 + 快捷入口 + 优质小店榜单(单卡) + 今日推荐商品
 * (「今日提醒」自 trim-pc-to-delivered-scope 任务 1.3 起挂在开关之后,关闭态不渲染) */
export function HomePage() {
  // 任务 3.1:ACC-09 页面级回填(仅取数 + 写会话层,不参与渲染决策);
  // 页面在应用根内只渲染一次,故全局只需这一处调用
  useAccountProfile()

  return (
    // 页面根用 div 而非 main:main 地标由外层的 RootLayout 唯一提供(shell 变更已渲染
    // <main><Outlet /></main>),页面内再包 main 会形成嵌套主地标(a11y 缺陷,任务 2.2 收口时修正)
    <div>
      {/* 城市标题区 wrapper:aria-label 逐字「城市标题」保住 router.test 的 region 断言(六分区
          地标之一),h1 与整页内容仍落在该地标内。版心(最大宽度 + 居中 + 左右留白)与页头 h1
          交给 PageLayout 提供,本 section 不再自写宽度/留白;h1 文本 MUST NOT 改动 */}
      <section aria-label="城市标题">
        <PageLayout title="石家庄 · 民生甄选" testId="home-page-container">
          <div data-testid="home-page-content" style={CONTENT_STYLE}>
            {/* 页内搜索:不加 h2——模块自身以 role="search" + aria-label「页内搜索」提供
                等效区块标识,再加同名标题会与搜索框的可访问名称重复(取舍见交付说明) */}
            <section aria-label="页内搜索" style={SECTION_STYLE}>
              <HomeSearchBar />
            </section>
            <section aria-label="快捷入口" style={SECTION_STYLE}>
              {/* 区块标题由 `@minsheng/ui` 的 SectionTitle 提供(h2 档 18/26·600),本页不写标题样式 */}
              <SectionTitle>快捷入口</SectionTitle>
              {/* 查真伪扫码接线缝(onScanVerify)缺省:全局扫码处理器待壳层接线(见文件头「壳装配口径」) */}
              <QuickEntries />
            </section>
            <section aria-label="优质小店榜单" style={SECTION_STYLE}>
              {/* 区块标题取分区语义「优质小店榜单」;三张卡的 h3(放心供应商/优质小店/红黑榜)
                  恰好落下一档,不跳档(spec Scenario「区块标题可辨识」) */}
              <SectionTitle>优质小店榜单</SectionTitle>
              {/* trim-pc-to-delivered-scope 任务 1.3(design D2/D5):三张榜单卡里
                  放心供应商(TRACE 已裁)与优质小店(CIVIC 已裁)整卡下线,只留红黑榜
                  (CRED-14,数据真实)。下线不走物理删除——开关 `PC_CONSUMER_OFFSCOPE_ENTRIES`
                  关闭时两张卡与三卡网格容器都不进 DOM,改回 `true` 即整组恢复三卡 + 网格。
                  分区标题「优质小店榜单」原样保留(本次只缩内容为一卡,位置语义不变)。 */}
              {PC_CONSUMER_OFFSCOPE_ENTRIES ? (
                <div data-testid="home-ranking-grid" style={RANKING_GRID_STYLE}>
                  <TrustedSuppliersCard />
                  <RecommendedShopsCard />
                  <RedBlackCard />
                </div>
              ) : (
                // 关闭态:单卡布局——不套网格容器,红黑榜卡直接落进分区的纵向节奏里
                <RedBlackCard />
              )}
            </section>
            {/* trim-pc-to-delivered-scope 任务 1.3:今日提醒条(TICKET-02)的下游工单域已裁、
                ADR §3.2 点名要删,故整块挂在同一开关之后;关闭态连分区地标一起不渲染
                (不保留空壳占位)。文案与「空态不渲染」口径随组件保留,开关打开即恢复。
                不加 h2 的理由不变:提醒条文案自身以「今日提醒：…」起头,固定标题会在空态留下孤立标题。 */}
            {PC_CONSUMER_OFFSCOPE_ENTRIES ? (
              <section aria-label="今日提醒" style={SECTION_STYLE}>
                <TodayReminder />
              </section>
            ) : null}
            {/* 今日推荐商品(4.6):模块自带 DataStateBoundary 的同名 section(aria-label
                逐字「今日推荐商品」),故分区标题只能作它的兄弟节点——用无地标的 div 承载
                h2 + 模块,既不产生同名地标(router.test 的 region 断言仍唯一命中模块自身),
                又让该区块有可辨识的 h2 标题 */}
            <div style={SECTION_STYLE}>
              <SectionTitle>今日推荐商品</SectionTitle>
              <RecommendedProducts />
            </div>
          </div>
        </PageLayout>
      </section>
      {/* 问一问挂载位(add-frontend-home-page 任务 5.1 / G-10)已由 add-assistant-dock
          任务 2.4 收口:首页旧的局部占位组件(原 features/home 下的 AssistantDock)已连同
          其测试一并删除,改由 RootLayout 全局挂载的 features/assistant/AssistantDock 浮窗
          接管——全应用只保留这一个助手入口,首页不再出现「问一问」与「打开民生小助手」两个重叠按钮 */}
    </div>
  )
}