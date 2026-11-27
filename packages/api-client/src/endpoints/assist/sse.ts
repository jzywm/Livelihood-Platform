/**
 * assist 对话的 SSE 流式通道(openspec/changes/add-assistant-dock · design.md D2 · tasks 1.1)。
 *
 * 为什么放在 `api-client` 而不是页面层:鉴权、链路标识与错误映射的单一出口在本包
 * (`src/request.ts`),在页面里另写一套 fetch 会让口径分叉(design D2)。`request()` 只解
 * JSON 信封,故流式读取在这里单独实现。
 *
 * 帧格式以 `services/assist/src/assist/api/chat.py` 为准(契约 `POST /assist/chat` 的
 * `text/event-stream` 响应):
 *
 *   event: token    data: {"text":"增量文本"}
 *   event: action   data: {"type":"NAVIGATE","title":"…","route":"/…","needConfirm":true}
 *   event: done     data: ChatReply(完整回复;流正常结束)
 *   event: error    data: Envelope(`{code,message,traceId}`;此时 HTTP 仍为 200)
 *   : keep-alive    注释帧,只用于保活,必须忽略
 *
 * 约定:
 * - 一帧以空行结束;`data` 可能被任意切分到多个 chunk,解码器缓存半帧后再出帧
 *   (design D2 的「半帧分片」);UTF-8 多字节字符跨 chunk 时由 `TextDecoder` 的流式模式拼接;
 * - 只有 `done` 帧视为成功并返回其 `ChatReply`;`error` 帧与 401/非 2xx 一律抛 `ApiError`
 *   (`src/error.ts` 的类型 + `mapCodeToKind` 的业务码映射),由调用方决定是否回退一次非流式
 *   请求(D2 失败策略),本模块不自行回退;
 * - 取消:`AbortSignal` 同时作用于 `fetch` 与 reader;取消只产生可捕获的 `ApiError`,
 *   不留下未处理的 rejection;
 * - 不套用 `request()` 的 15s 超时:整条流(LLM 生成期 + 分段下发)天然可能超过单请求超时,
 *   断流由调用方的 `signal` 与回退兜底;
 * - 与 `request()` 同一口径(design.md D2),不复制第二套实现:
 *   base URL 走 `resolveApiConfig(readApiEnv())`;鉴权头走 `resolveAuthToken()`(含换发后的
 *   新令牌);`X-Request-Id` 走 `newRequestId()`;HTTP 401 调 `notifySessionExpired()`
 *   并抛 `kind: 'unauthenticated'` 的 `ApiError`;
 * - `credentials: 'same-origin'` 对齐 axios 的 `withCredentials` 缺省值 `false`
 *   (同源请求照带凭据,跨源不额外带);
 * - `/assist/chat` 没有查询参数,SSE 侧无需拼 `buildQuery`;路径与 JSON 模式同属
 *   契约里同一个 operation(`index.ts` 的 `chat()` 也用 `/assist/chat`)。
 */
import { ApiError } from '../../error'
import type { ApiEnvelope } from '../../error'
import type { assist } from '../../generated'
import type { ApiBody } from '../../internal/api-types'
import {
  mapCodeToKind,
  newRequestId,
  notifySessionExpired,
  readApiEnv,
  resolveApiConfig,
  resolveAuthToken,
} from '../../request'
import type { ApiEnv } from '../../request'

/** 契约 `POST /assist/chat` 的路径(SSE 与 JSON 同一 operation) */
const ASSIST_CHAT_PATH = '/assist/chat'

const CANCELLED_MESSAGE = '请求已取消'
const NETWORK_MESSAGE = '网络异常,请检查网络后重试'
const BUSINESS_FALLBACK_MESSAGE = '业务处理失败'
const UNAUTHENTICATED_MESSAGE = '登录已过期,请重新登录'

type AssistChatAction = assist.components['schemas']['ChatAction']
type AssistChatReply = assist.components['schemas']['ChatReply']

/**
 * 流式对话的请求体:契约 `ChatRequest` 去掉 `stream` 后收窄为字面量 `true`
 * (SSE 模式下 `stream` 必须是 `true`);不手写与生成物重复的 DTO。
 */
export type AssistStreamChatBody = Omit<ApiBody<'/assist/chat', 'post'>, 'stream'> & {
  readonly stream: true
}

/** token 帧:增量文本,调用方按到达顺序拼接 */
export interface AssistTokenEvent {
  readonly type: 'token'
  readonly text: string
}

/** action 帧:结构化动作卡(跳转 / 推荐 / 追问 / 代做) */
export interface AssistActionEvent {
  readonly type: 'action'
  readonly action: AssistChatAction
}

/** done 帧:完整回复,同时是 `streamAssistChat` 的返回值 */
export interface AssistDoneEvent {
  readonly type: 'done'
  readonly reply: AssistChatReply
}

/** `onEvent` 收到的帧;`error` 帧不在此列——它以 `ApiError` 抛出 */
export type AssistStreamEvent = AssistTokenEvent | AssistActionEvent | AssistDoneEvent

/** 取消:与 `request.ts` 对传输层 cancelled 的归类一致(kind `network` + 同一文案) */
const streamCancelled = (cause?: unknown): ApiError =>
  new ApiError(CANCELLED_MESSAGE, { kind: 'network', cause })

/**
 * 瞬时读取 `signal.aborted`。包成函数是必要的:TS 会把一次 `!== true` 判定产生的收窄
 * 一直带到后面的 `await` 之后,而 Signal 的取消由外部驱动,编译器看不到。
 */
const isAborted = (signal: AbortSignal | undefined): boolean =>
  signal !== undefined && signal.aborted

/** 网络失败 / 断流 / 帧格式非法:同归 D7 的「重试」桶,不把上游原始错误抛给界面 */
const streamBroken = (cause?: unknown): ApiError =>
  new ApiError(NETWORK_MESSAGE, { kind: 'network', cause })

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

/** 检出信封形状的负载(`code` 为数字);非信封返回 `null` */
const asEnvelope = (value: unknown): ApiEnvelope<unknown> | null => {
  if (!isRecord(value) || typeof value.code !== 'number') return null
  return {
    code: value.code,
    message: typeof value.message === 'string' ? value.message : '',
    traceId: typeof value.traceId === 'string' ? value.traceId : undefined,
  }
}

/** 已切分的一帧原始文本(不含帧间空行) */
export interface SseRawFrame {
  /** `event:` 字段;缺省为 SSE 规范的 `message` */
  readonly event: string
  /** 多行 `data:` 按 SSE 规范以 `\n` 连接 */
  readonly data: string
}

/**
 * 解析一帧原始文本:取 `event` 与 `data`,忽略 `:` 开头的注释行(keep-alive)与未知字段。
 * 无 `data` 的帧(纯注释帧 / 只有 `event:` 的帧)不算事件,返回 `null`。
 */
export const parseSseFrame = (raw: string): SseRawFrame | null => {
  let event = 'message'
  const data: string[] = []

  for (const line of raw.split(/\r\n|\r|\n/)) {
    if (line === '' || line.startsWith(':')) continue
    const colon = line.indexOf(':')
    const field = colon === -1 ? line : line.slice(0, colon)
    let value = colon === -1 ? '' : line.slice(colon + 1)
    // SSE 规范:字段值前最多去掉一个空格
    if (value.startsWith(' ')) value = value.slice(1)
    if (field === 'event') event = value
    else if (field === 'data') data.push(value)
  }

  return data.length === 0 ? null : { event, data: data.join('\n') }
}

/** 帧分隔:空行(兼容 `\n` / `\r\n` / `\r` 三种换行) */
const FRAME_SEPARATOR = /\r\n\r\n|\n\n|\r\r/

/** 增量帧解码器接口:喂 chunk,凑齐一帧回调一次 */
export interface SseFrameDecoder {
  /** 追加一段已解码文本;内部缓存未凑齐的半帧 */
  push(chunk: string): void
  /** 流结束:把缓冲区里没有尾随空行的最后一帧也交出去 */
  flush(): void
}

/**
 * 构造增量帧解码器:chunk 边界与帧边界无关,未凑齐的部分留在缓冲区,跨 chunk 拼接
 * (design D2 的「半帧分片」)。
 */
export const createSseFrameDecoder = (
  onFrame: (frame: SseRawFrame) => void,
): SseFrameDecoder => {
  let buffer = ''

  const drain = (final: boolean): void => {
    for (;;) {
      const matched = FRAME_SEPARATOR.exec(buffer)
      if (matched === null) break
      const raw = buffer.slice(0, matched.index)
      buffer = buffer.slice(matched.index + matched[0].length)
      const frame = parseSseFrame(raw)
      if (frame !== null) onFrame(frame)
    }

    if (final && buffer !== '') {
      const frame = parseSseFrame(buffer)
      buffer = ''
      if (frame !== null) onFrame(frame)
    }
  }

  return {
    push: (chunk: string): void => {
      buffer += chunk
      drain(false)
    },
    flush: (): void => {
      drain(true)
    },
  }
}

/** `error` 帧 → `ApiError`(业务码映射复用 `mapCodeToKind`;HTTP 状态按契约固定为 200) */
const toFrameError = (payload: unknown): ApiError => {
  const envelope = asEnvelope(payload)
  if (envelope === null) return new ApiError(BUSINESS_FALLBACK_MESSAGE, { kind: 'business', status: 200 })
  return new ApiError(
    envelope.message !== '' ? envelope.message : BUSINESS_FALLBACK_MESSAGE,
    {
      kind: mapCodeToKind(envelope.code),
      code: envelope.code,
      status: 200,
      traceId: envelope.traceId,
    },
  )
}

/**
 * 把一帧原始文本解释成流式事件。
 *
 * - `token` / `action` / `done` 返回对应事件;
 * - `error` 帧抛 `ApiError`(含业务码,traceId 保留);
 * - 未知事件、`message` 缺省事件返回 `null`(向前兼容:后端新增帧类型不会打断前端);
 * - `data` 不是合法 JSON 视为断流,抛 `ApiError`。
 */
export const toAssistStreamEvent = (frame: SseRawFrame): AssistStreamEvent | null => {
  let payload: unknown
  try {
    payload = JSON.parse(frame.data) as unknown
  } catch (error) {
    throw streamBroken(error)
  }

  switch (frame.event) {
    case 'token': {
      const text = isRecord(payload) ? payload.text : undefined
      if (typeof text !== 'string') throw streamBroken(new TypeError('token 帧缺少 text 字段'))
      return { type: 'token', text }
    }
    case 'action': {
      if (!isRecord(payload)) throw streamBroken(new TypeError('action 帧不是对象'))
      return { type: 'action', action: payload as unknown as AssistChatAction }
    }
    case 'done': {
      if (!isRecord(payload) || typeof payload.reply !== 'string') {
        throw streamBroken(new TypeError('done 帧缺少 reply 字段'))
      }
      return { type: 'done', reply: payload as unknown as AssistChatReply }
    }
    case 'error':
      throw toFrameError(payload)
    default:
      return null
  }
}

/**
 * 非 2xx:优先按信封业务码分类(与 `request().unwrap` 同一优先级),否则归 `http`。
 * HTTP 401 一律归 `unauthenticated`(design.md D2:交给既有会话失效回调),
 * 即使响应体不是信封、或信封里的业务码不是 2001。
 */
const toHttpError = async (response: Response): Promise<ApiError> => {
  const unauthorized = response.status === 401
  let payload: unknown
  try {
    payload = JSON.parse(await response.text()) as unknown
  } catch {
    payload = undefined
  }

  const envelope = asEnvelope(payload)
  if (envelope !== null) {
    return new ApiError(
      envelope.message !== ''
        ? envelope.message
        : unauthorized
          ? UNAUTHENTICATED_MESSAGE
          : BUSINESS_FALLBACK_MESSAGE,
      {
        kind: unauthorized ? 'unauthenticated' : mapCodeToKind(envelope.code),
        code: envelope.code,
        status: response.status,
        traceId: envelope.traceId,
      },
    )
  }

  return new ApiError(
    unauthorized ? UNAUTHENTICATED_MESSAGE : `请求失败(HTTP ${response.status})`,
    {
      kind: unauthorized ? 'unauthenticated' : 'http',
      status: response.status,
    },
  )
}

/** `streamAssistChat` 的可选项 */
export interface StreamAssistChatOptions {
  /** 外部取消信号:`fetch` 与 reader 都响应,取消只产生可捕获的 `ApiError` */
  readonly signal?: AbortSignal
  /** 逐帧回调:`token` / `action` / `done`;`error` 帧不走这里,而是抛出 */
  readonly onEvent?: (event: AssistStreamEvent) => void
  /**
   * 环境变量快照;不传时读模块里的 `import.meta.env`(`readApiEnv()`),与 `request()` 同源。
   * 生产调用方不传。单测用它注入 base URL,原因是 Vitest 的 `vi.stubEnv` 只写
   * `process.env`、触不到 `import.meta.env`,与 `request.test.ts` 直接给 `resolveApiConfig`
   * 传快照是同一种做法——注入的仍是同一个 `resolveApiConfig`,不绕开生产解析路径。
   */
  readonly env?: ApiEnv
}

/**
 * 读取 SSE 响应体:出帧 → 解释 → 回调;只有 `done` 帧让本次调用成功返回。
 * 取消 / 断流 / 无 `done` 帧收尾都转成 `ApiError`。
 */
const readEventStream = async (
  response: Response,
  options: StreamAssistChatOptions,
): Promise<AssistChatReply> => {
  const { signal, onEvent } = options
  if (response.body === null) throw streamBroken(new TypeError('SSE 响应缺少可读流'))

  const reader = response.body.getReader()
  const textDecoder = new TextDecoder()
  const state: { reply: AssistChatReply | null } = { reply: null }
  let cancelled = false

  const cancelReader = (): void => {
    // reader 已结束 / 已出错时 cancel 可能被拒;它只用于释放连接,失败不上抛
    void reader.cancel().catch(() => undefined)
  }

  const onAbort = (): void => {
    cancelled = true
    cancelReader()
  }
  signal?.addEventListener('abort', onAbort, { once: true })
  // 进函数前已取消(或恰好在读体之前取消)时,挂在未取消流上的 read() 会一直等下去
  if (isAborted(signal)) onAbort()

  const decoder = createSseFrameDecoder((frame) => {
    const event = toAssistStreamEvent(frame)
    if (event === null) return
    if (event.type === 'done') state.reply = event.reply
    onEvent?.(event)
  })

  try {
    while (state.reply === null) {
      const { done, value } = await reader.read()
      if (cancelled || isAborted(signal)) throw streamCancelled()
      if (done) {
        // 流结束:冲掉 TextDecoder 与解码器缓存里的尾巴,再判定是否到过 done 帧
        decoder.push(textDecoder.decode())
        decoder.flush()
        break
      }
      if (value !== undefined) decoder.push(textDecoder.decode(value, { stream: true }))
    }

    if (cancelled || isAborted(signal)) throw streamCancelled()

    const reply: AssistChatReply | null = state.reply
    if (reply === null) throw streamBroken(new TypeError('SSE 流在 done 帧前结束'))
    return reply
  } catch (error) {
    if (error instanceof ApiError) throw error
    if (cancelled || isAborted(signal)) throw streamCancelled(error)
    throw streamBroken(error)
  } finally {
    signal?.removeEventListener('abort', onAbort)
    cancelReader()
  }
}

/**
 * 流式对话:`POST /assist/chat`(`stream: true` → `text/event-stream`)。
 *
 * 与 `request()` 完全共用同一套口径(design.md D2),不复制实现:
 * - base URL:`resolveApiConfig(readApiEnv())`(`options.env` 仅供单测注入快照);
 * - 鉴权:`resolveAuthToken()`(即 `setAuthTokenProvider` 注入的令牌,含换发后的新令牌);
 * - 链路:`newRequestId()` 生成 `X-Request-Id`;
 * - 401:调 `notifySessionExpired()`(与 `request()` 换发被拒时同一个回调)并抛
 *   `kind: 'unauthenticated'` 的 `ApiError`;不在流式通道内做「换发 + 重放」——
 *   调用方按 D2 回退一次 `stream: false` 的 `chat()`,那条路径天然经过 `request()` 的换发。
 *
 * 成功返回 `done` 帧的完整 `ChatReply`;`error` 帧、401、非 2xx、断流与取消都抛 `ApiError`,
 * 由调用方决定是否回退一次 `stream: false` 的 `chat()`(design.md D2)。
 */
export const streamAssistChat = async (
  body: AssistStreamChatBody,
  options: StreamAssistChatOptions = {},
): Promise<AssistChatReply> => {
  const { signal } = options
  try {
    if (isAborted(signal)) throw streamCancelled()

    const { baseUrl } = resolveApiConfig(options.env ?? readApiEnv())
    const token = await resolveAuthToken()
    if (isAborted(signal)) throw streamCancelled()

    const headers: Record<string, string> = {
      Accept: 'text/event-stream',
      'Content-Type': 'application/json',
      'X-Request-Id': newRequestId(),
    }
    if (token !== null && token !== '') headers.Authorization = `Bearer ${token}`

    let response: Response
    try {
      response = await fetch(`${baseUrl}${ASSIST_CHAT_PATH}`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ ...body, stream: true }),
        signal,
        // 与 request() 一致:axios 缺省 withCredentials=false,即只带同源请求自身的凭据
        credentials: 'same-origin',
      })
    } catch (error) {
      if (isAborted(signal)) throw streamCancelled(error)
      throw streamBroken(error)
    }

    if (!response.ok) throw await toHttpError(response)

    return await readEventStream(response, options)
  } catch (error) {
    // 401 / 2001 等未认证结局统一通知应用层清理会话;其余错误原样上抛
    if (error instanceof ApiError && error.kind === 'unauthenticated') notifySessionExpired()
    throw error
  }
}