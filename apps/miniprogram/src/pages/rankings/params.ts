/**
 * P-05 红黑榜参数归一(任务 2.5;R8:页面逻辑只放本页 `*.ts`,`.vue` 只装配)。
 *
 * 契约只有五个查询参数(`services/cred/docs/openapi.yaml:550-594`):
 * - `page` / `pageSize`:统一分页参数(`services/_common/openapi.yaml` 的 `Page` / `PageSize`);
 * - `type`:`ScoreSubjectType`(`services/cred/docs/openapi.yaml:1047-1051`),
 *   枚举 `MERCHANT` / `PERSON` / `SUPPLIER`;
 * - `listType`:`services/cred/docs/openapi.yaml:567-573` 的内联枚举,只允许 `RED` / `BLACK`;
 * - `category`:`services/cred/docs/openapi.yaml:574-580`,`type: string` + `maxLength: 50`,
 *   无枚举、无字典接口(口径 P-21:按自由文本原样透传,不做本地码表校验,只去首尾空白)。
 *
 * 缺省页大小 20、上限 100(`apps/miniprogram/docs/02-页面接口映射.md` §六);
 * 非法参数(`type=abc`、`listType=xyz`、空串、大小写混写等)一律**回退默认且不报错**:
 * 本模块是纯函数,不写日志、不抛异常,页面照常发请求。
 *
 * 口径 P-14:契约没有「本周 / 时间段」之类的时间窗参数 → 本页 MUST NOT 传,
 * 最终 query 的键集合被 `toRequestQuery()` 逐键构造限制在下面这份 allowlist 内。
 * 口径 P-19:契约 `RedBlackItem`(`services/cred/docs/openapi.yaml:1127-1158`)没有排队人数 /
 * 等待时长 / 降权分流字段 → 本页不取、不渲染这些值,也没有对应入口。
 */

import {
  RED_BLACK_LIST_TYPES,
  SCORE_SUBJECT_TYPES,
  parseRedBlackQuery,
} from '../../router'
import type { RawQuery, RedBlackListType, ScoreSubjectType } from '../../router'

export type { RawQuery, RedBlackListType, ScoreSubjectType }

/** 契约查询参数全集:页面最终下发的 query 键只允许是这五个 */
export const RANKINGS_CONTRACT_QUERY_KEYS = [
  'page',
  'pageSize',
  'type',
  'listType',
  'category',
] as const

export type RankingsContractQueryKey = (typeof RANKINGS_CONTRACT_QUERY_KEYS)[number]

/**
 * 筛选控件允许覆盖的契约参数。
 *
 * `page` / `pageSize` 是分页参数(由翻页控件与查询层负责),不属于筛选控件;
 * 因此筛选控件的参数集合恒等于这三个,多一个就是契约外入口。
 */
export const RANKINGS_FILTER_PARAMS = ['listType', 'type', 'category'] as const

export type RankingsFilterParam = (typeof RANKINGS_FILTER_PARAMS)[number]

/** `GET /cred/redblack` 的查询参数:键名即契约名,未列出的键不会出现在请求上 */
export interface RankingsQuery {
  readonly page: number
  readonly pageSize: number
  readonly type: ScoreSubjectType
  readonly listType: RedBlackListType
  readonly category?: string
}

/** 主体类型中文名:三个契约枚举值全覆盖(契约新增枚举时这里会缺键,tsc 直接报错) */
export const SUBJECT_TYPE_LABELS: Record<ScoreSubjectType, string> = {
  MERCHANT: '商户',
  PERSON: '人员',
  SUPPLIER: '供应商',
}

/** 红黑榜中文名:两个契约枚举值全覆盖 */
export const LIST_TYPE_LABELS: Record<RedBlackListType, string> = {
  RED: '红榜',
  BLACK: '黑榜',
}

/** 主体类型筛选项:取值域与顺序都取自契约 `ScoreSubjectType` */
export const SUBJECT_TYPE_OPTIONS: readonly {
  readonly value: ScoreSubjectType
  readonly label: string
}[] = SCORE_SUBJECT_TYPES.map((value) => ({ value, label: SUBJECT_TYPE_LABELS[value] }))

/** 红黑筛选项:取值域取自契约 `listType` 枚举 */
export const LIST_TYPE_OPTIONS: readonly {
  readonly value: RedBlackListType
  readonly label: string
}[] = RED_BLACK_LIST_TYPES.map((value) => ({ value, label: LIST_TYPE_LABELS[value] }))

/** 契约 `category` 的 `maxLength`(`services/cred/docs/openapi.yaml:579`) */
export const CATEGORY_MAX_LENGTH = 50

/** 品类超长的就地提示文案(spec「品类超长就地提示」;BUG-004) */
export const CATEGORY_TOO_LONG_HINT = `品类最多 ${CATEGORY_MAX_LENGTH} 个字符，请缩短后再筛选`

/**
 * 用户输入的品类是否超过契约长度。
 *
 * 输入控件用 `maxlength` 先限制,这里供 `input` 事件做兜底判断:超长时 MUST 就地提示并
 * **停止提交**,MUST NOT 把超长值原样作为筛选条件发请求(BUG-004)。
 */
export const isCategoryOverlong = (value: string): boolean => value.length > CATEGORY_MAX_LENGTH

/**
 * 品类归一:去首尾空白并按契约 `maxLength` 截到 50 字符;
 * 空串 / 纯空白 / 非字符串视为「不筛」(口径 P-21,不校验码表)。
 *
 * 长度首先由输入控件兜住(`maxlength` + 就地提示,见 `RankingsFilters.vue`);本函数是
 * **非用户输入路径**(页面 query、程序化调用)的兜底:即便拿到 60 字也不会把超长值
 * 原样发给服务端,输入非法不会被表现成「没有数据」(BUG-004)。
 */
export const normalizeCategory = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim().slice(0, CATEGORY_MAX_LENGTH)
  return trimmed === '' ? undefined : trimmed
}

/** 红黑互换:切换控件的缺省目标,也是空态引导动作的目标 */
export const otherListType = (listType: RedBlackListType): RedBlackListType =>
  listType === 'RED' ? 'BLACK' : 'RED'

/**
 * 页面 query → 契约查询参数。
 *
 * `type` / `listType` 非法值回退默认、`pageSize` 缺省 20 且夹到 100、`page` 缺省 1,
 * 全部复用查询层 `parseRedBlackQuery()` 的同一份口径(非法值不抛错、不告警);
 * 本函数只补契约里的 `category`(空值视为未提供,不构造该键)。
 */
export const normalizeRankingsQuery = (raw: RawQuery = {}): RankingsQuery => {
  const base = parseRedBlackQuery(raw)
  const page = base.page
  const pageSize = base.pageSize
  const type = base.type
  const listType = base.listType
  const category = normalizeCategory(raw.category)
  return category === undefined
    ? { page, pageSize, type, listType }
    : { page, pageSize, type, listType, category }
}

/**
 * 查询参数 → 请求层 `query`:逐键显式构造,保证键集合 ⊆ 契约 allowlist。
 *
 * `category` 无筛选时**不出现该键**(而不是带一个空串),其余四个键恒在。
 */
export const toRequestQuery = (query: RankingsQuery): Record<string, string | number> => {
  const requestQuery: Record<string, string | number> = {
    page: query.page,
    pageSize: query.pageSize,
    type: query.type,
    listType: query.listType,
  }
  if (query.category !== undefined) requestQuery.category = query.category
  return requestQuery
}
