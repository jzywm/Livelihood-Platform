import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { CREDIT_TIER_THRESHOLDS } from '@minsheng/shared'
import { designTokens } from '@minsheng/ui'
import { MerchantGrid } from './MerchantGrid'
import type { MerchantListItem } from './data/merchants'

/**
 * 商户卡网格测试(任务 3.1)。
 *
 * 覆盖:
 * - 每张商户一张卡、顺序与入参一致(前端不重排);
 * - 空列表返回 null —— 网格是纯展示件,不承担空态(D7);
 * - 断点列数:≥1280 三列、≥1024 双列、更窄单列,间距取令牌;
 * - 网格不出现契约没有的商品/距离/评分/服务单数/核验标记。
 */

/** 断点断言用:替换 window.matchMedia,按查询串里的 min-width 计算是否命中 */
const originalMatchMedia = window.matchMedia

afterEach(() => {
  cleanup()
  window.matchMedia = originalMatchMedia
})

function mockViewportWidth(width: number): void {
  window.matchMedia = ((query: string) => {
    const minWidth = Number(/min-width:\s*(\d+)px/.exec(query)?.[1] ?? '0')
    return {
      matches: width >= minWidth,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }
  }) as typeof window.matchMedia
}

/** 契约条目工厂:三档各一例,顺带覆盖可选投诉率缺省 */
function makeMerchant(overrides: Partial<MerchantListItem>): MerchantListItem {
  return {
    merchantId: 'mer_202601001',
    name: '张*饭馆',
    category: '餐饮',
    creditScore: CREDIT_TIER_THRESHOLDS.excellentMin,
    reviewRate: 0.96,
    complaintRate: 0.02,
    ...overrides,
  }
}

const MERCHANTS: readonly MerchantListItem[] = [
  makeMerchant({ merchantId: 'mer_202601001', name: '张*饭馆', category: '餐饮' }),
  makeMerchant({
    merchantId: 'mer_202601002',
    name: '李*粮油',
    category: '粮油',
    creditScore: CREDIT_TIER_THRESHOLDS.goodMin,
    reviewRate: 0.82,
    complaintRate: 0.08,
  }),
  makeMerchant({
    merchantId: 'mer_202601003',
    name: '赵*水产',
    category: '生鲜',
    creditScore: CREDIT_TIER_THRESHOLDS.goodMin - 1,
    reviewRate: 0.62,
    // 契约里投诉率可选:缺省时卡片不渲染该段
    complaintRate: undefined,
  }),
]

function renderGrid(merchants: readonly MerchantListItem[], testId?: string) {
  return render(
    <MemoryRouter initialEntries={['/shops']}>
      <MerchantGrid merchants={merchants} testId={testId} />
    </MemoryRouter>,
  )
}

describe('商户卡网格 · 结构与空列表(任务 3.1 / design D7)', () => {
  it('每条商户渲染一张卡,顺序与传入顺序一致', () => {
    renderGrid(MERCHANTS)

    const cards = screen.getAllByTestId('merchant-card')
    expect(cards).toHaveLength(MERCHANTS.length)
    // 顺序即服务端顺序,网格不做重排
    expect(cards.map((card) => card.querySelector('h3')?.textContent)).toEqual(
      MERCHANTS.map((merchant) => merchant.name),
    )
    // 缺省 testId 为 merchant-grid;可被调用方覆盖
    expect(screen.getByTestId('merchant-grid')).toBeTruthy()
  })

  it('testId 可由调用方覆盖,便于页面级定位', () => {
    renderGrid(MERCHANTS, 'shops-merchant-grid')
    expect(screen.getByTestId('shops-merchant-grid')).toBeTruthy()
    expect(screen.queryByTestId('merchant-grid')).toBeNull()
  })

  it('空列表渲染 null:空态成因与恢复动作归页面,网格不占布局', () => {
    const { container } = renderGrid([])
    expect(screen.queryByTestId('merchant-grid')).toBeNull()
    expect(screen.queryByTestId('merchant-card')).toBeNull()
    expect(container.textContent).toBe('')
  })
})

describe('商户卡网格 · 响应式列数与间距(任务 3.1)', () => {
  it.each([
    { name: '≥1280', width: 1440, columns: '3' },
    { name: '1280 临界', width: 1280, columns: '3' },
    { name: '1279', width: 1279, columns: '2' },
    { name: '1024 临界', width: 1024, columns: '2' },
    { name: '1023', width: 1023, columns: '1' },
  ])('$name 宽度下为 $columns 列', ({ width, columns }) => {
    mockViewportWidth(width)
    renderGrid(MERCHANTS)

    // 断言稳定可观察量:网格节点上的 data-columns,而不是与实现同一个内联模板串
    // (`gridTemplateColumns` 的等价写法很多,拿它当判据会把「等价实现」误判成回归)
    const grid = screen.getByTestId('merchant-grid')
    expect(grid.dataset.columns).toBe(columns)
    // 列数变化不影响本页卡片的完整渲染(不因断点少渲染或重复渲染)
    expect(screen.getAllByTestId('merchant-card')).toHaveLength(MERCHANTS.length)
  })

  it('列间距取设计令牌,不写像素字面量', () => {
    mockViewportWidth(1440)
    renderGrid(MERCHANTS)

    const grid = screen.getByTestId('merchant-grid')
    expect(grid.style.gap).toBe(designTokens.space['6'])
  })
})

describe('商户卡网格 · 契约边界(不画契约没有的内容)', () => {
  it('整格文本与可访问名称都不出现商品/距离/评分/服务单数/核验标记', () => {
    const { container } = renderGrid(MERCHANTS)
    const accessibleText = [
      container.textContent ?? '',
      ...Array.from(container.querySelectorAll('[aria-label], [title]')).map(
        (element) => `${element.getAttribute('aria-label') ?? ''} ${element.getAttribute('title') ?? ''}`,
      ),
    ].join(' ')

    for (const forbidden of ['商品', '距离', 'km', '评分', '服务单数', '已核验', '暂无商品']) {
      expect(accessibleText).not.toContain(forbidden)
    }
  })
})