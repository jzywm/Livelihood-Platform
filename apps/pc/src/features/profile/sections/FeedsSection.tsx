/**
 * 画像管理页 · 信息流与引导分区（openspec 变更 add-profile-management-page · 任务 3.5；
 * design.md D2「个性化信息流与使用引导，含 `personalized` 标识」、D3「复用既有 query keys」、
 * D5「分区独立降级、不伪造数据」）。
 *
 * 契约事实（`services/profile/docs/openapi.yaml` v1.4.0）：
 * - `GET /profile/feeds`（:267-301）返回 `FeedResult` = `{ list, total, page, pageSize, personalized }`
 *   （:830-854）；`FeedItem`（:809-829）= `feedId` / `type`（`FeedType` 六值，:804-817）/ `title`
 *   / `summary?` / `publishedAt?`；`personalized=false` 表示**关闭个性化后回退通用信息流**
 *   （路径 description :273、字段 :851-854）；
 * - `GET /profile/guidance`（:302-330）返回 `GuidanceResult` = `{ items, personalized }`（:876-891）；
 *   `GuidanceItem`（:855-875）= `guidanceId` / `title` / `steps[]` / `targetRoute?`；
 *   `personalized=false` 表示**回退角色通用引导**（:885-888）。
 *
 * 取数（父裁决 R1：本分区自包含，不新建共享取数层）：
 * - 两个只读查询各用 `useApiQuery`，键复用 `queryKeys.profile.listFeeds` /
 *   `queryKeys.profile.listGuidance`（design D3），不自造键、不新增共享 `features/profile/api.ts`；
 * - 信息流按契约分页参数取第一页（`page` / `pageSize` 与契约同名，页大小取契约示例 20），
 *   本组只做「渲染」，不引入翻页交互（tasks 3.5 未要求，登记在交付 DEVIATION）。
 *
 * 「关闭个性化时显示通用标识」的唯一依据是契约 `personalized` 字段（父裁决 R3）：
 * 分别读 `FeedResult.personalized` 与 `GuidanceResult.personalized`，**不读本地开关状态、
 * 不据 `authStatus` 或页面其它分区推断**。两个接口各自翻转时各自给标识（契约允许两者分叉），
 * 组合成一个全局开关会说出与响应不符的话。
 *
 * `MUST NOT` 写死任何信息流条目、引导步骤或「通用 / 个性化」结论（design D5）：
 * 条目与标识一律来自上述两个读接口；接口不可用时由四态容器如实呈现错误与重试。
 */
import type { CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { profile as profileApi } from '@minsheng/api-client'
import { formatDateTime } from '@minsheng/shared'
import { SectionTitle, designTokens } from '@minsheng/ui'
import { DataStateBoundary } from '../../../components/DataStateBoundary'
import { queryKeys, useApiQuery, withQueryParams } from '../../../query'

/** 分区锚点与结构标识（页面锚点导航、版式用例共用同一口径，不另写第二份） */
export const FEEDS_SECTION_ID = 'section-feeds'

/** 分区标题：逐字取 tasks 1.3 的括注口径（父裁决 R2），不得改写成同义词 */
export const FEEDS_SECTION_TITLE = '信息流与引导'

/**
 * 通用标识文案：tasks 只给「通用标识」语义、未给逐字文案；这里取契约
 * 「回退通用信息流 / 回退角色通用引导」的最短中文，登记在交付 DEVIATION，不自称既定口径。
 */
export const GENERAL_BADGE_TEXT = '通用内容'

/** 两个分区内通用标识的结构标识（信息流 / 使用引导各一个，值同时被用例钉住） */
export const FEEDS_GENERAL_NOTICE_TEST_ID = 'feeds-general-notice'
export const GUIDANCE_GENERAL_NOTICE_TEST_ID = 'guidance-general-notice'

// ── 契约类型锚点（只索引生成物，不手写同形 DTO）────────────────────────────────

/** `GET /profile/feeds` 的返回（`FeedResult`） */
type FeedsResult = Awaited<ReturnType<typeof profileApi.listFeeds>>

/** 单条信息流（`FeedItem`） */
type FeedItem = FeedsResult['list'][number]

/** 信息流类型枚举（`FeedType` 六值） */
type FeedType = FeedItem['type']

/** `GET /profile/guidance` 的返回（`GuidanceResult`） */
type GuidanceResult = Awaited<ReturnType<typeof profileApi.listGuidance>>

/** 单条使用引导（`GuidanceItem`） */
type GuidanceItem = GuidanceResult['items'][number]

// ── 取数参数（与契约同名，不新造参数名）──────────────────────────────────────

/** 契约页码从 1 开始；本组只看第一页（tasks 3.5 无翻页判据） */
const FEEDS_PAGE = 1

/** 页大小取契约 `PageSize` 的示例值 20，与各列表页同口径（`mocks/paging.ts:27`） */
const FEEDS_PAGE_SIZE = 20

/** 信息流查询参数：模块级常量，避免每次渲染换一份参数对象 */
const FEEDS_QUERY = { page: FEEDS_PAGE, pageSize: FEEDS_PAGE_SIZE } as const

/** 信息流查询键：分页参数并进键（design D3），页面不拼接键数组 */
const FEEDS_QUERY_KEY = withQueryParams(queryKeys.profile.listFeeds, FEEDS_QUERY)

/**
 * 六类 `FeedType` 的中文名：键固定为契约枚举，漏一个 / 多一个都会在 typecheck 阶段红。
 * 取值口径来自 PRD J-10 的信息分类（`docs/requirements/产品需求文档.md:972`：
 * 职业类「招工/培训/政策/健康证提醒」、年龄类、行业类），不是页面自拟的数据。
 */
const FEED_TYPE_LABELS: Record<FeedType, string> = {
  JOB: '招工',
  TRAINING: '培训',
  POLICY: '政策',
  SERVICE: '服务',
  AGE_CARE: '年龄',
  INDUSTRY: '行业',
}

// ── 样式（只取令牌，不写像素字面量）──────────────────────────────────────────

/** 分区内部节奏：标题与两个内容块之间取间距令牌 */
const SECTION_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['4'],
}

/** 一个内容块（信息流 / 使用引导）：块标题与列表纵向排布 */
const BLOCK_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['2'],
}

/** 块头：标题与条目数同排，窄屏折行 */
const BLOCK_HEADER_STYLE: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'baseline',
  gap: designTokens.space['3'],
}

/**
 * 块标题：h3 档（分区标题是 h2，块标题不与之同级、也不重复分区标题文案）。
 * 字号 / 颜色与同页其它分区的组标题一致（`HabitsSection` / `OverviewSection` 的
 * `GROUP_TITLE_STYLE`：`fontSize.md` + `textSecondary`），避免同一页出现两套组标题样式。
 */
const BLOCK_TITLE_STYLE: CSSProperties = {
  margin: 0,
  fontSize: designTokens.fontSize.md,
  color: designTokens.color.textSecondary,
}

/** 条目列表：去掉列表默认符号与缩进，条目之间用分割线分隔 */
const LIST_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['2'],
  margin: 0,
  padding: 0,
  listStyle: 'none',
}

/** 单条：纵向排布标题行 / 摘要 / 时间，底部一条分割线 */
const ROW_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['1'],
  paddingBottom: designTokens.space['2'],
  borderBottom: `1px solid ${designTokens.color.divider}`,
}

/** 行首：类型标识（或引导标题）与标题横向排布，窄屏折行 */
const ROW_MAIN_STYLE: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'baseline',
  gap: designTokens.space['2'],
}

/** 类型标识：主色浅底 + 主色字（标签「浅底 + 深字」口径） */
const TYPE_BADGE_STYLE: CSSProperties = {
  flexShrink: 0,
  padding: `${designTokens.space['1']} ${designTokens.space['2']}`,
  borderRadius: designTokens.radius.sm,
  background: designTokens.color.primaryBg,
  color: designTokens.color.primary,
  fontSize: designTokens.fontSize.xs,
}

/** 条目标题：主文字色 */
const ITEM_TITLE_STYLE: CSSProperties = {
  color: designTokens.color.text,
  fontSize: designTokens.fontSize.md,
}

/** 摘要：次要文字色 + 去掉段落默认外边距 */
const SUMMARY_STYLE: CSSProperties = {
  margin: 0,
  color: designTokens.color.textSecondary,
  fontSize: designTokens.fontSize.sm,
}

/** 元信息（发布时间 / 条目数）：辅助文字色 + 等宽数字，时间纵向对齐 */
const META_STYLE: CSSProperties = {
  margin: 0,
  color: designTokens.color.textTertiary,
  fontSize: designTokens.fontSize.sm,
  fontVariantNumeric: 'tabular-nums',
}

/** 引导步骤：有序列表保留序号（步骤本身有先后），缩进按令牌给 */
const STEPS_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['1'],
  margin: 0,
  paddingInlineStart: designTokens.space['5'],
}

/** 单步：次要文字色 */
const STEP_STYLE: CSSProperties = {
  color: designTokens.color.textSecondary,
  fontSize: designTokens.fontSize.sm,
}

/** 引导目标入口：主色文字，点击进契约给出的 `targetRoute` */
const LINK_STYLE: CSSProperties = {
  color: designTokens.color.primary,
  fontSize: designTokens.fontSize.sm,
}

/** 通用标识容器：提示浅底 + 信息色字，横排标签与说明 */
const GENERAL_NOTICE_STYLE: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: designTokens.space['2'],
  margin: 0,
  padding: `${designTokens.space['2']} ${designTokens.space['3']}`,
  borderRadius: designTokens.radius.md,
  background: designTokens.color.infoBg,
  color: designTokens.color.textSecondary,
  fontSize: designTokens.fontSize.sm,
}

/** 通用标识标签：信息色字 + 浅底上的描边，作为「这不是个性化结果」的显式标记 */
const GENERAL_BADGE_STYLE: CSSProperties = {
  padding: `${designTokens.space['1']} ${designTokens.space['2']}`,
  borderRadius: designTokens.radius.sm,
  background: designTokens.color.bgContainer,
  color: designTokens.color.info,
  fontSize: designTokens.fontSize.xs,
}

// ── 子件（同一文件内自包含，不导出）─────────────────────────────────────────

interface GeneralNoticeProps {
  /** 标识的结构标识（信息流 / 引导各一个） */
  readonly testId: string
  /** 说明文案：逐字对应契约 description 的回退语义 */
  readonly description: string
}

/** 通用标识：只在对应接口的 `personalized === false` 时渲染（父裁决 R3） */
function GeneralNotice({ testId, description }: GeneralNoticeProps) {
  return (
    <p role="status" data-testid={testId} style={GENERAL_NOTICE_STYLE}>
      <span style={GENERAL_BADGE_STYLE}>{GENERAL_BADGE_TEXT}</span>
      <span>{description}</span>
    </p>
  )
}

/** 信息流行：类型标识 + 标题 + 摘要 + 发布时间，缺失的可选字段不渲染（不补占位文案） */
function FeedRow({ feed }: { readonly feed: FeedItem }) {
  return (
    <li
      data-testid="feed-item"
      data-feed-id={feed.feedId}
      data-feed-type={feed.type}
      style={ROW_STYLE}
    >
      <div style={ROW_MAIN_STYLE}>
        <span data-testid="feed-type" style={TYPE_BADGE_STYLE}>
          {FEED_TYPE_LABELS[feed.type]}
        </span>
        <span style={ITEM_TITLE_STYLE}>{feed.title}</span>
      </div>
      {feed.summary === undefined ? null : <p style={SUMMARY_STYLE}>{feed.summary}</p>}
      {feed.publishedAt === undefined ? null : (
        /* 时间格式统一走 shared（东八区），页面不自拼 */
        <time dateTime={feed.publishedAt} style={META_STYLE}>
          {formatDateTime(feed.publishedAt)}
        </time>
      )}
    </li>
  )
}

/** 引导行：主题 + 步骤 + 可选目标入口 */
function GuidanceRow({ item }: { readonly item: GuidanceItem }) {
  return (
    <li data-testid="guidance-item" data-guidance-id={item.guidanceId} style={ROW_STYLE}>
      <div style={ROW_MAIN_STYLE}>
        <span style={ITEM_TITLE_STYLE}>{item.title}</span>
        {item.targetRoute === undefined ? null : (
          /* 目标地址原样取契约 `targetRoute`，不改写、不拼接 */
          <Link
            to={item.targetRoute}
            data-testid="guidance-target"
            data-target-route={item.targetRoute}
            style={LINK_STYLE}
          >
            按引导前往
          </Link>
        )}
      </div>
      <ol style={STEPS_STYLE}>
        {item.steps.map((step, index) => (
          <li key={`${item.guidanceId}-step-${String(index)}`} data-testid="guidance-step" style={STEP_STYLE}>
            {step}
          </li>
        ))}
      </ol>
    </li>
  )
}

export function FeedsSection() {
  /**
   * 两个只读查询各自持四态（design D5「分区独立降级」的最内层）：信息流失败不拖累引导，
   * 反之亦然；`isEmpty` 只在响应真的没有条目时进空态，不把失败误读成「没有内容」。
   */
  const feeds = useApiQuery<FeedsResult>({
    queryKey: FEEDS_QUERY_KEY,
    query: () => profileApi.listFeeds(FEEDS_QUERY),
    isEmpty: (page) => page.list.length === 0,
  })

  const guidance = useApiQuery<GuidanceResult>({
    queryKey: queryKeys.profile.listGuidance,
    query: profileApi.listGuidance,
    isEmpty: (result) => result.items.length === 0,
  })

  /**
   * 通用标识的唯一依据：契约 `personalized === false`（父裁决 R3）。
   * 严格比较 `false`，而不是 `!personalized`：响应未到达时 `data` 为 undefined，
   * 不能让「还不知道」被当成「已关闭个性化」。
   */
  const feedsGeneric = feeds.data?.personalized === false
  const guidanceGeneric = guidance.data?.personalized === false

  return (
    <section
      id={FEEDS_SECTION_ID}
      data-testid={FEEDS_SECTION_ID}
      aria-label={FEEDS_SECTION_TITLE}
      style={SECTION_STYLE}
    >
      <SectionTitle>{FEEDS_SECTION_TITLE}</SectionTitle>

      {/* 信息流块：条目 + 条目数（`total` 来自契约，不按当前页长度冒充总数） */}
      <div style={BLOCK_STYLE}>
        <div style={BLOCK_HEADER_STYLE}>
          <h3 style={BLOCK_TITLE_STYLE}>信息流</h3>
          {feeds.data === undefined ? null : (
            <span data-testid="feeds-total" style={META_STYLE}>
              共 {feeds.data.total} 条
            </span>
          )}
        </div>
        {feedsGeneric ? (
          <GeneralNotice
            testId={FEEDS_GENERAL_NOTICE_TEST_ID}
            description="已关闭个性化：信息流回退通用信息流"
          />
        ) : null}
        <DataStateBoundary
          label={`${FEEDS_SECTION_TITLE}信息流`}
          testId="feeds-list"
          state={feeds.state}
          onRetry={feeds.retry}
          errorTitle="信息流加载失败"
        >
          {(page) => (
            <ul style={LIST_STYLE}>
              {page.list.map((feed) => (
                <FeedRow key={feed.feedId} feed={feed} />
              ))}
            </ul>
          )}
        </DataStateBoundary>
      </div>

      {/* 使用引导块：主题 + 步骤 + 可选目标入口 */}
      <div style={BLOCK_STYLE}>
        <div style={BLOCK_HEADER_STYLE}>
          <h3 style={BLOCK_TITLE_STYLE}>使用引导</h3>
        </div>
        {guidanceGeneric ? (
          <GeneralNotice
            testId={GUIDANCE_GENERAL_NOTICE_TEST_ID}
            description="已关闭个性化：使用引导回退角色通用引导"
          />
        ) : null}
        <DataStateBoundary
          label={`${FEEDS_SECTION_TITLE}使用引导`}
          testId="guidance-list"
          state={guidance.state}
          onRetry={guidance.retry}
          errorTitle="使用引导加载失败"
        >
          {(result) => (
            <ul style={LIST_STYLE}>
              {result.items.map((item) => (
                <GuidanceRow key={item.guidanceId} item={item} />
              ))}
            </ul>
          )}
        </DataStateBoundary>
      </div>
    </section>
  )
}

export default FeedsSection