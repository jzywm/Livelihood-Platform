/**
 * 找好店品类字典 —— 本期为 CRED 现有品类快照，后端新增品类须同步本表，
 * 长期解法是契约枚举接口（P-64：`category` 在契约里仍是无 `enum` 的自由字符串，
 * 见 `docs/联调口径/pending.md` 的已登记缺口）。
 *
 * 分层口径（openspec/changes/unblock-pc-crawl-and-fix-category-filter design.md D1）：
 * - 本文件是「跨端常量唯一出口」（`packages/shared/src/index.ts` 文件头）里的品类唯一来源，
 *   页面与小程序端 MUST 引用本表，MUST NOT 各自再写一份品类字面量；
 * - 本文件只承载「品类值 + 中文标签」，不含展示决策（控件形态在页面层），shared 不依赖任何 UI 库；
 * - 顺序固定为 农资 / 生鲜 / 粮油 / 餐饮 / 家政 / 维修 / 零售（design D1 与 CRED 现有品类展示顺序），
 *   MUST NOT 按拼音或字母重排。
 *
 * 为什么是快照而不是接口：品类枚举接口需要改 `services/cred/docs/openapi.yaml` 并新增端点，
 * 超出本变更写域；代价是后端新增品类时前端会滞后，以「文件头提示 + 单测锁定字典」缓解（design Risks）。
 */

/** 品类项：CRED 现有品类，顺序即展示顺序（design D1，七项，不增不删） */
export const SHOP_CATEGORIES = ['农资', '生鲜', '粮油', '餐饮', '家政', '维修', '零售'] as const

/** 品类值：直接取字典项的字面量联合，页面不得另造同名字符串类型 */
export type ShopCategory = (typeof SHOP_CATEGORIES)[number]

/**
 * 品类下拉选项：形状与 `@minsheng/ui` 的 `FilterOption`（`readonly value: string` / `readonly label: string`）
 * 结构兼容，页面把本表直接交给 `FilterBar` 的 `type: 'select'` 即可，无需转换。
 */
export interface ShopCategoryOption {
  /**
   * 选项值：空串表示「全部」（不筛选）。
   * 空串而非 `undefined` / `'全部'`，因为地址栏 `?category=` 的清除语义依赖空串（design D2）。
   */
  readonly value: '' | ShopCategory
  /** 白话标签：「全部」或品类名本身 */
  readonly label: string
}

/** 「全部」选项的标签：空值选项的唯一文案，页面不得另写字面量 */
export const SHOP_CATEGORY_ALL_LABEL = '全部'

/**
 * 品类下拉选项：由 `SHOP_CATEGORIES` 派生（不手写第二份品类字面量，避免两处漂移）。
 * 首项为空值「全部」，其后按字典顺序追加七个品类。
 */
export const SHOP_CATEGORY_OPTIONS: readonly ShopCategoryOption[] = [
  { value: '', label: SHOP_CATEGORY_ALL_LABEL },
  ...SHOP_CATEGORIES.map((category): ShopCategoryOption => ({
    value: category,
    label: category,
  })),
]