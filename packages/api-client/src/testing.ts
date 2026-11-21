/**
 * 测试数据工厂与可注入时钟/随机源/传输桩
 * (openspec/changes/add-frontend-utils tasks 2.7、design.md D13)。
 *
 * 边界:
 * - 只给测试用,不进入生产包:本文件 **不** 由 `src/index.ts` 导出,页面与业务模块禁止引用;
 * - 复用 `request.ts` 的 `ApiEnvelope` / `ApiError` 类型与类,不另造第二套错误形态;
 * - `PageResult` 先按 services/_common/openapi.yaml PageResult 手写最小形态;契约类型生成
 *   (tasks 1.1)落地后改为引用生成类型,避免长期并存;
 * - 不依赖真实网络与系统时间:传输桩只在被显式调用时执行 handler,时钟与随机源完全确定。
 */
import { ApiError, type ApiEnvelope, type ApiErrorKind } from './error'

/** 统一分页结果(services/_common/openapi.yaml PageResult,放在 Envelope.data 内) */
export interface PageResult<T> {
  list: T[]
  total: number
  page: number
  pageSize: number
}

/** 信封固定时间戳:让断言不随系统时间波动(D13) */
export const FIXED_ENVELOPE_TIMESTAMP = '2026-01-01T00:00:00.000Z'

/**
 * 构造成功信封:默认 `code: 0` / `message: 'ok'` / 固定时间戳,`overrides` 覆盖任意字段
 * (断言失败码时传 `{ code: 5003, message: '网关暂不可用' }`)。
 */
export function makeEnvelope<T>(data: T, overrides: Partial<ApiEnvelope<T>> = {}): ApiEnvelope<T> {
  return {
    code: 0,
    message: 'ok',
    timestamp: FIXED_ENVELOPE_TIMESTAMP,
    data,
    ...overrides,
  }
}

/**
 * 构造分页结果:`total` 缺省取列表长度,页码从 1 起,每页 20 条(契约示例口径)。
 * 入参列表被复制,用例后续修改数组不会污染已构造的响应。
 */
export function makePage<T>(
  list: readonly T[],
  overrides: Partial<PageResult<T>> = {},
): PageResult<T> {
  return {
    list: [...list],
    total: list.length,
    page: 1,
    pageSize: 20,
    ...overrides,
  }
}

/** 各类结构化错误的缺省文案:与 request.ts 的抛出文案同口径 */
const DEFAULT_ERROR_MESSAGE: Record<ApiErrorKind, string> = {
  network: '网络异常，请检查网络后重试',
  timeout: '请求超时，请稍后重试',
  http: '请求失败（HTTP 500）',
  unauthenticated: '登录已过期，请重新登录',
  forbidden: '无权限访问该资源',
  business: '业务处理失败',
  'mfa-required': '该操作需二次验证',
  'rate-limited': '操作过于频繁，请稍后重试',
  'idempotency-conflict': '该笔操作已提交过，请勿重复提交',
}

/** `makeApiError` 的可覆盖字段(不含 kind,避免与首参冲突) */
export interface ApiErrorOverrides {
  readonly message?: string
  readonly code?: number
  readonly status?: number
  readonly traceId?: string
  readonly cause?: unknown
}

/** 构造结构化错误:kind 决定四态走向,code/status/traceId 按用例覆盖 */
export function makeApiError(kind: ApiErrorKind, overrides: ApiErrorOverrides = {}): ApiError {
  return new ApiError(overrides.message ?? DEFAULT_ERROR_MESSAGE[kind], {
    kind,
    code: overrides.code,
    status: overrides.status,
    traceId: overrides.traceId,
    cause: overrides.cause,
  })
}

/** 可注入时钟:只读时间点,避免用例依赖真实时间 */
export interface FixedClock {
  /** 返回时间点的新副本(调用方修改不会影响后续调用) */
  now(): Date
  /** 返回固定 ISO 字符串 */
  iso(): string
}

/** 构造固定时钟;非法 ISO 直接抛错,避免用例静默跑在 Invalid Date 上 */
export function fixedClock(iso: string): FixedClock {
  const instant = new Date(iso)
  if (Number.isNaN(instant.getTime())) throw new TypeError(`fixedClock 收到非法时间：${iso}`)
  const time = instant.getTime()
  return {
    now: () => new Date(time),
    iso: () => instant.toISOString(),
  }
}

/** 可注入随机源:幂等键生成与 UUID 断言都走它(D13) */
export interface RandomSource {
  /** [0, 1) 的确定性浮点数 */
  next(): number
  /** 确定性 UUID v4 形态(同 seed 同序列) */
  uuid(): string
}

/** PRNG 步进常量(mulberry32) */
const PRNG_INCREMENT = 0x6d2b79f5

/** mulberry32:小巧的确定性 PRNG,不引第三方库,同 seed 同序列 */
const mulberry32 = (seed: number): (() => number) => {
  let state = seed >>> 0
  return (): number => {
    state = (state + PRNG_INCREMENT) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * 构造确定性随机源:`fixedRandom(42)` 两次得到相同的 `next()` 序列与相同 UUID 序列。
 * UUID 版本位(第 7 字节高 4 位 = 4)与变体位(第 9 字节高 2 位 = 10)按 RFC 4122 填充。
 */
export function fixedRandom(seed = 1): RandomSource {
  const next = mulberry32(seed)

  const uuid = (): string => {
    const bytes: number[] = []
    for (let index = 0; index < 16; index += 1) {
      bytes.push(Math.floor(next() * 256))
    }
    bytes[6] = (bytes[6] & 0x0f) | 0x40
    bytes[8] = (bytes[8] & 0x3f) | 0x80
    const hex = bytes.map((byte) => byte.toString(16).padStart(2, '0')).join('')
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
  }

  return { next, uuid }
}

/** 传输桩记录的一次调用 */
export interface StubTransportCall {
  readonly url: string
  readonly init: RequestInit
}

/** 传输桩的响应处理器:可返回响应,也可抛出以模拟网络中断/超时 */
export type StubHandler = (call: StubTransportCall) => Response | Promise<Response>

/** 可注入的 fetch 桩:显式调用才执行 handler,绝不落到真实网络 */
export interface StubTransport {
  readonly fetch: typeof globalThis.fetch
  readonly calls: StubTransportCall[]
  lastCall(): StubTransportCall | undefined
}

const readRequestUrl = (input: RequestInfo | URL): string => {
  if (typeof input === 'string') return input
  if (input instanceof URL) return input.toString()
  return input.url
}

/**
 * 构造 fetch 桩:把调用记入 `calls` 后交给 `handler`。
 * 用法:`vi.stubGlobal('fetch', stubTransport(...).fetch)`;handler 抛错即模拟网络失败,
 * 用例断言「不发起真实请求」时只需确认真实 fetch 未被调用。
 */
export function stubTransport(handler: StubHandler): StubTransport {
  const calls: StubTransportCall[] = []

  const fetchStub = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const call: StubTransportCall = { url: readRequestUrl(input), init: init ?? {} }
    calls.push(call)
    return handler(call)
  }

  return {
    fetch: fetchStub as typeof globalThis.fetch,
    calls,
    lastCall: () => calls[calls.length - 1],
  }
}

/** 构造 JSON 响应,便于 handler 返回包络体 */
export function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}
