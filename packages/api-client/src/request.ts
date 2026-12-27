/**
 * 统一请求出口:拼装、鉴权头、幂等键、信封拆解、令牌换发。
 *
 * 两条换发入口共用同一个在途请求(不可放宽):
 * - 业务请求收到 401 后由本文件自动换发并重放一次;
 * - 桌面客户端启动时经 `renewSession()` 主动换发(引导期)。
 *
 * 刷新令牌是「单次使用 + 轮换 + 重用检测」的,任何情况下都不得让同一次轮换并发两次,
 * 也不得在被拒后重试——重放旧凭据会让服务端吊销整族令牌。
 */
import { ApiError } from './error'
import type { ApiEnvelope, ApiErrorKind } from './error'
import { createAdapterTransport } from './transport/direct'
import { TransportError } from './transport/types'
import type { Transport, TransportAdapter, TransportResult } from './transport/types'
import type { paths } from './generated/gateway'
import { matchIdempotentWrite } from './idempotency'

/** 契约内可请求的路径(由 src/generated 生成,禁止手写) */
export type ApiPath = keyof paths

/** 成功业务码(services/_common/openapi.yaml#/components/schemas/ErrorCode) */
export const API_CODE_SUCCESS = 0

/** 超时缺省值,可用 VITE_API_TIMEOUT_MS 覆盖(见根 .env.example) */
export const DEFAULT_TIMEOUT_MS = 15000

export interface ApiEnv {
  readonly VITE_API_BASE_URL?: string
  readonly VITE_API_TIMEOUT_MS?: string
}

/**
 * 读取 Vite 注入的环境变量。变量名以根 .env.example 为准,不在本包引入 vite/client 类型,
 * 以免本包的类型面依赖 apps/pc 的构建期依赖。
 *
 * 导出给流式通道(`endpoints/assist/sse.ts`)复用:SSE 与 `request()` 必须读同一份快照,
 * 不能各自读一遍 `import.meta.env`(design.md D2「同一口径」)。
 */
export const readApiEnv = (): ApiEnv => (import.meta as unknown as { env?: ApiEnv }).env ?? {}

export interface ApiConfig {
  readonly baseUrl: string
  readonly timeoutMs: number
}

/**
 * 纯函数:由环境变量快照解析请求配置。base URL 去尾斜杠(未配置时为空串,走同源相对路径);
 * 超时为空串 / 非法值 / 非正数时回退 DEFAULT_TIMEOUT_MS。
 */
export const resolveApiConfig = (env: ApiEnv | undefined): ApiConfig => {
  const raw = env?.VITE_API_TIMEOUT_MS
  const parsed = raw === undefined || raw.trim() === '' ? Number.NaN : Number(raw)
  return {
    baseUrl: (env?.VITE_API_BASE_URL ?? '').replace(/\/+$/, ''),
    timeoutMs: Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_TIMEOUT_MS,
  }
}

export type AuthTokenProvider = () => string | null | Promise<string | null>

let authTokenProvider: AuthTokenProvider = () => null

/** 换发得到的新短令牌;非 null 时优先于 provider,且不落任何浏览器可读存储 */
let refreshedToken: string | null = null

/**
 * 注入鉴权头来源。默认实现留空;令牌持有与角色判断由 packages/shared 的 auth 承担
 * (接 @minsheng/shared 的 auth,应用启动时注入)。
 * 本包不读 localStorage,也不解析令牌内容。
 */
export const setAuthTokenProvider = (provider: AuthTokenProvider): void => {
  authTokenProvider = provider
  refreshedToken = null
}

/**
 * 会话已失效回调:换发被拒时调用,由应用层清理会话并交给路由守卫。
 * 本包不持有会话状态,故默认实现为空操作。
 */
export type SessionExpiredHandler = () => void

let sessionExpiredHandler: SessionExpiredHandler = () => {}

export const setSessionExpiredHandler = (handler: SessionExpiredHandler): void => {
  sessionExpiredHandler = handler
}

/**
 * 通知应用层「会话已失效」。`request()` 在换发被拒时调用,流式通道在 401 时也调用
 * (design.md D2),两条通道共用同一个 `setSessionExpiredHandler` 注入的回调,
 * 不另建第二套失效通知。
 */
export const notifySessionExpired = (): void => {
  sessionExpiredHandler()
}

/**
 * 解析当前鉴权令牌:换发得到的新短令牌优先,其次调用应用注入的 provider;
 * provider 抛异常按「无令牌」处理,不让令牌源故障直接打断请求。
 *
 * 导出给流式通道复用(design.md D2):SSE 与 `request()` 读同一份令牌,
 * 包括换发后的新令牌,不另建第二套 provider。
 */
export const resolveAuthToken = async (): Promise<string | null> => {
  if (refreshedToken !== null) return refreshedToken
  try {
    return await authTokenProvider()
  } catch {
    return null
  }
}

/**
 * 传输实现:注入的适配器优先(`setTransportAdapter`),否则用 axios。
 *
 * 两条路径都不在模块求值期求值,打包器才能把传输库从「只用到 ApiError」的入口 chunk 里摇掉
 * (首屏字节基线,见 apps/docs/05 §8.1)。**axios 走动态 `import()`**(任务 7.2):小程序端
 * 注入的是 `uni.request` 直连适配器,静态图里便不再有 `axios-client.ts`,传输库也不会被端侧
 * 首屏入口拉进来;只有真正用到浏览器 / Electron 默认传输时才会加载它。
 */
let transport: Transport | null = null

let defaultTransport: Promise<Transport> | null = null

const getTransport = async (): Promise<Transport> => {
  if (transport !== null) return transport
  defaultTransport ??= import('./transport/axios-client').then(({ createAxiosTransport }) =>
    createAxiosTransport(),
  )
  const resolved = await defaultTransport
  // 等待期间可能已被注入适配器:注入值优先
  return transport ?? resolved
}

/**
 * 直连适配器注入缝(任务 7.2):把适配器包成传输实现,**不经过 axios**。
 *
 * 单测与小程序端都走这一支:`null` 表示回到默认传输(axios);重复调用等价于重新注入。
 */
export const setTransportAdapter = (adapter: TransportAdapter | null): void => {
  transport = adapter === null ? null : createAdapterTransport(adapter)
}

/** 业务码分段映射:2001 未登录 / 2002 无权限 / 2003 需二次鉴权 / 2004 限流 / 3008 幂等冲突 / 其余业务错误 */
export const mapCodeToKind = (code: number): ApiErrorKind => {
  if (code === 2001) return 'unauthenticated'
  if (code === 2002) return 'forbidden'
  if (code === 2003) return 'mfa-required'
  if (code === 2004) return 'rate-limited'
  if (code === 3008) return 'idempotency-conflict'
  return 'business'
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  query?: Record<string, string | number | boolean | null | undefined>
  body?: unknown
  headers?: Record<string, string>
  /** 单请求超时(毫秒),缺省取 VITE_API_TIMEOUT_MS,再缺省 DEFAULT_TIMEOUT_MS */
  timeoutMs?: number
  /** 外部取消信号;与传输层共用同一个 AbortSignal */
  signal?: AbortSignal
  /**
   * 幂等键:写操作缺省由数据访问层生成;
   * 资金类端点显式传入同一键以便安全重试,重放时复用不重新生成。
   */
  idempotencyKey?: string
}

/** 会话换发端点(契约:services/acc/docs/openapi.yaml#/acc/auth/refresh,长令牌只走 HttpOnly Cookie) */
const REFRESH_PATH = '/acc/auth/refresh'

/** `/acc/auth/*` 自身不参与「401 后换发」,否则登录失败会触发一次无意义的换发 */
const AUTH_EXEMPT_PREFIX = '/acc/auth/'

const WRITE_METHODS: readonly string[] = ['POST', 'PUT', 'PATCH', 'DELETE']

/** 契约要求:`X-Request-Id` 1~64 位且字符集为 `^[A-Za-z0-9._-]+$` */
const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]+$/

/**
 * 生成一次请求的链路标识(`X-Request-Id`):优先 `crypto.randomUUID()`,
 * 不可用或字符集不符时回退时间戳 + 随机串。
 *
 * 导出给流式通道复用(design.md D2):SSE 的链路标识与 `request()` 同一条生成规则,
 * 不复制第二套实现。
 */
export const newRequestId = (): string => {
  const source = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto
  const uuid = typeof source?.randomUUID === 'function' ? source.randomUUID() : null
  if (uuid !== null && REQUEST_ID_PATTERN.test(uuid)) return uuid
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

/**
 * 按 `application/x-www-form-urlencoded` 规则编码单个查询键/值,与
 * `URLSearchParams.toString()` 的输出保持一致(空格为 `+`,`!'()~` 编码),
 * 但不依赖 `URLSearchParams` 全局对象——微信小程序 app service 不提供它。
 */
const encodeQueryComponent = (value: string): string =>
  encodeURIComponent(value)
    .replace(/[!'()~]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)
    .replace(/%20/g, '+')

/**
 * 序列化 query 为 `?a=1&b=2`(空结果不追加 `?`)。
 * 保持原有序列化语义:跳过 null/undefined,其余值经 `String()` 后编码,0/false/空串均保留。
 */
const buildQuery = (query: RequestOptions['query']): string => {
  if (query === undefined) return ''
  const pairs: string[] = []
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null) continue
    pairs.push(`${encodeQueryComponent(key)}=${encodeQueryComponent(String(value))}`)
  }
  return pairs.length === 0 ? '' : `?${pairs.join('&')}`
}

const isEnvelope = (value: unknown): value is ApiEnvelope<unknown> =>
  typeof value === 'object' && value !== null && typeof (value as { code?: unknown }).code === 'number'

/** 传输层失败文案:页面可读、可行动;保留原始错误供排障 */
const toTransportApiError = (error: unknown): ApiError => {
  if (error instanceof TransportError) {
    if (error.kind === 'timeout') {
      return new ApiError('请求超时,请稍后重试', { kind: 'timeout', cause: error.cause })
    }
    if (error.kind === 'cancelled') {
      return new ApiError('请求已取消', { kind: 'network', cause: error.cause })
    }
    return new ApiError('网络异常,请检查网络后重试', { kind: 'network', cause: error.cause })
  }
  return new ApiError('网络异常,请检查网络后重试', { kind: 'network', cause: error })
}

/**
 * 发一次请求:拼 URL、注入鉴权头 / 链路标识 / 幂等键,交给传输层。
 * 不解释业务码——那是 `unwrap` 的职责,保证「发请求」与「读结果」各只有一处。
 */
const send = async (
  path: string | ApiPath,
  options: RequestOptions,
  tokenOverride: string | null | undefined,
): Promise<TransportResult> => {
  const {
    method = 'GET',
    query,
    body,
    headers: extraHeaders = {},
    timeoutMs,
    signal,
    idempotencyKey,
  } = options

  const config = resolveApiConfig(readApiEnv())
  const token = tokenOverride === undefined ? await resolveAuthToken() : tokenOverride

  const requestHeaders: Record<string, string> = {
    Accept: 'application/json',
    'X-Request-Id': newRequestId(),
    ...extraHeaders,
  }
  if (token !== null && token !== '') requestHeaders.Authorization = `Bearer ${token}`
  if (body !== undefined) requestHeaders['Content-Type'] = 'application/json'
  if (WRITE_METHODS.includes(method)) {
    // D7:契约声明 Idempotency-Key 的 8 个写接口由意图层给键,传输层不得生成兜底键
    // (每次重试都换新键会把资金类变成第二笔)。开发态缺键直接失败,生产态不带键交给后端 1001。
    const contractRequiresKey = matchIdempotentWrite(method, String(path)) !== undefined
    const hasKey = idempotencyKey !== undefined && idempotencyKey.trim() !== ''
    if (contractRequiresKey && !hasKey) {
      const dev = (import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV === true
      if (dev) {
        throw new Error(
          `契约要求 Idempotency-Key,调用方必须经意图层给出:${method} ${String(path)}`,
        )
      }
    } else {
      requestHeaders['Idempotency-Key'] = idempotencyKey ?? newRequestId()
    }
  }

  try {
    const transportImpl = await getTransport()
    return await transportImpl({
      url: `${config.baseUrl}${path}${buildQuery(query)}`,
      method,
      headers: requestHeaders,
      body: body === undefined ? undefined : JSON.stringify(body),
      timeoutMs: timeoutMs ?? config.timeoutMs,
      signal,
    })
  } catch (error) {
    throw toTransportApiError(error)
  }
}

/** 把一次传输结果解释成业务数据:信封优先于 HTTP 状态(既有口径) */
const unwrap = <T>({ status, body }: TransportResult): T => {
  const httpOk = status >= 200 && status < 300

  if (isEnvelope(body)) {
    if (body.code !== API_CODE_SUCCESS) {
      throw new ApiError(body.message, {
        kind: mapCodeToKind(body.code),
        code: body.code,
        status,
        traceId: body.traceId,
      })
    }
    if (!httpOk) {
      throw new ApiError(`请求失败(HTTP ${status})`, {
        kind: 'http',
        status,
        traceId: body.traceId,
      })
    }
    return body.data as T
  }

  if (!httpOk) throw new ApiError(`请求失败(HTTP ${status})`, { kind: 'http', status })
  return body as T
}

/**
 * 一次换发的结论:
 * - `renewed`:拿到新短令牌;
 * - `rejected`:服务端明确拒绝(无 Cookie / 已过期 / 已轮换过 / 被吊销);
 * - `error`:传输层失败(网络、超时、取消),**不代表凭据失效**。
 */
export type SessionRenewOutcome = 'renewed' | 'rejected' | 'error'

export interface SessionRenewOptions {
  /** 换发请求的超时(毫秒);缺省沿用 VITE_API_TIMEOUT_MS,再缺省 DEFAULT_TIMEOUT_MS */
  timeoutMs?: number
}

/**
 * 一次成功换发带回的会话材料(契约:`services/acc/docs/openapi.yaml#/acc/auth/refresh`)。
 * 刷新响应本身已含账户号与角色,启动恢复因此不必再拉一次 `/acc/me`。
 */
export interface RenewedSession {
  readonly accessToken: string
  readonly expiresIn?: number
  readonly accountId?: string
  readonly role?: string
}

export interface SessionRenewResult {
  readonly outcome: SessionRenewOutcome
  /** 仅 `renewed` 时非 null */
  readonly session: RenewedSession | null
}

interface RefreshAttempt {
  readonly outcome: SessionRenewOutcome
  readonly session: RenewedSession | null
}

/** 单飞换发:同一时刻至多一次在途,并发调用共享同一结果 */
let refreshPromise: Promise<RefreshAttempt> | null = null

/**
 * 发起(或加入)唯一一次换发。
 *
 * 超时取**首个**调用方传入的值:后到的并发调用复用在途请求,不会二次协商超时——
 * 启动引导总是先于业务请求发起,因此启动期的短超时不会被 401 路径的长超时替换。
 */
const renewOnce = (timeoutMs?: number): Promise<RefreshAttempt> => {
  if (refreshPromise !== null) return refreshPromise

  refreshPromise = (async (): Promise<RefreshAttempt> => {
    try {
      const config = resolveApiConfig(readApiEnv())
      const transportImpl = await getTransport()
      const result = await transportImpl({
        url: `${config.baseUrl}${REFRESH_PATH}`,
        method: 'POST',
        headers: { Accept: 'application/json', 'X-Request-Id': newRequestId() },
        timeoutMs: timeoutMs ?? config.timeoutMs,
        // 长令牌只经 HttpOnly Cookie 下发,换发必须让浏览器自动携带
        withCredentials: true,
      })

      const data =
        isEnvelope(result.body) && result.body.code === API_CODE_SUCCESS
          ? (result.body.data as Record<string, unknown> | undefined)
          : undefined
      const token =
        typeof data?.accessToken === 'string' && data.accessToken !== '' ? data.accessToken : null
      if (token === null) return { outcome: 'rejected', session: null }

      refreshedToken = token
      return {
        outcome: 'renewed',
        session: {
          accessToken: token,
          ...(typeof data?.expiresIn === 'number' ? { expiresIn: data.expiresIn } : {}),
          ...(typeof data?.accountId === 'string' ? { accountId: data.accountId } : {}),
          ...(typeof data?.role === 'string' ? { role: data.role } : {}),
        },
      }
    } catch {
      // 传输失败与「凭据被拒」必须分开:前者不应触发清会话
      return { outcome: 'error', session: null }
    } finally {
      refreshPromise = null
    }
  })()

  return refreshPromise
}

/**
 * 启动期主动换发(桌面客户端引导专用):用 HttpOnly Cookie 里的长令牌换一张短令牌。
 *
 * 不抛异常、不重试、不自行清理会话:只把结论交给调用方决定下一步。
 * 与业务请求的 401 换发共用同一在途请求,不会产生并发轮换。
 */
export const renewSession = async (
  options: SessionRenewOptions = {},
): Promise<SessionRenewResult> => renewOnce(options.timeoutMs)

/**
 * 统一请求函数:拼 base URL、注入鉴权头 / 链路标识 / 幂等键、超时与取消、
 * 信封拆解与业务码映射、令牌失效后单飞换发并重放一次。
 *
 * 成功返回业务 data(信封内)或原始响应体(网关运维接口直接返回结果)。
 */
export const request = async <T>(
  path: string | ApiPath,
  options: RequestOptions = {},
): Promise<T> => {
  const first = await send(path, options, undefined)

  try {
    return unwrap<T>(first)
  } catch (error) {
    if (!(error instanceof ApiError) || error.kind !== 'unauthenticated') throw error
    if (path.startsWith(AUTH_EXEMPT_PREFIX)) throw error

    const { session } = await renewOnce()
    const token = session?.accessToken ?? null
    if (token === null) {
      // 换发被拒:交给应用层清理会话,原错误直接上抛,不循环重试
      notifySessionExpired()
      throw error
    }

    // 重放一次:复用同一份参数与同一个幂等键
    return unwrap<T>(await send(path, options, token))
  }
}
