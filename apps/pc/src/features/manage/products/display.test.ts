/**
 * 商品页展示口径用例(openspec 变更 add-manage-backoffice-pages · 任务 5.1)。
 *
 * 覆盖:
 * - 状态筛选项逐条取契约 `ItemStatus` 的五个实际值(不多造、不漏项),文案来自 shared 词表;
 * - `isProductStatus` 只认契约值;
 * - 售罄口径(spec Scenario「库存为 0 可辨识」):标记文案固定、判定只看服务端
 *   `available === false`,`stock` 不参与推导;
 * - 库存数字照实展示(0 就是 0,不用空白或占位符代替);
 * - 空 SKU 文案固定;规格缺省(undefined / null / 空白串)统一为「规格未填写」。
 */
import { describe, expect, it } from 'vitest'
import {
  PRODUCT_SKU_EMPTY,
  PRODUCT_SOLD_OUT,
  PRODUCT_SPEC_MISSING,
  PRODUCT_STATUS_FILTER_ALL,
  PRODUCT_STATUS_FILTER_OPTIONS,
  PRODUCT_STATUS_VALUES,
  formatProductSpec,
  formatSkuStock,
  isProductStatus,
  isSkuSoldOut,
  productStatusLabel,
} from './display'

describe('商品状态词与筛选项', () => {
  it('筛选项取 ItemStatus 五个实际值,第一项为「全部状态」', () => {
    expect(PRODUCT_STATUS_VALUES).toEqual([
      'DRAFT',
      'REVIEWING',
      'LISTED',
      'DELISTED',
      'FORCE_DELISTED',
    ])
    expect(PRODUCT_STATUS_FILTER_OPTIONS.map((option) => option.value)).toEqual([
      PRODUCT_STATUS_FILTER_ALL,
      'DRAFT',
      'REVIEWING',
      'LISTED',
      'DELISTED',
      'FORCE_DELISTED',
    ])
    expect(PRODUCT_STATUS_FILTER_OPTIONS[0]?.label).toBe('全部状态')
  })

  it('状态文案来自 shared 的 prod 域词表;契约外未知码原样呈现', () => {
    expect(productStatusLabel('LISTED')).toBe('已上架')
    expect(productStatusLabel('REVIEWING')).toBe('待审核')
    expect(productStatusLabel('FORCE_DELISTED')).toBe('强制下架')
    expect(productStatusLabel('UNKNOWN_CODE')).toBe('UNKNOWN_CODE')
  })

  it('isProductStatus 只认契约值,空串 / 自造字符串都不算', () => {
    expect(isProductStatus('LISTED')).toBe(true)
    expect(isProductStatus('DELISTED')).toBe(true)
    expect(isProductStatus('')).toBe(false)
    expect(isProductStatus('ON_SALE')).toBe(false)
  })
})

describe('库存为 0 可辨识(spec Scenario)', () => {
  it('售罄标记固定为「售罄」,空 SKU 文案固定为「该商品暂无规格」,都不是空白', () => {
    expect(PRODUCT_SOLD_OUT).toBe('售罄')
    expect(PRODUCT_SOLD_OUT).not.toBe('')
    expect(PRODUCT_SKU_EMPTY).toBe('该商品暂无规格')
    expect(PRODUCT_SKU_EMPTY).not.toBe('')
  })

  it('售罄判定只认服务端 available === false', () => {
    expect(isSkuSoldOut({ available: false })).toBe(true)
    expect(isSkuSoldOut({ available: true })).toBe(false)
  })

  it('stock 不参与售罄推导:stock:0 但 available:true 时不算售罄(契约矛盾以 available 为准)', () => {
    // 契约明示 available 由服务端派生,前端 MUST NOT 自行用 stock 计算;
    // 矛盾数据(available:true 且 stock:0)仍按 available 呈现,不在前端改判
    const contradictory = { available: true, stock: 0 }
    expect(isSkuSoldOut(contradictory)).toBe(false)
    const soldOut = { available: false, stock: 0 }
    expect(isSkuSoldOut(soldOut)).toBe(true)
  })

  it('库存数字照实展示:0 显示 0,非 0 显示数字', () => {
    expect(formatSkuStock(0)).toBe('0')
    expect(formatSkuStock(120)).toBe('120')
    expect(formatSkuStock(0)).not.toBe('')
  })
})

describe('规格展示', () => {
  it('规格缺省统一为「规格未填写」;有值去首尾空白', () => {
    expect(PRODUCT_SPEC_MISSING).toBe('规格未填写')
    expect(formatProductSpec(undefined)).toBe(PRODUCT_SPEC_MISSING)
    expect(formatProductSpec(null)).toBe(PRODUCT_SPEC_MISSING)
    expect(formatProductSpec('   ')).toBe(PRODUCT_SPEC_MISSING)
    expect(formatProductSpec(' 50kg/袋 ')).toBe('50kg/袋')
  })
})