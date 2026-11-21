/**
 * prod(商品)联调 handler —— 服务无后端实现,按契约返结构合法响应(任务 5.2)。
 *
 * 覆盖:`services/prod/docs/openapi.yaml` 的全部查询端点
 * (商品列表 / 我的商品 / 商品详情 / 供应商主页 / 收藏 / 今日推荐)。
 * 今日推荐是首页 6 个数据接口之一(口径 C-08、依赖 P-10/P-12),故一并给结构合法数据。
 */
import { http } from 'msw'
import type { prod } from '@minsheng/api-client'
import { apiPattern } from '../env'
import { fail, ok } from '../envelope'
import { paginate } from '../paging'
import { applyScenario } from '../scenario'
import type { MockData } from '../types'

type Paths = prod.ContractPaths
type MarketPage = MockData<Paths, '/prod/items', 'get'>
type MineItemPage = MockData<Paths, '/prod/items/mine', 'get'>
type ItemDetailResult = MockData<Paths, '/prod/items/{itemId}', 'get'>
type SupplierProfileResult = MockData<Paths, '/prod/suppliers/{supplierId}', 'get'>
type FavoritePage = MockData<Paths, '/prod/favorites', 'get'>
type RecommendedPage = MockData<Paths, '/prod/items/recommended', 'get'>

type MarketItem = NonNullable<MarketPage['list']>[number]
type MineItem = NonNullable<MineItemPage['list']>[number]
type FavoriteItem = NonNullable<FavoritePage['list']>[number]
type RecommendedItem = NonNullable<RecommendedPage['list']>[number]

/** 商品编号:列表、详情、收藏共用,便于页面从列表进详情 */
const ITEM_ID = 'item_20260115001'

const items: MarketItem[] = [
  {
    itemId: ITEM_ID,
    name: '有机复合肥',
    category: '农资',
    price: '168.50',
    unit: '袋',
    supplierName: '张*农资',
    creditScore: 92,
    traceComplete: true,
    imageKeys: ['item/2026/01/10/001.jpg'],
  },
  {
    itemId: 'item_20260115002',
    name: '当季脐橙(礼盒)',
    category: '生鲜',
    price: '88.00',
    unit: '箱',
    supplierName: '王*果园',
    creditScore: 88,
    traceComplete: false,
    imageKeys: ['item/2026/01/15/002.jpg'],
  },
]

const itemDetail: ItemDetailResult = {
  item: {
    itemId: ITEM_ID,
    name: '有机复合肥',
    category: '农资',
    price: '168.50',
    unit: '袋',
    spec: '50kg/袋',
    images: ['item/2026/01/10/001.jpg'],
    batchId: 'bat_20260115001',
    traceCode: 'TRC20260115001',
    reportKeys: ['report/2026/01/10/001.pdf'],
    creditScore: 92,
    supplierId: 'sup_202601001',
    supplierName: '张*农资',
    status: 'LISTED',
    riskNotice: '本商品为农资,请按说明使用',
  },
  supplierProfile: {
    supplierId: 'sup_202601001',
    name: '张*农资',
    category: '农资',
    creditScore: 92,
    trusted: true,
    reviewRate: 0.96,
    redblackStatus: 'NONE',
    itemCount: 24,
  },
}

const supplierProfile: SupplierProfileResult = {
  supplierProfile: {
    supplierId: 'sup_202601001',
    name: '张*农资',
    category: '农资',
    creditScore: 92,
    trusted: true,
    reviewRate: 0.96,
    redblackStatus: 'NONE',
    itemCount: 24,
  },
  creditDims: [
    { name: '资质', weight: 0.5, score: 95 },
    { name: '履约', weight: 0.5, score: 89 },
  ],
  qualifications: [{ name: '农药经营许可证', no: 'NY20250001', validTo: '2028-12-31' }],
}

/** 经营端「我的商品」:契约带发布状态与创建时间,与市场列表(MarketItem)不同形 */
const mineItems: MineItem[] = [
  {
    itemId: ITEM_ID,
    name: '有机复合肥',
    category: '农资',
    price: '168.50',
    unit: '袋',
    status: 'LISTED',
    createdAt: '2026-01-10T02:00:00Z',
  },
  {
    itemId: 'item_20260115002',
    name: '当季脐橙(礼盒)',
    category: '生鲜',
    price: '88.00',
    unit: '箱',
    status: 'REVIEWING',
    createdAt: '2026-01-15T02:00:00Z',
  },
]

const favorites: FavoriteItem[] = [
  {
    favoriteId: 'fav_20260115001',
    targetType: 'ITEM',
    targetId: ITEM_ID,
    name: '有机复合肥',
    createdAt: '2026-01-15T03:00:00Z',
  },
  {
    favoriteId: 'fav_20260115002',
    targetType: 'SUPPLIER',
    targetId: 'sup_202601001',
    name: '张*农资',
    createdAt: '2026-01-15T03:05:00Z',
  },
]

const marketItems: RecommendedItem[] = [
  {
    itemId: ITEM_ID,
    name: '有机复合肥',
    category: '农资',
    price: '168.50',
    unit: '袋',
    supplierName: '张*农资',
    creditScore: 92,
    traceComplete: true,
    imageKeys: ['item/2026/01/10/001.jpg'],
  },
  {
    itemId: 'item_20260115003',
    name: '山地散养土鸡蛋',
    category: '生鲜',
    price: '45.00',
    unit: '盒',
    supplierName: '王*果园',
    creditScore: 88,
    traceComplete: true,
    imageKeys: ['item/2026/01/15/003.jpg'],
  },
]

export const prodHandlers = [
  http.get(apiPattern('/prod/items/recommended'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const page: RecommendedPage = paginate(marketItems, request)
    return ok(page)
  }),

  http.get(apiPattern('/prod/items/mine'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const page: MineItemPage = paginate(mineItems, request)
    return ok(page)
  }),

  http.get(apiPattern('/prod/items/:itemId'), async ({ params }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const { itemId } = params
    if (itemId !== ITEM_ID) return fail(3006, `商品不存在:${String(itemId)}`)
    return ok(itemDetail)
  }),

  http.get(apiPattern('/prod/items'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const page: MarketPage = paginate(items, request)
    return ok(page)
  }),

  http.get(apiPattern('/prod/suppliers/:supplierId'), async ({ params }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const { supplierId } = params
    if (supplierId !== 'sup_202601001') return fail(3006, `供应商不存在:${String(supplierId)}`)
    return ok(supplierProfile)
  }),

  http.get(apiPattern('/prod/favorites'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const page: FavoritePage = paginate(favorites, request)
    return ok(page)
  }),
]