import type { CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { designTokens } from '@minsheng/ui'
import { DATE_PLACEHOLDER, formatDateTime } from '@minsheng/shared'
import type { RequestState } from '@minsheng/api-client'
import { DataStateBoundary } from '../../components/DataStateBoundary'
import { SHOP_POSTS_PAGE_SIZE, isPublishedPost, useShopPosts } from './data/posts'
import type { MerchantPostItem } from './data/posts'

/**
 * 一店一档 · 店铺动态流(tasks 3.1,spec Requirement「店铺动态流独立取数」+
 * 「两个数据区各自覆盖四态」,design.md D5)。
 *
 * 现状(trim-pc-to-delivered-scope 任务 1.8):本组件在 `/shops/:id` 由 `ShopDetailPage` 的
 * 消费端总开关 `PC_CONSUMER_OFFSCOPE_ENTRIES` 控制挂载——CIVIC 已裁(`docs/adr/03-裁剪说明.md`
 * §3.2「`ShopPosts`(商户动态)→ 删」),`GET /civic/posts` 已随服务目录删除。开关关闭时本组件
 * 不入树,取数 hook 不执行、不发请求,其自带的 `h3` 与四态分区也随组件一起消失;组件与取数层
 * (`./data/posts`)均保留,改开关为 true 即恢复,故本文件不做任何物理删除。
 *
 * 口径:
 * - 独立取数、独立四态:本组件只调 `useShopPosts(merchantId)`(查询键自带 `merchantId`,
 *   与档案 CRED-04 分开),四态由**本组件自己的** `DataStateBoundary` 承载;
 *   不与档案共用 state,动态失败只让本区呈现错误与重试,档案区照常展示(裁决 R5 / D5)。
 * - id 由页面传入:组件不读路由、不 `useParams`(裁决 R2)。
 * - 只渲染已发布:取数层已过滤一次,渲染层仍按 `isPublishedPost` 防御性再过滤一次(裁决 R3 / D5);
 *   因此 `REVIEWING` / `REJECTED` 的正文与图片键都不会进入 DOM。
 * - 防御性二次过滤后一条不剩时**落容器的空态分支**(GAP-2):不给空 `<ul>`,否则页面会
 *   「既无条目也无文案」;容器节点仍是同一个(只换内容,不重建)。
 * - 只呈现文本 / 类型 / 时间:`mediaKeys` 是 OSS 对象键而不是 URL,既不拼地址也不渲染
 *   `<img>`(spec Scenario「不拼图片地址」)。类型用契约枚举原值 `TEXT` / `IMAGE` / `VIDEO`
 *   (契约 `PostType`),不在此另造中文映射表——状态词表(`packages/shared`)未登记该域,
 *   扩表会越界改 `packages/**`(裁决 R4,偏差记入 DEVIATION)。
 * - 文案对齐 `apps/docs/原型/一店一档-S02-四态文案.md` §3 动态区四态(GAP-3):
 *   空态标题「暂无店铺动态」+ 说明 + 动作「重新加载动态」;错误标题「店铺动态加载失败」
 *   (重试按钮文案由容器固定为「重试」,容器没有 errorAction 槽位,记入 NEEDS);
 *   无权限动作「返回找好店」→ `/shops`(无权限标题由容器固定为「无权限」,同上无槽位)。
 * - 时间:`createdAt` 经 `@minsheng/shared` 的 `formatDateTime` 转东八区;非法/缺失时间
 *   **不输出占位符 `—`**,直接不渲染该 `<time>`(四态文案 §6「不写假数据或 — 占位」)。
 * - 骨架与成功态同构:成功态是纵向卡片列表(每条 = 正文 + 类型 + 时间),骨架取容器的
 *   `cards` 形态、卡片数 = 首屏条数 `SHOP_POSTS_PAGE_SIZE`,数据到达不位移;
 *   `withAvatar` / `withMedia` 声明为 `false`:成功态没有头像、没有图片块(裁决 R4)。
 */

/** 区块根:标题常驻,四态切换只换下方数据区,区域位置不跳动 */
const ROOT_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['3'],
}

/** 区块标题:与价目表等其他分区同级(h3) */
const TITLE_STYLE: CSSProperties = {
  margin: 0,
  fontSize: designTokens.fontSize.lg,
  fontWeight: 600,
  color: designTokens.color.text,
}

/** 动态列表:条目纵向排列,去掉列表默认缩进 */
const LIST_STYLE: CSSProperties = {
  listStyle: 'none',
  margin: 0,
  padding: 0,
}

/** 单条动态:正文在上、类型与时间在下,条目之间用分割线分隔 */
const ENTRY_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['1'],
  paddingBlock: designTokens.space['3'],
  borderBottom: `1px solid ${designTokens.color.divider}`,
}

/** 动态正文:契约 `content`,原样展示,不做截断或二次改写 */
const CONTENT_STYLE: CSSProperties = {
  margin: 0,
  fontSize: designTokens.fontSize.md,
  lineHeight: designTokens.lineHeight.body,
  color: designTokens.color.text,
}

/** 类型 + 时间的次要信息行 */
const META_STYLE: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: designTokens.space['2'],
}

/** 类型徽标:中性档(文字取辅助色、浅底取分割线色,不新造灰色),不借状态语义色 */
const TYPE_CHIP_STYLE: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  paddingInline: designTokens.space['1'],
  borderRadius: designTokens.radius.sm,
  background: designTokens.color.divider,
  color: designTokens.color.textTertiary,
  fontSize: designTokens.fontSize.xs,
  whiteSpace: 'nowrap',
}

/** 发布时间:次要文字 + 等宽数字,便于纵向对齐 */
const TIME_STYLE: CSSProperties = {
  fontSize: designTokens.fontSize.sm,
  color: designTokens.color.textTertiary,
  fontVariantNumeric: 'tabular-nums',
}

/**
 * 四态文案(来源 `apps/docs/原型/一店一档-S02-四态文案.md` §3 动态区四态;
 * 文档只定「说什么话」,槽位映射见下方 `DataStateBoundary` 入参):
 * - 空态标题 =「暂无店铺动态」,说明 = 该商户还没有发布动态 + 档案仍可查看,动作 = 重新加载动态;
 * - 错误标题 =「店铺动态加载失败」(说明由容器按 `ApiError.kind` 给出);
 * - 无权限动作 =「返回找好店」→ `/shops`。
 */
const EMPTY_TITLE = '暂无店铺动态'
const EMPTY_DESCRIPTION = '该商户还没有发布动态；档案信息可正常查看。'
const RELOAD_POSTS_LABEL = '重新加载动态'
const ERROR_TITLE = '店铺动态加载失败'

/** 找好店列表页 S-01:无权限态的出入口(四态文案 §3「返回找好店」) */
const SHOPS_PATH = '/shops'

/**
 * 单条动态:正文(`content`)· 类型(契约枚举原值)· 时间(`createdAt` 经共享格式化器转东八区)。
 * `mediaKeys` 不在本组件出现:不拼 URL、不渲染图片或图片链接(spec Scenario「不拼图片地址」)。
 * 时间非法时 `formatDateTime` 返回统一占位符,这里**不渲染**该片段(不写「—」冒充一次发布时间)。
 */
function ShopPostEntry({ post }: { post: MerchantPostItem }) {
  const timeText = formatDateTime(post.createdAt)
  return (
    <li data-testid="shop-posts-item" data-post-id={post.postId} style={ENTRY_STYLE}>
      <p data-slot="content" style={CONTENT_STYLE}>
        {post.content}
      </p>
      <div style={META_STYLE}>
        <span data-post-type={post.type} style={TYPE_CHIP_STYLE}>
          {post.type}
        </span>
        {timeText === DATE_PLACEHOLDER ? null : (
          <time dateTime={post.createdAt} style={TIME_STYLE}>
            {timeText}
          </time>
        )}
      </div>
    </li>
  )
}

/**
 * 成功态:已发布动态列表。
 * 渲染层再按 `isPublishedPost` 过滤一次(裁决 R3):即使上游漏了过滤,审核中/已拦截的动态
 * 也不会出现在页面上。
 */
function ShopPostList({ posts }: { posts: MerchantPostItem[] }) {
  const published = posts.filter(isPublishedPost)
  return (
    <ul data-testid="shop-posts-list" style={LIST_STYLE}>
      {published.map((post) => (
        <ShopPostEntry key={post.postId} post={post} />
      ))}
    </ul>
  )
}

/**
 * 店铺动态区:按 `merchantId` 独立取数,四态由本组件自己的 `DataStateBoundary` 承载。
 * 页面并列渲染档案区与本区:任一区失败都不影响另一区(D5 / spec「动态加载失败不拖垮档案」)。
 */
export function ShopPosts({ merchantId }: { merchantId: string }) {
  const { state, retry } = useShopPosts(merchantId)

  // GAP-2:取数层与渲染层用的是同一个 `isPublishedPost`,这里先按它算一次「已发布条数」。
  // 二次过滤后一条不剩(上游漏过滤的极端情况)时把请求态落成空态,让容器按空态文案承载;
  // 不渲染空 `<ul>`(那会让区域既无条目也无文案),也不重建容器节点。
  const publishedCount = state.status === 'success' ? state.data.filter(isPublishedPost).length : 0
  const boundaryState: RequestState<MerchantPostItem[]> =
    state.status === 'success' && publishedCount === 0 ? { status: 'empty' } : state

  return (
    <div data-testid="shop-posts-section" style={ROOT_STYLE}>
      <h3 style={TITLE_STYLE}>店铺动态</h3>
      <DataStateBoundary
        label="店铺动态"
        testId="shop-posts"
        state={boundaryState}
        shape={{
          shape: 'cards',
          count: SHOP_POSTS_PAGE_SIZE,
          withAvatar: false,
          withMedia: false,
        }}
        onRetry={retry}
        emptyTitle={EMPTY_TITLE}
        emptyDescription={EMPTY_DESCRIPTION}
        emptyAction={
          <button type="button" onClick={retry}>
            {RELOAD_POSTS_LABEL}
          </button>
        }
        errorTitle={ERROR_TITLE}
        forbiddenAction={<Link to={SHOPS_PATH}>返回找好店</Link>}
      >
        {(posts) => <ShopPostList posts={posts} />}
      </DataStateBoundary>
    </div>
  )
}

export default ShopPosts
