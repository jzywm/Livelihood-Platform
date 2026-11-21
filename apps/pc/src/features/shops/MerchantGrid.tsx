import { useSyncExternalStore } from 'react'
import type { CSSProperties } from 'react'
import { designTokens } from '@minsheng/ui'
import { MerchantCard } from './MerchantCard'
import type { MerchantListItem } from './data/merchants'

/**
 * 商户卡网格(任务 3.1)。
 *
 * 口径来源:design.md D7「四态容器归页面,网格与卡片保持纯展示」。
 * 本组件只把 `merchants` 铺成网格,**不取数、不持有加载/错误/空态分支、不渲染分页**
 * ——骨架、空态、错误态与分页都由页面层统一承载,避免同一套文案在两处各写一份。
 * `merchants` 为空时返回 `null`,把「空」的判断留给页面(空态要区分成因并给可恢复动作)。
 *
 * 列数断点(任务 3.1「网格 ≥1280 三列、≥1024 双列」):
 * - ≥1280:三列;≥1024:双列;更窄:单列;
 * - 取值与 `apps/docs/04-响应式与多端适配.md` §2 的 PC 断点口径一致(≥1024 为主设备基线,
 *   更窄走单列降级);
 * - 断点是版式常量而非间距/颜色,令牌体系里没有断点组,故在此具名登记(间距一律取令牌)。
 */
export interface MerchantGridProps {
  /** 服务端返回的当页商户条目,按传入顺序呈现(前端不重排、不再过滤) */
  readonly merchants: readonly MerchantListItem[]
  /** 断言定位标识,缺省 'merchant-grid' */
  readonly testId?: string
}

/** 网格断点(px):三列 / 双列下界(含) */
const GRID_BREAKPOINT = {
  threeColumns: 1280,
  twoColumns: 1024,
} as const

/** matchMedia 查询串由断点派生,不在渲染逻辑里散写宽度 */
const THREE_COLUMN_QUERY = `(min-width: ${GRID_BREAKPOINT.threeColumns}px)`
const TWO_COLUMN_QUERY = `(min-width: ${GRID_BREAKPOINT.twoColumns}px)`

/**
 * 订阅视口变化:两个断点任一命中状态变化都触发重算。
 * jsdom / SSR 下 `window.matchMedia` 可能不存在,按「单列」安全降级,不抛错。
 */
function subscribeToViewport(onChange: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {}
  }
  const queries = [window.matchMedia(THREE_COLUMN_QUERY), window.matchMedia(TWO_COLUMN_QUERY)]
  for (const query of queries) {
    query.addEventListener('change', onChange)
  }
  return () => {
    for (const query of queries) {
      query.removeEventListener('change', onChange)
    }
  }
}

/** 当前断点下的列数:高断点优先,不满足双列即单列 */
function getColumnCount(): number {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return 1
  }
  if (window.matchMedia(THREE_COLUMN_QUERY).matches) {
    return 3
  }
  if (window.matchMedia(TWO_COLUMN_QUERY).matches) {
    return 2
  }
  return 1
}

/**
 * 商户卡网格:列数与间距全部经内联 style 表达,颜色与间距取设计令牌。
 * 不渲染商品区、距离、评分、服务单数或核验标记 —— 契约没有这些字段(见 `MerchantCard`)。
 */
export function MerchantGrid({ merchants, testId = 'merchant-grid' }: MerchantGridProps) {
  // 服务端快照同样走 getColumnCount:无 window 时它恒返回 1(单列),水合前后列数一致
  const columns = useSyncExternalStore(subscribeToViewport, getColumnCount, getColumnCount)

  // 纯展示件不承载空态:空列表不占布局,由页面按成因渲染空态与恢复动作
  if (merchants.length === 0) {
    return null
  }

  const gridStyle: CSSProperties = {
    display: 'grid',
    // 列数由断点决定;minmax(0, 1fr) 防止长名称把列撑破
    gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
    // 栅格 gutter 取 24px 档(令牌 space['6'],对应 04 §2 的 16/24 两档)
    gap: designTokens.space['6'],
    alignItems: 'stretch',
  }

  return (
    <div data-testid={testId} data-columns={columns} style={gridStyle}>
      {merchants.map((merchant) => (
        <MerchantCard key={merchant.merchantId} merchant={merchant} />
      ))}
    </div>
  )
}

export default MerchantGrid