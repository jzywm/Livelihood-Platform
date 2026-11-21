/**
 * 脱敏函数族(姓名 / 银行卡 / 收款账号 / 车牌 / 邮箱)—— 纯函数层
 * (openspec/changes/add-frontend-utils tasks 2.3、design.md D8)。
 *
 * 统一入口规则(apps/docs/06 §2「高敏字段默认脱敏,禁止明文常驻页面」):
 * - 每个入口先检测掩码字符 `*`:命中即原样返回。后端多数高敏字段已是脱敏输出
 *   (`138****8000`、`1301**********1234`、`6222********890`、`冀A·***88`),
 *   二次脱敏会吃掉真实可见位,因此对已脱敏值必须幂等(D8)。
 * - 该规则只适用于「展示后端返回值」;用户输入校验不得复用本模块
 *   (D8 Risks:含 `*` 的输入会被原样放过)。
 * - 空值返回空串(与既有 `maskPhone`/`maskIdCard` 一致),页面据此渲染占位。
 *
 * 既有 `maskPhone` / `maskIdCard` 仍在 `utils.ts`,导出路径与行为保持不变
 * (apps/pc/src/shared-usage.test.ts 与 utils.test.ts 依赖其原口径),本文件不重复定义。
 */

/** 掩码字符:出现即视为「已脱敏」(design.md D8) */
const MASK_CHAR = '*'

/** 归一化:去首尾空格,null/undefined 视为空串 */
const normalize = (value: string | null | undefined): string => value?.trim() ?? ''

/** 已脱敏检测:值内出现掩码字符即命中,调用方据此原样返回 */
export function hasMaskChar(value: string | null | undefined): boolean {
  return normalize(value).includes(MASK_CHAR)
}

/** 按长度打码:保留首尾若干位,中段用 `*` 覆盖;首位为 `*` 时不做二次处理 */
const maskMiddle = (raw: string, head: number, tail: number): string => {
  const chars = Array.from(raw)
  const visible = Math.min(head, chars.length)
  const visibleTail = Math.min(tail, chars.length - visible)
  const hidden = chars.length - visible - visibleTail
  if (hidden < 1) {
    // 长度不足:至少保留 1 个掩码位,避免小长度值被完整展示
    if (chars.length <= 1) return MASK_CHAR
    return `${chars.slice(0, Math.max(0, chars.length - 1)).join('')}${MASK_CHAR}`
  }
  return `${chars.slice(0, visible).join('')}${MASK_CHAR.repeat(hidden)}${chars
    .slice(chars.length - visibleTail)
    .join('')}`
}

/**
 * 姓名脱敏:保留首字(3 字及以上另保留末字),其余打码。
 * 例:`张三` → `张*`、`欧阳娜娜` → `欧**娜`、单字名 → `*`。
 */
export function maskName(value: string | null | undefined): string {
  const raw = normalize(value)
  if (raw === '') return ''
  if (raw.includes(MASK_CHAR)) return raw

  const chars = Array.from(raw)
  if (chars.length === 1) return MASK_CHAR
  if (chars.length === 2) return `${chars[0]}${MASK_CHAR}`
  return `${chars[0]}${MASK_CHAR.repeat(chars.length - 2)}${chars[chars.length - 1]}`
}

/**
 * 银行卡脱敏:保留前 4 位与后 3 位,中段打码;≤4 位整体打码,5-7 位保留首末各 1 位。
 * 与后端示例口径对齐(`6222********890` 为前 4 后 3)。
 */
export function maskBankCard(value: string | null | undefined): string {
  const raw = normalize(value)
  if (raw === '') return ''
  if (raw.includes(MASK_CHAR)) return raw
  if (raw.length <= 4) return MASK_CHAR.repeat(4)
  if (raw.length <= 7) return maskMiddle(raw, 1, 1)
  return maskMiddle(raw, 4, 3)
}

/**
 * 收款账号脱敏:邮箱形态交由 `maskEmail`;其余保留前 3 位与后 4 位,中段打码。
 * ≤4 位整体打码,5-7 位保留首末各 1 位。
 */
export function maskAccountNo(value: string | null | undefined): string {
  const raw = normalize(value)
  if (raw === '') return ''
  if (raw.includes(MASK_CHAR)) return raw
  if (raw.includes('@')) return maskEmail(raw)
  if (raw.length <= 4) return MASK_CHAR.repeat(4)
  if (raw.length <= 7) return maskMiddle(raw, 1, 1)
  return maskMiddle(raw, 3, 4)
}

/**
 * 车牌脱敏:保留省份简称 + 发牌机关字母(及紧随的 `·` 分隔符)与后 2 位,中段打码。
 * 例:`冀A·88888` → `冀A·***88`(与契约示例 `冀A·***88` 同口径)、`冀A12345` → `冀A***45`。
 */
export function maskVehicleNo(value: string | null | undefined): string {
  const raw = normalize(value)
  if (raw === '') return ''
  if (raw.includes(MASK_CHAR)) return raw

  const chars = Array.from(raw)
  if (chars.length <= 2) return MASK_CHAR.repeat(chars.length)
  // 第三位是分隔符时一并保留(冀A·…),否则只保留两位前缀
  const separator = chars[2] === '·' || chars[2] === '•' || chars[2] === '.'
  const head = separator ? 3 : 2
  const tail = Math.min(2, Math.max(0, chars.length - head - 1))
  return maskMiddle(raw, head, tail)
}

/**
 * 邮箱脱敏:保留本地部分首字符与完整域名(`z***@example.com`)。
 * 不含 `@` 的非法形态整体打码,避免把账号明文原样吐出。
 */
export function maskEmail(value: string | null | undefined): string {
  const raw = normalize(value)
  if (raw === '') return ''
  if (raw.includes(MASK_CHAR)) return raw

  const at = raw.indexOf('@')
  if (at <= 0 || at === raw.length - 1) return MASK_CHAR.repeat(4)
  const local = raw.slice(0, at)
  const domain = raw.slice(at + 1)
  return `${local.slice(0, 1)}${MASK_CHAR.repeat(3)}@${domain}`
}
