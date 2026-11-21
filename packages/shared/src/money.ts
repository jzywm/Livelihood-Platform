/**
 * 金额展示与格式校验 —— 纯函数层(openspec/changes/add-frontend-utils tasks 2.1、design.md D9)。
 *
 * 硬约束(apps/docs/06 §4「资金金额由服务端计算并回显,前端只展示与确认」、D9「金额只用字符串」):
 * - 只做「千分位 + 两位小数 + 可选币种符号」的字符串拼装,不参与任何运算;
 * - MUST NOT 求和、换算、按比例折算,也 MUST NOT 四舍五入后回填:超过两位小数的入参一律判为非法
 *   并降级为占位符,避免隐式舍入把契约值改成另一个金额;
 * - 契约金额是字符串两位小数(如 `3200.00`),`number` 入参只为个别端点兼容,先转字符串再走
 *   同一条字符串路径,因此不会出现浮点尾数(如 `0.30000000000000004`)被展示的情况;
 * - 空值/非法值统一返回占位符,页面不得替换成空串或 0(0 是一个真实金额,不能代表「没有金额」)。
 */

/** 金额占位符:空值、非法值、无法展示的值统一用它(页面不得自行改写) */
export const AMOUNT_PLACEHOLDER = '—'

export interface FormatMoneyOptions {
  /** 币种符号(如 `¥`);给出时加在数字前,负号仍在最前(如 `-¥1,234.50`) */
  readonly symbol?: string
  /** 是否允许负数,缺省 true:展示层需要如实显示负数金额 */
  readonly allowNegative?: boolean
  /** 空值/非法值的占位符,缺省 AMOUNT_PLACEHOLDER */
  readonly placeholder?: string
}

export interface AmountValidationOptions {
  /** 是否允许负号,缺省 false:入参校验默认只接受非负金额 */
  readonly allowNegative?: boolean
}

/** 金额字面量:可选负号 + 整数部分 + 最多两位小数(不接受科学计数法、千分位、正号) */
const AMOUNT_PATTERN = /^(-?)(\d+)(?:\.(\d{1,2}))?$/

interface ParsedAmount {
  readonly negative: boolean
  /** 已去掉前导零的整数部分 */
  readonly integer: string
  /** 已补齐到两位的小数部分 */
  readonly fraction: string
}

/**
 * 纯字符串解析:不做任何算术,只把字面量拆成「符号 / 整数 / 小数」三段。
 * 小数不足两位补 `0`(补零是字符串操作,不改变金额数值);超过两位直接判非法,不做舍入。
 */
const parseAmount = (
  value: string | number | null | undefined,
  allowNegative: boolean,
): ParsedAmount | null => {
  if (value === null || value === undefined) return null

  let raw: string
  if (typeof value === 'number') {
    // 非有限数(NaN/Infinity)无法展示;String() 对普通数值给出十进制字面量
    if (!Number.isFinite(value)) return null
    raw = String(value)
  } else {
    raw = value.trim()
  }
  if (raw === '') return null

  const match = AMOUNT_PATTERN.exec(raw)
  if (match === null) return null

  const negative = match[1] === '-'
  if (negative && !allowNegative) return null

  return {
    negative,
    integer: match[2].replace(/^0+(?=\d)/, ''),
    fraction: (match[3] ?? '').padEnd(2, '0'),
  }
}

/** 整数部分加千分位分隔符(每三位一个逗号,靠正则插入,不解析为数字) */
const groupThousands = (digits: string): string =>
  digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',')

/**
 * 金额格式化:千分位 + 两位小数 + 可选币种符号。空值/非法值返回占位符,绝不抛错。
 * 例:`formatMoney('3200.00') === '3,200.00'`、`formatMoney(1234567.8) === '1,234,567.80'`、
 * `formatMoney('3200.00', { symbol: '¥' }) === '¥3,200.00'`。
 */
export function formatMoney(
  value: string | number | null | undefined,
  options: FormatMoneyOptions = {},
): string {
  const placeholder = options.placeholder ?? AMOUNT_PLACEHOLDER
  const parsed = parseAmount(value, options.allowNegative ?? true)
  if (parsed === null) return placeholder

  const sign = parsed.negative ? '-' : ''
  const symbol = options.symbol ?? ''
  return `${sign}${symbol}${groupThousands(parsed.integer)}.${parsed.fraction}`
}

/**
 * 金额格式校验:最多两位小数、可选负号、不允许千分位/科学计数法/空白串。
 * 只判断「这个字面量能不能按金额展示」,不对数值做范围、精度或业务合理性判断
 * (业务上限由契约与后端校验,前端不另立口径)。
 */
export function isValidAmount(
  value: string | number | null | undefined,
  options: AmountValidationOptions = {},
): boolean {
  return parseAmount(value, options.allowNegative ?? false) !== null
}
