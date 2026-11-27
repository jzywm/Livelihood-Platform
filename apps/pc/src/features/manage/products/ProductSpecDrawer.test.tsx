/**
 * 商品详情抽屉用例(openspec 变更 add-manage-backoffice-pages · 任务 5.1;
 * design.md D8「规格经详情端点按需展示」)。
 *
 * 覆盖:
 * - 只有选中某件商品时才按 `itemId` 取详情,关闭态不发请求(传空串、查询层 enabled=false);
 * - 规格按详情返回值展示;详情没有 `spec` 时显示「规格未填写」,不显示空白;
 * - 库存恒为缺口标注「库存信息暂不可用（契约未提供）」;
 * - 详情请求失败时给错误标题与重试入口。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ApiError, toError, toLoading, toSuccess } from '@minsheng/api-client'
import type { RequestState } from '@minsheng/api-client'
import type { ProductDetail, ProductListItem } from './data'
import { useProductDetail } from './data'
import { PRODUCT_SPEC_MISSING, PRODUCT_STOCK_UNAVAILABLE } from './display'
import { ProductSpecDrawer } from './ProductSpecDrawer'

vi.mock('./data', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./data')>()
  return { ...actual, useProductDetail: vi.fn() }
})

const ITEM: ProductListItem = {
  itemId: 'item_20261123001',
  name: '有机复合肥',
  category: '农资',
  price: '168.50',
  unit: '袋',
  status: 'LISTED',
  createdAt: '2026-11-01T02:00:00Z',
}

function detailWithSpec(spec?: string): ProductDetail {
  return {
    item: {
      itemId: ITEM.itemId,
      name: ITEM.name,
      category: ITEM.category,
      price: ITEM.price,
      unit: ITEM.unit,
      status: ITEM.status,
      spec,
    },
  }
}

const retryMock = vi.fn()

function serve(state: RequestState<ProductDetail>): void {
  vi.mocked(useProductDetail).mockReturnValue({
    state,
    data: state.status === 'success' ? state.data : undefined,
    error: state.status === 'error' ? state.error : null,
    retry: retryMock,
  })
}

beforeEach(() => {
  vi.mocked(useProductDetail).mockReset()
  retryMock.mockReset()
})

afterEach(cleanup)

describe('商品详情抽屉', () => {
  it('展示详情里的规格,并明确标注库存不可用', () => {
    serve(toSuccess(detailWithSpec('50kg/袋')))
    render(<ProductSpecDrawer item={ITEM} onClose={vi.fn()} />)

    // 只有选中的商品号才进入详情查询(不是整页 / 逐行请求)
    expect(useProductDetail).toHaveBeenCalledWith(ITEM.itemId)
    expect(screen.getByTestId('product-spec-value').textContent).toBe('50kg/袋')
    expect(screen.getByTestId('product-stock-value').textContent).toBe(
      PRODUCT_STOCK_UNAVAILABLE,
    )
  })

  it('详情没有 spec 时显示「规格未填写」,不留空白', () => {
    serve(toSuccess(detailWithSpec(undefined)))
    render(<ProductSpecDrawer item={ITEM} onClose={vi.fn()} />)

    expect(screen.getByTestId('product-spec-value').textContent).toBe(PRODUCT_SPEC_MISSING)
  })

  it('关闭态只以空串调用详情查询(不按行预取),抽屉内容不挂载', () => {
    serve(toLoading<ProductDetail>())
    render(<ProductSpecDrawer item={null} onClose={vi.fn()} />)

    expect(useProductDetail).toHaveBeenCalledWith('')
    expect(screen.queryByTestId('product-spec-value')).toBeNull()
  })

  it('详情加载失败:给错误标题与重试入口', () => {
    serve(toError<ProductDetail>(new ApiError('商品详情加载失败', { kind: 'http' })))
    render(<ProductSpecDrawer item={ITEM} onClose={vi.fn()} />)

    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('规格加载失败')
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    expect(retryMock).toHaveBeenCalledTimes(1)
  })
})