/**
 * 资金流水审计 CSV 导出(任务 2.2;design.md D5「导出按当前筛选结果在前端拼 CSV,脱敏后落盘」)。
 *
 * 口径(逐条对应 spec Scenario「导出带范围」与任务 2.2 的验证点):
 * 1. **导出范围 = 当前筛选的全部命中**,不是当前页:取数由 `data.ts` 的 `fetchAllFundsAudit`
 *    按同一筛选循环翻页取满 `total` 后交给本文件拼装;本文件只消费「已取全的行」;
 * 2. **前端生成**:不新增后端导出接口 —— ACC-18 只有 `reconcileFunds`,契约里没有导出能力
 *    (design.md D5 已否决后端导出);
 * 3. **文件头标注生成时间、筛选条件与数据范围**(以 `#` 起首的注释行):
 *    `# 生成时间：YYYY-MM-DD HH:mm:ss`(东八区,取 `packages/shared` 的 `formatDateTime`)、
 *    `# 筛选条件：时间范围 <from> 至 <to>；对账状态 <文案>`、
 *    `# 数据范围：按当前筛选条件导出的全部命中，共 N 条`——不再出现「第 N 页」这类分页口径;
 * 4. **统一脱敏**:关联商户 → `maskName`、付款方 / 收款方账户 → `maskAccountNo`,
 *    都取自 `display.ts`(与列表同一份实现,不出现第二套规则);
 *    其余导出字段(`flowId` / `bizType` / `amount` / `occurredAt` / 对账状态)是核对必需且
 *    不含个人信息的字段,原样导出;
 * 5. **不导出的字段**:`channelOrderNo`(第三方通道交易号)与 `hash`(存证哈希)——
 *    `packages/shared` 没有对应脱敏函数,而脱敏逻辑 MUST 集中在 shared、页面不得自写一套
 *    (apps/docs/06 §2),故按「宁可不导,不可不脱敏」处理;若后续 shared 补齐入口或契约
 *    给出脱敏后的字段,再增列;
 * 6. **金额导出契约原值**(如 `3200.00`):CSV 需要被表格软件按数值读取,故不加千分位;
 *    界面上的金额格式化与空值占位只在列定义里做(`columns.tsx`),导出不二次加工;
 * 7. **落盘方式**:`Blob` + 临时 `<a download>` 触发下载,不发任何请求;用例只断言生成的
 *    CSV 文本与文件名,不真的下载。
 */
import { formatDateTime } from '@minsheng/shared'
import type { FundsAuditFlow, FundsAuditFilters } from './data'
import { maskAccount, maskMerchantName, reconcileStatusLabel } from './display'

/** 导出文件名前缀;完整文件名为 `<前缀>-YYYYMMDD-HHmmss.csv` */
export const FUNDS_EXPORT_FILE_PREFIX = 'funds-audit'

/** 未给出日期时的「时间范围」文案(不是数据值,只是文件头说明) */
export const EXPORT_DATE_UNSET = '不限'

/** 未筛选对账状态时的文案 */
export const EXPORT_STATUS_UNSET = '全部'

/**
 * 导出列(顺序与 `columns.tsx` 的列顺序一致):表头即 CSV 第二段的列名行,
 * 导出不增减列,避免「屏幕有、文件没有」的口径漂移。
 */
export const FUNDS_EXPORT_HEADERS = [
  '发生时间',
  '流水号',
  '关联商户',
  '付款方账户',
  '收款方账户',
  '业务类型',
  '金额',
  '对账状态',
] as const

/** 文件头要如实写出的导出范围:筛选条件 + 生成时间 */
export interface FundsExportOptions {
  /** 本次导出所用的筛选条件(与取数时完全一致) */
  readonly filters: FundsAuditFilters
  /** 生成时间(UTC `Date`);用例注入固定时刻以断言表头,生产路径取 `new Date()` */
  readonly generatedAt?: Date
}

/**
 * CSV 单元格转义:含逗号 / 双引号 / 换行时用双引号包裹,内部双引号翻倍(RFC 4180 口径)。
 * 不做金额换算、不做格式化,只保证一个字面量能安全落进一个单元格。
 */
const csvCell = (value: string): string => {
  if (!/[",\r\n]/.test(value)) return value
  return `"${value.replace(/"/g, '""')}"`
}

/** 生成时间(东八区 `YYYY-MM-DD HH:mm:ss`),与界面时间同一格式来源 */
const formatGeneratedAt = (generatedAt: Date): string => formatDateTime(generatedAt.toISOString())

/** 筛选条件行:时间区间与对账状态;未给出的条件如实写「不限」/「全部」,不留空 */
const filterScopeText = (filters: FundsAuditFilters): string => {
  const from = filters.from ?? EXPORT_DATE_UNSET
  const to = filters.to ?? EXPORT_DATE_UNSET
  const status = filters.reconcileStatus ?? ''
  const statusLabel = status === '' ? EXPORT_STATUS_UNSET : reconcileStatusLabel(status)
  return `时间范围 ${from} 至 ${to}；对账状态 ${statusLabel}`
}

/** 单行流水 → CSV 行(脱敏只经 display.ts,与列表完全同源) */
const toCsvRow = (flow: FundsAuditFlow): string =>
  [
    formatDateTime(flow.occurredAt),
    flow.flowId ?? '',
    maskMerchantName(flow.merchantName),
    maskAccount(flow.payerId),
    maskAccount(flow.payeeId),
    flow.bizType ?? '',
    // 契约金额原值(两位小数),不带千分位、不参与运算
    flow.amount ?? '',
    // 空值在 CSV 里留空(界面才用占位符),避免把「—」当成数据值
    flow.reconcileStatus === undefined ? '' : reconcileStatusLabel(flow.reconcileStatus),
  ]
    .map(csvCell)
    .join(',')

/**
 * 生成 CSV 文本:`#` 注释行(生成时间 / 筛选条件 / 数据范围)+ 表头 + 数据行。
 * 行数即落入文件的条数(调用方传入的已是「当前筛选的全部命中」)。
 * 文本以 `\uFEFF`(UTF-8 BOM)起首,Excel 打开中文列名与中文内容不乱码。
 */
export function buildFundsAuditCsv(
  flows: readonly FundsAuditFlow[],
  options: FundsExportOptions,
): string {
  const generatedAt = options.generatedAt ?? new Date()
  const lines = [
    '\uFEFF# 资金流水审计导出',
    `# 生成时间：${formatGeneratedAt(generatedAt)}`,
    `# 筛选条件：${filterScopeText(options.filters)}`,
    `# 数据范围：按当前筛选条件导出的全部命中，共 ${flows.length} 条`,
    FUNDS_EXPORT_HEADERS.map(csvCell).join(','),
    ...flows.map(toCsvRow),
  ]
  return `${lines.join('\r\n')}\r\n`
}

/**
 * 导出文件名:`funds-audit-YYYYMMDD-HHmmss.csv`(时间取生成时间,东八区)。
 * 同一时刻重复导出得到同名文件,便于按生成时间归档与回溯。
 */
export function fundsAuditExportFileName(generatedAt: Date = new Date()): string {
  const [date, time] = formatGeneratedAt(generatedAt).split(' ')
  return `${FUNDS_EXPORT_FILE_PREFIX}-${date.replace(/-/g, '')}-${time.replace(/:/g, '')}.csv`
}

/**
 * 落盘:Blob + 临时 `<a download>`。只负责把已生成好的文本交给浏览器下载,
 * 不再加工内容、不发起请求;下载后立刻释放对象 URL。
 */
export function downloadFundsAuditCsv(csv: string, fileName: string): void {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  anchor.style.display = 'none'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
}

export default buildFundsAuditCsv