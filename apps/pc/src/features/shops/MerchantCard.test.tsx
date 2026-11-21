import { useEffect } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation, useParams } from 'react-router-dom'
import {
  CREDIT_TIER_DICTIONARY,
  CREDIT_TIER_THRESHOLDS,
  CreditTier,
  getCreditTier,
} from '@minsheng/shared'
import { RankList } from '@minsheng/ui'
import { MerchantCard } from './MerchantCard'
import type { MerchantListItem } from './data/merchants'

/**
 * 商户卡测试(任务 3.1 契约字段 / 4.3 进店跳转)。
 *
 * 断言口径:
 * - 档位期望值一律从 shared 的 `CREDIT_TIER_DICTIONARY` / `CreditTier` 取,临界值由
 *   `CREDIT_TIER_THRESHOLDS` 派生,测试内不写 85 / 60 魔法数字,也不写色值;
 * - 反例按「可见文本 + 可访问名称」一起扫,避免只查视觉文本漏掉 aria-label;
 * - 跳转用地址变化次数(每次 push 产生新 location.key)证明确实只导航一次。
 */

afterEach(() => {
  cleanup()
})

/** 契约条目工厂:默认落在放心档,按需覆盖单个字段 */
function makeMerchant(overrides: Partial<MerchantListItem> = {}): MerchantListItem {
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

/** 跳转观测记录:只关心路径与 location.key(每次 push 一个新 key) */
interface NavigationRecord {
  readonly pathname: string
  readonly key: string
}

/** 路由探针:每次地址变化登记一次,用于数「push 了几次」 */
function LocationProbe({
  onLocation,
}: {
  readonly onLocation: (record: NavigationRecord) => void
}) {
  const location = useLocation()
  useEffect(() => {
    onLocation({ pathname: location.pathname, key: location.key })
  }, [location.key, location.pathname, onLocation])
  return null
}

/** S-02 目标页占位:断言地址里的 :id 与卡片商户一致 */
function ShopDetailMarker() {
  const { id } = useParams()
  return <p data-testid="shop-detail-marker">店铺 {id}</p>
}

/** 仅渲染卡片(不需要目标页):用于字段、档位与键盘断言 */
function renderCard(merchant: MerchantListItem) {
  return render(
    <MemoryRouter initialEntries={['/shops']}>
      <MerchantCard merchant={merchant} />
    </MemoryRouter>,
  )
}

/** 带 /shops/:id 目标页的渲染:用于点击跳转断言 */
function renderWithDetailRoute(merchant: MerchantListItem): NavigationRecord[] {
  const visited: NavigationRecord[] = []
  render(
    <MemoryRouter initialEntries={['/shops']}>
      <LocationProbe
        onLocation={(record) => {
          visited.push(record)
        }}
      />
      <Routes>
        <Route path="/shops" element={<MerchantCard merchant={merchant} />} />
        <Route path="/shops/:id" element={<ShopDetailMarker />} />
      </Routes>
    </MemoryRouter>,
  )
  return visited
}

/**
 * 键盘渲染:卡片不在 `Routes` 内,地址变化不会卸载它 ——
 * 用来验证「导航后当前区域不卸载、焦点不丢失」(任务 4.3 注意 3)。
 */
function renderForKeyboard(merchant: MerchantListItem): NavigationRecord[] {
  const visited: NavigationRecord[] = []
  render(
    <MemoryRouter initialEntries={['/shops']}>
      <LocationProbe
        onLocation={(record) => {
          visited.push(record)
        }}
      />
      <MerchantCard merchant={merchant} />
    </MemoryRouter>,
  )
  return visited
}

describe('商户卡 · 契约字段(任务 3.1 / spec「商户卡按契约字段呈现」)', () => {
  it('按同一结构呈现名称、品类、信用分档位、好评率与投诉率', () => {
    const merchant = makeMerchant()
    const { container } = renderCard(merchant)

    // 名称是标题;品类是副信息
    expect(screen.getByRole('heading', { name: merchant.name })).toBeTruthy()
    expect(screen.getByText(`品类：${merchant.category}`)).toBeTruthy()

    // 信用分与档位由 CreditScore 呈现:data-tier 即 shared 的派生结果
    const credit = container.querySelector('[data-testid="merchant-card-credit"]')
    const tier = getCreditTier(merchant.creditScore)
    expect(credit).not.toBeNull()
    expect(credit?.getAttribute('data-tier')).toBe(tier)
    expect(credit?.textContent).toContain(String(merchant.creditScore))
    expect(credit?.textContent).toContain(CREDIT_TIER_DICTIONARY[tier].label)

    // 好评率 / 投诉率统一为整数百分比
    expect(screen.getByTestId('merchant-card-review-rate').textContent).toBe('好评率 96%')
    expect(screen.getByTestId('merchant-card-complaint-rate').textContent).toBe('投诉率 2%')
  })

  it('投诉率缺省时整段不渲染,不以 0% 冒充「有数据且为零」', () => {
    const merchant = makeMerchant({ complaintRate: undefined })
    const { container } = renderCard(merchant)

    expect(screen.queryByTestId('merchant-card-complaint-rate')).toBeNull()
    expect(screen.queryByText(/投诉率/)).toBeNull()
    // 整张卡都不该冒出 0%(好评率 96%、信用分也不是 0)
    expect(container.textContent).not.toContain('0%')
    // 好评率照常呈现,不是整段被隐藏
    expect(screen.getByTestId('merchant-card-review-rate').textContent).toBe('好评率 96%')
  })

  it('投诉率为 0 时渲染「0%」:0 是真实数据,不能像缺省那样整段丢掉', () => {
    renderCard(makeMerchant({ complaintRate: 0 }))

    // 缺省与零值必须可区分:未来若写成 `if (!complaintRate)` 会在这里变红
    const complaint = screen.getByTestId('merchant-card-complaint-rate')
    expect(complaint.textContent).toBe('投诉率 0%')
  })

  it.each([
    { rate: 0, expected: '好评率 0%' },
    { rate: 1, expected: '好评率 100%' },
  ])('好评率 $rate 渲染为「$expected」(0 与 1 都是合法边界)', ({ rate, expected }) => {
    renderCard(makeMerchant({ reviewRate: rate }))
    expect(screen.getByTestId('merchant-card-review-rate').textContent).toBe(expected)
  })

  it('不渲染契约未提供的商品区、距离、评分、服务单数、核验标记,也不放误导占位', () => {
    // 同时带投诉率的完整卡:确认「字段齐全」时也不会顺手画出契约没有的区块
    const merchant = makeMerchant()
    const { container } = renderCard(merchant)

    // 可见文本 + 所有可访问名称/标题一起扫(只查文本会漏掉 aria-label 里的假信息)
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

  it('同一分值在商户卡与红黑榜的档位文字与语义色一致(spec「分档与信用分组件一致」)', () => {
    // 取关注档的临界值:两处都得落在同一档、同一文案、同一语义色
    const score = CREDIT_TIER_THRESHOLDS.excellentMin - 1
    const expectedTier = getCreditTier(score)
    const { container } = render(
      <MemoryRouter initialEntries={['/shops']}>
        <MerchantCard merchant={makeMerchant({ creditScore: score })} />
        <RankList items={[{ key: 'contrast', name: '对照商户', score }]} />
      </MemoryRouter>,
    )

    const cardCredit = container.querySelector('[data-testid="merchant-card-credit"]')
    const rankItem = container.querySelector('li[data-tier]')
    expect(cardCredit?.getAttribute('data-tier')).toBe(expectedTier)
    expect(rankItem?.getAttribute('data-tier')).toBe(expectedTier)

    // 档位文字逐字一致(都取自 shared 的档位字典)
    const tierLabel = CREDIT_TIER_DICTIONARY[expectedTier].label
    expect(cardCredit?.textContent).toContain(tierLabel)
    expect(rankItem?.textContent).toContain(tierLabel)

    // 语义色一致:两处都经 creditToneColor 取同一令牌
    const cardBadge = cardCredit?.querySelector('[data-tier-icon]') as HTMLElement | null
    const rankRow = rankItem?.firstElementChild as HTMLElement | null
    expect(cardBadge?.style.color).toBe(rankRow?.style.color)
    expect(cardBadge?.style.background).toBe(rankRow?.style.background)
  })
})

describe('商户卡 · 信用分档位边界(阈值只从 shared 派生)', () => {
  /** 边界样本:临界值由 CREDIT_TIER_THRESHOLDS 派生,期望档位来自 CreditTier */
  const BOUNDARY_CASES = [
    { name: '放心档下界', score: CREDIT_TIER_THRESHOLDS.excellentMin, tier: CreditTier.EXCELLENT },
    {
      name: '放心档下界减一',
      score: CREDIT_TIER_THRESHOLDS.excellentMin - 1,
      tier: CreditTier.GOOD,
    },
    { name: '关注档下界', score: CREDIT_TIER_THRESHOLDS.goodMin, tier: CreditTier.GOOD },
    { name: '关注档下界减一', score: CREDIT_TIER_THRESHOLDS.goodMin - 1, tier: CreditTier.RISK },
  ] as const

  it.each(BOUNDARY_CASES)('$name($score 分)呈现 $tier 档位文字', ({ score, tier }) => {
    const { container } = renderCard(makeMerchant({ creditScore: score }))
    const credit = container.querySelector('[data-testid="merchant-card-credit"]')

    expect(credit?.getAttribute('data-tier')).toBe(tier)
    // 期望文案取自 shared 档位字典,测试内不自造档位名
    expect(credit?.textContent).toContain(CREDIT_TIER_DICTIONARY[tier].label)
  })
})

describe('商户卡 · 进店跳转(任务 4.3 / spec「四态承载与跳转」)', () => {
  it('点击整卡导航到 /shops/:id,且 :id 与卡片商户一致', () => {
    const merchant = makeMerchant({ merchantId: 'mer_202601009' })
    const visited = renderWithDetailRoute(merchant)
    expect(visited).toHaveLength(1)

    fireEvent.click(screen.getByTestId('merchant-card'))

    // 初始一条 + 本次 push 一条:只导航一次
    expect(visited).toHaveLength(2)
    expect(visited[1].pathname).toBe(`/shops/${merchant.merchantId}`)
    // 地址里的 :id 就是卡片的商户号
    expect(screen.getByTestId('shop-detail-marker').textContent).toContain(merchant.merchantId)
  })

  it('点内部「进店看一店一档」只产生一次导航(阻止冒泡,不重复 push)', () => {
    const merchant = makeMerchant({ merchantId: 'mer_202601010' })
    const visited = renderWithDetailRoute(merchant)

    const entry = screen.getByRole('link', { name: '进店看一店一档' })
    expect(entry.getAttribute('href')).toBe(`/shops/${merchant.merchantId}`)

    fireEvent.click(entry)

    // 若内部点击冒泡到整卡 onClick,同一路径会被 push 两次(location.key 会多一条)
    expect(visited).toHaveLength(2)
    expect(visited[1].pathname).toBe(`/shops/${merchant.merchantId}`)
  })

  it('在内部入口上按 Enter 不会顺带触发整卡跳转(冒泡已被阻断)', () => {
    const merchant = makeMerchant({ merchantId: 'mer_202601012' })
    const visited = renderWithDetailRoute(merchant)
    const entry = screen.getByRole('link', { name: '进店看一店一档' })

    fireEvent.keyDown(entry, { key: 'Enter' })

    // 内部入口的 keydown 不冒泡到整卡 onClick;jsdom 不替 <a> 合成 click,故此刻无导航。
    // 真实浏览器里由 Link 自身完成唯一一次导航,不会与整卡再叠一次。
    expect(visited).toHaveLength(1)
  })

  it.each([
    ['Enter', 'Enter'],
    ['Space', ' '],
  ])('%s 键可触发跳转,且导航后焦点不丢失', (_keyName, key) => {
    const merchant = makeMerchant({ merchantId: 'mer_202601011' })
    const visited = renderForKeyboard(merchant)

    const card = screen.getByTestId('merchant-card')
    card.focus()
    expect(document.activeElement).toBe(card)

    fireEvent.keyDown(card, { key })

    expect(visited).toHaveLength(2)
    expect(visited[1].pathname).toBe(`/shops/${merchant.merchantId}`)
    // 卡片未被卸载、焦点仍留在原节点:不是「setState 后跳」
    expect(screen.getByTestId('merchant-card')).toBe(card)
    expect(document.activeElement).toBe(card)
  })
})