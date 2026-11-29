/**
 * 商品列表列定义(openspec 变更 add-manage-backoffice-pages · 任务 5.1;
 * design.md D1「页面不直接写表格列数组,列由工厂产出」)。
 *
 * 字段一律取契约 `ItemListItem` 已有字段,不自造列:
 * - 商品 / 品类 / 价格 / 单位 / 状态 / 创建时间直接来自列表响应;
 * - 状态走 `createStatusColumn` + `packages/shared` 的 `prod` 域词表;
 * - **不设库存列**:库存属于规格级数据(`SkuView.stock` / `available`),只能经
 *   `GET /prod/items/{itemId}/skus` 按商品取;若逐行请求就是 N+1。故库存与规格一样
 *   统一在详情抽屉(`ProductSpecDrawer`)按 SKU 展示,列表只保留「详情」入口。
 * - 规格不在列表契约里,操作列只给「详情」入口,由页面按需调用详情 / SKU 端点读取。
 */
import {
  createActionColumn,
  createAmountColumn,
  createDateColumn,
  createStatusColumn,
  createTextColumn,
} from '@minsheng/ui'
import type { DataColumn } from '@minsheng/ui'
import type { ProductListItem } from './data'

/**
 * 生成商品列表列。
 *
 * @param onViewDetail 打开某件商品的详情(页面据此按需请求 `getItems` / `getItemsSkus`
 *   读取规格与库存)
 */
export function createProductColumns(
  onViewDetail: (item: ProductListItem) => void,
): DataColumn<ProductListItem>[] {
  return [
    createTextColumn<ProductListItem>({
      key: 'name',
      title: '商品',
      getValue: (item) => item.name,
    }),
    createTextColumn<ProductListItem>({
      key: 'category',
      title: '品类',
      getValue: (item) => item.category,
    }),
    createAmountColumn<ProductListItem>({
      key: 'price',
      title: '价格（元）',
      getValue: (item) => item.price,
    }),
    createTextColumn<ProductListItem>({
      key: 'unit',
      title: '单位',
      getValue: (item) => item.unit,
    }),
    createStatusColumn<ProductListItem>({
      key: 'status',
      title: '状态',
      domain: 'prod',
      getValue: (item) => item.status,
    }),
    createDateColumn<ProductListItem>({
      key: 'createdAt',
      title: '创建时间',
      getValue: (item) => item.createdAt,
    }),
    createActionColumn<ProductListItem>({
      key: 'actions',
      title: '操作',
      width: 96,
      render: (item) => (
        <button
          type="button"
          aria-label={`查看商品详情：${item.name}`}
          onClick={() => onViewDetail(item)}
        >
          详情
        </button>
      ),
    }),
  ]
}