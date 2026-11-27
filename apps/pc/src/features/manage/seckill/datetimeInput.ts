/**
 * 秒杀活动表单的时间输入转换(openspec 变更 add-manage-backoffice-pages · 任务 6.2)。
 *
 * 口径:
 * - 契约时间一律是 UTC ISO 8601;页面输入用原生 `<input type="datetime-local">`,
 *   值是「东八区本地时间」的 `YYYY-MM-DDTHH:mm`;
 * - 展示 / 解析统一按 `packages/shared` 的 `DISPLAY_TIME_ZONE`(Asia/Shanghai)口径,
 *   境内无夏令时,固定 `+08:00` 换算,不跟随浏览器时区,保证同一时刻在输入框与列表里一致;
 * - 解析失败返回 null,不抛错,由表单给出中文校验提示。
 */
import { DATE_PLACEHOLDER, formatDateTime } from '@minsheng/shared'

/** 东八区固定偏移(中国境内无夏令时) */
const SHANGHAI_UTC_OFFSET = '+08:00'

/** `datetime-local` 的合法形态(分钟粒度) */
const INPUT_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/

/**
 * ISO 时间 → `datetime-local` 的 value(东八区)。
 * 空值 / 非法值返回空串,让输入框显示为空而不是占位符。
 */
export function toDateTimeInputValue(iso: string | null | undefined): string {
  const formatted = formatDateTime(iso)
  if (formatted === DATE_PLACEHOLDER) return ''
  // formatDateTime 是 `YYYY-MM-DD HH:mm:ss`,输入框只要到分钟
  return formatted.slice(0, 16).replace(' ', 'T')
}

/**
 * `datetime-local` 的 value → ISO 8601(UTC)。
 * 形态不对或构造出的时间非法时返回 null(调用方据此提示,不发请求)。
 */
export function fromDateTimeInputValue(value: string): string | null {
  const match = INPUT_PATTERN.exec(value.trim())
  if (match === null) return null
  const [, year, month, day, hour, minute] = match
  const iso = `${year}-${month}-${day}T${hour}:${minute}:00${SHANGHAI_UTC_OFFSET}`
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return null

  // JS Date 会把 2026-02-31 规范化为 3 月 3 日、把 24:00 进位成次日;
  // 解析后按东八区回比年月日时分,不一致即视为非法日期,交由表单提示而不是静默改成另一天。
  const expected = `${year}-${month}-${day} ${hour}:${minute}`
  if (!formatDateTime(date.toISOString()).startsWith(expected)) return null
  return date.toISOString()
}