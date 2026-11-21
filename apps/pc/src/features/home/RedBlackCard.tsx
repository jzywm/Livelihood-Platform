import type { CSSProperties } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { EntityCard, designTokens, useThemeToken } from '@minsheng/ui'
import { DataStateBoundary } from '../../components/DataStateBoundary'
import { queryKeys, useApiQuery, withQueryParams } from '../../query'
import { fetchRedBlackRanking } from './data/redBlack'
import type { RedBlackItem } from './data/redBlack'
import { creditBand } from './creditTone'
import type { CreditBand } from './creditTone'

/**
 * 红黑榜榜单卡(任务 4.2,spec Requirement「优质小店榜单透明展示」,数据源 CRED-14)。
 *
 * 职责与口径:
 * - 严格照 features/home/RecommendedShopsCard.tsx 样板(同款注入层 + useApiQuery +
 *   DataStateBoundary + `data-tone` 徽标 + 整卡 Link 结构):四态由容器统一表达
 *   (四态设计说明 §6「数据区独立组件」;03-组件与交互规范 §4 四态 MUST),
 *   本组件只负责取数接入与「成功态长什么样」;
 * - 数据源 CRED-14 `GET /cred/redblack`:口径 P-10(网关未放行 `/api/v1/cred/**`、
 *   services/cred 尚无实现)下真实数据当前拿不到,缺省 load 走 data/redBlack.ts 注入层的
 *   withDevMock —— 开发态契约形状占位、生产构建真实契约请求,后端就绪即用(design.md D3);
 * - 展示口径:脱敏名称(R-03,契约侧已脱敏,前端原样展示)· 信用分(语义色 + 分档标签)·
 *   上榜原因(reason);非竞价(P-01)由卡头说明透明化;
 *   契约无位置 / 距离字段,卡片 MUST NOT 展示距离(spec 明文,design.md D4);
 * - 整卡可点击,跳 S-04 红黑榜公示页 `/rankings`(spec Scenario「榜单卡可点击跳转」;
 *   口径 P-13 同类:目标页未交付,跳转逻辑先行实现);
 * - 文案口径 P-14:CRED-14 无「本周 / 时间段」参数,卡头「本周榜单」与空态「本周暂无上榜」
 *   为线框既定文案,联调时与 CRED 会话确认(本卡不改契约、不加时间窗参数)。
 * - tasks 3.5:卡片外壳收敛到公共层 `@minsheng/ui` 的 `EntityCard`(标题 / 操作区 / 副信息三槽),
 *   对外入参(`load`)与 `home-*` 断言不变。榜单**行结构未改为 `RankList`**:既有用例把
 *   `home-redblack-item` / `home-redblack-score[data-tone]` 与「{分数} 分 · {档位}」文案钉死,
 *   替换行结构必然破坏「渲染结果不变」(design.md D6),取舍登记在交付说明。
 *   分档来源已收敛:阈值取 shared 的 `getCreditTier`,色值取 ui 的 `creditToneColor`。
 * - tasks 3.5 补丁:整卡点击以 `onClick` 回调注入,不内建路由——收敛后底座根节点是不可点击的
 *   `<section>`,此前「整张卡包在 `<Link>` 里」的空白区点击能力会丢失,故由本组件用
 *   `useNavigate` 回调补回,目标与原整卡链接一致(S-04 `/rankings`,即下方 RANKINGS_PATH)。
 */
export interface RedBlackCardProps {
  /** 取数函数(注入层):缺省走 data/redBlack 的 withDevMock 通道;测试注入以分别驱动四态 */
  load?: () => Promise<RedBlackItem[]>
}

/**
 * 卡片跳转目标:S-04 红黑榜公示页。
 * 口径 P-13(目标页与路由注册表未交付):先以路径字面量落地跳转逻辑,
 * 注册表交付后收敛为路由常量,不影响本组件结构。
 */
const RANKINGS_PATH = '/rankings'

/**
 * 空态引导目标:商户搜索页 S-01 `/shops`(口径见 apps/docs/页面清单与信息架构.md §3.2;
 * 与 RecommendedProducts 空态同一出口,用户不在空态里被困住)。
 */
const SHOPS_PATH = '/shops'

/**
 * 首屏骨架行数:与注入层缺省条数(5 条)对齐,加载态与成功态同构
 * (spec「加载态与最终内容同构」)。
 *
 * 骨架形状选型说明(沿 4.4 同款结论):@minsheng/ui 的 Skeleton 本体有卡片变体
 * (shape='cards'/blocks),但 DataStateBoundary 的 RegionShape 仅透传 rows/columns/height/header
 * (表格形态),无法注入卡片形态;本卡按最接近的表格骨架近似——header=true 对应卡头行,
 * rows=条目数、columns=3 约对应每条目的信息段(名称 / 信用分徽标 / 上榜原因)。
 */
const RED_BLACK_SKELETON_ROWS = 5
const RED_BLACK_SKELETON_COLUMNS = 3

/** 信用分分档:唯一实现在 ./creditTone.ts(三张榜单卡共用;此前本文件曾复制一份,已收敛) */

/** 卡头标题:字号与文字色取令牌;卡片外壳与首行装配一律由 EntityCard 承担(tasks 3.5) */
const TITLE_STYLE: CSSProperties = {
  margin: 0,
  fontSize: designTokens.fontSize.lg,
  color: designTokens.color.text,
}

/** 卡头说明:榜单周期 + 非竞价口径的透明展示(P-01 / spec「非竞价脱敏展示」;文案口径 P-14) */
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

const REASON_STYLE: CSSProperties = {
  fontSize: designTokens.fontSize.sm,
  color: designTokens.color.textSecondary,
}

/** 信用分徽标:浅底 + 深字(与 StatusBadge 同款),颜色取分档语义令牌 */
const scoreChipStyle = (band: CreditBand): CSSProperties => ({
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

/**
 * 单条上榜条目:脱敏名称(R-03)· 信用分徽标(语义色分档) · 上榜原因(reason)。
 * 只渲染契约既有字段:契约无距离字段,此处也无任何位置信息(design.md D4)。
 */
function RedBlackEntry({ item }: { item: RedBlackItem }) {
  // 令牌经公共层取(页面禁直连 antd),分档阈值与色值均由 creditTone.ts 的公共来源派生
  const token = useThemeToken()
  const band = creditBand(item.score, token)
  return (
    <li data-testid="home-redblack-item" style={ENTRY_STYLE}>
      <div style={ENTRY_MAIN_STYLE}>
        <span style={NAME_STYLE}>{item.name}</span>
        <span data-testid="home-redblack-score" data-tone={band.tone} style={scoreChipStyle(band)}>
          {item.score} 分 · {band.label}
        </span>
      </div>
      {/* reason 为契约可选字段:缺省不渲染该段,不用占位文案冒充「上榜原因」 */}
      {item.reason === undefined || item.reason === '' ? null : (
        <div style={ENTRY_META_STYLE}>
          <span style={REASON_STYLE}>{item.reason}</span>
        </div>
      )}
    </li>
  )
}

/**
 * 成功态榜单卡:卡头「红黑榜」+ 上榜条目列表(tasks 3.5 起外壳由 `EntityCard` 装配)。
 *
 * 槽位映射:标题槽 = 卡片标题「红黑榜」;操作区槽 = 跳 S-04 的「查看榜单」入口
 * (spec Scenario「榜单卡可点击跳转」:入口可点击并到达红黑榜公示页);
 * 副信息槽 = 卡头说明 + 榜单条目列表 —— 五槽位无法表达「一张卡含 N 条主体」,
 * 故条目列表按 tasks 3.5 口径整体留在副信息槽内,行结构保持不变(既有 `data-*` 断言零修改)。
 */
function RedBlackRankingList({ items }: { items: RedBlackItem[] }) {
  // tasks 3.5 补丁:整卡点击以回调注入底座(底座自身不内建路由),目标与原整卡链接同源
  const navigate = useNavigate()
  return (
    <EntityCard
      testId="home-redblack-card"
      title={<h3 style={TITLE_STYLE}>红黑榜</h3>}
      onClick={() => navigate(RANKINGS_PATH)}
      actions={
        <Link
          to={RANKINGS_PATH}
          aria-label="查看红黑榜完整榜单"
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
          <p style={HEAD_NOTE_STYLE}>本周榜单 · 信用加权公示,非竞价</p>
          <ul style={LIST_STYLE}>
            {items.map((item) => (
              <RedBlackEntry key={`${item.listType}-${item.subjectId}`} item={item} />
            ))}
          </ul>
        </>
      }
    />
  )
}

/**
 * 红黑榜卡:四态容器 + 成功态榜单卡。
 * 空态引导(四态设计说明 §5:标题给结论、动作给「动词 + 对象」):DataStateBoundary 的
 * 空态说明文案固定为「该区域暂无数据」,本卡的具体空态文案随引导动作槽注入
 * (「本周暂无上榜」+「去逛找好店」→ /shops)。
 * 错误态由容器给出失败原因与「重试」(onRetry),此处接 useApiQuery 的 retry。
 */
export function RedBlackCard({ load = fetchRedBlackRanking }: RedBlackCardProps) {
  const { state, retry } = useApiQuery({
    // 查询键唯一来源 `query/keys.ts`;参数经 withQueryParams 并进键(服务 + 端点 + 参数)
    queryKey: withQueryParams(queryKeys.cred.listRedblack, { listType: 'RED' }),
    query: load,
    isEmpty: (rows) => rows.length === 0,
  })

  return (
    <DataStateBoundary
      label="红黑榜"
      testId="home-redblack"
      state={state}
      shape={{
        rows: RED_BLACK_SKELETON_ROWS,
        columns: RED_BLACK_SKELETON_COLUMNS,
        header: true,
      }}
      onRetry={retry}
      emptyAction={
        <>
          <p style={NOTE_STYLE}>本周暂无上榜</p>
          <Link to={SHOPS_PATH} data-testid="home-redblack-empty-link">
            去逛找好店
          </Link>
        </>
      }
    >
      {(items) => <RedBlackRankingList items={items} />}
    </DataStateBoundary>
  )
}