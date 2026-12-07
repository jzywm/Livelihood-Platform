/**
 * 品类字典单测：锁死 design D1 的四条口径——
 * (1) 七项且顺序固定为 农资 / 生鲜 / 粮油 / 餐饮 / 家政 / 维修 / 零售；
 * (2) 七项互不重复（dict 是快照，重复项会让下拉出现重复行且等值过滤语义模糊）；
 * (3) `SHOP_CATEGORY_OPTIONS` 首项为空值「全部」，且选项总数 = 8（全部 + 七项）；
 * (4) 七个字典项都能在选项里按值找到，标签与品类名一致。
 * 期望值一律硬编码（不从实现推导），防止只改了字典一半仍能测过。
 */
import { describe, expect, it } from 'vitest'
import {
  SHOP_CATEGORIES,
  SHOP_CATEGORY_ALL_LABEL,
  SHOP_CATEGORY_OPTIONS,
} from './categories'

/** 七项硬编码全集：不从 SHOP_CATEGORIES 推导，漏一项或调顺序就能被发现 */
const EXPECTED_CATEGORIES: readonly string[] = ['农资', '生鲜', '粮油', '餐饮', '家政', '维修', '零售']

describe('SHOP_CATEGORIES 字典快照', () => {
  it('七项且顺序固定（design D1，不按拼音/字母重排）', () => {
    expect(SHOP_CATEGORIES).toEqual(EXPECTED_CATEGORIES)
  })

  it('七项互不重复', () => {
    expect(SHOP_CATEGORIES).toHaveLength(7)
    expect(new Set(SHOP_CATEGORIES).size).toBe(7)
  })
})

describe('SHOP_CATEGORY_OPTIONS 下拉选项', () => {
  it('首项是空值「全部」（空串而非 undefined / 品类名）', () => {
    const first = SHOP_CATEGORY_OPTIONS[0]
    expect(first.value).toBe('')
    expect(first.label).toBe('全部')
    // 空值标签与字典项标签不同名，避免下拉里出现两个「农资」类歧义行
    expect(first.label).toBe(SHOP_CATEGORY_ALL_LABEL)
  })

  it('选项总数 = 8（「全部」+ 七个品类）', () => {
    expect(SHOP_CATEGORY_OPTIONS).toHaveLength(8)
  })

  it('七个字典项都能在选项里按值找到，且标签为品类名', () => {
    for (const category of SHOP_CATEGORIES) {
      const matched = SHOP_CATEGORY_OPTIONS.filter((option) => option.value === category)
      expect(matched, `品类「${category}」在选项里应恰好出现一次`).toHaveLength(1)
      expect(matched[0].label).toBe(category)
    }
  })

  it('除首项外，其余七项顺序与字典一致', () => {
    const rest = SHOP_CATEGORY_OPTIONS.slice(1).map((option) => option.value)
    expect(rest).toEqual(EXPECTED_CATEGORIES)
  })
})