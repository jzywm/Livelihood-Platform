import { describe, expect, it } from 'vitest'
import type { ItemDetailResult, ItemReviewPage, SkuView } from './data'
import {
  POSITIVE_RATE_MISSING_TEXT,
  isAllSoldOut,
  selectInitialSku,
  toItemMainView,
  toPositiveRateText,
  toReviewItemViews,
  toReviewSummaryView,
  toSkuOptionView,
} from './detail'

/**
 * P-10 纯逻辑单测(任务 2.8),覆盖三条验收口径:
 * - 正评率缺省与合法 0 分流;
 * - 可售状态只读服务端派生 `available`,不用 `stock` 重算;
 * - SKU 选择 / 全部售罄判定。
 */

const sku = (
  skuId: string,
  spec: string,
  price: string,
  stock: number,
  available: boolean,
): SkuView => ({ skuId, spec, price, stock, available })

const reviewPage = (overrides: Partial<ItemReviewPage> = {}): ItemReviewPage => ({
  itemId: 'item_1',
  reviewCount: 1,
  positiveRate: '0.9600',
  page: 1,
  pageSize: 20,
  total: 1,
  items: [
    {
      reviewId: 'rv_1',
      orderId: 'O-1',
      rating: 5,
      content: '到货快，包装完好',
      buyerNameMasked: '李**',
      createdAt: '2026-09-05T10:00:00Z',
    },
  ],
  ...overrides,
})

describe('正评率:缺省 → 暂无评分,0 是合法值', () => {
  it('null / undefined / 空串 / 缺字段一律渲染「暂无评分」', () => {
    expect(toPositiveRateText(null)).toBe(POSITIVE_RATE_MISSING_TEXT)
    expect(toPositiveRateText(undefined)).toBe(POSITIVE_RATE_MISSING_TEXT)
    expect(toPositiveRateText('')).toBe(POSITIVE_RATE_MISSING_TEXT)
    expect(toPositiveRateText('   ')).toBe(POSITIVE_RATE_MISSING_TEXT)
  })

  it('缺字段(对象上没有 positiveRate)也按缺省处理', () => {
    const page = reviewPage({ positiveRate: undefined })
    expect(toReviewSummaryView(page).positiveRateText).toBe('暂无评分')
  })

  it('0 是合法值:渲染 0%,不得渲染「暂无评分」', () => {
    expect(toPositiveRateText('0.0000')).toBe('0%')
    expect(toPositiveRateText(0)).toBe('0%')
    expect(toReviewSummaryView(reviewPage({ positiveRate: '0.0000' })).positiveRateText).toBe(
      '0%',
    )
  })

  it('正常值按契约 0~1 字符串换算百分比,最多两位小数', () => {
    expect(toPositiveRateText('0.9600')).toBe('96%')
    expect(toPositiveRateText('0.9555')).toBe('95.55%')
    expect(toPositiveRateText('1.0000')).toBe('100%')
    expect(toPositiveRateText('1.2')).toBe('暂无评分')
    expect(toPositiveRateText('abc')).toBe('暂无评分')
  })

  it('摘要条数与正评率分开,缺评率不影响条数', () => {
    const summary = toReviewSummaryView(reviewPage({ reviewCount: 0, positiveRate: undefined }))
    expect(summary.positiveRateText).toBe('暂无评分')
    expect(summary.countText).toBe('0 条评价')
  })
})

describe('可售状态取服务端派生标记 available', () => {
  it('stock = 0 但 available = true 时按可售呈现(不按库存重算)', () => {
    const view = toSkuOptionView(sku('sku_1', '50kg/袋', '128.00', 0, true))
    expect(view.available).toBe(true)
    expect(view.availabilityText).toBe('可售')
    expect(view.stockText).toBe('库存 0')
  })

  it('stock > 0 但 available = false 时按售罄呈现(不按库存重算)', () => {
    const view = toSkuOptionView(sku('sku_2', '100kg/袋', '138.00', 99, false))
    expect(view.available).toBe(false)
    expect(view.availabilityText).toBe('售罄')
    expect(view.stockText).toBe('库存 99')
  })

  it('全部 SKU 的 available 为 false 才算全部售罄;空列表不算', () => {
    expect(
      isAllSoldOut([
        { available: false },
        { available: false },
      ]),
    ).toBe(true)
    expect(isAllSoldOut([{ available: false }, { available: true }])).toBe(false)
    expect(isAllSoldOut([])).toBe(false)
  })

  it('SKU 视图保留契约规格 / 价格,空规格名按「默认规格」', () => {
    const view = toSkuOptionView(sku('sku_1', '', '128.00', 12, true))
    expect(view.specText).toBe('默认规格')
    expect(view.priceText).toBe('¥128.00')
  })
})

describe('初始 SKU 选择', () => {
  const skus = [
    sku('sku_1', 'A', '128.00', 0, false),
    sku('sku_2', 'B', '138.00', 3, true),
    sku('sku_3', 'C', '148.00', 5, true),
  ]

  it('query 指定 skuId 时优先选它(用户意图)', () => {
    expect(selectInitialSku(skus, 'sku_3')?.skuId).toBe('sku_3')
  })

  it('query 的 skuId 不存在时回退首个可售规格', () => {
    expect(selectInitialSku(skus, 'sku_missing')?.skuId).toBe('sku_2')
  })

  it('无 skuId 时首个可售规格;全部不可售时回退首个用于展示', () => {
    expect(selectInitialSku(skus, null)?.skuId).toBe('sku_2')
    const soldOut = [sku('sku_1', 'A', '128.00', 0, false), sku('sku_2', 'B', '1.00', 0, false)]
    expect(selectInitialSku(soldOut, null)?.skuId).toBe('sku_1')
    expect(selectInitialSku([], null)).toBeNull()
  })
})

describe('主信息与评价条目映射', () => {
  const detail: ItemDetailResult = {
    item: {
      itemId: 'item_1',
      name: '小麦种子（50kg/袋）',
      category: '农资',
      price: '128.00',
      unit: '袋',
      spec: '50kg/袋',
      status: 'LISTED',
      creditScore: 92,
      riskNotice: '检测报告临近有效期',
    },
    supplierProfile: {
      supplierId: 's_1',
      name: 'XX农资',
      category: '农资',
      creditScore: 92,
      trusted: true,
    },
  }

  it('只映射契约字段,空 item 返回 null(页面走空态)', () => {
    expect(toItemMainView(detail)).toMatchObject({
      name: '小麦种子（50kg/袋）',
      priceText: '¥128.00',
      statusText: '在售',
      supplierNameText: 'XX农资',
      creditScoreText: '92',
      riskNoticeText: '检测报告临近有效期',
    })
    expect(toItemMainView({})).toBeNull()
    expect(toItemMainView(null)).toBeNull()
  })

  it('评价条目按契约字段渲染,时间按东八区展示(UTC 10:00 → 18:00)', () => {
    const reviews = toReviewItemViews(reviewPage())
    expect(reviews).toHaveLength(1)
    expect(reviews[0]).toMatchObject({
      ratingText: '5 分',
      buyerNameMasked: '李**',
      createdAtText: '2026-09-05 18:00',
    })
  })

  it('评价时间非法时降级为统一占位符,不原样回显乱码', () => {
    const page = reviewPage({
      items: [
        {
          reviewId: 'rv_bad',
          orderId: 'O-1',
          rating: 4,
          content: '味道不错',
          buyerNameMasked: '王**',
          createdAt: 'not-a-date',
        },
      ],
    })
    expect(toReviewItemViews(page)[0]?.createdAtText).toBe('—')
  })
})
