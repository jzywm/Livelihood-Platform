/**
 * 商品列表列定义(openspec 变更 add-manage-backoffice-pages · 任务 5.1;
 * design.md D1「页面不直接写表格列数组,列由工厂产出」)。
 *
 * 字段一律取契约 `ItemListItem` 已有字段,不自造列:
 * - 商品 / 品类 / 价格 / 单位 / 状态 / 创建时间直接来自列表响应;
 * - 状态走 `createStatusColumn` + `packages/shared` 的 `prod` 域词表;
 * - 库存列是**缺口标注**而非数值:PROD 契约没有库存字段(design.md D8),
 *   固定呈现 `PRODUCT_STOCK_UNAVAILABLE`,不留空白、不显示 0;
 * - 规格不在列表契约里,操作列只给「详情」入口,由页面按需调用详情端点
 *   (`getItems`)读取规格,不在列渲染里逐行发请求。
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
import { PRODUCT_STOCK_UNAVAILABLE } from './display'

/**
 * 生成商品列表列。
 *
 * @param onViewDetail 打开某件商品的详情(页面据此按需请求 `getItems` 读取规格)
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
    createTextColumn<ProductListItem>({
      key: 'stock',
      title: '库存',
      // 缺口标注:契约没有库存字段,不伪造数值、不显示空白(D8)
      getValue: () => PRODUCT_STOCK_UNAVAILABLE,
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