/**
 * P-11 倒计时(任务 3.1;R15 / spec「倒计时以服务端为准」)。
 *
 * 口径(R15):
 * - 基准 = 活动详情返回的**服务端时间** `serverTime`(services/prod/docs/openapi.yaml:1669,
 *   契约原文「前端用 `endAt - serverTime` 算剩余秒数,避免本地时钟漂移」);
 * - 经过时间只取**本地单调时钟**(`performance.now()`),**不得**用设备墙上时钟当基准,
 *   因此设备时钟被改快 / 往回拨都不会让倒计时跳变(R15 验收:改快 10 分钟仍正确);
 * - 每次重新拉详情都用新的 `serverTime` 重建锚点(`reanchor`),把漂移收回服务端;
 * - 单调时钟没有 `performance` 时才退回墙上时钟差值——这是降级兜底,不是基准;
 *   该降级路径没有单调性保证,已记入交付 NEEDS。
 *
 * 时间字段全部按 ISO-8601 解析;解析不出来时给「倒计时待同步」,不猜时间、不回退到设备时钟。
 */

/** 倒计时所处阶段 */
export type CountdownPhase = 'upcoming' | 'ongoing' | 'ended' | 'unknown'

/** 倒计时的一次快照(模板只读这个形状) */
export interface SeckillCountdown {
  readonly phase: CountdownPhase
  /** 距开抢 / 距结束的剩余毫秒;`unknown` 时为 null */
  readonly remainingMs: number | null
  /** 展示文案:「距开抢 00:10:00」/「距结束 00:10:00」/「已结束」/「倒计时待同步」 */
  readonly text: string
  /** 最后一分钟内的高亮标记(纯展示,不参与任何判定) */
  readonly urgent: boolean
}

/** 单调时钟不可用时的兜底说明文案 */
export const COUNTDOWN_UNAVAILABLE_TEXT = '倒计时待同步'

/** 活动已到结束时刻的文案 */
export const COUNTDOWN_ENDED_TEXT = '已结束'

/** 服务端时间缺失 / 不可解析时页面显示的倒计时(不拿设备时钟顶替) */
export const UNKNOWN_COUNTDOWN: SeckillCountdown = {
  phase: 'unknown',
  remainingMs: null,
  text: COUNTDOWN_UNAVAILABLE_TEXT,
  urgent: false,
}

/** 读单调时钟:优先 `performance.now()`(不受设备时钟调整影响) */
export const readMonotonicMs = (): number => {
  const runtime = globalThis as { performance?: { now?: () => number } }
  const now = runtime.performance?.now
  if (typeof now === 'function') {
    const value = now.call(runtime.performance)
    if (Number.isFinite(value)) return value
  }
  // 降级兜底:没有 performance 时只能用墙上时钟差值(已记入 NEEDS,不当作基准)
  return Date.now()
}

/** ISO-8601 → 毫秒;不可解析返回 null(不猜时间) */
export const parseIsoMs = (value: string | null | undefined): number | null => {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (trimmed === '') return null
  const parsed = Date.parse(trimmed)
  return Number.isFinite(parsed) ? parsed : null
}

/** 剩余毫秒 → `HH:MM:SS`(超过 99 小时按实际小时数继续显示,不截断) */
export const formatRemaining = (remainingMs: number): string => {
  const totalSeconds = Math.max(0, Math.floor(remainingMs / 1000))
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`
}

/** 服务端时钟:锚点(服务端时间 + 单调时钟读数)+ 单调经过时间 */
export interface ServerClock {
  /** 最近一次锚定的服务端时间戳(毫秒) */
  readonly serverTimeMs: number
  /** 当前服务端时间(锚点 + 单调经过时间),倒计时唯一的时间来源 */
  serverNowMs(): number
  /** 用新一次详情的 `serverTime` 重建锚点;不可解析时保留旧锚点并返回 false */
  reanchor(serverTimeIso: string | null | undefined): boolean
  /** 按开抢 / 结束时间算倒计时 */
  countdown(
    startAtIso: string | null | undefined,
    endAtIso: string | null | undefined,
  ): SeckillCountdown
}

/** 时钟装配项:单测注入可控单调源,生产用 `performance.now()` */
export interface ServerClockOptions {
  readonly monotonic?: () => number
}

/** 最后一分钟高亮阈值(纯展示) */
const URGENT_THRESHOLD_MS = 60_000

/**
 * 以服务端时间为基准建时钟。
 *
 * `serverTimeIso` 不可解析时返回 null:页面落「倒计时待同步」,不用设备时钟顶替(R15)。
 */
export const createServerClock = (
  serverTimeIso: string | null | undefined,
  options: ServerClockOptions = {},
): ServerClock | null => {
  const firstAnchor = parseIsoMs(serverTimeIso)
  if (firstAnchor === null) return null

  const monotonic = options.monotonic ?? readMonotonicMs
  let anchorServerMs = firstAnchor
  let anchorMonotonicMs = monotonic()

  /** 单调经过时间;读数为负(时钟倒退)按 0 处理,倒计时绝不因此变大 */
  const elapsedMs = (): number => {
    const delta = monotonic() - anchorMonotonicMs
    return Number.isFinite(delta) && delta > 0 ? delta : 0
  }

  const serverNowMs = (): number => anchorServerMs + elapsedMs()

  return {
    get serverTimeMs(): number {
      return anchorServerMs
    },
    serverNowMs,
    reanchor(serverTimeIso: string | null | undefined): boolean {
      const next = parseIsoMs(serverTimeIso)
      if (next === null) return false
      anchorServerMs = next
      anchorMonotonicMs = monotonic()
      return true
    },
    countdown(startAtIso, endAtIso): SeckillCountdown {
      const end = parseIsoMs(endAtIso)
      if (end === null) return UNKNOWN_COUNTDOWN

      const now = serverNowMs()
      const start = parseIsoMs(startAtIso)

      if (start !== null && now < start) {
        const remaining = start - now
        return {
          phase: 'upcoming',
          remainingMs: remaining,
          text: `距开抢 ${formatRemaining(remaining)}`,
          urgent: remaining <= URGENT_THRESHOLD_MS,
        }
      }

      if (now >= end) {
        return { phase: 'ended', remainingMs: 0, text: COUNTDOWN_ENDED_TEXT, urgent: false }
      }

      const remaining = end - now
      return {
        phase: 'ongoing',
        remainingMs: remaining,
        text: `距结束 ${formatRemaining(remaining)}`,
        urgent: remaining <= URGENT_THRESHOLD_MS,
      }
    },
  }
}
