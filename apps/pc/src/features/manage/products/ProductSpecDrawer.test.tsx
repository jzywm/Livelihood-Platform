/**
 * 商品详情抽屉用例(openspec 变更 add-manage-backoffice-pages · 任务 5.1;
 * design.md D8「规格经详情端点按需展示」)。
 *
 * 覆盖:
 * - 只有选中某件商品时才按 `itemId` 取详情与 SKU,关闭态两个查询都收到空串(enabled=false),
 *   列表渲染期间不发任何逐行请求;
 * - 规格按详情返回值展示;详情没有 `spec` 时显示「规格未填写」,不显示空白;
 * - **spec Scenario「库存为 0 可辨识」**:SKU `stock:0, available:false` 渲染出「售罄」,
 *   断言为具体文案;`stock` 数字照实展示(0 / 非 0),非售罄 SKU 不显示「售罄」;
 * - 多 SKU 逐条渲染;空 `skus` 数组显示「该商品暂无规格」,不留空白;
 * - 售罄判定以服务端 `available` 为准:`available:true` + `stock:0` 的矛盾数据不算售罄;
 * - SKU 请求失败时给错误标题与重试入口。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { ApiError, toError, toLoading, toSuccess } from '@minsheng/api-client'
import type { RequestState } from '@minsheng/api-client'
import type { ProductDetail, ProductListItem, ProductSku, ProductSkuList } from './data'
import { useProductDetail, useProductSkus } from './data'
import {
  PRODUCT_AVAILABLE,
  PRODUCT_SKU_EMPTY,
  PRODUCT_SOLD_OUT,
  PRODUCT_SPEC_MISSING,
} from './display'
import { ProductSpecDrawer } from './ProductSpecDrawer'

vi.mock('./data', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./data')>()
  return { ...actual, useProductDetail: vi.fn(), useProductSkus: vi.fn() }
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

/** 契约 `SkuView` 工厂:字段逐字对齐,未给的取可售默认值 */
function makeSku(overrides: Partial<ProductSku> = {}): ProductSku {
  return {
    skuId: 'sku_20261123001',
    spec: '50kg/袋',
    price: '128.00',
    stock: 120,
    available: true,
    ...overrides,
  }
}

function skuList(skus: ProductSku[]): ProductSkuList {
  return { itemId: ITEM.itemId, skus }
}

const detailRetry = vi.fn()
const skuRetry = vi.fn()

function serveDetail(state: RequestState<ProductDetail>): void {
  vi.mocked(useProductDetail).mockReturnValue({
    state,
    data: state.status === 'success' ? state.data : undefined,
    error: state.status === 'error' ? state.error : null,
    retry: detailRetry,
  })
}

function serveSkus(state: RequestState<ProductSkuList>): void {
  vi.mocked(useProductSkus).mockReturnValue({
    state,
    data: state.status === 'success' ? state.data : undefined,
    error: state.status === 'error' ? state.error : null,
    retry: skuRetry,
  })
}

beforeEach(() => {
  vi.mocked(useProductDetail).mockReset()
  vi.mocked(useProductSkus).mockReset()
  detailRetry.mockReset()
  skuRetry.mockReset()
})

afterEach(cleanup)

describe('商品详情抽屉 · 规格', () => {
  it('展示详情里的规格,并逐条展示 SKU 的规格 / 价格 / 库存数字', () => {
    serveDetail(toSuccess(detailWithSpec('50kg/袋')))
    serveSkus(toSuccess(skuList([makeSku({ spec: '50kg/袋', price: '128.00', stock: 120 })])))
    render(<ProductSpecDrawer item={ITEM} onClose={vi.fn()} />)

    // 只有选中的商品号才进入详情 / SKU 查询(不是整页 / 逐行请求)
    expect(useProductDetail).toHaveBeenCalledWith(ITEM.itemId)
    expect(useProductSkus).toHaveBeenCalledWith(ITEM.itemId)
    expect(screen.getByTestId('product-spec-value').textContent).toBe('50kg/袋')

    const row = screen.getByTestId('product-sku-row')
    expect(within(row).getByTestId('product-sku-spec').textContent).toBe('50kg/袋')
    expect(within(row).getByTestId('product-sku-price').textContent).toBe('128.00')
    expect(within(row).getByTestId('product-sku-stock').textContent).toBe('120')
    // 非零库存且可售:状态列显示「可售」,不出现售罄标记
    expect(within(row).queryByTestId('product-sku-sold-out')).toBeNull()
    expect(within(row).getByTestId('product-sku-available').textContent).toBe(PRODUCT_AVAILABLE)
    expect(within(row).getByTestId('product-sku-availability').textContent).not.toBe('')
  })

  it('详情没有 spec 时显示「规格未填写」,不留空白', () => {
    serveDetail(toSuccess(detailWithSpec(undefined)))
    serveSkus(toSuccess(skuList([])))
    render(<ProductSpecDrawer item={ITEM} onClose={vi.fn()} />)

    expect(screen.getByTestId('product-spec-value').textContent).toBe(PRODUCT_SPEC_MISSING)
  })
})

describe('库存为 0 可辨识(spec Scenario)', () => {
  it('stock:0 且 available:false 的 SKU 渲染出「售罄」,不是空白', () => {
    serveDetail(toSuccess(detailWithSpec('50kg/袋')))
    serveSkus(toSuccess(skuList([makeSku({ stock: 0, available: false })])))
    render(<ProductSpecDrawer item={ITEM} onClose={vi.fn()} />)

    const row = screen.getByTestId('product-sku-row')
    // 库存数字照实为 0(不被空白吞掉)
    expect(within(row).getByTestId('product-sku-stock').textContent).toBe('0')

    const soldOut = within(row).getByTestId('product-sku-sold-out')
    expect(soldOut.textContent).toBe(PRODUCT_SOLD_OUT)
    expect(soldOut.textContent).toBe('售罄')
    expect(soldOut.textContent).not.toBe('')
    expect(row.getAttribute('data-sold-out')).toBe('true')
  })

  it('非零库存的 SKU 显示数字且不出现「售罄」', () => {
    serveDetail(toSuccess(detailWithSpec('50kg/袋')))
    serveSkus(toSuccess(skuList([makeSku({ stock: 8, available: true })])))
    render(<ProductSpecDrawer item={ITEM} onClose={vi.fn()} />)

    const row = screen.getByTestId('product-sku-row')
    expect(within(row).getByTestId('product-sku-stock').textContent).toBe('8')
    expect(within(row).queryByText(PRODUCT_SOLD_OUT)).toBeNull()
    expect(row.getAttribute('data-sold-out')).toBe('false')
    // 可售 SKU 的状态列不留空:与「售罄」同一位置显示「可售」
    expect(within(row).getByTestId('product-sku-available').textContent).toBe('可售')
    expect(within(row).getByTestId('product-sku-availability').textContent).toBe(
      PRODUCT_AVAILABLE,
    )
  })

  it('int32 上限库存(stock:2147483647)照常渲染数字,不判售罄、不溢出', () => {
    serveDetail(toSuccess(detailWithSpec('50kg/袋')))
    serveSkus(toSuccess(skuList([makeSku({ stock: 2147483647, available: true })])))
    render(<ProductSpecDrawer item={ITEM} onClose={vi.fn()} />)

    const row = screen.getByTestId('product-sku-row')
    // 契约 stock 为 int32,上限值必须原样呈现(不能科学计数法 / 溢出 / 格式化错)
    expect(within(row).getByTestId('product-sku-stock').textContent).toBe('2147483647')
    expect(within(row).queryByText(PRODUCT_SOLD_OUT)).toBeNull()
    expect(row.getAttribute('data-sold-out')).toBe('false')
    expect(within(row).getByTestId('product-sku-available').textContent).toBe('可售')
  })

  it('契约矛盾数据 available:false 且 stock:50 → 仍判售罄,并如实显示 50', () => {
    serveDetail(toSuccess(detailWithSpec('50kg/袋')))
    serveSkus(toSuccess(skuList([makeSku({ stock: 50, available: false })])))
    render(<ProductSpecDrawer item={ITEM} onClose={vi.fn()} />)

    const row = screen.getByTestId('product-sku-row')
    // R-4:售罄只认 available,前端不用 stock 改判;库存数字仍照契约呈现
    expect(within(row).getByTestId('product-sku-stock').textContent).toBe('50')
    const soldOut = within(row).getByTestId('product-sku-sold-out')
    expect(soldOut.textContent).toBe(PRODUCT_SOLD_OUT)
    expect(soldOut.textContent).toBe('售罄')
    expect(within(row).queryByTestId('product-sku-available')).toBeNull()
    expect(row.getAttribute('data-sold-out')).toBe('true')
  })

  it('售罄以服务端 available 为准:available:true 且 stock:0 的矛盾数据不判售罄', () => {
    serveDetail(toSuccess(detailWithSpec('50kg/袋')))
    serveSkus(toSuccess(skuList([makeSku({ stock: 0, available: true })])))
    render(<ProductSpecDrawer item={ITEM} onClose={vi.fn()} />)

    const row = screen.getByTestId('product-sku-row')
    expect(within(row).getByTestId('product-sku-stock').textContent).toBe('0')
    // 契约明示 available 由服务端派生,前端 MUST NOT 用 stock 自行改判
    expect(within(row).queryByTestId('product-sku-sold-out')).toBeNull()
    expect(row.getAttribute('data-sold-out')).toBe('false')
  })

  it('多 SKU 时逐条渲染,各自独立判定售罄', () => {
    serveDetail(toSuccess(detailWithSpec('50kg/袋')))
    serveSkus(
      toSuccess(
        skuList([
          makeSku({ skuId: 'sku_a', spec: '10kg/袋', price: '30.00', stock: 0, available: false }),
          makeSku({ skuId: 'sku_b', spec: '50kg/袋', price: '128.00', stock: 120, available: true }),
        ]),
      ),
    )
    render(<ProductSpecDrawer item={ITEM} onClose={vi.fn()} />)

    const rows = screen.getAllByTestId('product-sku-row')
    expect(rows).toHaveLength(2)
    expect(rows.map((row) => row.getAttribute('data-sku-id'))).toEqual(['sku_a', 'sku_b'])
    expect(within(rows[0] as HTMLElement).getByTestId('product-sku-spec').textContent).toBe(
      '10kg/袋',
    )
    expect(
      within(rows[0] as HTMLElement).getByTestId('product-sku-sold-out').textContent,
    ).toBe('售罄')
    expect(within(rows[0] as HTMLElement).getByTestId('product-sku-stock').textContent).toBe('0')

    expect(within(rows[1] as HTMLElement).getByTestId('product-sku-spec').textContent).toBe(
      '50kg/袋',
    )
    expect(within(rows[1] as HTMLElement).queryByTestId('product-sku-sold-out')).toBeNull()
    expect(within(rows[1] as HTMLElement).getByTestId('product-sku-stock').textContent).toBe(
      '120',
    )
  })

  it('skus 为空数组时显示「该商品暂无规格」,不留空白', () => {
    serveDetail(toSuccess(detailWithSpec('50kg/袋')))
    serveSkus(toSuccess(skuList([])))
    render(<ProductSpecDrawer item={ITEM} onClose={vi.fn()} />)

    const empty = screen.getByTestId('product-sku-empty')
    expect(empty.textContent).toBe(PRODUCT_SKU_EMPTY)
    expect(empty.textContent).toBe('该商品暂无规格')
    expect(empty.textContent).not.toBe('')
    expect(screen.queryByTestId('product-sku-row')).toBeNull()
  })
})

describe('按需取数与错误态', () => {
  it('关闭态两个查询都只收到空串(不按行预取),抽屉内容不挂载', () => {
    serveDetail(toLoading<ProductDetail>())
    serveSkus(toLoading<ProductSkuList>())
    render(<ProductSpecDrawer item={null} onClose={vi.fn()} />)

    expect(useProductDetail).toHaveBeenCalledWith('')
    expect(useProductSkus).toHaveBeenCalledWith('')
    expect(screen.queryByTestId('product-spec-value')).toBeNull()
    expect(screen.queryByTestId('product-sku-row')).toBeNull()
  })

  it('SKU 加载失败:给错误标题与重试入口', () => {
    serveDetail(toSuccess(detailWithSpec('50kg/袋')))
    serveSkus(toError<ProductSkuList>(new ApiError('规格列表加载失败', { kind: 'http' })))
    render(<ProductSpecDrawer item={ITEM} onClose={vi.fn()} />)

    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('规格加载失败')
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    expect(skuRetry).toHaveBeenCalledTimes(1)
    expect(detailRetry).not.toHaveBeenCalled()
  })

  it('详情端点失败:抽屉呈现错误态与重试入口,SKU 区不受影响', () => {
    serveDetail(toError<ProductDetail>(new ApiError('商品详情加载失败', { kind: 'http' })))
    serveSkus(toSuccess(skuList([makeSku({ stock: 0, available: false })])))
    render(<ProductSpecDrawer item={ITEM} onClose={vi.fn()} />)

    const region = screen.getByTestId('product-spec')
    expect(region.dataset.state).toBe('error')
    expect(within(region).getByRole('heading', { level: 3 }).textContent).toBe('规格加载失败')
    expect(within(region).getByText('商品详情加载失败')).toBeTruthy()

    fireEvent.click(within(region).getByRole('button', { name: '重试' }))
    expect(detailRetry).toHaveBeenCalledTimes(1)
    expect(skuRetry).not.toHaveBeenCalled()

    // 详情失败不吞 SKU:库存与售罄仍按 SKU 数据呈现
    const row = screen.getByTestId('product-sku-row')
    expect(within(row).getByTestId('product-sku-stock').textContent).toBe('0')
    expect(within(row).getByTestId('product-sku-sold-out').textContent).toBe('售罄')
  })
})