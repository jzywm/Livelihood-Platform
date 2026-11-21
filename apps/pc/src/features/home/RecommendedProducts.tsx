/**
 * 今日推荐商品卡片流（openspec 变更 add-frontend-home-page · 任务 4.6 ·
 * spec Requirement「今日推荐商品卡片流」+「首页数据区四态表达」，G-03 / 评审整改 9C）。
 *
 * 口径与依据：
 * - 数据源 PROD-11 `GET /prod/items/recommended`：口径 P-12——PROD-11 为 M1 首页
 *   设计先行接口（服务随 M2 交付），mock 先行，后端交付后仅替换
 *   data/recommendedProducts.ts 注入层，页面结构不变（design.md D1 / D3）。
 * - 推荐口径：非竞价、信用加权（P-01），每日定时刷新、轻资产只撮合（R-08）；
 *   M1 无个性化排序（R-07 通用推荐口径，design.md D2）——本组件只按接口返回序
 *   渲染卡片，不按用户行为画像重排（下方渲染处亦有显式标注）。
 * - 每张卡片以契约既有字段呈现可核对的推荐依据（信用分 / 溯源完整），
 *   即 G-03 五词「理由透明」的实现——不新增字段，见 BasisLabel。
 * - 四态：照 features/supervise/DemoDataRegion 样板，useApiQuery
 *   （查询键唯一来源 `apps/pc/src/query/keys.ts` 的 `queryKeys.prod.listItemsRecommended`，
 *   即「服务 + 端点 + 参数」规约，design.md D8）+ DataStateBoundary 统一表达；
 *   空态带「去逛找好店」引导（四态设计说明 §5）；错误态经容器重试。
 * - 点击卡片跳商品详情 `/market/products/:id`（S-18 商品透明详情，M2 设计先行；
 *   目标页后置属已登记联调依赖 P-13 同类，跳转逻辑先行实现）。
 */
import { Link } from 'react-router-dom'
import type { CSSProperties, ReactNode } from 'react'
import { CARD_SKELETON_METRICS, CREDIT_TIER_TONE, designTokens } from '@minsheng/ui'
import { getCreditTier } from '@minsheng/shared'
import { DataStateBoundary } from '../../components/DataStateBoundary'
import { queryKeys, useApiQuery } from '../../query'
import { RECOMMENDED_PRODUCT_MOCK, fetchRecommendedProducts } from './data/recommendedProducts'
import type { RecommendedProductItem } from './data/recommendedProducts'

/**
 * 骨架形状选型（任务书「看骨架形状 API 是否有卡片变体，没有就用最接近的并注明」）：
 * @minsheng/ui 的 Skeleton 本体有 cards 形态（shape='cards'，rows=卡片数、blocks=每卡块数），
 * 但四态容器 DataStateBoundary 的 RegionShape 只透传 rows / columns / height / header
 * （Pick<SkeletonProps, ...> 不含 shape 与 blocks）——按任务指定的 DemoDataRegion 模式
 * 经容器渲染加载态时，只能落到表格式骨架。故取最接近的近似：
 * - 行列对齐卡片网格几何（双列口径 × ⌈卡数/2⌉ 行）、无表头；
 * - 单行高度近似一张商品卡的实占高度（头像 42 + 商品占位 56 + 卡内间距 8 +
 *   上下内边距 12×2，全部取 CARD_SKELETON_METRICS 与 designTokens.space，不写裸数字）。
 * 容器 RegionShape 扩展透传卡片形态后（容器文件不属本任务可改范围），此处可一键切换
 * 为 shape='cards'，四态行为不受影响。
 */
const SKELETON_GRID_COLUMNS = 2

/** 骨架占位行数：与默认占位数据（6 卡）在双列网格下的行数一致，骨架与数据态同构 */
const SKELETON_GRID_ROWS = Math.ceil(RECOMMENDED_PRODUCT_MOCK.length / SKELETON_GRID_COLUMNS)

/** 骨架单行高度：近似一张商品卡实占高度（取值来源见上方选型注释） */
const CARD_PLACEHOLDER_HEIGHT =
  CARD_SKELETON_METRICS.avatarSize +
  Number.parseInt(CARD_SKELETON_METRICS.goodsHeight, 10) +
  Number.parseInt(designTokens.space['2'], 10) +
  Number.parseInt(designTokens.space['3'], 10) * 2

/** 卡片流网格（四态设计说明 §4.1 卡网格口径：自适应双列 / 三列；壳布局定宽前按最小列宽近似） */
const GRID_STYLE: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))',
  gap: designTokens.space['4'],
  listStyle: 'none',
  margin: 0,
  padding: 0,
}

/** 网格单元：让卡片链接撑满单元格 */
const CARD_ITEM_STYLE: CSSProperties = { display: 'flex' }

/** 商品卡：整卡即详情页链接；颜色 / 圆角 / 间距一律取 designTokens，不写裸色值 */
const CARD_STYLE: CSSProperties = {
  display: 'flex',
  flex: 1,
  flexDirection: 'column',
  gap: designTokens.space['2'],
  padding: designTokens.space['4'],
  border: `1px solid ${designTokens.color.border}`,
  borderRadius: designTokens.radius.lg,
  background: designTokens.color.bgContainer,
  color: designTokens.color.text,
  textDecoration: 'none',
}

const CATEGORY_STYLE: CSSProperties = {
  fontSize: designTokens.fontSize.sm,
  color: designTokens.color.textTertiary,
}

const NAME_STYLE: CSSProperties = {
  fontSize: designTokens.fontSize.lg,
  fontWeight: 600,
  color: designTokens.color.text,
}

const SUPPLIER_STYLE: CSSProperties = {
  fontSize: designTokens.fontSize.sm,
  color: designTokens.color.textSecondary,
}

/** 价格行右对齐（apps/docs/03-组件与交互规范.md:30 金额右对齐口径） */
const PRICE_ROW_STYLE: CSSProperties = {
  display: 'flex',
  justifyContent: 'flex-end',
  alignItems: 'baseline',
  gap: designTokens.space['1'],
}

const PRICE_SYMBOL_STYLE: CSSProperties = {
  fontSize: designTokens.fontSize.sm,
  color: designTokens.color.textTertiary,
}

/** 金额等宽数字（03-组件与交互规范.md:30 金额右对齐 + tabular-nums；价格即契约字符串小数，原样渲染） */
const PRICE_STYLE: CSSProperties = {
  fontVariantNumeric: 'tabular-nums',
  fontSize: designTokens.fontSize.xl,
  fontWeight: 600,
  color: designTokens.color.text,
}

const UNIT_STYLE: CSSProperties = {
  fontSize: designTokens.fontSize.sm,
  color: designTokens.color.textTertiary,
}

/** 推荐依据标签行：卡片底部的两条透明依据 */
const BASIS_ROW_STYLE: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: designTokens.space['2'],
}

/** 标签通用样式：语义色浅底 + 深字（apps/docs/UI设计规范.md:180 标签 / 徽标口径）；分数等宽（UI设计规范.md:149） */
const BASIS_LABEL_STYLE: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  paddingInline: designTokens.space['2'],
  paddingBlock: designTokens.space['1'],
  borderRadius: designTokens.radius.sm,
  fontSize: designTokens.fontSize.sm,
  fontVariantNumeric: 'tabular-nums',
  whiteSpace: 'nowrap',
}

/** 空态引导链接（引导去 S-01 找好店，与 spec 榜单空态示例「去逛找好店」同款） */
const EMPTY_ACTION_LINK_STYLE: CSSProperties = {
  marginLeft: designTokens.space['2'],
  color: designTokens.color.primary,
}

/** 语义档位：与信用分语义色档位对齐（apps/docs/原型/四态设计说明.md §4.1 / UI设计规范.md §2.5） */
type SemanticTone = 'success' | 'warning' | 'error'

/**
 * 档位 → 令牌对（浅底 + 深字；颜色一律取 designTokens，不写裸色值）。
 * 本表只做「语义档 → 令牌色」，**不含档位判定**：档位由下方 `basisTone` 经公共层单一来源派生。
 */
const TONE_TOKENS: Record<SemanticTone, { readonly fg: string; readonly bg: string }> = {
  success: { fg: designTokens.color.success, bg: designTokens.color.successBg },
  warning: { fg: designTokens.color.warning, bg: designTokens.color.warningBg },
  error: { fg: designTokens.color.error, bg: designTokens.color.errorBg },
}

/**
 * 信用分语义色档位：**本文件不持有阈值**（tasks 4.2 / design.md D8：阈值与色值只有一处来源）。
 *
 * 阈值经 `@minsheng/shared` 的 `getCreditTier` 派生档位键，档位键 → 语义色档经 `@minsheng/ui`
 * 的 `CREDIT_TIER_TONE` 映射——与 `features/home/creditTone.ts` 的 `creditBand` 同一套来源，
 * 阈值或档位色若调整，只改 shared / ui，本组件无需改动。
 * `data-tone` 取值仍是 success / warning / error（口径见四态设计说明 §4.1 / UI设计规范.md §2.5）。
 *
 * 非有限数（NaN / ±Infinity）由 `getCreditTier` 一律判归 RISK 档；`Infinity` 在原本地判据下
 * 曾落 success，归一后落 error——此处**不设特判保留旧值**（那等于在收敛后再埋一处第二来源），
 * 2026-11-19 验收裁定接受该归一（回归契约见 RecommendedProducts.test.tsx 同名用例）。
 */
function basisTone(creditScore: number): SemanticTone {
  return CREDIT_TIER_TONE[getCreditTier(creditScore)].tone
}

/** 溯源完整标识：完整 = 成功档；未完整 = 预警档（03-组件与交互规范.md §3 待处理 / 预警语义） */
function traceTone(traceComplete: boolean): SemanticTone {
  return traceComplete ? 'success' : 'warning'
}

interface BasisLabelProps {
  tone: SemanticTone
  /** 结构定位标识，供四态与分档断言 */
  testId: string
  children: ReactNode
}

/**
 * 推荐依据标签：G-03 五词「理由透明」的实现——只用契约既有字段（creditScore /
 * traceComplete）渲染标签，不新增字段、不新增状态词（03-组件与交互规范.md §3）。
 */
function BasisLabel({ tone, testId, children }: BasisLabelProps) {
  const { fg, bg } = TONE_TOKENS[tone]
  return (
    <span data-testid={testId} data-tone={tone} style={{ ...BASIS_LABEL_STYLE, color: fg, background: bg }}>
      {children}
    </span>
  )
}

interface RecommendedProductCardProps {
  item: RecommendedProductItem
}

/** 单张商品卡：契约字段渲染 + 推荐依据标签；整卡可点，跳商品详情（S-18，目标页后置、跳转先行） */
function RecommendedProductCard({ item }: RecommendedProductCardProps) {
  // 无个性化排序（R-07）：卡片顺序即接口返回序，本组件不按用户行为画像重排
  return (
    <li style={CARD_ITEM_STYLE}>
      <Link to={`/market/products/${item.itemId}`} data-testid="recommended-product-card" style={CARD_STYLE}>
        <span style={CATEGORY_STYLE}>{item.category}</span>
        <span data-testid="product-name" style={NAME_STYLE}>
          {item.name}
        </span>
        {item.supplierName === undefined ? null : <span style={SUPPLIER_STYLE}>{item.supplierName}</span>}
        <span style={PRICE_ROW_STYLE}>
          <span style={PRICE_SYMBOL_STYLE}>¥</span>
          <span data-testid="product-price" style={PRICE_STYLE}>
            {item.price}
          </span>
          {item.unit === undefined ? null : <span style={UNIT_STYLE}>/{item.unit}</span>}
        </span>
        <span data-testid="recommendation-basis" style={BASIS_ROW_STYLE}>
          <BasisLabel tone={basisTone(item.creditScore)} testId="credit-basis">{`信用分 ${item.creditScore}`}</BasisLabel>
          <BasisLabel tone={traceTone(item.traceComplete)} testId="trace-basis">
            {item.traceComplete ? '溯源完整' : '溯源未完整'}
          </BasisLabel>
        </span>
      </Link>
    </li>
  )
}

export interface RecommendedProductsProps {
  /** 取数函数：缺省走 PROD-11 占位数据（P-12，后端交付后仅替换注入层）；测试注入以分别驱动四态 */
  load?: () => Promise<RecommendedProductItem[]>
}

/** 今日推荐商品卡片流：四态经 DataStateBoundary 表达，成功态渲染商品卡片网格（具名导出，不用默认导出） */
export function RecommendedProducts({ load = fetchRecommendedProducts }: RecommendedProductsProps) {
  const { state, retry } = useApiQuery({
    // 查询键唯一来源 `query/keys.ts`（成员名 = 端点函数名），不在组件内自拼
    queryKey: queryKeys.prod.listItemsRecommended,
    query: load,
    isEmpty: (items) => items.length === 0,
  })

  return (
    <DataStateBoundary
      label="今日推荐商品"
      testId="recommended-products"
      state={state}
      shape={{
        rows: SKELETON_GRID_ROWS,
        columns: SKELETON_GRID_COLUMNS,
        header: false,
        height: CARD_PLACEHOLDER_HEIGHT,
      }}
      onRetry={retry}
      emptyAction={
        // 空态引导（spec「推荐流为空时给出引导」，MUST NOT 仅显示暂无数据）：
        // 说清为什么空 + 引导动作，动作去 S-01 找好店（与四态设计说明 §5 空态文案结构对齐）
        <>
          <br />
          <span>今日暂无推荐商品，先去逛找好店，看看信用上榜的放心商户。</span>
          <Link to="/shops" style={EMPTY_ACTION_LINK_STYLE}>
            去逛找好店
          </Link>
        </>
      }
    >
      {(items) => (
        // 无个性化排序（R-07）：直接按接口返回序渲染，无任何重排逻辑
        <ul data-testid="recommended-products-grid" style={GRID_STYLE}>
          {items.map((item) => (
            <RecommendedProductCard key={item.itemId} item={item} />
          ))}
        </ul>
      )}
    </DataStateBoundary>
  )
}
