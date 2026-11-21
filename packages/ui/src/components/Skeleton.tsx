import { theme } from 'antd'
import type { CSSProperties } from 'react'
import { designTokens } from '../tokens/tokens'

/**
 * 骨架屏(tasks 3.3 / 5.1-5.4,spec「骨架屏与最终内容结构同构」)。
 *
 * 三个约束:
 * 1. 与最终内容**同构** —— 表格形态的 行数 / 列数 / 表头行 / 行高,卡片形态的 卡片数 / 每卡块数 /
 *    头像尺寸,都能与数据态对齐,内容到达时才不位移;因此表格形态用真实 `table` 结构,
 *    列数与表头行可被逐项比对(见 apps/pc 的 DemoDataRegion 用例)。
 * 2. 不写色值字面量 —— 颜色全部取 AntD 主题令牌(`theme.useToken()`,由 UiThemeProvider 的
 *    ConfigProvider 注入 tokens.ts 的映射),圆角与动效时长取 `designTokens`,颜色随设计令牌单点改动而变。
 * 3. 同一功能只有一处实现 —— 卡片形态是本组件的一个 `shape`,不另建 CardSkeleton
 *    (`apps/docs/03-组件与交互规范.md:9`):两形态共用 shimmer 与无障碍实现。
 */
const VISUALLY_HIDDEN: CSSProperties = {
  position: 'absolute',
  width: 1,
  height: 1,
  margin: -1,
  padding: 0,
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
  border: 0,
}

/** 骨架形态:`table` 为表格式(缺省,向后兼容);`cards` 为卡片网格 */
export type SkeletonShape = 'table' | 'cards'

/**
 * 卡片形态的尺寸实测值,出处 `apps/docs/原型/找好店-S01-四态原型.html`:
 * - 头像块 42×42:`:173` `.m-ava{width:42px;height:42px;border-radius:10px}`、`:238` `.sk.ava` 同值
 * - 文本行高 13px:`:239` `.sk.line{height:13px}`
 * - 文本行宽度:三张骨架卡逐行实测 `:467` `46%/30%`、`:475` `40%/52%`、`:483` `56%/34%`;
 *   按卡内行序取用,块数超出数组长度时循环取用,保持原型的错落节奏
 * - 商品占位块高 56px:`:241` `.sk.goods{height:56px; border-radius:10px}`;`:471`
 *   `<span class="sk goods" style="flex:1"></span>` —— 每卡末尾一行商品占位,宽度撑满卡片
 *
 * 圆角偏差登记:原型头像与商品占位圆角 10px 在令牌里不存在(`apps/docs/02-设计令牌.md` §4
 * 只有 4 / 8 / 12 / 999 四档),实现取最近档 `designTokens.radius.md`(8px),已登记待裁定。
 */
export const CARD_SKELETON_METRICS = {
  avatarSize: 42,
  textLineHeight: 13,
  goodsHeight: '56px',
  textLineWidths: ['46%', '30%', '40%', '52%', '56%', '34%'],
} as const

/** shimmer 关键帧名,与下一处常量同源,全组件仅此一处在用 */
const SHIMMER_KEYFRAMES_NAME = 'ms-skeleton-shimmer'

/**
 * shimmer 关键帧:只动不透明度(呼吸式明暗),不引入任何色值字面量 ——
 * 原型的扫光渐变依赖半透明白(`找好店-S01-四态原型.html:229` 直接写死的半透明白),令牌层没有
 * 半透明色,写死即违反 `apps/docs/02-设计令牌.md:10`。
 * 时长不在此处:由 `designTokens.motion.shimmerDuration` 逐块注入行内样式。
 */
const SHIMMER_KEYFRAMES_CSS = `@keyframes ${SHIMMER_KEYFRAMES_NAME}{0%,100%{opacity:1}50%{opacity:.55}}`

/**
 * 读取系统「减弱动态效果」设置(原型 `:358-361` 的同款处理)。
 * jsdom / SSR 里 `window.matchMedia` 可能不存在,按「未命中」安全降级,不抛错。
 */
function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export interface SkeletonProps {
  /** 形态:`table` 为既有表格式(缺省,向后兼容);`cards` 为卡片网格 */
  shape?: SkeletonShape
  /** 占位行数:table 为数据行数,应与最终内容的数据行数一致;cards 表示卡片数 */
  rows?: number
  /** 占位列数:应与最终表格的列数一致;cards 形态忽略 */
  columns?: number
  /**
   * 单行占位块高度(CSS 长度或像素数);缺省取控件高度令牌,与数据行同高;
   * cards 形态只作用于文本行块,缺省 13px(商品占位块固定 56px,不随此属性变化)
   */
  height?: number | string
  /** 是否渲染表头占位行;与带表头的表格同构时传 true */
  header?: boolean
  /**
   * cards 形态每张卡片的占位块数,语义为「头像块 1 + 文本行块 blocks-1」;每卡末尾另固定补
   * 1 个商品占位块,故每卡占位块总数为 blocks + 1。缺省 3(1 头像 + 2 文本行 + 1 商品)。
   */
  blocks?: number
  /** 可播报的加载文案(视觉隐藏,只给读屏) */
  label?: string
  /** 结构定位标识,便于断言骨架与数据态同构 */
  testId?: string
}

/**
 * 骨架屏:table 形态为表头行 + rows × columns 的占位单元格;cards 形态为 rows 张卡,
 * 每卡 = 头像块(1) + 文本行块(blocks-1) + 商品占位块(1),与原型卡片内容同构
 * (`apps/docs/原型/找好店-S01-四态原型.html:465-472`)。
 * 根节点 `role="status"` 让加载态可被读屏播报;占位内容本身 `aria-hidden`,不干扰读屏。
 */
export function Skeleton({
  shape = 'table',
  rows = 3,
  columns = 3,
  height,
  header = true,
  blocks = 3,
  label = '加载中',
  testId = 'skeleton',
}: SkeletonProps) {
  const { token } = theme.useToken()
  // 减弱动效命中时整块不产生动画:不加动画属性,占位块仍可见(spec「尊重减弱动效设置」)
  const shimmer = !prefersReducedMotion()

  if (shape === 'cards') {
    const cardCount = Math.max(0, rows)
    const blockCount = Math.max(0, blocks)
    const lineCount = Math.max(0, blockCount - 1)
    const lineHeight = height ?? CARD_SKELETON_METRICS.textLineHeight

    const blockStyle: CSSProperties = {
      display: 'block',
      background: token.colorFillSecondary,
      borderRadius: token.borderRadiusSM,
    }
    if (shimmer) {
      blockStyle.animationName = SHIMMER_KEYFRAMES_NAME
      blockStyle.animationDuration = designTokens.motion.shimmerDuration
      blockStyle.animationTimingFunction = 'ease-in-out'
      blockStyle.animationIterationCount = 'infinite'
    }
    const avatarStyle: CSSProperties = {
      ...blockStyle,
      flexShrink: 0,
      width: CARD_SKELETON_METRICS.avatarSize,
      height: CARD_SKELETON_METRICS.avatarSize,
      // 原型为 10px,令牌无此档,取最近档 radius.md(见 CARD_SKELETON_METRICS 的偏差登记)
      borderRadius: designTokens.radius.md,
    }
    const cardStyle: CSSProperties = {
      display: 'flex',
      // 头像 + 文本行占一行,商品占位块另起一行撑满卡片,故卡片取纵向排列
      flexDirection: 'column',
      gap: designTokens.space['2'],
      padding: `${designTokens.space['3']} ${designTokens.space['4']}`,
      marginBottom: designTokens.space['3'],
      border: `1px solid ${token.colorSplit}`,
      borderRadius: designTokens.radius.lg,
      background: token.colorBgContainer,
    }
    // 头像与文本行的横向行容器;卡片纵向排列的其余留白由 cardStyle.gap 承担
    const headStyle: CSSProperties = {
      display: 'flex',
      alignItems: 'center',
      gap: designTokens.space['2'],
      width: '100%',
    }
    const lineStyle = (lineIndex: number): CSSProperties => ({
      ...blockStyle,
      width: CARD_SKELETON_METRICS.textLineWidths[lineIndex % CARD_SKELETON_METRICS.textLineWidths.length],
      height: lineHeight,
      marginTop: lineIndex === 0 ? undefined : designTokens.space['2'],
    })
    // 商品占位块:原型 `:471` 用 `flex:1` 撑满一行;此处卡片为纵向排列,等价写成宽度 100%
    const goodsStyle: CSSProperties = {
      ...blockStyle,
      width: '100%',
      height: CARD_SKELETON_METRICS.goodsHeight,
      // 原型 10px 同头像取最近档 radius.md(见 CARD_SKELETON_METRICS 的偏差登记)
      borderRadius: designTokens.radius.md,
    }

    return (
      <div role="status" aria-live="polite" aria-busy="true" data-testid={testId}>
        <span style={VISUALLY_HIDDEN}>{label}</span>
        {shimmer ? <style>{SHIMMER_KEYFRAMES_CSS}</style> : null}
        <div aria-hidden="true" style={{ display: 'flex', flexDirection: 'column' }}>
          {Array.from({ length: cardCount }, (_, cardIndex) => (
            <div key={cardIndex} data-skeleton-card="" style={cardStyle}>
              {blockCount > 0 ? (
                <div style={headStyle}>
                  <span data-skeleton-block="avatar" aria-hidden="true" style={avatarStyle} />
                  {lineCount > 0 ? (
                    <div style={{ flex: 1, minWidth: 0 }}>
                      {Array.from({ length: lineCount }, (_, lineIndex) => (
                        <span
                          key={lineIndex}
                          data-skeleton-block="text"
                          aria-hidden="true"
                          style={lineStyle(lineIndex)}
                        />
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}
              <span data-skeleton-block="goods" aria-hidden="true" style={goodsStyle} />
            </div>
          ))}
        </div>
      </div>
    )
  }

  const barHeight = height ?? token.controlHeight
  const cellStyle: CSSProperties = { padding: token.paddingSM, borderBottom: `1px solid ${token.colorSplit}` }
  const barStyle: CSSProperties = {
    display: 'block',
    height: barHeight,
    background: token.colorFillSecondary,
    borderRadius: token.borderRadiusSM,
  }

  // 占位单元格只承载视觉占位、不承载内容:逐格 aria-hidden,读屏只读根节点的加载文案
  const cells = (count: number, tag: 'th' | 'td') =>
    Array.from({ length: Math.max(0, count) }, (_, index) =>
      tag === 'th' ? (
        <th key={index} aria-hidden="true" style={cellStyle}>
          <span style={barStyle} />
        </th>
      ) : (
        <td key={index} aria-hidden="true" style={cellStyle}>
          <span style={barStyle} />
        </td>
      ),
    )

  return (
    <div role="status" aria-live="polite" aria-busy="true" data-testid={testId}>
      <span style={VISUALLY_HIDDEN}>{label}</span>
      <table aria-hidden="true" style={{ width: '100%', borderCollapse: 'collapse' }}>
        {header ? (
          <thead>
            <tr>{cells(columns, 'th')}</tr>
          </thead>
        ) : null}
        <tbody>
          {Array.from({ length: Math.max(0, rows) }, (_, rowIndex) => (
            <tr key={rowIndex}>{cells(columns, 'td')}</tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
