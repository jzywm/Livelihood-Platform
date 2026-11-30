import { describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import type { DefineComponent } from 'vue'
import type { RawQuery } from '../../router'
import type { ItemDetailResult, ItemReviewPage, SkuList, SkuView } from './data'
import DetailBody from './detail-body.vue'
import { useItemDetail } from './use-item-detail'
import type { ItemDetailModel } from './use-item-detail'

/**
 * P-10 商品详情渲染层单测(任务 2.8;R9/R11:本机未起后端,「点验」用本文件等价覆盖)。
 *
 * 覆盖验收要求的 DOM / 属性断言:
 * - 正评率 null / undefined / 缺字段 → 渲染「暂无评分」,且该元素不出现 0;
 * - 正评率 `0.0000` → 渲染 `0%`(合法值,与缺省分流);
 * - 全 SKU 不可售 → 购买按钮 `disabled` 为真,点击不触发 `navigateTo`;
 * - 部分 SKU 可售 → 按钮可点,点击跳 P-12;
 * - 切换 SKU 后库存与价格展示跟随;
 * - 评价摘要与列表分别渲染,列表为空走 empty 态;
 * - 缺 itemId → 缺参面板(不白屏),返回首页动作可点。
 */

const itemDetail = (): ItemDetailResult => ({
  item: {
    itemId: 'item_1',
    name: '小麦种子（50kg/袋）',
    category: '农资',
    price: '128.00',
    unit: '袋',
    spec: '50kg/袋',
    status: 'LISTED',
    creditScore: 92,
  },
  supplierProfile: {
    supplierId: 's_1',
    name: 'XX农资',
    category: '农资',
    creditScore: 92,
    trusted: true,
  },
})

const sku = (
  skuId: string,
  spec: string,
  price: string,
  stock: number,
  available: boolean,
): SkuView => ({ skuId, spec, price, stock, available })

const defaultSkus = (): SkuView[] => [
  sku('sku_1', '50kg/袋', '128.00', 12, true),
  sku('sku_2', '100kg/袋', '138.00', 3, true),
  sku('sku_3', '200kg/袋', '148.00', 0, false),
]

const skuList = (skus: SkuView[] = defaultSkus()): SkuList => ({ itemId: 'item_1', skus })

const REVIEW_ITEMS: ItemReviewPage['items'] = [
  {
    reviewId: 'rv_1',
    orderId: 'O-1',
    rating: 5,
    content: '到货快，包装完好',
    buyerNameMasked: '李**',
    createdAt: '2026-09-05T10:00:00Z',
  },
  {
    reviewId: 'rv_2',
    orderId: 'O-2',
    rating: 4,
    content: '颗粒均匀',
    buyerNameMasked: '王**',
    createdAt: '2026-09-06T08:30:00Z',
  },
]

const reviewPage = (overrides: Partial<ItemReviewPage> = {}): ItemReviewPage => ({
  itemId: 'item_1',
  reviewCount: 2,
  positiveRate: '0.9600',
  page: 1,
  pageSize: 20,
  total: 2,
  items: REVIEW_ITEMS,
  ...overrides,
})

/** 契约允许「positiveRate 缺省」:对象上干脆没有这个键 */
const reviewPageWithoutRate = (): ItemReviewPage => ({
  itemId: 'item_1',
  reviewCount: 1,
  page: 1,
  pageSize: 20,
  total: 1,
  items: REVIEW_ITEMS.slice(0, 1),
})

/** 测试用的 props 契约(含四个事件监听器) */
const DetailBodyUnderTest = DetailBody as unknown as DefineComponent<{
  model: ItemDetailModel
  onPurchase?: () => void
  onSelectSku?: (skuId: string) => void
  onGoHome?: () => void
  onRetryMain?: () => void
  onRetrySku?: () => void
  onRetryReviews?: () => void
}>

interface SetupOptions {
  readonly detail?: ItemDetailResult
  readonly skus?: SkuList
  readonly reviews?: ItemReviewPage
  readonly query?: RawQuery
}

const setup = async (options: SetupOptions = {}) => {
  const navigateTo = vi.fn()
  const goHome = vi.fn()
  const controller = useItemDetail({
    fetchDetail: async () => options.detail ?? itemDetail(),
    fetchSkus: async () => options.skus ?? skuList(),
    fetchReviews: async () => options.reviews ?? reviewPage(),
    navigateTo,
    goHome,
  })
  await controller.load(options.query ?? { itemId: 'item_1' })

  const wrapper = mount(DetailBodyUnderTest, {
    props: {
      model: controller.model.value,
      onPurchase: () => controller.purchase(),
      onSelectSku: (skuId: string) => controller.selectSku(skuId),
      onGoHome: () => controller.goHome(),
      onRetryMain: () => controller.retryMain(),
      onRetrySku: () => controller.retrySku(),
      onRetryReviews: () => controller.retryReviews(),
    },
  })

  return { wrapper, controller, navigateTo, goHome }
}

const expectMissingRate = async (reviews: ItemReviewPage): Promise<void> => {
  const { wrapper } = await setup({ reviews })
  const rate = wrapper.find('[data-field="positive-rate"]')
  expect(rate.exists()).toBe(true)
  expect(rate.text()).toBe('暂无评分')
  expect(rate.text()).not.toContain('0')
}

describe('P-10 正评率缺省渲染「暂无评分」', () => {
  it('positiveRate 为 null → 暂无评分,不渲染 0', async () => {
    await expectMissingRate(reviewPage({ positiveRate: null as unknown as string }))
  })

  it('positiveRate 为 undefined → 暂无评分,不渲染 0', async () => {
    await expectMissingRate(reviewPage({ positiveRate: undefined }))
  })

  it('positiveRate 字段缺失 → 暂无评分,不渲染 0', async () => {
    await expectMissingRate(reviewPageWithoutRate())
  })
})

describe('P-10 正评率 0 是合法值', () => {
  it('positiveRate = 0.0000 → 渲染 0%,不渲染「暂无评分」', async () => {
    const { wrapper } = await setup({
      reviews: reviewPage({ reviewCount: 1, positiveRate: '0.0000', items: REVIEW_ITEMS.slice(0, 1) }),
    })
    const rate = wrapper.find('[data-field="positive-rate"]')
    expect(rate.text()).toBe('0%')
    expect(rate.text()).not.toContain('暂无评分')
  })
})

describe('P-10 全部售罄时购买入口不可点', () => {
  it('全 SKU available = false → 按钮 disabled,点击不触发 navigateTo', async () => {
    const { wrapper, navigateTo } = await setup({
      skus: skuList([
        sku('sku_1', '50kg/袋', '128.00', 0, false),
        sku('sku_2', '100kg/袋', '138.00', 0, false),
      ]),
    })

    const button = wrapper.find('[data-action="purchase"]')
    expect(button.exists()).toBe(true)
    expect(button.attributes('disabled')).toBeDefined()
    expect((button.element as HTMLButtonElement).disabled).toBe(true)
    expect(wrapper.find('[data-field="sold-out-hint"]').text()).toContain('全部规格已售罄')

    await button.trigger('click')
    expect(navigateTo).not.toHaveBeenCalled()
  })

  it('部分 SKU 可售 → 按钮可点,点击跳 P-12(对照用例)', async () => {
    const { wrapper, navigateTo } = await setup({
      skus: skuList([
        sku('sku_1', '50kg/袋', '128.00', 0, false),
        sku('sku_2', '100kg/袋', '138.00', 5, true),
      ]),
    })

    const button = wrapper.find('[data-action="purchase"]')
    expect((button.element as HTMLButtonElement).disabled).toBe(false)

    await button.trigger('click')
    expect(navigateTo).toHaveBeenCalledWith('/pages/order/confirm?itemId=item_1&skuId=sku_2')
  })

  it('不可售 SKU 呈不可选态,点击不改变已选规格', async () => {
    const { wrapper, controller } = await setup()
    const soldOut = wrapper.find('[data-sku-id="sku_3"]')
    expect((soldOut.element as HTMLButtonElement).disabled).toBe(true)
    expect(soldOut.attributes('data-available')).toBe('false')

    await soldOut.trigger('click')
    await flushPromises()
    await wrapper.setProps({ model: controller.model.value })

    expect(wrapper.find('[data-field="selected-price"]').text()).toBe('¥128.00')
  })
})

describe('P-10 SKU 选择', () => {
  it('切换 SKU 后库存与价格展示跟随', async () => {
    const { wrapper, controller } = await setup()
    expect(wrapper.find('[data-field="selected-price"]').text()).toBe('¥128.00')
    expect(wrapper.find('[data-field="selected-stock"]').text()).toBe('库存 12')

    await wrapper.findAll('.sku-chip')[1].trigger('click')
    await wrapper.setProps({ model: controller.model.value })

    expect(wrapper.find('[data-field="selected-price"]').text()).toBe('¥138.00')
    expect(wrapper.find('[data-field="selected-stock"]').text()).toBe('库存 3')
    expect(wrapper.find('.sku-chip--selected').attributes('data-sku-id')).toBe('sku_2')
  })
})

describe('P-10 评价摘要与列表', () => {
  it('摘要与列表分别渲染', async () => {
    const { wrapper } = await setup()
    expect(wrapper.find('[data-field="review-summary"]').exists()).toBe(true)
    expect(wrapper.find('[data-field="positive-rate"]').text()).toBe('96%')
    expect(wrapper.find('[data-field="review-count"]').text()).toBe('2 条评价')
    expect(wrapper.findAll('[data-field="review-item"]')).toHaveLength(2)
    expect(wrapper.text()).toContain('到货快，包装完好')
  })

  it('评价列表为空时呈 empty 态,摘要仍渲染', async () => {
    const { wrapper } = await setup({
      reviews: reviewPage({ reviewCount: 0, positiveRate: undefined, total: 0, items: [] }),
    })
    const section = wrapper.find('[data-section="reviews"]')
    expect(section.find('.data-state[data-state="empty"]').exists()).toBe(true)
    expect(section.find('[data-field="review-summary"]').exists()).toBe(true)
    expect(section.find('[data-field="positive-rate"]').text()).toBe('暂无评分')
    expect(section.find('[data-field="review-count"]').text()).toBe('0 条评价')
  })
})

describe('P-10 缺 itemId 的兜底', () => {
  it('缺参时渲染缺参面板而非白屏,返回首页可点', async () => {
    const { wrapper, goHome } = await setup({ query: {} })

    expect(wrapper.find('[data-state="missing-param"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('缺少商品参数')
    expect(wrapper.find('[data-section="main"]').exists()).toBe(false)

    await wrapper.find('.item-detail__missing-action').trigger('click')
    expect(goHome).toHaveBeenCalledTimes(1)
  })
})
