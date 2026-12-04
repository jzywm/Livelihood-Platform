/**
 * 幂等意图层(openspec/changes/add-frontend-utils tasks 3.1 / 3.2 / 3.3 / 3.4、
 * design.md D2–D5)。
 *
 * 本文件只放「与 React 和传输实现无关」的部分:
 * - 契约要求 `Idempotency-Key` 的 12 条写接口表(表由本变更持有,传输层不得替换键,D7;
 *   `complete-trade-service` 1.2/1.6 追加 `/review`、`/cancel`、`/accept` 三条;
 *   `complete-miniprogram-consumer` 7.4 补登秒杀扣减 `/prod/seckill/activities/{actId}/order`);
 * - 键形态 `<场景 slug>:<uuid v4>`(D2);
 * - 请求体指纹的规范化序列化与不可逆短哈希(D3、D4);
 * - 结果三分类:成功 / 明确失败 / 未知(D5);
 * - 内存键状态的纯函数(hook 复用,不依赖 React)。
 *
 * 边界:
 * - 本文件不读浏览器存储、不访问网络、不抛业务异常;
 * - 传输层 `request.ts` 只透传调用方给出的键,这里不修改它(该文件属 axios 传输变更);
 * - 持久化与账号隔离在 apps/pc 的意图层完成(需要 safeStorage 与 sessionStore)。
 */

/** 契约中的幂等键请求头(services/_common/openapi.yaml 与 8 份业务契约共用) */
export const IDEMPOTENCY_KEY_HEADER = 'Idempotency-Key'

/** 契约上限 64;本变更给自己留出更严的上限(D2) */
export const IDEMPOTENCY_KEY_MAX_LENGTH = 57

/** 场景前缀可用长度:57 - 1(冒号)- 36(uuid v4) = 20(D2) */
export const IDEMPOTENCY_SLUG_MAX_LENGTH = 20

/** 写方法:只允许真正可能产生副作用的四个方法 */
export type IdempotentMethod = 'POST' | 'PUT' | 'PATCH' | 'DELETE'

/** 一条幂等写接口的契约表项 */
export interface IdempotentWrite {
  readonly method: IdempotentMethod
  /** 契约路径模式,动态段写成 `{param}` */
  readonly pattern: string
  /** 场景 slug:进入键前缀,让排障时一眼看出键属于哪个接口(D2) */
  readonly slug: string
}

/**
 * 12 条契约声明了 `Idempotency-Key` 的写接口(前 8 条见 `add-frontend-utils` 3.1;
 * 第 9–11 条由 `complete-trade-service` 1.2 声明、1.6 登记,键作用域 `orderId + operation`;
 * 第 12 条由 `complete-miniprogram-consumer` 7.4 登记,是秒杀扣活动库存,键作用域 `actId + accountId`,
 * 同键重放返回同一凭证、不二次扣减)。
 *
 * ACC 的 bind / replace 共用一个场景 slug:`acc.bind`——两者是同一业务意图的
 * 「首次绑定」与「换绑」,同场景复用键才能让后端按场景回放(design.md Context)。
 */
export const IDEMPOTENT_WRITES = [
  { method: 'POST', pattern: '/acc/wallet/bind', slug: 'acc.bind' },
  { method: 'PUT', pattern: '/acc/wallet/bindings/{bindingId}', slug: 'acc.bind' },
  { method: 'POST', pattern: '/acc/funds/reconcile', slug: 'acc.reconcile' },
  { method: 'POST', pattern: '/dash/coupons/claim', slug: 'dash.coupon' },
  { method: 'POST', pattern: '/settle/payroll/disburse', slug: 'settle.payroll' },
  { method: 'POST', pattern: '/settle/gig/disburse', slug: 'settle.gig' },
  { method: 'POST', pattern: '/settle/freight/release', slug: 'settle.freight' },
  { method: 'POST', pattern: '/trade/orders', slug: 'trade.order' },
  { method: 'POST', pattern: '/trade/orders/{orderId}/review', slug: 'trade.review' },
  { method: 'POST', pattern: '/trade/orders/{orderId}/cancel', slug: 'trade.cancel' },
  { method: 'POST', pattern: '/trade/orders/{orderId}/accept', slug: 'trade.accept' },
  { method: 'POST', pattern: '/prod/seckill/activities/{actId}/order', slug: 'prod.seckill' },
] as const satisfies readonly IdempotentWrite[]

/** 表项的精确类型(方法/路径/slug 都是字面量) */
export type IdempotentWriteEntry = (typeof IDEMPOTENT_WRITES)[number]

/** 已登记的场景 slug */
export type IdempotentSlug = IdempotentWriteEntry['slug']

/** 正则元字符转义:路径模式里只把 `{param}` 当动态段,其余字符原样匹配 */
const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * 把契约路径模式编译成整段匹配:
 * - `{bindingId}` → `[^/]+`(至少一个非斜杠字符,不会跨路径段);
 * - 允许末尾多一个斜杠,其余必须逐段相等。
 */
const compilePattern = (pattern: string): RegExp => {
  const source = pattern
    .split('/')
    .map((segment) => (/^\{[^/{}]+\}$/.test(segment) ? '[^/]+' : escapeRegExp(segment)))
    .join('/')
  return new RegExp(`^${source}/?$`)
}

const COMPILED_WRITES = IDEMPOTENT_WRITES.map((write) => ({
  write,
  matcher: compilePattern(write.pattern),
}))

/**
 * 路径归一化:去掉查询串与 hash、补齐前导斜杠、去掉末尾斜杠。
 * 只做「同一个路径的不同写法」归一,不改变路径段内容。
 */
const normalizePath = (path: string): string => {
  const cut = path.search(/[?#]/)
  const withoutQuery = (cut === -1 ? path : path.slice(0, cut)).trim()
  if (withoutQuery === '') return '/'
  const withLeading = withoutQuery.startsWith('/') ? withoutQuery : `/${withoutQuery}`
  if (withLeading.length === 1) return withLeading
  const withoutTrailing = withLeading.replace(/\/+$/, '')
  return withoutTrailing === '' ? '/' : withoutTrailing
}

/**
 * 把具体请求路径回溯到契约表项:方法大小写无关,动态段按 `[^/]+` 匹配。
 * 表外路径(含读接口、写接口的其他方法、动态段多一级)返回 undefined。
 */
export function matchIdempotentWrite(
  method: string | null | undefined,
  path: string | null | undefined,
): IdempotentWriteEntry | undefined {
  if (typeof method !== 'string' || typeof path !== 'string') return undefined
  const normalizedMethod = method.trim().toUpperCase()
  const normalizedPath = normalizePath(path)
  const matched = COMPILED_WRITES.find(
    ({ write, matcher }) => write.method === normalizedMethod && matcher.test(normalizedPath),
  )
  return matched?.write
}

/** UUID v4 形态:第 3 段以 4 开头,第 4 段以 8/9/a/b 开头(RFC 4122) */
const UUID_V4_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

/** 场景 slug:小写字母/数字,允许点、下划线、连字符作为分隔 */
const SLUG_PATTERN = /^[a-z0-9]+(?:[._-][a-z0-9]+)*$/

/** 可注入的 UUID v4 生成器(测试注入固定序列,design.md D13) */
export type UuidGenerator = () => string

/** 随机源:既支持函数,也兼容测试工厂 fixedRandom() 的 `{ uuid() }` 形态 */
export type IdempotencyRandom = UuidGenerator | { readonly uuid: () => string }

const resolveUuid = (random: IdempotencyRandom): string =>
  typeof random === 'function' ? random() : random.uuid()

interface CryptoLike {
  randomUUID?: () => string
  getRandomValues?: (array: Uint8Array) => Uint8Array
}

const readCrypto = (): CryptoLike | undefined =>
  (globalThis as { crypto?: CryptoLike }).crypto

/** 16 字节按 RFC 4122 填版本位与变体位后转标准 UUID 字符串 */
const uuidFromBytes = (bytes: Uint8Array): string => {
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/** 最后的兜底随机源:仅在 crypto 完全不可用时使用(不用于安全场景) */
const fillRandomly = (bytes: Uint8Array): void => {
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Math.floor(Math.random() * 256)
  }
}

/**
 * 默认 UUID v4 生成器:
 * - 安全上下文优先 `crypto.randomUUID()`;
 * - 非安全上下文(HTTP 内网、部分 Electron 环境)回退 `crypto.getRandomValues()` 手搓 v4;
 * - 连 crypto 都没有时退到 Math.random,只作为最后兜底(不用于安全场景)。
 */
export const defaultUuidV4: UuidGenerator = () => {
  const source = readCrypto()
  if (source !== undefined && typeof source.randomUUID === 'function') {
    try {
      const generated = source.randomUUID()
      if (UUID_V4_PATTERN.test(generated)) return generated.toLowerCase()
    } catch {
      // 安全上下文判定失败 / API 被禁用:继续走 getRandomValues
    }
  }

  const bytes = new Uint8Array(16)
  if (source !== undefined && typeof source.getRandomValues === 'function') {
    try {
      source.getRandomValues(bytes)
    } catch {
      fillRandomly(bytes)
    }
  } else {
    fillRandomly(bytes)
  }
  return uuidFromBytes(bytes)
}

/**
 * 生成 `Idempotency-Key`:`<slug>:<uuid v4>`,总长 ≤ 57(D2)。
 * `random` 可注入(函数或测试工厂的 `{ uuid() }`),让用例得到确定的键;
 * 非法 slug / 非法 UUID 直接抛错,避免把「看不出场景」或「不是 v4」的键发到后端。
 */
export function newIdempotencyKey(
  slug: string,
  random: IdempotencyRandom = defaultUuidV4,
): string {
  if (!SLUG_PATTERN.test(slug)) {
    throw new TypeError(`幂等键场景 slug 非法：${JSON.stringify(slug)}`)
  }
  if (slug.length > IDEMPOTENCY_SLUG_MAX_LENGTH) {
    throw new RangeError(
      `幂等键场景 slug 过长：${slug.length} > ${IDEMPOTENCY_SLUG_MAX_LENGTH}（总长上限 ${IDEMPOTENCY_KEY_MAX_LENGTH}）`,
    )
  }

  const uuid = resolveUuid(random)
  if (!UUID_V4_PATTERN.test(uuid)) {
    throw new TypeError(`幂等键需要 uuid v4，收到：${JSON.stringify(uuid)}`)
  }

  const key = `${slug}:${uuid.toLowerCase()}`
  if (key.length > IDEMPOTENCY_KEY_MAX_LENGTH) {
    throw new RangeError(`幂等键总长超过 ${IDEMPOTENCY_KEY_MAX_LENGTH}：${key.length}`)
  }
  return key
}

/** 请求体里不参与指纹的易变字段(D4):一次性的验证码/令牌/时间戳,变化不代表业务意图变化 */
export const FINGERPRINT_VOLATILE_FIELDS: ReadonlySet<string> = new Set([
  'captchaToken',
  'verifyToken',
  'mfaToken',
  'smsCode',
  'requestId',
  'clientTime',
])

/**
 * 规范化:对象键排序、数组保序、剔除易变字段(任意层级)、丢弃 undefined/函数/符号。
 * 输出可直接 `JSON.stringify`;循环引用编码成固定标记,不抛错。
 */
const canonicalize = (value: unknown, seen: Set<object>): unknown => {
  if (value === null) return null

  const valueType = typeof value
  if (valueType === 'string' || valueType === 'boolean') return value
  if (valueType === 'number') {
    const numeric = value as number
    if (!Number.isFinite(numeric)) return null
    return Object.is(numeric, -0) ? 0 : numeric
  }
  if (valueType === 'bigint') return `${(value as bigint).toString()}n`
  if (valueType === 'undefined' || valueType === 'function' || valueType === 'symbol') {
    return undefined
  }

  if (value instanceof Date) {
    const time = value.getTime()
    return Number.isNaN(time) ? null : value.toISOString()
  }

  if (Array.isArray(value)) {
    if (seen.has(value)) return '[Circular]'
    seen.add(value)
    const result = value.map((item) => {
      const canonical = canonicalize(item, seen)
      return canonical === undefined ? null : canonical
    })
    seen.delete(value)
    return result
  }

  if (typeof value === 'object') {
    const object = value as object
    if (seen.has(object)) return '[Circular]'
    seen.add(object)

    const result: Record<string, unknown> = Object.create(null) as Record<string, unknown>
    const record = object as Record<string, unknown>
    for (const key of Object.keys(record).sort()) {
      if (FINGERPRINT_VOLATILE_FIELDS.has(key)) continue
      const canonical = canonicalize(record[key], seen)
      if (canonical !== undefined) result[key] = canonical
    }

    seen.delete(object)
    return result
  }

  // 理论上到不了这里(前面已覆盖所有 typeof);保底按不可序列化处理
  return null
}

/** cyrb53:两段 53 位混合,输出稳定且不依赖平台(不引第三方哈希库) */
const cyrb53 = (input: string, seed: number): number => {
  let h1 = 0xdeadbeef ^ seed
  let h2 = 0x41c6ce57 ^ seed

  for (let index = 0; index < input.length; index += 1) {
    const character = input.charCodeAt(index)
    h1 = Math.imul(h1 ^ character, 2654435761)
    h2 = Math.imul(h2 ^ character, 1597334677)
  }

  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507)
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507)
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909)

  return 4294967296 * (2097151 & h2) + (h1 >>> 0)
}

/** 32 位片段转 8 位十六进制,两段拼成 64 位十六进制(16 字符) */
const hashSegment = (value: number): string => (value >>> 0).toString(16).padStart(8, '0')

/**
 * 请求体指纹:规范化序列化后取 64 位十六进制短哈希(D4)。
 * 输出不含任何请求明文;同一意图(键序不同、易变字段不同)得到同一指纹。
 */
export function fingerprint(payload: unknown): string {
  const canonical = canonicalize(payload, new Set<object>())
  const text = canonical === undefined ? 'undefined' : JSON.stringify(canonical)
  const low = cyrb53(text, 0x9e3779b9)
  const high = cyrb53(text, 0x85ebca6b)
  return `${hashSegment(low)}${hashSegment(high)}`
}

/** 三类结果:只有 success 能结束意图;unknown 必须锁定并要求人工确认(D5) */
export type IntentOutcome = 'success' | 'failed' | 'unknown'

/** 意图阶段:与 useIntentKey 的 UI 状态一一对应 */
export type IntentPhase = 'idle' | 'submitting' | 'failed' | 'unknown' | 'success'

/** 结果分类入参:来自传输结果、ApiError 或被捕获的异常 */
export interface OutcomeInput {
  readonly status?: number | null
  readonly code?: number | null
  readonly kind?: string | null
  /** 链路标识:不参与分类,仅用于失败/未知态展示(可复制给客服) */
  readonly traceId?: string | null
}

/** 未知结果的 kind:超时、网络中断、取消、幂等冲突(D5) */
const UNKNOWN_KINDS: ReadonlySet<string> = new Set([
  'timeout',
  'network',
  'offline',
  'cancel',
  'canceled',
  'cancelled',
  'abort',
  'aborted',
  'idempotency-conflict',
  'idempotency_conflict',
  'econnaborted',
  'etimedout',
  'err_canceled',
  'unknown',
])

/** 只接受有限数字;null / undefined / NaN / Infinity 一律视为未提供 */
const toFiniteNumber = (value: number | null | undefined): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined

/** 显式成功 kind(传输层/提交桩偶尔只给 kind) */
const SUCCESS_KINDS: ReadonlySet<string> = new Set(['success', 'ok', 'succeeded'])

/**
 * 结果三分类(D5):
 * - 成功:显式 code 0,或 HTTP 2xx(两个都没给不算成功);
 * - 未知:3008、HTTP 5xx(含 408/499)、超时、网络中断、主动取消;
 * - 明确失败:其余非零业务码、4xx,以及带失败 kind 的异常。
 *
 * 5xx 优先于业务码判定:请求可能已在服务端生效,不能按失败引导用户重下第二笔。
 */
export function classifyOutcome(input: OutcomeInput = {}): IntentOutcome {
  const status = toFiniteNumber(input.status)
  const code = toFiniteNumber(input.code)
  const kind = typeof input.kind === 'string' ? input.kind.trim().toLowerCase() : ''

  if (UNKNOWN_KINDS.has(kind)) return 'unknown'
  if (code === 3008) return 'unknown'
  if (status === 0 || status === 408 || status === 499) return 'unknown'
  if (status !== undefined && status >= 500) return 'unknown'

  // 非零业务码优先于 kind:ApiError 的 kind=business 也可能携带具体的 4002/2001
  if (code !== undefined && code !== 0) return 'failed'
  if (SUCCESS_KINDS.has(kind)) return 'success'
  // 其余 kind 都是失败语义(business/http/unauthenticated/forbidden/mfa-required/rate-limited…),
  // 不能因为 status/code 缺失就落到下面的成功分支。
  if (kind !== '') return 'failed'

  if (code === 0) return 'success'
  // 「什么都没给」不等于成功:调用方要表达成功必须给出 2xx status 或 code=0
  // (hook 的 toOutcomeInput 已把 void 结果显式规整为 {status:200, code:0})。
  const httpOk = status !== undefined && status >= 200 && status < 300
  if (httpOk) return 'success'
  return 'failed'
}

/** 内存中的意图键状态:同一意图(指纹)复用同一把键 */
export interface IntentKeyState {
  /** 场景 slug(用于生成键前缀) */
  readonly intent: string
  /** 请求体指纹 */
  readonly fingerprint: string
  /** 当前幂等键 */
  readonly key: string
}

/** 键生成依赖:可注入确定性生成器(D13);缺省用 newIdempotencyKey */
export interface IntentKeyStateOptions {
  readonly generateKey?: (intent: string) => string
}

const generateFor = (intent: string, options: IntentKeyStateOptions = {}): string =>
  (options.generateKey ?? newIdempotencyKey)(intent)

/** 首次进入某个意图:生成新键 */
export function createIntentKeyState(
  intent: string,
  fingerprintValue: string,
  options: IntentKeyStateOptions = {},
): IntentKeyState {
  return { intent, fingerprint: fingerprintValue, key: generateFor(intent, options) }
}

/**
 * 指纹未变 → 原样复用(双击、网络重试、刷新恢复都落在这一支);
 * 指纹变化 → 视为新意图,换键(D3)。
 */
export function nextKeyState(
  prev: IntentKeyState,
  fingerprintValue: string,
  options: IntentKeyStateOptions = {},
): IntentKeyState {
  if (prev.fingerprint === fingerprintValue) return prev
  return createIntentKeyState(prev.intent, fingerprintValue, options)
}

/** 主动轮换:成功或明确失败后生成新键(D3、3.4) */
export function rotate(state: IntentKeyState, options: IntentKeyStateOptions = {}): IntentKeyState {
  return { ...state, key: generateFor(state.intent, options) }
}

/** 从持久化记录恢复同一意图的键(刷新后重试 MUST NOT 变成新意图) */
export function restoreIntentKeyState(
  intent: string,
  fingerprintValue: string,
  key: string,
): IntentKeyState {
  return { intent, fingerprint: fingerprintValue, key }
}
