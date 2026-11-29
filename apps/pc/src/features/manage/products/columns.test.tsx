/**
 * 商品列表列工厂用例(openspec 变更 add-manage-backoffice-pages · 任务 5.1)。
 *
 * 覆盖:列集合与契约字段一致、状态列走 shared 词表、**列表不设库存列**
 * (库存是规格级数据,逐行取 SKU 会造成 N+1,统一在详情抽屉展示)、
 * 操作列回调携带整条商品(页面据此按需请求详情与 SKU)。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ProductListItem } from './data'
import { createProductColumns } from './columns'

afterEach(cleanup)

const ITEM: ProductListItem = {
  itemId: 'item_20261123001',
  name: '有机复合肥',
  category: '农资',
  price: '168.50',
  unit: '袋',
  status: 'LISTED',
  createdAt: '2026-11-01T02:00:00Z',
}

const columns = createProductColumns(vi.fn())

/** 取某列的 render 结果并挂载,便于断言可见文案 */
function renderCell(key: string, item: ProductListItem = ITEM) {
  const column = columns.find((candidate) => candidate.key === key)
  if (column === undefined) throw new Error(`没有找到列：${key}`)
  return render(<>{column.render(item, 0)}</>)
}

describe('商品列表列', () => {
  it('列集合取契约字段:商品 / 品类 / 价格 / 单位 / 状态 / 创建时间 / 操作', () => {
    expect(columns.map((column) => column.key)).toEqual([
      'name',
      'category',
      'price',
      'unit',
      'status',
      'createdAt',
      'actions',
    ])
  })

  it('列表不设库存列:库存是规格级数据,逐行取 SKU 会变成 N+1,统一在详情抽屉展示', () => {
    // 列表契约 `ItemListItem` 没有库存字段;SKU 端点按 itemId 取全量,
    // 列里再放「库存」只能逐行请求或不实标注,两者都不可接受
    expect(columns.some((column) => column.key === 'stock')).toBe(false)
    expect(columns.some((column) => column.title === '库存')).toBe(false)
  })

  it('状态列按 shared 词表呈现中文', () => {
    renderCell('status')
    expect(screen.getByText('已上架')).toBeTruthy()
  })

  it('价格列走金额格式化(两位小数)', () => {
    renderCell('price')
    expect(screen.getByText('168.50')).toBeTruthy()
  })

  it('操作列「详情」回调携带整条商品,由页面按需请求规格与库存', () => {
    const onViewDetail = vi.fn()
    const actionColumn = createProductColumns(onViewDetail).find(
      (candidate) => candidate.key === 'actions',
    )
    if (actionColumn === undefined) throw new Error('没有操作列')

    render(<>{actionColumn.render(ITEM, 0)}</>)
    fireEvent.click(screen.getByRole('button', { name: '查看商品详情：有机复合肥' }))

    expect(onViewDetail).toHaveBeenCalledTimes(1)
    expect(onViewDetail).toHaveBeenCalledWith(ITEM)
  })
})