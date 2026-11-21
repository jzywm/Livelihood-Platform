import type { CSSProperties, ReactNode } from 'react'
import { theme } from 'antd'
import { designTokens } from '../tokens/tokens'

/**
 * PageLayout(纯页面版式容器,spec「页面版式由统一容器提供」/ tasks 3.1,design.md D7)。
 *
 * ## 与 `PageContainer` 的分工(design.md D7 与 Risks 第 3 条,两处文件头各留一份)
 * - 需要「页头标题 + 面包屑 + 唯一 primary 操作槽」的页面 → 用 `PageContainer`
 *   (`./PageContainer.tsx`;它承载 shell 变更的 10 条既有 Requirement,本变更不改造它);
 * - 只要「版心 + 页头 `h1` + 区块 `h2` 节奏」的纯版式页面 → 用 `PageLayout`(本文件)。
 *
 * 嵌套的典型用法:两者各渲染一个 `h1`,因此**一个页面只能有一个「页头」**。合法嵌套只有一种:
 * `PageLayout` 在外层承担页面版心与页头,`children` 内的**独立子视图**(抽屉 / 弹层里的完整
 * 详情页)再用 `PageContainer` 承载它自己的页头与操作槽——子视图的标题属于子视图,不与页面
 * 标题争同一个 h1。普通业务页面 MUST 在两者之间二选一,不得在同一屏叠两个同文本 h1
 * (标题层级错乱,a11y 缺陷)。
 *
 * ## 本组件交付的三件事
 * 1. 版心:两档命名常量(`wide` 1200 / `narrow` 440)+ `marginInline: 'auto'` 居中,
 *    左右留白取间距令牌(页面 MUST NOT 再自定义内容最大宽度,tasks 3.1 / spec Scenario);
 *    `boxSizing: 'border-box'` 让 `maxWidth` 是**外宽**(含左右留白),版心不会因 padding
 *    涨到 1200 / 440 之外;
 * 2. 页头:入参 `title` 渲染为本页唯一的一级标题,字号 / 字重 / 行高按规范 H1 档;
 * 3. 区块节奏:内容区纵向 `gap` 取 `space['8']`(32px),区块标题经 `SectionTitle` 提供
 *    h2 档样式(18/26·600),页面不再各自重复声明区块标题样式。
 *
 * 透传面 / 收窄面(约定见 ./README.md):
 * - 透传:无——自绘版式件,不透传任何底层组件属性;颜色取 AntD 主题令牌
 *   (`theme.useToken()`),间距 / 字号 / 行高取 `designTokens`;
 * - 收窄:`width` 收窄为 `'wide' | 'narrow'` 两档常量(不接受任意像素值,版心只有两档);
 *   `title` 收窄为 string 并固定渲染 `h1`;**`children` 原样渲染**,本组件 MUST NOT 改写
 *   子节点的 `aria-label` / `aria-labelledby` / `data-testid` 或包一层同名地标;
 * - 断言:「wide / narrow 两档版心」「h1 标题可达」「区块间距取令牌」
 *   「子节点可访问属性原样保留」(PageLayout.test.tsx)。
 *
 * 行高说明:H1 / H2 行高取 `designTokens.lineHeight.h1`(28px)/ `.h2`(26px),与
 * `fontSize['2xl']`(20px)/ `fontSize.xl`(18px)合成规范 §3.2 的成对口径「20/28·600」「18/26·600」;
 * 样式对象里不出现任何字号 / 行高裸数值。
 */

/** 版心两档(design.md D7 / tasks 3.1 给定):`wide` 1200 用于列表与工作台,`narrow` 440 用于表单页 */
export type PageLayoutWidth = 'wide' | 'narrow'

/**
 * 版心最大宽度。两档取值由 design.md D7 与 tasks 3.1 给定(wide=1200、narrow=440),
 * 集中成一张表,页面不得再散落自写最大宽度常量(spec Scenario「页面内不再出现版心常量」)。
 */
const CONTENT_MAX_WIDTH: Record<PageLayoutWidth, string> = {
  wide: '1200px',
  narrow: '440px',
}

/**
 * 版心左右留白,取间距令牌 `space['4']`(16px):与首页既有版心同一尺度,外侧 `RootLayout`
 * 的 main 内边距叠加后即为页面视觉留白——本组件不新增留白数值。
 */
const PAGE_SIDE_PADDING = designTokens.space['4']

/** 区块之间的间距节奏,取间距令牌 `space['8']`(32px);纵向排布 + gap 让「区块之间」只有一个尺度来源 */
const BLOCK_GAP = designTokens.space['8']

export interface PageLayoutProps {
  /** 页面标题:渲染为本页唯一的一级标题(h1) */
  title: string
  /** 版心档位:`wide` 1200(缺省)/ `narrow` 440(表单页) */
  width?: PageLayoutWidth
  /** 页面区块:原样渲染,本组件不改写其 aria 属性与 data-testid */
  children?: ReactNode
  /** 断言定位标识 */
  testId?: string
}

export interface SectionTitleProps {
  /** 区块标题文本(渲染为 h2,不额外覆盖 aria 语义) */
  children?: ReactNode
}

/**
 * 区块标题(h2 档):字号取令牌 `fontSize.xl`(18px)、字重 600、行高取 `lineHeight.h2`(26px),
 * 颜色取主题文字令牌。页面用它代替各自手写的 `<h2 style={{...}}>`,区块标题样式只此一处。
 */
export function SectionTitle({ children }: SectionTitleProps) {
  const { token } = theme.useToken()

  const style: CSSProperties = {
    margin: 0,
    fontSize: designTokens.fontSize.xl,
    fontWeight: 600,
    lineHeight: designTokens.lineHeight.h2,
    color: token.colorText,
  }

  return <h2 style={style}>{children}</h2>
}

/**
 * 页面版式:版心(最大宽度 + 居中 + 令牌留白)+ 页头 h1 + 区块间距节奏。
 * 根节点用 `div` 而非 `main` / `section`:主地标由外壳 `RootLayout` 唯一提供,页面内再包
 * `main` 会形成嵌套主地标(与 HomePage 的既有口径一致)。
 */
export function PageLayout({
  title,
  width = 'wide',
  children,
  testId = 'page-layout',
}: PageLayoutProps) {
  const { token } = theme.useToken()

  const layoutStyle: CSSProperties = {
    // maxWidth 是外宽:border-box 把左右 padding 计入 1200 / 440,
    // 否则 padding 16 会把外宽撑到 1232 / 472,版心不再是规范的两档
    boxSizing: 'border-box',
    maxWidth: CONTENT_MAX_WIDTH[width],
    // 版心居中:仅用自动外边距,不写死左右像素
    marginInline: 'auto',
    paddingLeft: PAGE_SIDE_PADDING,
    paddingRight: PAGE_SIDE_PADDING,
    display: 'flex',
    flexDirection: 'column',
    gap: BLOCK_GAP,
  }
  const titleStyle: CSSProperties = {
    margin: 0,
    // H1 档:20 / 28 · 600(UI设计规范.md:136)
    fontSize: designTokens.fontSize['2xl'],
    fontWeight: 600,
    lineHeight: designTokens.lineHeight.h1,
    color: token.colorText,
  }
  // 区块节奏:子节点原样放入,只用 flex + gap 提供纵向间隔,不加任何包裹属性
  const contentStyle: CSSProperties = {
    display: 'flex',
    flexDirection: 'column',
    gap: BLOCK_GAP,
  }

  return (
    <div data-testid={testId} data-width={width} style={layoutStyle}>
      <h1 style={titleStyle}>{title}</h1>
      <div data-testid={`${testId}-content`} style={contentStyle}>
        {children}
      </div>
    </div>
  )
}

export default PageLayout