/**
 * 信用分分档 —— 分档阈值的**唯一来源**(packages/shared)。
 *
 * 分层口径(openspec/changes/add-frontend-business-components design.md D2):
 * 本文件只承载「分数区间 → 档位键 + 中文文案」,即业务口径;
 * 「档位键 → 令牌色」属展示决策(依赖主题),留在 packages/ui,shared 不依赖任何 UI 库,依赖方向不倒置。
 * 与 status.ts 的 STATUS_DICTIONARY + getStatusEntry 同一分层风格:文案与档位键在 shared,颜色在 ui。
 *
 * 硬约束(spec「信用分以已定档阈值为唯一来源」):
 * 分档 MUST 引用本文件的 CREDIT_TIER_THRESHOLDS,MUST NOT 在组件内重新定义区间或阈值,
 * 也禁止在页面里写死 85 / 60 这类魔法数字。
 *
 * 定档出处:用户裁定 2026-11-17,三档连续 ≥85 放心 / 60~84 关注 / <60 风险,
 * 原口径的 40~60 空档就此取消,<60 统一归「风险」档。
 * 登记位同步写入 apps/docs/02-设计令牌.md §1.5(信用分分档,阈值登记位)。
 */

/** 信用分档位键:唯一取值三档,顺序由高到低 */
export const CreditTier = {
  /** 放心档:≥85 */
  EXCELLENT: 'excellent',
  /** 关注档:60~84 */
  GOOD: 'good',
  /** 风险档:<60(含负数与非有限数) */
  RISK: 'risk',
} as const

export type CreditTier = (typeof CreditTier)[keyof typeof CreditTier]

/**
 * 分档阈值:唯一来源。
 * 出处:用户裁定 2026-11-17,三档连续(≥85 放心 / 60~84 关注 / <60 风险),40~60 空档取消。
 * 只登记两条下界(含):第三档是「其余全部」(含 <60、负数与非有限数),故不另设 riskMax。
 */
export const CREDIT_TIER_THRESHOLDS = {
  /** 放心档下界(含):≥85 */
  excellentMin: 85,
  /** 关注档下界(含):≥60,同时是风险档上界(<60) */
  goodMin: 60,
} as const

/** 分档词条:档位键 + 中文文案 + 该档下界(含) */
export interface CreditTierEntry {
  /** 档位键 */
  readonly tier: CreditTier
  /** 中文档位名 */
  readonly label: string
  /** 本档分数下界(含) */
  readonly min: number
}

/**
 * 分档字典:三档连续,无空档、无重叠。
 * 中文文案沿用既有口径:「放心」取自 apps/docs/UI设计规范.md §2.5「放心供应商」的档位名,
 * 「关注」「风险」为本轮定档新登记的业务档位名,不改写既有语义。
 */
export const CREDIT_TIER_DICTIONARY: Record<CreditTier, CreditTierEntry> = {
  /** 放心档:≥85,色取 packages/ui 侧 success 语义档 */
  excellent: {
    tier: CreditTier.EXCELLENT,
    label: '放心',
    min: CREDIT_TIER_THRESHOLDS.excellentMin,
  },
  /** 关注档:60~84,色取 packages/ui 侧 warning 语义档 */
  good: { tier: CreditTier.GOOD, label: '关注', min: CREDIT_TIER_THRESHOLDS.goodMin },
  /** 风险档:<60,色取 packages/ui 侧 error 语义档;下界取 0,负数与非有限数同样落在本档 */
  risk: { tier: CreditTier.RISK, label: '风险', min: 0 },
}

/**
 * 分数 → 档位键。
 *
 * 判定顺序由高到低:≥85 → excellent;≥60 → good;其余(含负数)→ risk。
 * **非有限数(NaN / Infinity / -Infinity)一律归 risk**:分数来自后端,
 * 缺失或异常时前端按最保守档位呈现并提示,不抛错、不返回 undefined,避免页面崩
 * (design.md D3 同类降级口径)。-Infinity 由「其余」分支自然落入 risk。
 */
export function getCreditTier(score: number): CreditTier {
  // Number.isFinite 同时排除 NaN / Infinity / -Infinity;非有限数不进区间比较,直接落风险档
  if (!Number.isFinite(score)) {
    return CreditTier.RISK
  }
  if (score >= CREDIT_TIER_THRESHOLDS.excellentMin) {
    return CreditTier.EXCELLENT
  }
  if (score >= CREDIT_TIER_THRESHOLDS.goodMin) {
    return CreditTier.GOOD
  }
  return CreditTier.RISK
}

/**
 * 分数 → 分档词条:消费方一次拿到档位键、中文文案与下界,不必自己再查字典。
 * 入参口径与 getCreditTier 一致,任何输入都返回确定条目,不抛错。
 */
export function getCreditTierEntry(score: number): CreditTierEntry {
  return CREDIT_TIER_DICTIONARY[getCreditTier(score)]
}
