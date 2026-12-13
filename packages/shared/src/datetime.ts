/**
 * 时间展示与查询参数 —— 纯函数层(openspec/changes/add-frontend-utils tasks 2.2、design.md D10)。
 *
 * 口径:
 * - 接口时间一律是 UTC ISO 8601(services/_common/openapi.yaml Envelope.timestamp 等),
 *   展示统一转 `Asia/Shanghai`,不跟随浏览器/操作系统时区;
 * - 只用内置 `Intl`,不引入日期库(D10 与「不新增运行时依赖」约束);
 * - 解析失败/空值返回统一占位符,绝不抛错中断页面(spec「非法时间值降级为占位」);
 * - 查询参数按契约粒度给出 `YYYY-MM-DD` 与 `YYYY-MM`;
 * - 本文件不做时区偏移换算以外的日期算术,也不解析非 ISO 的宽松格式。
 */

/** 展示统一的时区:平台面向境内用户,展示口径固定为东八区(D10) */
export const DISPLAY_TIME_ZONE = 'Asia/Shanghai'

/** 时间占位符:空值/非法值统一用它,页面不得自行改写 */
export const DATE_PLACEHOLDER = '—'

/**
 * 接受的 ISO 形态:日期、日期+时间(可带秒/毫秒)、可带 `Z` 或 `±HH:mm` 偏移。
 * 不匹配即视为非法,避免 `new Date()` 对 `2026/01/15` 之类格式按本地时区解析出不同结果。
 */
const ISO_INSTANT_PATTERN =
  /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/

const HAS_ZONE_PATTERN = /(?:Z|[+-]\d{2}:?\d{2})$/

/** 把 UTC ISO 字面量解析成时间点;非法/空返回 null,不抛错 */
const toInstant = (value: string | null | undefined): Date | null => {
  const raw = value?.trim() ?? ''
  if (raw === '' || !ISO_INSTANT_PATTERN.test(raw)) return null

  const withT = raw.replace(' ', 'T')
  const hasTime = withT.includes('T')
  // 契约时间不带偏移时按 UTC 解释(D10);只有日期时补零点,同样按 UTC
  const normalized = hasTime ? withT : `${withT}T00:00:00`
  const date = new Date(HAS_ZONE_PATTERN.test(normalized) ? normalized : `${normalized}Z`)
  return Number.isNaN(date.getTime()) ? null : date
}

/**
 * 东八区展示器:`hourCycle: 'h23'` 保证零点输出 `00` 而不是 `24`。
 * 复用同一个格式化器实例,避免每次调用重新构造 Intl 对象。
 */
const SHANGHAI_FORMATTER = new Intl.DateTimeFormat('en-US', {
  timeZone: DISPLAY_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})

interface ShanghaiParts {
  readonly year: string
  readonly month: string
  readonly day: string
  readonly hour: string
  readonly minute: string
  readonly second: string
}

const readShanghaiParts = (date: Date): ShanghaiParts => {
  const parts = SHANGHAI_FORMATTER.formatToParts(date)
  const pick = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? ''
  const hour = pick('hour')
  return {
    year: pick('year'),
    month: pick('month'),
    day: pick('day'),
    // 少数引擎在 h23 下仍可能给出 24,兜底成 00
    hour: hour === '24' ? '00' : hour,
    minute: pick('minute'),
    second: pick('second'),
  }
}

/** `YYYY-MM-DD HH:mm:ss`(东八区);非法/空返回占位符 */
export function formatDateTime(value: string | null | undefined): string {
  const date = toInstant(value)
  if (date === null) return DATE_PLACEHOLDER
  const p = readShanghaiParts(date)
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`
}

/**
 * `YYYY-MM-DD HH:mm`(东八区);非法/空返回占位符。
 *
 * 消费端面向用户的统一展示口径(openspec fix-miniprogram-page-defects design D2):
 * 订单、商品、我的、物流四处共用同一函数,不混用 UTC 字面量与本机时区。
 * 入参是服务端 ISO/UTC 字符串,输出按 `Asia/Shanghai` 换算后的分钟级时间。
 */
export function formatDateTimeMinute(value: string | null | undefined): string {
  const date = toInstant(value)
  if (date === null) return DATE_PLACEHOLDER
  const p = readShanghaiParts(date)
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`
}

/** `YYYY-MM-DD`(东八区);非法/空返回占位符 */
export function formatDate(value: string | null | undefined): string {
  const date = toInstant(value)
  if (date === null) return DATE_PLACEHOLDER
  const p = readShanghaiParts(date)
  return `${p.year}-${p.month}-${p.day}`
}

/**
 * 日期查询参数 `YYYY-MM-DD`(东八区);非法/空返回占位符。
 * 调用方拼查询串前应判断 `=== DATE_PLACEHOLDER` 并跳过该参数,不要把占位符发给后端。
 */
export function toDateParam(value: string | null | undefined): string {
  return formatDate(value)
}

/**
 * 月份查询参数 `YYYY-MM`(东八区);非法/空返回占位符。
 * 跨月边界按东八区本地月判断(如 UTC `2026-01-31T16:00:00Z` 为东八区 `2026-02`)。
 */
export function toMonthParam(value: string | null | undefined): string {
  const date = toInstant(value)
  if (date === null) return DATE_PLACEHOLDER
  const p = readShanghaiParts(date)
  return `${p.year}-${p.month}`
}

const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS
const DAY_MS = 24 * HOUR_MS

/**
 * 相对时间(分钟级):`刚刚` / `n 分钟前` / `n 小时前` / `n 天前`,超过 30 天回落为日期。
 * `now` 可注入,便于用例断言稳定(design.md D13 的可注入时钟);未来时间按「刚刚」处理,
 * 避免时钟偏差导致的负值文案。
 */
export function formatRelative(
  value: string | null | undefined,
  now: Date | string = new Date(),
): string {
  const target = toInstant(value)
  if (target === null) return DATE_PLACEHOLDER

  const nowInstant = now instanceof Date ? now : toInstant(now)
  if (nowInstant === null || Number.isNaN(nowInstant.getTime())) return DATE_PLACEHOLDER

  const diff = nowInstant.getTime() - target.getTime()
  if (diff < MINUTE_MS) return '刚刚'
  if (diff < HOUR_MS) return `${Math.floor(diff / MINUTE_MS)} 分钟前`
  if (diff < DAY_MS) return `${Math.floor(diff / HOUR_MS)} 小时前`
  if (diff < 30 * DAY_MS) return `${Math.floor(diff / DAY_MS)} 天前`
  return formatDate(value)
}
