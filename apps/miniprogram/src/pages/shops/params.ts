/**
 * P-03 找好店参数归一(任务 2.3;R8:逻辑放 TS,`.vue` 只装配)。
 *
 * 契约:`GET /cred/merchants`(`services/cred/docs/openapi.yaml:82`)只有
 * `page` / `pageSize` / `category` / `keyword` / `minScore` 五个查询参数——**没有** `sort`、
 * 坐标 / 区域入参;响应 `MerchantListItem`(:646)只有
 * `merchantId/name/category/creditScore/reviewRate/complaintRate`。因此 M1 只按契约现有的
 * 关键词 / 品类 / 信用分筛选与信用分序渲染,**不实现**商品卡、距离、排序控件(**口径 P-18**)。
 *
 * 「按信用分降序」是服务端序(`ORDER BY credit_score DESC`),前端不得二次排序改语义:
 * 本文件不产出任何排序参数,列表也不调用 `sort`。
 *
 * 归一规则(逐条对应 2.3 的验收):
 * - `pageSize`:契约 `PageSize` 默认 20、上限 100;超限夹到 100,非数字 / 0 / 负数回退 20;
 * - `page`:从 1 开始;0 / 负数 / 非整数 / 非数字回退 1;
 * - `keyword` / `category`:去首尾空白并截到契约 `maxLength` 50;归一后为空即视为「未设置」;
 * - `minScore`:契约 `minimum: 0` / `maximum: 100`;0 与 100 是合法边界值。用户显式填写的非法值
 *   (非数字 / 越界)**不是**归一问题而是输入错误:由 `checkShopsMinScore` 在页面入口拦下并就地
 *   提示(spec「非法信用分就地提示」,BUG-005),`normalizeMinScore` 只作为非用户输入路径的兜底;
 * - 空值绝不进 query:空串会被服务端当作等值过滤,把列表过滤成 0 条。
 */

/** 契约 `keyword` / `category` 的 `maxLength`(`services/cred/docs/openapi.yaml:98,105`) */
export const SHOPS_TEXT_MAX_LENGTH = 50

/** 契约 `PageSize` 的 `default`(services/_common/openapi.yaml:45) */
export const SHOPS_PAGE_SIZE_DEFAULT = 20

/** 契约 `PageSize` 的 `maximum`(services/_common/openapi.yaml:44) */
export const SHOPS_PAGE_SIZE_MAX = 100

/** 契约 `Page` 的 `minimum`(services/_common/openapi.yaml:33) */
export const SHOPS_FIRST_PAGE = 1

/** 契约 `minScore` 的合法区间(`services/cred/docs/openapi.yaml:113-114`) */
export const SHOPS_MIN_SCORE_MIN = 0
export const SHOPS_MIN_SCORE_MAX = 100

/** 页面筛选项的原始输入(输入框、页面 query 都可塞进来,一律按 unknown 归一) */
export interface ShopsFilterInput {
  readonly keyword?: unknown
  readonly category?: unknown
  readonly minScore?: unknown
  readonly page?: unknown
  readonly pageSize?: unknown
}

/** 归一后的页面参数:`null` 表示「该筛选未设置」,与空串严格区分 */
export interface ShopsQueryParams {
  readonly keyword: string | null
  readonly category: string | null
  readonly minScore: number | null
  readonly page: number
  readonly pageSize: number
}

/**
 * `GET /cred/merchants` 的查询参数(键名即契约名)。
 *
 * 用 type 而非 interface:请求层的 `query` 是 `Record<string, ...>`,type 字面量才能直接赋值,
 * interface 没有隐式索引签名(TS 的既有约束)。
 */
export type MerchantsQuery = {
  readonly page: number
  readonly pageSize: number
  readonly keyword?: string
  readonly category?: string
  readonly minScore?: number
}

/** 空筛选 + 第 1 页 + 契约默认页大小:清除筛选与首次进入都回到这一组 */
export const DEFAULT_SHOPS_QUERY_PARAMS: ShopsQueryParams = {
  keyword: null,
  category: null,
  minScore: null,
  page: SHOPS_FIRST_PAGE,
  pageSize: SHOPS_PAGE_SIZE_DEFAULT,
}

/** 非负整数解析:非数字 / 空串 → null(交给调用方决定默认值) */
const readNumber = (value: unknown): number | null => {
  const text =
    typeof value === 'number'
      ? String(value)
      : typeof value === 'string'
        ? value.trim()
        : ''
  if (text === '') return null
  const parsed = Number(text)
  return Number.isFinite(parsed) ? parsed : null
}

/** 文本筛选:去首尾空白 + 截到契约 `maxLength`;归一后为空即未设置 */
const normalizeText = (value: unknown): string | null => {
  if (typeof value !== 'string') return null
  const trimmed = value.trim().slice(0, SHOPS_TEXT_MAX_LENGTH)
  return trimmed === '' ? null : trimmed
}

/** 页码:`1` 起;0 / 负数 / 小数 / 非数字回退 1(不把 `page=1.5` 这种坏值发给服务端) */
const normalizePage = (value: unknown): number => {
  const parsed = readNumber(value)
  if (parsed === null || !Number.isInteger(parsed) || parsed < SHOPS_FIRST_PAGE) {
    return SHOPS_FIRST_PAGE
  }
  return parsed
}

/**
 * 页大小:非数字 / 0 / 负数回退默认 20;超上限夹到 100;小数向下取整后再判下限。
 * `0.5` 向下取整为 0、不在 `[1,100]` 内,走默认值。
 */
const normalizePageSize = (value: unknown): number => {
  const parsed = readNumber(value)
  if (parsed === null || parsed < 1) return SHOPS_PAGE_SIZE_DEFAULT
  const floored = Math.floor(parsed)
  if (floored < 1) return SHOPS_PAGE_SIZE_DEFAULT
  return Math.min(floored, SHOPS_PAGE_SIZE_MAX)
}

/**
 * 最低信用分:契约区间 `[0, 100]`(含边界)。
 * 空白 / 非数字 / 越界一律回退「不筛选」——这是**非用户输入路径**(默认值、路由参数)的兜底,
 * 不让坏值混进 query;用户点「筛选」时先经 `checkShopsMinScore`,非法值直接拦下不发请求。
 */
const normalizeMinScore = (value: unknown): number | null => {
  const parsed = readNumber(value)
  if (parsed === null) return null
  if (parsed < SHOPS_MIN_SCORE_MIN || parsed > SHOPS_MIN_SCORE_MAX) return null
  return parsed
}

/** 非法最低信用分的就地提示文案(spec「非法信用分就地提示」;BUG-005) */
export const SHOPS_MIN_SCORE_ERROR = '请输入 0-100 的数字'

/** 最低信用分输入的校验结果:`ok` 为 false 时带就地提示文案,调用方 MUST NOT 发请求 */
export type ShopsMinScoreCheck =
  | { readonly ok: true; readonly value: number | null }
  | { readonly ok: false; readonly message: string }

/**
 * 校验用户填写的最低信用分。
 *
 * - 空白 / 未填 → 合法且「不筛选」(返回 `value: null`);
 * - 非数字(`abc`、`1e` 之类)或超出 `[0, 100]`(`101`、`-1`)→ 非法,**就地提示并阻止本次筛选**,
 *   MUST NOT 静默丢弃后照常请求(BUG-005 的根因就是「丢弃了却装作筛过」);
 * - 0 与 100 是合法边界值,小数(如 `55.5`)也是合法下限。
 */
export const checkShopsMinScore = (value: unknown): ShopsMinScoreCheck => {
  const text =
    typeof value === 'number'
      ? String(value)
      : typeof value === 'string'
        ? value.trim()
        : ''
  if (text === '') return { ok: true, value: null }
  const parsed = readNumber(value)
  if (parsed === null) return { ok: false, message: SHOPS_MIN_SCORE_ERROR }
  if (parsed < SHOPS_MIN_SCORE_MIN || parsed > SHOPS_MIN_SCORE_MAX) {
    return { ok: false, message: SHOPS_MIN_SCORE_ERROR }
  }
  return { ok: true, value: parsed }
}

/** 原始输入 → 页面参数(唯一归一入口;页面、测试都用这一份,不各写一套) */
export const normalizeShopsParams = (raw: ShopsFilterInput = {}): ShopsQueryParams => ({
  keyword: normalizeText(raw.keyword),
  category: normalizeText(raw.category),
  minScore: normalizeMinScore(raw.minScore),
  page: normalizePage(raw.page),
  pageSize: normalizePageSize(raw.pageSize),
})

/**
 * 页面参数 → 请求 query(**只写非空值**)。
 *
 * 输出的键只有契约里的五个;`sort` / 距离 / 坐标一律不出现(**口径 P-18**)。
 * 空筛选不写键而不是写空串:请求层 `buildQuery` 只跳过 `undefined` / `null`,
 * 空串会被拼成 `keyword=`,服务端按等值过滤就会把列表过滤成 0 条。
 */
export const buildMerchantsQuery = (params: ShopsQueryParams): MerchantsQuery => {
  const query: {
    page: number
    pageSize: number
    keyword?: string
    category?: string
    minScore?: number
  } = {
    page: params.page,
    pageSize: params.pageSize,
  }
  if (params.keyword !== null) query.keyword = params.keyword
  if (params.category !== null) query.category = params.category
  if (params.minScore !== null) query.minScore = params.minScore
  return query
}
