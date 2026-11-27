/**
 * 资金审计页的筛选值模型(任务 2.1):`FilterBar` 的受控字符串值 ↔ 契约查询参数。
 *
 * 为什么需要这一层:
 * - `FilterBar` 只提供 `text` / `select` 两种控件(组件库的既定收窄,没有日期型),
 *   页面按父 agent 裁决用 `text` 型控件接收 `YYYY-MM-DD`;
 * - 契约 `from` / `to` 是 `format: date`(`services/acc/docs/openapi.yaml:623-634`),
 *   传入非日期会让服务端返回 1002,故在此收窄:格式不符或日期不存在(如 2026-02-30)
 *   的输入**不参与查询**,而不是把非法值发给服务端;
 * - 非法输入与起止颠倒**不静默**:前者由 `describeFundsFilterIssues` 给出可读提示,
 *   后者在本模块内按先后顺序自动纠正后再查询,并由同一函数给出「已自动调整」提示
 *   (父 agent 裁决:提示或自动纠正二选一即可,本实现两者都给,避免用户以为条件没生效);
 * - 对账状态只接受契约枚举 PENDING / RECONCILED / DIFF,其余(含「全部」的空串)视作未筛选;
 * - 纯函数层:不取数、不自持状态、不做本地过滤(过滤永远由服务端做)。
 */
import type { FundsAuditFilters, FundsReconcileStatus } from './data'
import { isFundsReconcileStatus } from './display'

/** 筛选控件的稳定键:同时是请求参数名,键值不再另起别名 */
export const FUNDS_FILTER_KEYS = {
  from: 'from',
  to: 'to',
  reconcileStatus: 'reconcileStatus',
} as const

/** 页面持有的筛选值(FilterBar 的受控值:未给出的键按空串呈现) */
export type FundsFilterValues = Readonly<Record<string, string>>

/** 筛选初始值:三项都为空——日期不限、对账状态不限(等价于不传参数) */
export const EMPTY_FUNDS_FILTER_VALUES: FundsFilterValues = {
  from: '',
  to: '',
  reconcileStatus: '',
}

/**
 * 地址栏 `?reconcileStatus=` → 筛选初值(任务 3.3 / design.md D4「地址栏 → 初始筛选」)。
 *
 * 口径:
 * - **只认契约枚举**:PENDING / RECONCILED / DIFF 成为选中项;缺失 / 空串 / 其它值一律按
 *   「未筛选」(空串)处理,不把非法值发给端点,也不让它显示成一个选中的非法选项;
 * - 严格按地址栏原值判定(不做 trim / 大小写归一,与 `routes/ManagePageEntries.tsx` 的
 *   `parseMerchantIdParam` 同一口径):`?reconcileStatus= pending` 视为非法,不「修好」成枚举;
 * - 枚举本体不在本文件重抄:收窄复用 `display.ts` 的 `isFundsReconcileStatus`(唯一枚举来源);
 * - 读一侧只负责把地址栏读成初值;写回由 `toReconcileStatusParam` 与页面共同完成(读 / 写同一枚举)。
 */
export function resolveInitialFundsFilterValues(
  rawReconcileStatus: string | null | undefined,
): FundsFilterValues {
  const status = typeof rawReconcileStatus === 'string' ? rawReconcileStatus : ''
  return {
    ...EMPTY_FUNDS_FILTER_VALUES,
    reconcileStatus: isFundsReconcileStatus(status) ? status : '',
  }
}

/**
 * 筛选值 → 地址栏 `?reconcileStatus=` 的目标值(任务 3.3 的**回写**一侧,design.md D4
 * 「之后筛选变化仍写回地址栏」)。
 *
 * - 合法枚举(PENDING / RECONCILED / DIFF)返回原值,页面据此 `set`;
 * - 空串(「全部」/ 重置)与一切非法值返回 `undefined`,页面据此 `delete` 该参数
 *   (地址栏不留 `reconcileStatus=`,与「未筛选 = 不传参数」同一表达);
 * - 与读一侧同源:仍用 `display.ts` 的 `isFundsReconcileStatus` 收窄,不另立白名单。
 */
export function toReconcileStatusParam(value: string): string | undefined {
  return isFundsReconcileStatus(value) ? value : undefined
}

/** 日期格式提示(与 FILTER_HINT 同一句口径,测试据此断言) */
export const FILTER_DATE_FORMAT_HINT = '格式应为 YYYY-MM-DD（东八区）'

/** 起止颠倒时的提示:本页会自动按先后顺序调整,不静默吞掉用户的输入 */
export const FILTER_DATE_INVERTED_HINT = '开始日期晚于结束日期，已按先后顺序自动调整'

/** `YYYY-MM-DD` 形态(契约 `format: date` 的字面量口径) */
const QUERY_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/

/**
 * 是否为可直接发给契约的日期串:形态为 `YYYY-MM-DD` 且日期真实存在。
 * 用 UTC 组装再回读三段,`2026-02-30` / `2026-13-01` 这类不存在日期会被判否。
 */
export function isQueryDate(value: string): boolean {
  const match = QUERY_DATE_PATTERN.exec(value.trim())
  if (match === null) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(Date.UTC(year, month - 1, day))
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  )
}

/**
 * 受控值里的筛选问题(用于页面提示):非法日期逐项说明,起止颠倒说明已自动调整。
 * 合法输入返回空数组,页面据此不渲染提示区。
 */
export function describeFundsFilterIssues(values: FundsFilterValues): readonly string[] {
  const from = values[FUNDS_FILTER_KEYS.from]?.trim() ?? ''
  const to = values[FUNDS_FILTER_KEYS.to]?.trim() ?? ''
  const issues: string[] = []

  if (from !== '' && !isQueryDate(from)) {
    issues.push(`开始日期${FILTER_DATE_FORMAT_HINT}，该条件不参与查询`)
  }
  if (to !== '' && !isQueryDate(to)) {
    issues.push(`结束日期${FILTER_DATE_FORMAT_HINT}，该条件不参与查询`)
  }
  if (from !== '' && to !== '' && isQueryDate(from) && isQueryDate(to) && from > to) {
    issues.push(FILTER_DATE_INVERTED_HINT)
  }

  return issues
}

/**
 * 受控值 → 查询条件。非法 / 空的输入被丢弃后以 `undefined` 表达「该条件不参与查询」,
 * 由查询层的参数归一把 `undefined` 从查询键与请求串里剔除(不会发出 `from=` 空值);
 * 起止日期颠倒时互换后再交给服务端(与 `describeFundsFilterIssues` 的提示同源)。
 */
export function toFundsAuditFilters(values: FundsFilterValues): FundsAuditFilters {
  const from = values[FUNDS_FILTER_KEYS.from]?.trim() ?? ''
  const to = values[FUNDS_FILTER_KEYS.to]?.trim() ?? ''
  const status = values[FUNDS_FILTER_KEYS.reconcileStatus] ?? ''

  const reconcileStatus: FundsReconcileStatus | undefined = isFundsReconcileStatus(status)
    ? status
    : undefined

  const validFrom = isQueryDate(from) ? from : undefined
  const validTo = isQueryDate(to) ? to : undefined
  // YYYY-MM-DD 的字典序即时间序:颠倒时互换,保证区间语义正确
  const inverted =
    validFrom !== undefined && validTo !== undefined && validFrom > validTo

  return {
    from: inverted ? validTo : validFrom,
    to: inverted ? validFrom : validTo,
    reconcileStatus,
  }
}

export default toFundsAuditFilters