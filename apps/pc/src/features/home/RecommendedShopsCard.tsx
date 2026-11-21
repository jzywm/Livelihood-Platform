import type { CSSProperties } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { EntityCard, designTokens, useThemeToken } from '@minsheng/ui'
import { DataStateBoundary } from '../../components/DataStateBoundary'
import { queryKeys, useApiQuery } from '../../query'
import { fetchRecommendedShops } from './data/recommendedShops'
import type { RecommendedShopItem } from './data/recommendedShops'
import { creditBand } from './creditTone'
import type { CreditBand } from './creditTone'

/**
 * 优质小店卡(任务 4.4,spec Requirement「优质小店榜单透明展示」)。
 *
 * 职责与口径:
 * - 严格照 features/supervise/DemoDataRegion 样板:useApiQuery + DataStateBoundary,
 *   四态由容器统一表达(四态设计说明 §6「数据区独立组件」;03-组件与交互规范 §4 四态 MUST),
 *   本组件只负责取数接入与「成功态长什么样」;
 * - 数据源为 CIVIC-17(口径 P-11,M3 占位):缺省 load 走本地 mock 注入层
 *   (./data/recommendedShops),后端交付后仅替换注入层,页面结构不变(design.md D3);
 * - 展示契约既有字段:名称(契约侧已脱敏)/行业/信用分/好评率/点评数/标签——
 *   非竞价(P-01)透明口径见卡头说明;契约无距离字段,卡片 MUST NOT 展示距离(design.md D4);
 * - 整卡可点击,跳 S-23 优质小店榜单页 `/recommend`(spec Scenario「榜单卡可点击跳转」;
 *   口径 P-13:目标页未交付,跳转逻辑先行实现)。
 * - tasks 3.5:卡片外壳收敛到公共层 `@minsheng/ui` 的 `EntityCard`(标题 / 操作区 / 副信息三槽),
 *   对外入参(`load`)与 `home-*` 断言不变;分档来源收敛为 shared 的 `getCreditTier` +
 *   ui 的 `creditToneColor`。
 * - tasks 3.5 补丁:整卡点击以 `onClick` 回调注入,不内建路由——收敛后底座根节点是不可点击的
 *   `<section>`,此前「整张卡包在 `<Link>` 里」的空白区点击能力会丢失,故由本组件用
 *   `useNavigate` 回调补回,目标与原整卡链接一致(S-23 `/recommend`,即下方 RECOMMEND_PATH)。
 */
export interface RecommendedShopsCardProps {
  /** 取数函数(注入层):生产路径缺省走本地 mock(口径 P-11);测试注入以分别驱动四态 */
  load?: () => Promise<RecommendedShopItem[]>
}

/**
 * 卡片跳转目标:S-23 优质小店榜单页。
 * 口径 P-13:目标页与路由注册表(refactor-multi-end-routing)未交付,此处先以路径字面量
 * 落地跳转逻辑;注册表交付后收敛为路由常量,不影响本组件结构。
 */
const RECOMMEND_PATH = '/recommend'

/**
 * 首屏骨架行数:与注入层缺省返回条数(mock 5 条)对齐,加载态与成功态同构
 * (spec「骨架屏与最终内容结构同构」)。
 *
 * 骨架形状选型说明:@minsheng/ui 的 Skeleton 本体有卡片变体(shape='cards'/blocks),
 * 但 DataStateBoundary 的 RegionShape 仅透传 rows/columns/height/header(表格形态),
 * 无法注入卡片形态;本卡按最接近的表格骨架近似——header=true 对应卡头行,
 * rows=条目数、columns=3 约对应每条目的信息段(名称·行业 / 信用分徽标 / 好评与标签)。
 */
const RECOMMENDED_SHOPS_SKELETON_ROWS = 5
const RECOMMENDED_SHOPS_SKELETON_COLUMNS = 3

/** 信用分分档:唯一实现在 ./creditTone.ts(三张榜单卡共用,禁止各写一份) */

/** 卡头标题:字号与文字色取令牌;卡片外壳与首行装配一律由 EntityCard 承担(tasks 3.5) */
const TITLE_STYLE: CSSProperties = {
  margin: 0,
  fontSize: designTokens.fontSize.lg,
  color: designTokens.color.text,
}

/** 卡头说明:入选依据与非竞价口径的透明展示(P-01,spec「非竞价脱敏展示」) */
const NOTE_STYLE: CSSProperties = {
  margin: 0,
  fontSize: designTokens.fontSize.xs,
  color: designTokens.color.textTertiary,
}

/**
 * 卡头说明在副信息槽内的形态:本轮说明与条目列表同处一个槽位(tasks 3.5),
 * 底部分割线还原「卡头 / 列表」的分界;空态引导仍用 NOTE_STYLE,那里不需要分割线。
 */
const HEAD_NOTE_STYLE: CSSProperties = {
  ...NOTE_STYLE,
  paddingBottom: designTokens.space['2'],
  borderBottom: `1px solid ${designTokens.color.divider}`,
}

const MORE_STYLE: CSSProperties = {
  fontSize: designTokens.fontSize.sm,
  color: designTokens.color.primary,
  whiteSpace: 'nowrap',
}

const LIST_STYLE: CSSProperties = { listStyle: 'none', margin: 0, padding: 0 }

const ENTRY_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['1'],
  paddingBlock: designTokens.space['3'],
  borderBottom: `1px solid ${designTokens.color.divider}`,
}

const ENTRY_MAIN_STYLE: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: designTokens.space['2'],
}

const NAME_STYLE: CSSProperties = {
  fontSize: designTokens.fontSize.md,
  color: designTokens.color.text,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
}

const ENTRY_META_STYLE: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: designTokens.space['2'],
}

const META_TEXT_STYLE: CSSProperties = {
  fontSize: designTokens.fontSize.sm,
  color: designTokens.color.textSecondary,
  fontVariantNumeric: 'tabular-nums',
}

/** 信用分徽标:浅底 + 深字(与 StatusBadge 同款),颜色取分档语义令牌 */
const creditChipStyle = (band: CreditBand): CSSProperties => ({
  display: 'inline-flex',
  alignItems: 'center',
  flexShrink: 0,
  paddingInline: designTokens.space['1'],
  borderRadius: designTokens.radius.sm,
  background: band.bg,
  color: band.fg,
  fontSize: designTokens.fontSize.sm,
  fontVariantNumeric: 'tabular-nums',
  whiteSpace: 'nowrap',
})

/** 入选标签:主色浅底做标签底(02-设计令牌 §1「主色浅底:选中背景 / 标签底」) */
const TAG_STYLE: CSSProperties = {
  paddingInline: designTokens.space['1'],
  borderRadius: designTokens.radius.sm,
  background: designTokens.color.primaryBg,
  color: designTokens.color.primary,
  fontSize: designTokens.fontSize.xs,
  whiteSpace: 'nowrap',
}

/** 好评率(契约 0~1)转整数百分比展示;点评数为契约可选字段,缺省不渲染该段 */
function reviewMeta(shop: RecommendedShopItem): string {
  const rate = `${Math.round(shop.reviewRate * 100)}%`
  return shop.reviewCount === undefined
    ? `好评率 ${rate}`
    : `好评率 ${rate} · ${shop.reviewCount} 条点评`
}

/** 单条上榜条目:名称(契约侧脱敏)·行业 + 信用分徽标 + 好评/点评 + 标签 */
function ShopEntry({ shop }: { shop: RecommendedShopItem }) {
  // 令牌经公共层取(页面禁直连 antd),分档阈值与色值均由 creditTone.ts 的公共来源派生
  const token = useThemeToken()
  const band = creditBand(shop.creditScore, token)
  return (
    <li data-testid="home-recommended-shop-item" style={ENTRY_STYLE}>
      <div style={ENTRY_MAIN_STYLE}>
        <span style={NAME_STYLE}>
          {shop.name} · {shop.industry}
        </span>
        <span
          data-testid="home-recommended-shop-credit"
          data-tone={band.tone}
          style={creditChipStyle(band)}
        >
          信用分 {shop.creditScore} · {band.label}
        </span>
      </div>
      <div style={ENTRY_META_STYLE}>
        <span style={META_TEXT_STYLE}>{reviewMeta(shop)}</span>
        {(shop.tags ?? []).map((tag) => (
          <span key={tag} style={TAG_STYLE}>
            {tag}
          </span>
        ))}
      </div>
    </li>
  )
}

/**
 * 成功态榜单卡:卡头「优质小店」+ 上榜条目列表(tasks 3.5 起外壳由 `EntityCard` 装配)。
 *
 * 槽位映射:标题槽 = 「优质小店」;操作区槽 = 跳 S-23 的「查看榜单」入口
 * (spec Scenario「榜单卡可点击跳转」:入口可点击并到达优质小店榜单页);
 * 副信息槽 = 卡头说明 + 榜单条目列表 —— 五槽位无法表达「一张卡含 N 条主体」,
 * 故条目列表按 tasks 3.5 口径整体留在副信息槽内,行结构不变(既有 `data-*` 断言零修改)。
 */
function ShopRankingList({ shops }: { shops: RecommendedShopItem[] }) {
  // tasks 3.5 补丁:整卡点击以回调注入底座(底座自身不内建路由),目标与原整卡链接同源
  const navigate = useNavigate()
  return (
    <EntityCard
      testId="home-recommended-shops-card"
      title={<h3 style={TITLE_STYLE}>优质小店</h3>}
      onClick={() => navigate(RECOMMEND_PATH)}
      actions={
        <Link
          to={RECOMMEND_PATH}
          aria-label="查看优质小店完整榜单"
          style={MORE_STYLE}
          // 入口链接自成交互区:鼠标点击与回车都不冒泡到整卡,避免同一路径被 push 两次
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
        >
          查看榜单 ›
        </Link>
      }
      meta={
        <>
          <p style={HEAD_NOTE_STYLE}>按信用分与群众点评加权排序 · 免费上榜,非竞价</p>
          <ul style={LIST_STYLE}>
            {shops.map((shop) => (
              <ShopEntry key={shop.merchantId} shop={shop} />
            ))}
          </ul>
        </>
      }
    />
  )
}

/**
 * 优质小店卡:四态容器 + 成功态榜单卡。
 * 空态引导(四态设计说明 §5:标题给结论、动作给「动词 + 对象」):DataStateBoundary 的
 * 空态说明文案固定为「该区域暂无数据」,本卡的具体空态文案随引导动作槽注入
 * (「暂无优质小店上榜」+「去逛找好店」→ /recommend)。
 * 错误态由容器给出失败原因与「重试」(onRetry),此处接 useApiQuery 的 retry。
 */
export function RecommendedShopsCard({ load = fetchRecommendedShops }: RecommendedShopsCardProps) {
  const { state, retry } = useApiQuery({
    // 查询键唯一来源:`apps/pc/src/query/keys.ts`(成员名 = 端点函数名),不在此自拼
    queryKey: queryKeys.civic.listShopsRecommended,
    query: load,
    isEmpty: (shops) => shops.length === 0,
  })

  return (
    <DataStateBoundary
      label="优质小店"
      testId="home-recommended-shops"
      state={state}
      shape={{
        rows: RECOMMENDED_SHOPS_SKELETON_ROWS,
        columns: RECOMMENDED_SHOPS_SKELETON_COLUMNS,
        header: true,
      }}
      onRetry={retry}
      emptyAction={
        <>
          <p style={NOTE_STYLE}>暂无优质小店上榜</p>
          <Link to={RECOMMEND_PATH} data-testid="home-recommended-shops-empty-link">
            去逛找好店
          </Link>
        </>
      }
    >
      {(shops) => <ShopRankingList shops={shops} />}
    </DataStateBoundary>
  )
}
