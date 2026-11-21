/**
 * 信用分分档单测:锁死四件事——(1) 边界值逐点档位;(2) 三档连续无空档且分档随分值单调不回升;
 * (3) 非有限数归风险档且不抛错;(4) 字典三档的 label / min 与 CREDIT_TIER_THRESHOLDS 自洽。
 * 期望值一律硬编码(不从实现推导),防止只手写一半阈值仍能测过。
 * 定档出处:用户裁定 2026-11-17,≥85 放心 / 60~84 关注 / <60 风险。
 */
import { describe, expect, it } from 'vitest'
import {
  CREDIT_TIER_DICTIONARY,
  CREDIT_TIER_THRESHOLDS,
  CreditTier,
  getCreditTier,
  getCreditTierEntry,
} from './credit'

/** 三档键的硬编码全集(不从 CreditTier 推导,漏一档就能被发现) */
const ALL_TIERS: readonly CreditTier[] = ['excellent', 'good', 'risk']

/** 档位序:用于「分档随分值单调不回升」的断言,risk < good < excellent */
const TIER_RANK: Record<CreditTier, number> = {
  risk: 0,
  good: 1,
  excellent: 2,
}

describe('getCreditTier 边界值逐点', () => {
  /** 边界值 → 期望档位,逐点硬编码(2026-11-17 裁定:≥85 / 60~84 / <60) */
  const BOUNDARY_CASES: readonly (readonly [number, CreditTier, string])[] = [
    [100, 'excellent', '满分仍属放心档'],
    [85, 'excellent', '放心档下界(含)'],
    [84, 'good', '放心档下界减一,落到关注档'],
    [60, 'good', '关注档下界(含)'],
    [59, 'risk', '关注档下界减一,落到风险档'],
    [0, 'risk', '零分属风险档'],
    [-1, 'risk', '负分属风险档,不得抛错'],
  ]

  for (const [score, expected, note] of BOUNDARY_CASES) {
    it(`${score} 分归 ${expected} 档(${note})`, () => {
      expect(getCreditTier(score)).toBe(expected)
    })
  }

  it('60~84 全区间归关注档,原 40~60 空档不再存在', () => {
    // 旧口径在 41~59 段无档可归;新口径下这段必须有确定档位
    for (let score = 60; score <= 84; score += 1) {
      expect(getCreditTier(score)).toBe('good')
    }
    for (let score = 0; score <= 59; score += 1) {
      expect(getCreditTier(score)).toBe('risk')
    }
  })

  it('85~100 全区间归放心档', () => {
    for (let score = 85; score <= 100; score += 1) {
      expect(getCreditTier(score)).toBe('excellent')
    }
  })

  it('getCreditTierEntry 与 getCreditTier 同档,并带出对应档位条目', () => {
    expect(getCreditTierEntry(85)).toEqual(CREDIT_TIER_DICTIONARY.excellent)
    expect(getCreditTierEntry(84)).toEqual(CREDIT_TIER_DICTIONARY.good)
    expect(getCreditTierEntry(59)).toEqual(CREDIT_TIER_DICTIONARY.risk)
    // label 逐值硬编码,便于消费方直接拿到中文
    expect(getCreditTierEntry(90).label).toBe('放心')
    expect(getCreditTierEntry(70).label).toBe('关注')
    expect(getCreditTierEntry(10).label).toBe('风险')
  })
})

describe('三档连续无空档', () => {
  it('0~100 每个整数都落在三档之一', () => {
    for (let score = 0; score <= 100; score += 1) {
      expect(ALL_TIERS).toContain(getCreditTier(score))
    }
  })

  it('0~100 相邻分值之间档位不跳级,分档随分值单调不回升', () => {
    let previousRank = TIER_RANK[getCreditTier(0)]
    for (let score = 1; score <= 100; score += 1) {
      const currentRank = TIER_RANK[getCreditTier(score)]
      // 分值上升时档位只能持平或升档,禁止回升
      expect(currentRank).toBeGreaterThanOrEqual(previousRank)
      // 相邻整数不得跳级(无空档、无遗漏档位)
      expect(currentRank - previousRank).toBeLessThanOrEqual(1)
      previousRank = currentRank
    }
    // 覆盖收尾:100 分确实到顶档
    expect(getCreditTier(100)).toBe('excellent')
  })

  it('三档在 0~100 内均被实际命中', () => {
    const hit = new Set<CreditTier>()
    for (let score = 0; score <= 100; score += 1) {
      hit.add(getCreditTier(score))
    }
    expect([...hit].sort()).toEqual([...ALL_TIERS].sort())
  })
})

describe('非有限数与异常输入', () => {
  it('NaN 归风险档且不抛错', () => {
    expect(() => getCreditTier(Number.NaN)).not.toThrow()
    expect(getCreditTier(Number.NaN)).toBe('risk')
  })

  it('Infinity / -Infinity 归风险档且不抛错', () => {
    expect(() => getCreditTier(Number.POSITIVE_INFINITY)).not.toThrow()
    expect(getCreditTier(Number.POSITIVE_INFINITY)).toBe('risk')
    expect(() => getCreditTier(Number.NEGATIVE_INFINITY)).not.toThrow()
    expect(getCreditTier(Number.NEGATIVE_INFINITY)).toBe('risk')
  })

  it('getCreditTierEntry 对非有限数同样返回风险档条目,不返回 undefined', () => {
    expect(getCreditTierEntry(Number.NaN)).toEqual(CREDIT_TIER_DICTIONARY.risk)
    expect(getCreditTierEntry(Number.POSITIVE_INFINITY).label).toBe('风险')
  })
})

describe('字典与阈值常量自洽', () => {
  it('阈值常量为裁定值:excellentMin 85、goodMin 60', () => {
    expect(CREDIT_TIER_THRESHOLDS.excellentMin).toBe(85)
    expect(CREDIT_TIER_THRESHOLDS.goodMin).toBe(60)
  })

  it('字典三档的 min 与阈值常量一致:excellent.min = excellentMin、good.min = goodMin、risk.min = 0', () => {
    expect(CREDIT_TIER_DICTIONARY.excellent.min).toBe(CREDIT_TIER_THRESHOLDS.excellentMin)
    expect(CREDIT_TIER_DICTIONARY.good.min).toBe(CREDIT_TIER_THRESHOLDS.goodMin)
    expect(CREDIT_TIER_DICTIONARY.risk.min).toBe(0)
  })

  it('字典三档的 label 为中文且与裁定文案一致', () => {
    expect(CREDIT_TIER_DICTIONARY.excellent.label).toBe('放心')
    expect(CREDIT_TIER_DICTIONARY.good.label).toBe('关注')
    expect(CREDIT_TIER_DICTIONARY.risk.label).toBe('风险')
  })

  it('字典键与条目 tier 字段一致,且三档 min 严格递减', () => {
    for (const tier of ALL_TIERS) {
      expect(CREDIT_TIER_DICTIONARY[tier].tier).toBe(tier)
    }
    expect(CREDIT_TIER_DICTIONARY.excellent.min).toBeGreaterThan(CREDIT_TIER_DICTIONARY.good.min)
    expect(CREDIT_TIER_DICTIONARY.good.min).toBeGreaterThan(CREDIT_TIER_DICTIONARY.risk.min)
  })

  it('字典自洽:每档的 min 恰好是该档的最低命中分', () => {
    for (const tier of ALL_TIERS) {
      expect(getCreditTier(CREDIT_TIER_DICTIONARY[tier].min)).toBe(tier)
      // 下界减一必须掉出本档(risk 档下界为 0,-1 仍属 risk,故只在 >0 时检查)
      if (CREDIT_TIER_DICTIONARY[tier].min > 0) {
        expect(getCreditTier(CREDIT_TIER_DICTIONARY[tier].min - 1)).not.toBe(tier)
      }
    }
  })
})
