import { describe, expect, it, vi } from 'vitest'
import type { ItemDetailResult, ItemReviewPage, SkuList, SkuView } from './data'
import { useItemDetail } from './use-item-detail'
import type { ItemDetailPageDeps } from './use-item-detail'

/**
 * P-10 取数 / 分态 / 交互状态机单测(任务 2.8)。
 *
 * R9:本机未起后端,「点验」用本文件的等价单测覆盖:
 * - 正评率缺省 / 0 的 DOM 断言在 `detail-body.spec.ts`;
 * - 本文件断言三个数据块独立装载、可售判定用服务端派生 `available`、
 *   全售罄时 `purchase()` 不调用 `navigateTo`(无跳转副作用)。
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

/** sku_1 / sku_2 可售,sku_3 被服务端标记不可售 */
const defaultSkus = (): SkuView[] => [
  sku('sku_1', '50kg/袋', '128.00', 12, true),
  sku('sku_2', '100kg/袋', '138.00', 3, true),
  sku('sku_3', '200kg/袋', '148.00', 0, false),
]

const skuList = (skus: SkuView[] = defaultSkus()): SkuList => ({ itemId: 'item_1', skus })

const reviewPage = (overrides: Partial<ItemReviewPage> = {}): ItemReviewPage => ({
  itemId: 'item_1',
  reviewCount: 2,
  positiveRate: '0.9600',
  page: 1,
  pageSize: 20,
  total: 2,
  items: [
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
  ],
  ...overrides,
})

const createController = (overrides: Partial<ItemDetailPageDeps> = {}) => {
  const fetchDetail = vi.fn(async () => itemDetail())
  const fetchSkus = vi.fn(async () => skuList())
  const fetchReviews = vi.fn(async () => reviewPage())
  const navigateTo = vi.fn()
  const goHome = vi.fn()
  const controller = useItemDetail({
    fetchDetail,
    fetchSkus,
    fetchReviews,
    navigateTo,
    goHome,
    ...overrides,
  })
  return { controller, fetchDetail, fetchSkus, fetchReviews, navigateTo, goHome }
}

describe('P-10 三个数据块独立装载', () => {
  it('一次 query 驱动三个接口,itemId 原样传入,skuId 只用于预选', async () => {
    const { controller, fetchDetail, fetchSkus, fetchReviews } = createController()

    await controller.load({ itemId: 'item_1', skuId: 'sku_2' })

    expect(fetchDetail).toHaveBeenCalledWith('item_1')
    expect(fetchSkus).toHaveBeenCalledWith('item_1')
    expect(fetchReviews).toHaveBeenCalledWith('item_1')
    expect(controller.model.value.mainState).toBe('ready')
    expect(controller.model.value.skuState).toBe('ready')
    expect(controller.model.value.reviewState).toBe('ready')
    expect(controller.model.value.selectedSkuId).toBe('sku_2')
    expect(controller.model.value.selectedSku?.priceText).toBe('¥138.00')
    expect(controller.model.value.selectedSku?.stockText).toBe('库存 3')
  })

  it('主信息失败不拖累 SKU 与评价区', async () => {
    const { controller } = createController({
      fetchDetail: vi.fn(async () => {
        throw new Error('detail down')
      }),
    })

    await controller.load({ itemId: 'item_1' })

    const model = controller.model.value
    expect(model.mainState).toBe('error')
    expect(model.mainErrorMessage).not.toBeNull()
    expect(model.skuState).toBe('ready')
    expect(model.reviewState).toBe('ready')
    expect(model.canPurchase).toBe(true)
  })

  it('SKU 失败不拖累主信息与评价区', async () => {
    const { controller } = createController({
      fetchSkus: vi.fn(async () => {
        throw new Error('skus down')
      }),
    })

    await controller.load({ itemId: 'item_1' })

    const model = controller.model.value
    expect(model.skuState).toBe('error')
    expect(model.skuErrorMessage).not.toBeNull()
    expect(model.mainState).toBe('ready')
    expect(model.reviewState).toBe('ready')
    expect(model.canPurchase).toBe(false)
  })

  it('评价失败不拖累主信息与 SKU 区', async () => {
    const { controller } = createController({
      fetchReviews: vi.fn(async () => {
        throw new Error('reviews down')
      }),
    })

    await controller.load({ itemId: 'item_1' })

    const model = controller.model.value
    expect(model.reviewState).toBe('error')
    expect(model.reviewErrorMessage).not.toBeNull()
    expect(model.reviewSummary).toBeNull()
    expect(model.mainState).toBe('ready')
    expect(model.skuState).toBe('ready')
    expect(model.canPurchase).toBe(true)
  })

  it('重试只重载本区,不重复请求其它区', async () => {
    const { controller, fetchDetail, fetchSkus, fetchReviews } = createController()
    await controller.load({ itemId: 'item_1' })
    await controller.retrySku()

    expect(fetchSkus).toHaveBeenCalledTimes(2)
    expect(fetchDetail).toHaveBeenCalledTimes(1)
    expect(fetchReviews).toHaveBeenCalledTimes(1)
  })

  it('主信息为空聚合(无 item)时呈空态,其余区照常', async () => {
    const { controller } = createController({ fetchDetail: vi.fn(async () => ({})) })
    await controller.load({ itemId: 'item_1' })

    expect(controller.model.value.mainState).toBe('empty')
    expect(controller.model.value.skuState).toBe('ready')
    expect(controller.model.value.reviewState).toBe('ready')
  })
})

describe('P-10 缺参兜底', () => {
  it('缺 itemId 不发请求、状态置空、购买无副作用,且可返回首页', async () => {
    const { controller, fetchDetail, fetchSkus, fetchReviews, navigateTo, goHome } =
      createController()

    await controller.load({})

    expect(fetchDetail).not.toHaveBeenCalled()
    expect(fetchSkus).not.toHaveBeenCalled()
    expect(fetchReviews).not.toHaveBeenCalled()
    expect(controller.model.value.missingParam).toBe(true)
    expect(controller.model.value.itemId).toBeNull()
    expect(controller.model.value.mainState).toBe('empty')
    expect(controller.model.value.skuState).toBe('empty')
    expect(controller.model.value.reviewState).toBe('empty')

    controller.purchase()
    expect(navigateTo).not.toHaveBeenCalled()

    controller.goHome()
    expect(goHome).toHaveBeenCalledTimes(1)
  })
})

describe('P-10 可售状态取服务端派生标记', () => {
  it('stock = 0 但 available = true 时仍可购买(不按 stock 重算)', async () => {
    const { controller, navigateTo } = createController({
      fetchSkus: vi.fn(async () => skuList([sku('sku_1', 'A', '128.00', 0, true)])),
    })
    await controller.load({ itemId: 'item_1' })

    expect(controller.model.value.selectedSku?.available).toBe(true)
    expect(controller.model.value.allSoldOut).toBe(false)
    expect(controller.model.value.canPurchase).toBe(true)

    controller.purchase()
    expect(navigateTo).toHaveBeenCalledWith('/pages/order/confirm?itemId=item_1&skuId=sku_1')
  })

  it('stock > 0 但 available = false 时按售罄处理,购买无跳转', async () => {
    const { controller, navigateTo } = createController({
      fetchSkus: vi.fn(async () => skuList([sku('sku_1', 'A', '128.00', 99, false)])),
    })
    await controller.load({ itemId: 'item_1' })

    expect(controller.model.value.selectedSku?.available).toBe(false)
    expect(controller.model.value.allSoldOut).toBe(true)
    expect(controller.model.value.canPurchase).toBe(false)

    controller.purchase()
    expect(navigateTo).not.toHaveBeenCalled()
  })

  it('全部 SKU 不可售:allSoldOut 为真,购买入口不可点', async () => {
    const { controller, navigateTo } = createController({
      fetchSkus: vi.fn(async () =>
        skuList([
          sku('sku_1', 'A', '128.00', 0, false),
          sku('sku_2', 'B', '138.00', 0, false),
        ]),
      ),
    })
    await controller.load({ itemId: 'item_1' })

    expect(controller.model.value.allSoldOut).toBe(true)
    expect(controller.model.value.canPurchase).toBe(false)
    controller.purchase()
    expect(navigateTo).not.toHaveBeenCalled()
  })

  it('部分 SKU 可售:默认选中可售规格,购买入口可点并跳 P-12', async () => {
    const { controller, navigateTo } = createController({
      fetchSkus: vi.fn(async () =>
        skuList([sku('sku_1', 'A', '128.00', 0, false), sku('sku_2', 'B', '138.00', 5, true)]),
      ),
    })
    await controller.load({ itemId: 'item_1' })

    expect(controller.model.value.allSoldOut).toBe(false)
    expect(controller.model.value.selectedSkuId).toBe('sku_2')
    expect(controller.model.value.canPurchase).toBe(true)

    controller.purchase()
    expect(navigateTo).toHaveBeenCalledWith('/pages/order/confirm?itemId=item_1&skuId=sku_2')
  })

  it('SKU 列表为空时为空态,购买入口不可用', async () => {
    const { controller } = createController({
      fetchSkus: vi.fn(async () => ({ itemId: 'item_1', skus: [] })),
    })
    await controller.load({ itemId: 'item_1' })

    expect(controller.model.value.skuState).toBe('empty')
    expect(controller.model.value.canPurchase).toBe(false)
  })
})

describe('P-10 SKU 选择', () => {
  it('切换可售 SKU 后价格与库存跟随;不可售或未知 SKU 不可选', async () => {
    const { controller } = createController()
    await controller.load({ itemId: 'item_1' })

    expect(controller.model.value.selectedSkuId).toBe('sku_1')

    controller.selectSku('sku_2')
    expect(controller.model.value.selectedSkuId).toBe('sku_2')
    expect(controller.model.value.selectedSku?.priceText).toBe('¥138.00')
    expect(controller.model.value.selectedSku?.stockText).toBe('库存 3')

    controller.selectSku('sku_3')
    expect(controller.model.value.selectedSkuId).toBe('sku_2')
    controller.selectSku('sku_missing')
    expect(controller.model.value.selectedSkuId).toBe('sku_2')
  })
})

describe('P-10 评价摘要与列表', () => {
  it('摘要与列表分别产出;列表为空时状态为 empty,摘要仍保留', async () => {
    const { controller } = createController({
      fetchReviews: vi.fn(async () =>
        reviewPage({ reviewCount: 0, positiveRate: undefined, total: 0, items: [] }),
      ),
    })
    await controller.load({ itemId: 'item_1' })

    expect(controller.model.value.reviewState).toBe('empty')
    expect(controller.model.value.reviewSummary?.positiveRateText).toBe('暂无评分')
    expect(controller.model.value.reviewSummary?.countText).toBe('0 条评价')
    expect(controller.model.value.reviews).toHaveLength(0)
  })

  it('评价列表就绪时逐条产出摘要字段', async () => {
    const { controller } = createController()
    await controller.load({ itemId: 'item_1' })

    expect(controller.model.value.reviewSummary?.countText).toBe('2 条评价')
    expect(controller.model.value.reviews.map((item) => item.reviewId)).toEqual(['rv_1', 'rv_2'])
  })
})
