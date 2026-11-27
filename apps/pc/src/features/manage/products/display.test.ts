/**
 * 商品页展示口径用例(openspec 变更 add-manage-backoffice-pages · 任务 5.1)。
 *
 * 覆盖:
 * - 状态筛选项逐条取契约 `ItemStatus` 的五个实际值(不多造、不漏项),文案来自 shared 词表;
 * - `isProductStatus` 只认契约值;
 * - 库存缺口文案:契约无库存字段(D8),文案必须明确说明不可用,不得是空白或 0;
 * - 规格缺省(undefined / null / 空白串)统一为「规格未填写」。
 */
import { describe, expect, it } from 'vitest'
import {
  PRODUCT_SPEC_MISSING,
  PRODUCT_STATUS_FILTER_ALL,
  PRODUCT_STATUS_FILTER_OPTIONS,
  PRODUCT_STATUS_VALUES,
  PRODUCT_STOCK_UNAVAILABLE,
  formatProductSpec,
  isProductStatus,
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

describe('库存缺口与规格展示', () => {
  it('库存文案明确说明契约未提供,不是空白也不是 0', () => {
    expect(PRODUCT_STOCK_UNAVAILABLE).toBe('库存信息暂不可用（契约未提供）')
    expect(PRODUCT_STOCK_UNAVAILABLE).not.toBe('')
    expect(PRODUCT_STOCK_UNAVAILABLE).not.toBe('0')
  })

  it('规格缺省统一为「规格未填写」;有值去首尾空白', () => {
    expect(PRODUCT_SPEC_MISSING).toBe('规格未填写')
    expect(formatProductSpec(undefined)).toBe(PRODUCT_SPEC_MISSING)
    expect(formatProductSpec(null)).toBe(PRODUCT_SPEC_MISSING)
    expect(formatProductSpec('   ')).toBe(PRODUCT_SPEC_MISSING)
    expect(formatProductSpec(' 50kg/袋 ')).toBe('50kg/袋')
  })
})