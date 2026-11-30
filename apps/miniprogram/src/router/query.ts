/**
 * 页面 query 解析(任务 1.5;spec「参数名与契约一致」)。
 *
 * 唯一目的:把 `onLoad` 收到的原始 query 归一成**可直接交给请求层**的参数对象——
 * 键名就是后端契约里的查询参数名(出处:`services/cred/docs/openapi.yaml` 的 `/cred/redblack`、
 * `/cred/merchants`,以及 docs/02-页面接口映射.md),页面内 MUST NOT 再改名一次。
 *
 * 归一规则取 docs/01 §三 与 docs/02 的既有口径:
 * - 红黑榜:`type` ∈ ScoreSubjectType、`listType` ∈ {RED, BLACK},非法值回退默认且不报错;
 *   缺省页大小 20,上限 100(`normalizePageSize`);
 * - 一店一档:路径参数是 `merchantId`(契约名),空值返回 null 由页面呈现缺参态。
 */

/** `onLoad` 收到的原始 query */
export interface RawQuery {
  readonly [key: string]: unknown
}

/** 读一个非空字符串参数;数字按十进制字符串收,其余类型视为未提供 */
const readText = (raw: RawQuery, key: string): string | null => {
  const value = raw[key]
  if (typeof value === 'string') {
    const trimmed = value.trim()
    return trimmed === '' ? null : trimmed
  }
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return null
}

/** 读一个正整数参数:非法值一律回退 `fallback`,并按 `max` 夹紧 */
const readPositiveInt = (raw: RawQuery, key: string, fallback: number, max: number): number => {
  const text = readText(raw, key)
  if (text === null) return fallback
  const parsed = Number(text)
  if (!Number.isInteger(parsed) || parsed < 1) return fallback
  return Math.min(parsed, max)
}

/** 信用分主体类型(`ScoreSubjectType`,services/cred/docs/openapi.yaml) */
export const SCORE_SUBJECT_TYPES = ['MERCHANT', 'PERSON', 'SUPPLIER'] as const
export type ScoreSubjectType = (typeof SCORE_SUBJECT_TYPES)[number]

/** 红黑榜榜单类型(`/cred/redblack` 的 `listType`) */
export const RED_BLACK_LIST_TYPES = ['RED', 'BLACK'] as const
export type RedBlackListType = (typeof RED_BLACK_LIST_TYPES)[number]

/** 红黑榜缺省主体类型与缺省榜单(非法值回退到这里) */
export const RED_BLACK_DEFAULT_TYPE: ScoreSubjectType = 'MERCHANT'
export const RED_BLACK_DEFAULT_LIST_TYPE: RedBlackListType = 'RED'

/** 分页口径:缺省页大小 20、上限 100、页码从 1 起(docs/02 §六) */
export const DEFAULT_PAGE_SIZE = 20
export const PAGE_SIZE_MAX = 100
export const FIRST_PAGE = 1

/** `GET /cred/redblack` 的查询参数:键名即契约名,无需二次改名 */
export interface RedBlackQuery {
  readonly type: ScoreSubjectType
  readonly listType: RedBlackListType
  readonly page: number
  readonly pageSize: number
}

const isScoreSubjectType = (value: string): value is ScoreSubjectType =>
  (SCORE_SUBJECT_TYPES as readonly string[]).includes(value)

const isRedBlackListType = (value: string): value is RedBlackListType =>
  (RED_BLACK_LIST_TYPES as readonly string[]).includes(value)

/**
 * 红黑榜页 query → `GET /cred/redblack` 参数。
 * 输出的 `type` / `listType` 可直接作为请求参数使用(spec「参数名与契约一致」)。
 */
export const parseRedBlackQuery = (raw: RawQuery = {}): RedBlackQuery => {
  const type = readText(raw, 'type')
  const listType = readText(raw, 'listType')
  return {
    type: type !== null && isScoreSubjectType(type) ? type : RED_BLACK_DEFAULT_TYPE,
    listType: listType !== null && isRedBlackListType(listType) ? listType : RED_BLACK_DEFAULT_LIST_TYPE,
    page: readPositiveInt(raw, 'page', FIRST_PAGE, Number.MAX_SAFE_INTEGER),
    pageSize: readPositiveInt(raw, 'pageSize', DEFAULT_PAGE_SIZE, PAGE_SIZE_MAX),
  }
}

/** `GET /cred/merchants/{merchantId}` 的路径参数:键名即契约名 */
export interface MerchantDetailQuery {
  readonly merchantId: string
}

/** 一店一档页 query → 契约路径参数;缺 `merchantId` 返回 null(页面呈现缺参态) */
export const parseMerchantDetailQuery = (raw: RawQuery = {}): MerchantDetailQuery | null => {
  const merchantId = readText(raw, 'merchantId')
  return merchantId === null ? null : { merchantId }
}
