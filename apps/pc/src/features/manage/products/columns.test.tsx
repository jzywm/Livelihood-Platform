/**
 * 商品列表列工厂用例(openspec 变更 add-manage-backoffice-pages · 任务 5.1)。
 *
 * 覆盖:列集合与契约字段一致、状态列走 shared 词表、库存列是缺口标注(不是数值)、
 * 操作列回调携带整条商品(页面据此按需请求详情读规格)。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ProductListItem } from './data'
import { PRODUCT_STOCK_UNAVAILABLE } from './display'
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
  it('列集合取契约字段:商品 / 品类 / 价格 / 单位 / 状态 / 库存 / 创建时间 / 操作', () => {
    expect(columns.map((column) => column.key)).toEqual([
      'name',
      'category',
      'price',
      'unit',
      'status',
      'stock',
      'createdAt',
      'actions',
    ])
  })

  it('状态列按 shared 词表呈现中文', () => {
    renderCell('status')
    expect(screen.getByText('已上架')).toBeTruthy()
  })

  it('库存列是缺口标注:没有库存字段时明确写不可用,不是空白也不是 0', () => {
    const { container } = renderCell('stock')
    expect(container.textContent).toBe(PRODUCT_STOCK_UNAVAILABLE)
    expect(container.textContent).not.toBe('')
    expect(container.textContent).not.toBe('0')
  })

  it('价格列走金额格式化(两位小数)', () => {
    renderCell('price')
    expect(screen.getByText('168.50')).toBeTruthy()
  })

  it('操作列「详情」回调携带整条商品,由页面按需请求规格', () => {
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