/**
 * 经营端「商品上架管理」开发态假数据 handler(openspec 变更 add-manage-backoffice-pages ·
 * 任务 5.1;design.md D2「开发态分支由 MSW 承接」)。
 *
 * 只承接页面真正使用的三个端点:
 * - `GET /prod/items/mine`(PROD-2 我的商品列表,支持 `status` 筛选);
 * - `GET /prod/items/{itemId}`(PROD-4 商品详情,规格 `spec` 的唯一来源);
 * - `POST /prod/items/{itemId}/delist`(PROD-2 主动下架,写操作)。
 *
 * **不伪造库存**:契约的列表与详情都没有库存字段(design.md D8),这里也不加 `stock` / `sku`,
 * 页面据缺失字段明确标注「库存信息暂不可用（契约未提供）」。
 *
 * 注册说明:本文件只导出 handler 数组;`apps/pc/src/mocks/handlers/index.ts` 与既有
 * `handlers/prod.ts` 都不在本组写域。注意注册顺序:既有 `prod.ts` 已注册
 * `GET /prod/items/mine` 与 `GET /prod/items/:itemId`,若本组 handler 追加在其后,
 * 列表 / 详情会被既有 handler 先命中(下架 POST 不受影响)。该注册收口记入交付 NEEDS。
 */
import { http } from 'msw'
import type { prod } from '@minsheng/api-client'
import { apiPattern } from '../env'
import { fail, ok } from '../envelope'
import { paginate } from '../paging'
import { applyScenario } from '../scenario'
import type { MockData } from '../types'

type Paths = prod.ContractPaths
type MineItemPage = MockData<Paths, '/prod/items/mine', 'get'>
type MineItem = NonNullable<MineItemPage['list']>[number]
type ItemDetailResult = MockData<Paths, '/prod/items/{itemId}', 'get'>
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