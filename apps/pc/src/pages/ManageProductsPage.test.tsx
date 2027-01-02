/**
 * M-22 商品上架管理页用例(openspec 变更 add-manage-backoffice-pages · 任务 5.1)。
 *
 * 覆盖:
 * - 列表:唯一 h1、状态筛选取契约 `ItemStatus`、页码归 1、分页按服务端 total;
 * - 规格与库存按需读取:列表渲染期间不逐行请求详情 / SKU,点「详情」才以该 `itemId` 取一次;
 *   详情无 `spec` 时显示「规格未填写」;列表**不设库存列**(库存是规格级数据,逐行取 SKU 会 N+1);
 * - spec Scenario「库存为 0 可辨识」:抽屉里 SKU `stock:0 / available:false` 渲染出「售罄」,
 *   非零库存 SKU 显示数字且不出现「售罄」,多 SKU 逐条渲染;
 * - spec Scenario「批量下架二次确认」:
 *   1) 选中 2 行后批量条出现;
 *   2) 点击批量下架只打开影响说明,**确认前写函数 0 次调用**;
 *   3) 确认后写函数恰好 1 次,幂等键非空且带 `prod.delist` 场景前缀;
 *   4) 取消确认不发请求、选中态保留;
 * - 四态(加载 / 空 / 错误 / 无权限)各一条断言(S-01 同款)。
 *
 * 取数 / 写函数用模块替身;页面、四态容器、`DataTable`、`DangerConfirm` 与意图层都用真实实现
 * ——本文件驱动的是「选中 → 确认 → 意图键 → 写函数」这条页面行为。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import {
  ApiError,
  prod as prodApi,
  fromError,
  toEmpty,
  toError,
  toLoading,
  toSuccess,
} from '@minsheng/api-client'
import { designTokens } from '@minsheng/ui'
import type { RequestState } from '@minsheng/api-client'
import type { UseApiPagedQueryResult, UseApiQueryResult } from '../query'
import type {
  ProductDelistResult,
  ProductDetail,
  ProductListItem,
  ProductListPage,
  ProductSku,
  ProductSkuList,
} from '../features/manage/products/data'
import {
  PRODUCT_PAGE_SIZE,
  delistProducts,
  useProductDetail,
  useProductSkus,
  useProductsQuery,
} from '../features/manage/products/data'
import { PRODUCT_SOLD_OUT, PRODUCT_STATUS_FILTER_OPTIONS } from '../features/manage/products/display'
import { ManageProductsPage } from './ManageProductsPage'

vi.mock('../features/manage/products/data', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../features/manage/products/data')>()
  return {
    ...actual,
    useProductsQuery: vi.fn(),
    useProductDetail: vi.fn(),
    useProductSkus: vi.fn(),
    delistProducts: vi.fn(),
  }
})

describe('商品上架抽屉（任务 7.1–7.2）', () => {
  it('供应商只读带出、提交带幂等键、成功切待审核并刷新列表', async () => {
    mockList(toSuccess(pageOf([makeItem(1)])))
    const createSpy = vi.spyOn(prodApi, 'createItems').mockResolvedValue({
      itemId: 'item_new_1',
      status: 'REVIEWING',
    })
    try {
      renderPage()
      // AC-17：进页即读取绑定，而不是等抽屉打开才请求
      await waitFor(() => expect(prodApi.listSuppliersMine).toHaveBeenCalledTimes(1))
      fireEvent.click(screen.getByTestId('open-create-product'))
      const form = await screen.findByTestId('create-product-form')
      const supplier = within(form).getByLabelText('供应商编号') as HTMLInputElement
      await waitFor(() => expect(supplier.value).toBe('s_20260825001'))
      expect(supplier.readOnly).toBe(true)
      // N-02：已回填的只读框背景取灰底令牌 bgPage，不再是白色 bgContainer
      const probe = document.createElement('div')
      probe.style.backgroundColor = designTokens.color.bgPage
      document.body.appendChild(probe)
      const expectedGray = window.getComputedStyle(probe).backgroundColor
      probe.remove()
      expect(supplier.style.backgroundColor).toBe(expectedGray)
      expect(supplier.style.backgroundColor).toBe('rgb(245, 246, 248)')
      expect(supplier.style.color).toBe('rgb(75, 85, 99)')
      fireEvent.change(within(form).getByLabelText('批次号'), { target: { value: 'b_20260901001' } })
      fireEvent.change(within(form).getByLabelText('商品名称'), { target: { value: '复合肥' } })
      fireEvent.change(within(form).getByLabelText('规格'), { target: { value: '50kg/袋' } })
      fireEvent.change(within(form).getByLabelText('价格（元）'), { target: { value: '128.00' } })
      fireEvent.change(within(form).getByLabelText('单位'), { target: { value: '袋' } })
      fireEvent.change(within(form).getByLabelText('商品图片键（逗号分隔）'), { target: { value: 'img_1, img_2' } })
      fireEvent.change(within(form).getByLabelText('检测报告键（逗号分隔）'), { target: { value: 'rep_1' } })
      fireEvent.click(within(form).getByRole('button', { name: '提交上架' }))
      await waitFor(() => expect(createSpy).toHaveBeenCalledTimes(1))
      const [body, key] = createSpy.mock.calls[0] ?? []
      expect(body).toEqual({
        supplierId: 's_20260825001',
        category: '农资',
        batchId: 'b_20260901001',
        name: '复合肥',
        spec: '50kg/袋',
        price: '128.00',
        unit: '袋',
        imageKeys: ['img_1', 'img_2'],
        reportKeys: ['rep_1'],
      })
      expect(key?.length).toBeGreaterThan(0)
      await waitFor(() => expect(lastParams().status).toBe('REVIEWING'))
      expect(retryMock).toHaveBeenCalled()
      await waitFor(() => expect(screen.queryByTestId('create-product-form')).toBeNull())
    } finally {
      createSpy.mockRestore()
    }
  }, 20_000)

  it('AC-17 未绑定账号（403+2002）时禁用上架入口并显示指定提示', async () => {
    mockList(
      fromError<ProductListPage>(
        new ApiError('当前账号无权访问商品列表', { kind: 'forbidden', code: 2002, status: 403 }),
      ),
    )
    vi.mocked(prodApi.listSuppliersMine).mockRejectedValueOnce(
      new ApiError('当前账号未绑定供应商', { kind: 'forbidden', code: 2002, status: 403 }),
    )
    renderPage()

    const notice = await screen.findByTestId('supplier-unbound-notice')
    expect(notice.textContent).toContain('当前账号未绑定供应商')
    expect((screen.getByTestId('open-create-product') as HTMLButtonElement).disabled).toBe(true)
    expect(prodApi.listSuppliersMine).toHaveBeenCalledTimes(1)
    expect(screen.queryByTestId('manage-products-table')).toBeNull()
  }, 20_000)
})

/** 契约条目工厂:字段逐字对齐 `ItemListItem`(不含任何库存字段) */
function makeItem(index: number, overrides: Partial<ProductListItem> = {}): ProductListItem {
  return {
    itemId: `item_${index}`,
    name: `商品${index}`,
    category: '农资',
    price: '168.50',
    unit: '袋',
    status: 'LISTED',
    createdAt: '2026-11-01T02:00:00Z',
    ...overrides,
  }
}

function pageOf(list: ProductListItem[], total = list.length): ProductListPage {
  return { list, total, page: 1, pageSize: PRODUCT_PAGE_SIZE }
}

/** 重试替身:断言「点几次调用几次」 */
const retryMock = vi.fn()

function listResult(
  state: RequestState<ProductListPage>,
  payload?: ProductListPage,
): UseApiPagedQueryResult<ProductListPage> {
  return {
    state,
    data: payload ?? (state.status === 'success' ? state.data : undefined),
    page: 1,
    pageSize: PRODUCT_PAGE_SIZE,
    setPage: vi.fn(),
    nextPage: vi.fn(),
    previousPage: vi.fn(),
    hasPreviousPage: false,
    retry: retryMock,
  }
}

function mockList(state: RequestState<ProductListPage>, payload?: ProductListPage): void {
  vi.mocked(useProductsQuery).mockReturnValue(listResult(state, payload))
}

/** 详情查询替身:默认加载态(抽屉不打开时页面也不会读数据) */
function serveDetail(state: RequestState<ProductDetail>): void {
  vi.mocked(useProductDetail).mockReturnValue({
    state,
    data: state.status === 'success' ? state.data : undefined,
    error: state.status === 'error' ? state.error : null,
    retry: vi.fn(),
  } satisfies UseApiQueryResult<ProductDetail>)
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

/** SKU 查询替身:默认加载态(抽屉不打开时页面也不会读数据) */
function serveSkus(state: RequestState<ProductSkuList>): void {
  vi.mocked(useProductSkus).mockReturnValue({
    state,
    data: state.status === 'success' ? state.data : undefined,
    error: state.status === 'error' ? state.error : null,
    retry: vi.fn(),
  } satisfies UseApiQueryResult<ProductSkuList>)
}

/** 页面最近一次交给取数层的参数 */
function lastParams() {
  const calls = vi.mocked(useProductsQuery).mock.calls
  const lastCall = calls[calls.length - 1]
  if (lastCall === undefined) throw new Error('页面没有调用 useProductsQuery')
  return lastCall[0]
}

/** 当前详情查询收到的所有 itemId(用于证明「不逐行预取」) */
function detailRequestedIds(): string[] {
  return vi.mocked(useProductDetail).mock.calls.map(([itemId]) => itemId)
}

/** 当前 SKU 查询收到的所有 itemId(用于证明「不逐行取 SKU」) */
function skuRequestedIds(): string[] {
  return vi.mocked(useProductSkus).mock.calls.map(([itemId]) => itemId)
}

/** 选中指定数量的行(索引 0 是全选,行复选框从 1 开始) */
function selectRows(count: number): void {
  const checkboxes = screen.getAllByRole('checkbox')
  for (let index = 1; index <= count; index += 1) {
    fireEvent.click(checkboxes[index] as HTMLElement)
  }
}

function renderPage() {
  return render(
    <MemoryRouter>
      <ManageProductsPage />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.mocked(useProductsQuery).mockReset()
  vi.mocked(useProductDetail).mockReset()
  vi.mocked(useProductSkus).mockReset()
  vi.mocked(delistProducts).mockReset()
  vi.mocked(delistProducts).mockResolvedValue([] as ProductDelistResult[])
  retryMock.mockReset()
  serveDetail(toLoading<ProductDetail>())
  serveSkus(toLoading<ProductSkuList>())
  vi.spyOn(prodApi, 'listSuppliersMine').mockResolvedValue({ supplierId: 's_20260825001' })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('列表与状态筛选(任务 5.1)', () => {
  it('唯一 h1 为「商品上架管理」,按契约字段展示商品,列表不含库存列', () => {
    mockList(toSuccess(pageOf([makeItem(1)])))
    renderPage()

    const h1s = screen.getAllByRole('heading', { level: 1 })
    expect(h1s).toHaveLength(1)
    expect(h1s[0]?.textContent).toBe('商品上架管理')

    const table = screen.getByTestId('manage-products-table')
    expect(within(table).getByText('商品1')).toBeTruthy()
    expect(within(table).getByText('农资')).toBeTruthy()
    expect(within(table).getByText('168.50')).toBeTruthy()
    expect(within(table).getByText('已上架')).toBeTruthy()

    // R-2:库存是规格级数据,逐行取 SKU 会变成 N+1,故列表不设库存列;
    // 库存统一在详情抽屉按 SKU 展示(见下方「库存为 0 可辨识」用例)
    const headers = within(table)
      .getAllByRole('columnheader')
      .map((header) => header.textContent)
    expect(headers).not.toContain('库存')
    expect(within(table).queryByText(PRODUCT_SOLD_OUT)).toBeNull()
  }, 20_000)

  it('状态筛选项取 ItemStatus 实际值;筛选变化把 status 交给取数层且页码归 1', () => {
    // total=25 > pageSize=10:分页出现,才能先翻到第 2 页再验证「筛选后归 1」
    mockList(toSuccess(pageOf(Array.from({ length: 10 }, (_, index) => makeItem(index + 1)), 25)))
    renderPage()

    const select = screen.getByLabelText('商品状态') as HTMLSelectElement
    expect(Array.from(select.options).map((option) => option.value)).toEqual(
      PRODUCT_STATUS_FILTER_OPTIONS.map((option) => option.value),
    )
    expect(Array.from(select.options).map((option) => option.value)).toEqual([
      '',
      'DRAFT',
      'REVIEWING',
      'LISTED',
      'DELISTED',
      'FORCE_DELISTED',
    ])

    fireEvent.click(
      within(screen.getByTestId('manage-products-pagination')).getByTitle('2'),
    )
    expect(lastParams().page).toBe(2)

    fireEvent.change(select, { target: { value: 'LISTED' } })

    expect(lastParams().status).toBe('LISTED')
    expect(lastParams().page).toBe(1)
  }, 20_000)

  it('服务端 total 超过每页条数时出现分页', () => {
    mockList(toSuccess(pageOf([makeItem(1)], PRODUCT_PAGE_SIZE + 1)))
    renderPage()
    expect(screen.getByTestId('manage-products-pagination')).toBeTruthy()
  })

  it('total 不超过每页条数时不渲染分页', () => {
    mockList(toSuccess(pageOf([makeItem(1)])))
    renderPage()
    expect(screen.queryByTestId('manage-products-pagination')).toBeNull()
  })
})

describe('规格与库存按需读取(spec Scenario「库存为 0 可辨识」)', () => {
  it('列表渲染期间不逐行请求详情 / SKU;点「详情」才按该 itemId 各取一次,抽屉逐条展示 SKU', () => {
    mockList(toSuccess(pageOf([makeItem(1), makeItem(2), makeItem(3)])))
    serveDetail(
      toSuccess<ProductDetail>({
        item: {
          itemId: 'item_1',
          name: '商品1',
          category: '农资',
          price: '168.50',
          status: 'LISTED',
          spec: '50kg/袋',
        },
      }),
    )
    serveSkus(
      toSuccess<ProductSkuList>({
        itemId: 'item_1',
        skus: [
          // 库存为 0 可辨识:服务端 available:false
          makeSku({ skuId: 'sku_a', spec: '10kg/袋', price: '30.00', stock: 0, available: false }),
          // 非零库存:显示数字,不出现售罄
          makeSku({ skuId: 'sku_b', spec: '50kg/袋', price: '128.00', stock: 120 }),
        ],
      }),
    )
    renderPage()

    // 抽屉关闭态只以空串调用查询层(enabled=false):列表没有逐行预取详情,也没有逐行取 SKU
    expect(detailRequestedIds().every((itemId) => itemId === '')).toBe(true)
    expect(skuRequestedIds().every((itemId) => itemId === '')).toBe(true)

    const table = screen.getByTestId('manage-products-table')
    fireEvent.click(within(table).getByRole('button', { name: '查看商品详情：商品1' }))

    expect(detailRequestedIds()).toContain('item_1')
    expect(detailRequestedIds()).not.toContain('item_2')
    expect(skuRequestedIds()).toContain('item_1')
    expect(skuRequestedIds()).not.toContain('item_2')
    expect(screen.getByTestId('product-spec-value').textContent).toBe('50kg/袋')

    // 多 SKU 逐条渲染,售罄与库存数字都落在可见文本上
    const rows = screen.getAllByTestId('product-sku-row')
    expect(rows).toHaveLength(2)
    expect(rows.map((row) => row.getAttribute('data-sku-id'))).toEqual(['sku_a', 'sku_b'])

    const soldOutRow = rows[0] as HTMLElement
    expect(within(soldOutRow).getByTestId('product-sku-stock').textContent).toBe('0')
    const soldOutBadge = within(soldOutRow).getByTestId('product-sku-sold-out')
    expect(soldOutBadge.textContent).toBe(PRODUCT_SOLD_OUT)
    expect(soldOutBadge.textContent).toBe('售罄')
    expect(soldOutBadge.textContent).not.toBe('')

    const availableRow = rows[1] as HTMLElement
    expect(within(availableRow).getByTestId('product-sku-stock').textContent).toBe('120')
    expect(within(availableRow).queryByText(PRODUCT_SOLD_OUT)).toBeNull()
  }, 20_000)

  it('详情端点没有 spec 时展示「规格未填写」,不显示空白', () => {
    mockList(toSuccess(pageOf([makeItem(1)])))
    serveDetail(
      toSuccess<ProductDetail>({
        item: {
          itemId: 'item_1',
          name: '商品1',
          category: '农资',
          price: '168.50',
          status: 'LISTED',
        },
      }),
    )
    serveSkus(toSuccess<ProductSkuList>({ itemId: 'item_1', skus: [] }))
    renderPage()

    fireEvent.click(
      within(screen.getByTestId('manage-products-table')).getByRole('button', {
        name: '查看商品详情：商品1',
      }),
    )

    expect(screen.getByTestId('product-spec-value').textContent).toBe('规格未填写')
  }, 20_000)
})

describe('批量下架二次确认(spec Scenario「批量下架二次确认」)', () => {
  it('选中 2 行后批量条出现,未选中时整条不渲染', () => {
    mockList(toSuccess(pageOf([makeItem(1), makeItem(2)])))
    renderPage()

    expect(screen.queryByTestId('batch-action-bar')).toBeNull()

    selectRows(2)

    const bar = screen.getByTestId('batch-action-bar')
    expect(bar.textContent).toContain('已选 2 项')
    expect(bar.getAttribute('data-selected-keys')).toBe('item_1,item_2')
    expect(within(bar).getByRole('button', { name: '批量下架' })).toBeTruthy()
  }, 20_000)

  it('点击批量下架先出影响说明与确认:确认前写函数 0 次,确认后 1 次且幂等键非空', async () => {
    mockList(toSuccess(pageOf([makeItem(1), makeItem(2)])))
    renderPage()

    selectRows(2)
    fireEvent.click(screen.getByRole('button', { name: '批量下架' }))

    // 二次确认:影响说明含下架数量 / 下架后不可售 / 影响公示页
    const dialog = screen.getByRole('dialog')
    expect(dialog.textContent).toContain('2 件商品')
    expect(dialog.textContent).toContain('不可售')
    expect(dialog.textContent).toContain('公示页')

    // 「确认前」断言:只弹确认,不调用任何写函数
    expect(delistProducts).not.toHaveBeenCalled()

    fireEvent.click(within(dialog).getByRole('button', { name: '确认下架' }))

    // 「确认后」断言:恰好一次写调用,键非空且带场景前缀
    await waitFor(() => expect(delistProducts).toHaveBeenCalledTimes(1))
    const call = vi.mocked(delistProducts).mock.calls[0]
    expect(call?.[0]).toEqual(['item_1', 'item_2'])
    expect(call?.[1]).toMatch(/^prod\.delist:[0-9a-f-]{36}$/)

    await waitFor(() =>
      expect(screen.getByTestId('manage-products-feedback').textContent).toContain(
        '已下架 2 件商品',
      ),
    )
  }, 20_000)

  it('取消确认不发请求,且选中态保留', async () => {
    mockList(toSuccess(pageOf([makeItem(1), makeItem(2)])))
    renderPage()

    selectRows(2)
    fireEvent.click(screen.getByRole('button', { name: '批量下架' }))
    const dialog = screen.getByRole('dialog')

    fireEvent.click(within(dialog).getByRole('button', { name: /取\s*消/ }))

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(delistProducts).not.toHaveBeenCalled()
    // 选中态未被清掉:批量条仍在,仍是 2 项
    const bar = screen.getByTestId('batch-action-bar')
    expect(bar.textContent).toContain('已选 2 项')
    expect(bar.getAttribute('data-selected-keys')).toBe('item_1,item_2')
  }, 20_000)
})

describe('列表四态(S-01 同款)', () => {
  it('加载态:四态容器为 loading,骨架可见,不渲染表格', () => {
    mockList(toLoading<ProductListPage>())
    renderPage()

    expect(screen.getByTestId('manage-products-list').dataset.state).toBe('loading')
    // 加载不是空白:骨架与成功态同构,且骨架自身可被断言
    expect(screen.getByTestId('manage-products-list-skeleton')).toBeTruthy()
    expect(screen.queryByTestId('manage-products-table')).toBeNull()
  })

  it('空态:给出业务空态文案', () => {
    mockList(toEmpty<ProductListPage>(), pageOf([], 0))
    renderPage()

    expect(screen.getByTestId('manage-products-list').dataset.state).toBe('empty')
    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('还没有商品')
    expect(screen.queryByTestId('manage-products-table')).toBeNull()
  }, 20_000)

  it('错误态:显示列表错误标题与重试,点击重试调用取数层 retry', () => {
    mockList(toError<ProductListPage>(new ApiError('商品列表加载失败', { kind: 'http' })))
    renderPage()

    const region = screen.getByTestId('manage-products-list')
    expect(region.dataset.state).toBe('error')
    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('商品列表加载失败')
    // 原因:服务端 message(标题同文) + 按 kind 给出的可行动提示
    expect(within(region).getAllByText('商品列表加载失败')).toHaveLength(2)
    expect(within(region).getByText('服务暂时不可用,请稍后重试')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    expect(retryMock).toHaveBeenCalledTimes(1)
  }, 20_000)

  it('无权限态:呈现无权限表达,不按有数据渲染', () => {
    mockList(
      fromError<ProductListPage>(
        new ApiError('当前账号无权访问商品列表', { kind: 'forbidden', code: 2002, status: 403 }),
      ),
    )
    renderPage()

    expect(screen.getByTestId('manage-products-list').dataset.state).toBe('forbidden')
    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('无权限')
    expect(screen.queryByTestId('manage-products-table')).toBeNull()
  }, 20_000)
})
