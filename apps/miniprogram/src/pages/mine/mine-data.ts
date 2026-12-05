/**
 * 「我的」页(P-06)的数据面(任务 2.6;spec「我的页」;R8:逻辑落在本文件,`.vue` 只做装配)。
 *
 * 三条契约口径(出处 `apps/miniprogram/docs/02-页面接口映射.md` §七 与各服务 openapi):
 * - `GET /cred/score/mine` → `ScoreMineResult`(信用分 + 维度构成 + 扣分明细)。按登录主体自动定位,
 *   **不传 `personId` 等他人标识**:口径 P-24 规定人员档案仅本人/`REGULATOR` 可读,本页只读自己;
 * - `GET /acc/wallet/summary` → `WalletSummary`(`totalIn` / `totalOut` / `byType[]`);
 * - `GET /acc/wallet/flows` → `WalletFlowPage`,分页入参 `page` / `pageSize`。
 *   跨月复用**同一个 path**,只把 `from` / `to` 换成本月区间——不按月份拆成多次请求
 *   (spec「跨月流水走同一接口」)。
 *
 * 本文件只做「契约类型 → 展示视图」的取值与格式化,不引入契约外字段。
 */

import { request } from '../../request'
import type { RequestOptions } from '../../request'
import type { acc, cred } from '@minsheng/api-client'

/** 契约类型别名(唯一来源 `@minsheng/api-client` 根入口转出的 OpenAPI 生成物) */
type FlowType = acc.components['schemas']['FlowType']
type FlowDirection = acc.components['schemas']['FlowDirection']
type FlowStatus = acc.components['schemas']['FlowStatus']
type WalletFlow = acc.components['schemas']['WalletFlow']
type WalletFlowPage = acc.components['schemas']['WalletFlowPage']
type WalletSummary = acc.components['schemas']['WalletSummary']
type ScoreDim = cred.components['schemas']['ScoreDim']
type ScoreDeduction = cred.components['schemas']['ScoreDeduction']
type ScoreMineResult = cred.components['schemas']['ScoreMineResult']
type ScoreSubjectType = cred.components['schemas']['ScoreSubjectType']
/** 六方角色(唯一来源 `services/acc/docs/openapi.yaml` 的 `Role`;P-08 入口按它显隐) */
export type MineRole = acc.components['schemas']['Role']

/** 三条业务 path(与 `docs/02` §七 一一对应;跨月不改 path) */
export const SCORE_MINE_PATH = '/cred/score/mine'
export const WALLET_SUMMARY_PATH = '/acc/wallet/summary'
export const WALLET_FLOWS_PATH = '/acc/wallet/flows'

/** 流水页大小:取契约默认值 20,上限 100(`services/_common/openapi.yaml#/components/parameters/PageSize`) */
export const FLOW_PAGE_SIZE = 20
export const FLOW_PAGE_SIZE_MAX = 100

/** 月份快捷选项个数 */
export const MONTH_COUNT = 6

/** 请求注入点:生产用统一请求层,单测可注入假函数 */
export type MineRequest = <T>(path: string, options?: RequestOptions) => Promise<T>

/** 取数依赖:只暴露一个可注入的 `request` */
export interface MineDataDeps {
  readonly request?: MineRequest
}

const resolveRequest = (deps: MineDataDeps): MineRequest => deps.request ?? request

/* ────────────────────────── 展示视图(字段全部来自契约) ────────────────────────── */

export interface ScoreDimRow {
  readonly name: string
  /** 权重展示成百分比;契约未给时显示占位符,不猜 0 */
  readonly weightText: string
  readonly scoreText: string
}

export interface ScoreDeductionRow {
  readonly reason: string
  readonly pointsText: string
  /** 发生时间 + 可申诉标记(可申诉复用 TICKET D-03,契约 `appealable`) */
  readonly metaText: string
}

export interface ScoreMineView {
  readonly subjectTypeLabel: string
  readonly scoreText: string
  readonly updatedAtText: string
  readonly dims: readonly ScoreDimRow[]
  readonly deductions: readonly ScoreDeductionRow[]
}

export interface WalletSummaryTypeRow {
  readonly type: FlowType | undefined
  readonly label: string
  readonly countText: string
  readonly amount: string
}

export interface WalletSummaryView {
  readonly totalIn: string
  readonly totalOut: string
  readonly byType: readonly WalletSummaryTypeRow[]
}

export interface WalletFlowRow {
  readonly flowId: string
  readonly typeLabel: string
  readonly direction: FlowDirection
  readonly directionLabel: string
  readonly amount: string
  readonly statusLabel: string
  readonly occurredAtText: string
}

export interface WalletFlowPageView {
  readonly items: readonly WalletFlowRow[]
  readonly total: number
  readonly page: number
  readonly pageSize: number
}

/* ────────────────────────── 枚举文案(契约枚举 → 中文展示) ────────────────────────── */

const FLOW_TYPE_LABELS = {
  PAYROLL: '代发',
  SERVICE_FEE: '服务费',
  SPLIT: '分账',
  REFUND: '退款',
  OTHER: '其他',
} as const satisfies Record<FlowType, string>

const FLOW_DIRECTION_LABELS = {
  IN: '入账',
  OUT: '出账',
} as const satisfies Record<FlowDirection, string>

const FLOW_STATUS_LABELS = {
  SUCCEEDED: '成功',
  PENDING: '处理中',
  FAILED: '失败',
} as const satisfies Record<FlowStatus, string>

const SUBJECT_TYPE_LABELS = {
  MERCHANT: '商户',
  PERSON: '人员',
  SUPPLIER: '供应商',
} as const satisfies Record<ScoreSubjectType, string>

/** 流水类型文案;契约里 `byType[].type` 可缺省,缺省时显式标「未分类」而不是编一个类型 */
export const flowTypeLabel = (type: FlowType | undefined): string =>
  type === undefined ? '未分类' : FLOW_TYPE_LABELS[type]

export const flowDirectionLabel = (direction: FlowDirection): string => FLOW_DIRECTION_LABELS[direction]

export const flowStatusLabel = (status: FlowStatus): string => FLOW_STATUS_LABELS[status]

/* ────────────────────────── 格式化 ────────────────────────── */

const ISO_DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/

/**
 * `date-time` → `YYYY-MM-DD HH:mm`。
 * 只做字面量截取,不经过 `Date` 时区换算:服务端给的是 UTC,页面不擅自加 8 小时(避免两端不一致)。
 */
export const formatDateTime = (value: string): string => {
  const matched = ISO_DATE_TIME.exec(value)
  if (matched === null) return value
  return `${matched[1]}-${matched[2]}-${matched[3]} ${matched[4]}:${matched[5]}`
}

const percentText = (weight: number | undefined): string =>
  weight === undefined ? '权重未定' : `${Math.round(weight * 100)}%`

/* ────────────────────────── 契约 → 视图 ────────────────────────── */

export const toScoreMineView = (result: ScoreMineResult): ScoreMineView => ({
  subjectTypeLabel: SUBJECT_TYPE_LABELS[result.subjectType],
  scoreText: String(result.score),
  updatedAtText: formatDateTime(result.updatedAt),
  dims: result.dims.map((dim: ScoreDim) => ({
    name: dim.name,
    weightText: percentText(dim.weight),
    scoreText: String(dim.score),
  })),
  deductions: (result.deductions ?? []).map((item: ScoreDeduction) => ({
    reason: item.reason,
    pointsText: String(item.points),
    metaText:
      item.appealable === true
        ? `${formatDateTime(item.at)} · 可申诉`
        : formatDateTime(item.at),
  })),
})

export const toWalletSummaryView = (summary: WalletSummary): WalletSummaryView => ({
  totalIn: summary.totalIn,
  totalOut: summary.totalOut,
  byType: (summary.byType ?? []).map((item) => ({
    type: item.type,
    label: flowTypeLabel(item.type),
    countText: item.count === undefined ? '—' : `${item.count} 笔`,
    amount: item.amount ?? '',
  })),
})

export const toWalletFlowRow = (flow: WalletFlow): WalletFlowRow => ({
  flowId: flow.flowId,
  typeLabel: flowTypeLabel(flow.type),
  direction: flow.direction,
  directionLabel: flowDirectionLabel(flow.direction),
  amount: flow.amount,
  statusLabel: flowStatusLabel(flow.status),
  occurredAtText: formatDateTime(flow.occurredAt),
})

export const toWalletFlowPageView = (page: WalletFlowPage): WalletFlowPageView => ({
  items: (page.list ?? []).map(toWalletFlowRow),
  total: Number.isFinite(page.total) ? page.total : 0,
  page: page.page,
  pageSize: page.pageSize,
})

/* ────────────────────────── 月份与分页参数(跨月只改 query) ────────────────────────── */

export interface MonthRange {
  /** 起始日期(含),ISO 8601 date */
  readonly from: string
  /** 截止日期(含),ISO 8601 date */
  readonly to: string
}

const MONTH_PATTERN = /^(\d{4})-(\d{2})$/

const daysInMonth = (year: number, monthIndex: number): number =>
  new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate()

/**
 * `YYYY-MM` → 该月闭区间(`from` 月首、`to` 月末)。
 * 用 UTC 计算月末天数,避免本机时区在月末 ±1 天。
 */
export const toMonthRange = (month: string): MonthRange | null => {
  const matched = MONTH_PATTERN.exec(month)
  if (matched === null) return null
  const year = Number(matched[1])
  const monthNumber = Number(matched[2])
  if (monthNumber < 1 || monthNumber > 12) return null
  const day = daysInMonth(year, monthNumber - 1)
  return {
    from: `${matched[1]}-${matched[2]}-01`,
    to: `${matched[1]}-${matched[2]}-${String(day).padStart(2, '0')}`,
  }
}

/** 最近 `count` 个月(含当月),新的在前;纯函数,便于固定 `now` 断言 */
export const recentMonths = (now: number, count: number = MONTH_COUNT): string[] => {
  const date = new Date(now)
  const baseYear = date.getFullYear()
  const baseMonthIndex = date.getMonth()
  const months: string[] = []
  for (let offset = 0; offset < count; offset += 1) {
    const total = baseYear * 12 + baseMonthIndex - offset
    const year = Math.floor(total / 12)
    const month = (total % 12) + 1
    months.push(`${year}-${String(month).padStart(2, '0')}`)
  }
  return months
}

/** `YYYY-MM` → `YYYY年M月` */
export const formatMonthLabel = (month: string): string => {
  const matched = MONTH_PATTERN.exec(month)
  if (matched === null) return month
  return `${matched[1]}年${Number(matched[2])}月`
}

/** 页码归一:非法 / 小于 1 → 1(契约 `page` 从 1 开始) */
export const normalizePage = (value: number): number =>
  Number.isFinite(value) ? Math.max(1, Math.trunc(value)) : 1

/** 页大小归一:超上限夹到 100,下限 1,非法回退 20(与契约 `PageSize` 一致) */
export const normalizePageSize = (value: number): number => {
  if (!Number.isFinite(value)) return FLOW_PAGE_SIZE
  return Math.min(FLOW_PAGE_SIZE_MAX, Math.max(1, Math.trunc(value)))
}

/** 用类型别名而不是 interface:请求层的 `query` 是 `Record<string, ...>`,映射类型才有隐式索引签名 */
export type WalletFlowQuery = {
  readonly page: number
  readonly pageSize: number
  readonly from: string
  readonly to: string
}

/**
 * 流水查询参数:**page / pageSize + 本月 from/to**,不含任何按月份拆分请求的字段。
 * 按键顺序固定(page → pageSize → from → to),便于断言与排障。
 */
export const buildWalletFlowQuery = (input: {
  readonly page: number
  readonly pageSize?: number
  readonly month: string
}): WalletFlowQuery => {
  const range = toMonthRange(input.month)
  if (range === null) throw new RangeError(`月份参数不合法: ${input.month}`)
  return {
    page: normalizePage(input.page),
    pageSize: normalizePageSize(input.pageSize ?? FLOW_PAGE_SIZE),
    from: range.from,
    to: range.to,
  }
}

/* ────────────────────────── 取数 ────────────────────────── */

/** 我的信用分(构成 + 扣分明细)。不传任何参数:主体由登录态决定(口径 P-24) */
export const fetchScoreMine = async (deps: MineDataDeps = {}): Promise<ScoreMineView> => {
  const result = await resolveRequest(deps)<ScoreMineResult>(SCORE_MINE_PATH)
  return toScoreMineView(result)
}

/** 记账簿汇总(入/出/分类合计,契约 `WalletSummary`) */
export const fetchWalletSummary = async (deps: MineDataDeps = {}): Promise<WalletSummaryView> => {
  const summary = await resolveRequest(deps)<WalletSummary>(WALLET_SUMMARY_PATH)
  return toWalletSummaryView(summary)
}

/**
 * 钱包流水分页。跨月只改 query 的 `from` / `to`,path 恒为 `/acc/wallet/flows`。
 */
export const fetchWalletFlows = async (
  deps: MineDataDeps,
  options: {
    readonly page: number
    readonly pageSize?: number
    readonly month: string
  },
): Promise<WalletFlowPageView> => {
  const query = buildWalletFlowQuery(options)
  const page = await resolveRequest(deps)<WalletFlowPage>(WALLET_FLOWS_PATH, { query })
  return toWalletFlowPageView(page)
}
