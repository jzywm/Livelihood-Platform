/**
 * G-08 个人中心 · 画像管理（四权）页面（openspec 变更 add-profile-management-page ·
 * 任务 1.1 / 1.3；spec `platform-frontend-profile` 的「页面准入与路由」Requirement；
 * design.md D2「五分区单页锚点」、D5「不伪造数据」、Risks「路由懒加载，G-08 独立 chunk」）。
 *
 * 本页只做两件事（父裁决 R1：页面只做版式与分区组合）：
 * 1. **版式**：页头 `h1` 与版心交给 `@minsheng/ui` 的 `PageLayout`；五个分区在一个网格里排布，
 *    窄屏单列、宽屏两列（列数由视口断点派生，见下方 `GRID_BREAKPOINT`）；
 * 2. **分区组合**：分区清单是一份常量表（标题 / 锚点 / 组件同源），正文与锚点导航都从它生成，
 *    标题不在页面里另写一份（分区组件内部另持有标题常量，见 `features/profile` 出口）。
 *
 * 页面**不**承载任何分区业务（四权交互、授权切换、习惯、审计、信息流各自在
 * `features/profile/sections/*` 内实现，后续波次由不同 agent 独占一个文件）；
 * 也**不**写死任何画像结论 / 标签 / 习惯 / 审计记录（design.md D5）。
 *
 * 路由不归本页：`routes/pages.ts` 按 `pageId` 把 G-08 映射到本组件的懒加载入口（独立 chunk），
 * 路径一律取注册表，本文件不出现路径字面量（spec「页面准入与路由」Scenario「路由来自注册表」）。
 * 页面标题同样取注册表条目名，避免页面名在注册表与页面各写一份而漂移。
 */
import { useSyncExternalStore } from 'react'
import type { ComponentType, CSSProperties } from 'react'
import { PageLayout, designTokens } from '@minsheng/ui'
import { ROUTE_REGISTRY } from '../routes/registry'
import {
  AUDIT_SECTION_ID,
  AUDIT_SECTION_TITLE,
  AuditSection,
  FEEDS_SECTION_ID,
  FEEDS_SECTION_TITLE,
  FeedsSection,
  HABITS_SECTION_ID,
  HABITS_SECTION_TITLE,
  HabitsSection,
  OVERVIEW_SECTION_ID,
  OVERVIEW_SECTION_TITLE,
  OverviewSection,
  SOURCE_SECTION_ID,
  SOURCE_SECTION_TITLE,
  SourceSection,
} from '../features/profile'

/** 本页在注册表里的页面编号：标题由注册表派生，页面内不另写页面名 */
const PROFILE_PAGE_ID = 'G-08'

/**
 * 版式断点（px）：宽屏两列的下界。
 * 取 1024 与仓库既有的 PC 双列口径一致（`features/shops/MerchantGrid.tsx` 的
 * `twoColumns` 下界），不另造一套断点；断点是版式常量，令牌体系没有断点组，故在此具名登记。
 */
const GRID_BREAKPOINT = {
  twoColumns: 1024,
} as const

/** matchMedia 查询串由断点派生，不在渲染逻辑里散写宽度 */
const TWO_COLUMN_QUERY = `(min-width: ${GRID_BREAKPOINT.twoColumns}px)`

/** 一条分区声明：标题 / 锚点 / 组件同源，正文与导航都从这张表生成 */
interface ProfileSectionEntry {
  /** 分区锚点与结构标识（= 分区组件上的 `id` / `data-testid`） */
  readonly id: string
  /** 分区标题（逐字取 tasks 1.3 的括注口径，由分区组件导出） */
  readonly title: string
  /** 分区组件（自包含，业务由后续波次在各自文件内实现） */
  readonly Component: ComponentType
}

/**
 * 五个分区，顺序即 tasks 1.3 的括注顺序：
 * 概览 / 数据源授权 / 我的习惯 / 操作审计 / 信息流与引导。
 * 标题与锚点从分区组件导出的常量取，页面不重复声明文案（父裁决 R2）。
 */
const PROFILE_SECTIONS: readonly ProfileSectionEntry[] = [
  { id: OVERVIEW_SECTION_ID, title: OVERVIEW_SECTION_TITLE, Component: OverviewSection },
  { id: SOURCE_SECTION_ID, title: SOURCE_SECTION_TITLE, Component: SourceSection },
  { id: HABITS_SECTION_ID, title: HABITS_SECTION_TITLE, Component: HabitsSection },
  { id: AUDIT_SECTION_ID, title: AUDIT_SECTION_TITLE, Component: AuditSection },
  { id: FEEDS_SECTION_ID, title: FEEDS_SECTION_TITLE, Component: FeedsSection },
]

/**
 * 订阅视口变化：断点命中状态变化即触发重算。
 * jsdom / SSR 下 `window.matchMedia` 可能不存在，按「单列」安全降级，不抛错。
 */
function subscribeToViewport(onChange: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {}
  }
  const query = window.matchMedia(TWO_COLUMN_QUERY)
  query.addEventListener('change', onChange)
  return () => {
    query.removeEventListener('change', onChange)
  }
}

/** 当前断点下的列数：宽屏两列、其余单列 */
function getColumnCount(): number {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return 1
  }
  return window.matchMedia(TWO_COLUMN_QUERY).matches ? 2 : 1
}

/** 页面标题：逐字取注册表条目名；注册表缺失时回落到页面编号（可见的失败，不自拟文案） */
function profilePageTitle(): string {
  const entry = ROUTE_REGISTRY.find((candidate) => candidate.pageId === PROFILE_PAGE_ID)
  return entry?.name ?? PROFILE_PAGE_ID
}

/** 锚点导航容器：横向铺开、窄屏自动折行 */
const NAV_LIST_STYLE: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: designTokens.space['4'],
  margin: 0,
  padding: 0,
  listStyle: 'none',
}

/** 分区网格的间距：与 `PageLayout` 的区块节奏同档（`space['8']`） */
const SECTION_GRID_GAP = designTokens.space['8']

/** 分区网格样式：列数由断点派生，`minmax(0, 1fr)` 防止长内容把列撑破 */
function sectionsGridStyle(columns: number): CSSProperties {
  return {
    display: 'grid',
    gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
    gap: SECTION_GRID_GAP,
    // 两列时各分区按自身高度排布，不互相拉伸
    alignItems: 'start',
  }
}

export function ProfilePage() {
  // 服务端快照同样走 getColumnCount：无 window 时它恒返回 1（单列），水合前后列数一致
  const columns = useSyncExternalStore(subscribeToViewport, getColumnCount, getColumnCount)

  return (
    <PageLayout title={profilePageTitle()} testId="profile-page">
      {/* 单页锚点导航（design.md D2）：只跳到本页已渲染的分区，不引入二级路由 */}
      <nav aria-label="分区导航" data-testid="profile-section-nav">
        <ul style={NAV_LIST_STYLE}>
          {PROFILE_SECTIONS.map((section) => (
            <li key={section.id}>
              <a href={`#${section.id}`}>{section.title}</a>
            </li>
          ))}
        </ul>
      </nav>

      {/* 五个分区：窄屏单列、宽屏两列；分区组件自包含，页面不注入任何业务数据 */}
      <div data-testid="profile-sections" data-columns={columns} style={sectionsGridStyle(columns)}>
        {PROFILE_SECTIONS.map(({ id, Component }) => (
          <Component key={id} />
        ))}
      </div>
    </PageLayout>
  )
}

export default ProfilePage