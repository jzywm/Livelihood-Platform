/**
 * 经营端「商品上架管理」开发态假数据 handler(openspec 变更 add-manage-backoffice-pages ·
 * 任务 5.1 + G2 补齐规格列表端点;design.md D2「开发态分支由 MSW 承接」)。
 *
 * 承接页面真正使用的四个端点:
 * - `GET /prod/items/mine`(PROD-2 我的商品列表,支持 `status` 筛选);
 * - `GET /prod/items/{itemId}`(PROD-4 商品详情,商品级规格 `spec` 的来源);
 * - `GET /prod/items/{itemId}/skus`(PRD-4 规格列表,**不分页**:该商品全部 SKU);
 * - `POST /prod/items/{itemId}/delist`(PROD-2 主动下架,写操作)。
 *
 * **库存只在详情抽屉经 `/skus` 展示**:列表契约 `ItemListItem` 本来就没有库存字段(design.md D8),
 * 所以列表不加 `stock` / `sku`;库存在抽屉打开时由 `GET /prod/items/{itemId}/skus` 按 SKU 返回
 * (`SkuView{skuId,spec,price,stock,available}`,`available` 由服务端派生 = `stock > 0`)。
 * 样本同时含「售罄」(`stock: 0` / `available: false`)与「可售」(`stock > 0` / `available: true`)
 * 两类,页面的「售罄」标记因此可在本地被真实触发。
 *
 * 注册说明:本文件只导出 handler 数组,注册位置由 `apps/pc/src/mocks/handlers/index.ts`
 * 统一收口(见该文件「经营端六组 handler 的注册口径」):本组排在既有 `handlers/prod.ts`
 * 之前,否则 `GET /prod/items/mine` / `GET /prod/items/:itemId` 会被既有域 handler 先命中
 * (下架 POST 与规格列表不受影响,`prod.ts` 没有这两条)。组内顺序同样敏感:集合端点 `mine`
 * 必须在 `:itemId` 之前,更具体的 `:itemId/skus` 也放在 `:itemId` 之前(理由见该 handler 注释)。
 */
import { http } from 'msw'
import type { prod } from '@minsheng/api-client'
import { apiPattern } from '../env'
import { fail, ok } from '../envelope'
import { collection, paginate } from '../paging'
import { applyScenario } from '../scenario'
import type { MockData } from '../types'

type Paths = prod.ContractPaths
type MineItemPage = MockData<Paths, '/prod/items/mine', 'get'>
type MineItem = NonNullable<MineItemPage['list']>[number]
type ItemDetailResult = MockData<Paths, '/prod/items/{itemId}', 'get'>
type SkuListResult = MockData<Paths, '/prod/items/{itemId}/skus', 'get'>
/** 单条规格(契约 `SkuView`:skuId / spec / price / stock / available 五项,不多不少) */
type Sku = SkuListResult['skus'][number]
type DelistResult = MockData<Paths, '/prod/items/{itemId}/delist', 'post'>

/**
 * 三件商品覆盖契约三种状态(已上架 / 待审核 / 已下架),且规格齐全度不同:
 * 第二件的详情没有 `spec`,用来演示「规格未填写」而不显示空白。
 */
const items: MineItem[] = [
  {
    itemId: 'item_20261123001',
    name: '有机复合肥',
    category: '农资',
    price: '168.50',
    unit: '袋',
    status: 'LISTED',
    createdAt: '2026-11-01T02:00:00Z',
  },
  {
    itemId: 'item_20261123002',
    name: '当季脐橙（礼盒）',
    category: '生鲜',
    price: '88.00',
    unit: '箱',
    status: 'REVIEWING',
    createdAt: '2026-11-02T02:00:00Z',
  },
  {
    itemId: 'item_20261123003',
    name: '山地散养土鸡蛋',
    category: '生鲜',
    price: '45.00',
    unit: '盒',
    status: 'DELISTED',
    createdAt: '2026-11-03T02:00:00Z',
  },
]

/** 详情里的规格:第二件故意缺省,用于验证「规格未填写」 */
const SPEC_BY_ITEM_ID: Readonly<Record<string, string | undefined>> = {
  item_20261123001: '50kg/袋',
  item_20261123002: undefined,
  item_20261123003: '30 枚/盒',
}

/**
 * 构造一条规格:`available` 按契约「服务端派生(=`stock > 0`)」算出来,
 * 不在样本里逐个手写 —— 手写容易造出 `stock: 0, available: true` 这类自相矛盾的数据,
 * 而页面售罄判定只认 `available`,矛盾样本会让「售罄」永远演示不出来。
 */
const sku = (skuId: string, spec: string, price: string, stock: number): Sku => ({
  skuId,
  spec,
  price,
  stock,
  available: stock > 0,
})

/**
 * 每个商品的规格样本(`GET /prod/items/{itemId}/skus`,**不分页**:全量 `skus`)。
 *
 * 三件商品各覆盖一种情形:
 * - 001(在架):多规格,含一条 `stock: 0`(售罄)与两条可售 —— 抽屉里「售罄 / 可售」同屏对照;
 * - 002(待审核):商品级 `spec` 缺省,规格名按契约「无规格取空串」(`spec: ''`),页面显示「规格未填写」;
 * - 003(已下架):唯一规格也售罄 —— 库存与上架状态是两件事,样本不做耦合。
 */
const SKUS_BY_ITEM_ID: Readonly<Record<string, readonly Sku[] | undefined>> = {
  item_20261123001: [
    sku('sku_20261123001', '50kg/袋', '168.50', 120),
    sku('sku_20261123002', '25kg/袋', '92.00', 0),
    sku('sku_20261123003', '10kg/袋', '42.00', 8),
  ],
  item_20261123002: [sku('sku_20261123004', '', '88.00', 36)],
  item_20261123003: [sku('sku_20261123005', '30 枚/盒', '45.00', 0)],
}

/** 按列表条目拼出契约 `ItemDetailResult`(item + supplierProfile),字段不手写集合之外的内容 */
const toItemDetail = (item: MineItem): ItemDetailResult => ({
  item: {
    itemId: item.itemId,
    name: item.name,
    category: item.category,
    price: item.price,
    unit: item.unit,
    spec: SPEC_BY_ITEM_ID[item.itemId],
    status: item.status,
    supplierId: 'sup_202611001',
    supplierName: '张*农资',
  },
  supplierProfile: {
    supplierId: 'sup_202611001',
    name: '张*农资',
    category: '农资',
    creditScore: 92,
    trusted: true,
    reviewRate: 0.96,
    redblackStatus: 'NONE',
    itemCount: items.length,
  },
})

export const manageProductsHandlers = [
  // 顺序敏感:集合端点必须排在 `:itemId` 之前,否则 `/prod/items/mine` 会被当成商品号
  http.get(apiPattern('/prod/items/mine'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked

    const status = new URL(request.url).searchParams.get('status')
    const visible =
      status === null || status.trim() === ''
        ? items
        : items.filter((item) => item.status === status)

    const page: MineItemPage = paginate(visible, request)
    return ok(page)
  }),

  /**
   * 规格列表(PRD-4,不分页):详情抽屉打开时按商品请求,库存与规格价的唯一来源。
   *
   * 顺序:`/prod/items/:itemId/skus` 比 `/prod/items/:itemId` 更具体,先注册 —— MSW 的路径模式
   * 按整段匹配(`:itemId` 段不含 `/`),`:itemId` 本不会吃掉 `/skus` 子路径;前置只是让「具体在前」
   * 的读法不依赖匹配实现的细节,后续新增 `:itemId/*` 端点时也不会因调换顺序而误判。
   */
  http.get(apiPattern('/prod/items/:itemId/skus'), async ({ params }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked

    const { itemId } = params
    const item = items.find((candidate) => candidate.itemId === itemId)
    // 商品不存在 → 3006:与同文件 `GET /prod/items/:itemId` 同码(契约 SkuList 的 404 分支),不另编错误码
    if (item === undefined) return fail(3006, `商品不存在：${String(itemId)}`)

    const result: SkuListResult = {
      itemId: item.itemId,
      // `empty` 场景清空规格(与 paginate / collection 同口径);本端点不分页,故没有分页字段
      skus: collection(SKUS_BY_ITEM_ID[item.itemId] ?? []),
    }
    return ok(result)
  }),

  http.get(apiPattern('/prod/items/:itemId'), async ({ params }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked

    const { itemId } = params
    const item = items.find((candidate) => candidate.itemId === itemId)
    if (item === undefined) return fail(3006, `商品不存在：${String(itemId)}`)
    return ok(toItemDetail(item))
  }),

  http.post(apiPattern('/prod/items/:itemId/delist'), async ({ params }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked

    const { itemId } = params
    const index = items.findIndex((candidate) => candidate.itemId === itemId)
    if (index < 0) return fail(3006, `商品不存在：${String(itemId)}`)
    const current = items[index]
    // 状态机:已下架 / 强制下架重复操作 → 3007(与契约一致)
    if (current.status === 'DELISTED' || current.status === 'FORCE_DELISTED') {
      return fail(3007, '状态不允许该操作')
    }

    items[index] = { ...current, status: 'DELISTED' }
    const result: DelistResult = {
      itemId: current.itemId,
      status: 'DELISTED',
      delistedAt: new Date().toISOString(),
    }
    return ok(result)
  }),
]