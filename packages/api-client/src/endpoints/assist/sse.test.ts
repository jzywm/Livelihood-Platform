import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../error'
import { setAuthTokenProvider, setSessionExpiredHandler } from '../../request'
import { stubTransport } from '../../testing'
import {
  createSseFrameDecoder,
  parseSseFrame,
  streamAssistChat,
  toAssistStreamEvent,
} from './sse'
import type { AssistStreamChatBody, AssistStreamEvent, SseRawFrame } from './sse'

/**
 * assist SSE 流式通道用例(openspec add-assistant-dock tasks 1.1,design.md D2)。
 *
 * 覆盖四类帧(`token` / `action` / `done` / `error`)、注释帧 keep-alive、`data` 跨 chunk
 * 的半帧分片(含 UTF-8 多字节字符被切开)、`AbortSignal` 取消、鉴权/链路头与失败分类。
 *
 * 传输层用 `testing.ts` 的 `stubTransport` 桩 `globalThis.fetch`,不落真实网络;
 * 鉴权与会话失效回调直接用 `request.ts` 的 `setAuthTokenProvider` / `setSessionExpiredHandler`
 * ——SSE 与 `request()` 共用同一份实现,本文件不注入第二套令牌来源。
 */

const CHAT_URL = '/assist/chat'

const BODY: AssistStreamChatBody = { message: '怎么投诉一家店？', stream: true }

const DONE_REPLY = {
  messageId: 'msg_1a2b3c4d5e6f',
  sessionId: 'sess_8f7e6d5c4b3a',
  reply: '已为您找到「我要投诉」，点击直达。',
  intent: 'complaint',
  intentType: 'NAVIGATE' as const,
  citations: [{ source: '投诉直达流程 D-02', title: '投诉直达' }],
  suggestions: ['怎么提交证据？'],
  actions: [
    { type: 'NAVIGATE' as const, title: '已为您找到「我要投诉」', route: '/complain/create', needConfirm: true },
  ],
  disclaimer: '平台助手生成，请以页面信息为准',
}

const ACTION = {
  type: 'NAVIGATE' as const,
  title: '已为您找到「我要投诉」',
  route: '/complain/create',
  needConfirm: true,
}

const sseToken = (text: string): string => `event: token\ndata: ${JSON.stringify({ text })}\n\n`
const sseAction = (action: unknown): string => `event: action\ndata: ${JSON.stringify(action)}\n\n`
const sseDone = (reply: unknown): string => `event: done\ndata: ${JSON.stringify(reply)}\n\n`
const sseError = (envelope: unknown): string => `event: error\ndata: ${JSON.stringify(envelope)}\n\n`
const KEEP_ALIVE = ': keep-alive\n\n'

const encoder = new TextEncoder()

/** 由文本切片构造 SSE 响应;`close=false` 时流保持打开(用于取消用例) */
const sseResponse = (chunks: readonly (string | Uint8Array)[], close = true): Response =>
  new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) {
          controller.enqueue(typeof chunk === 'string' ? encoder.encode(chunk) : chunk)
        }
        if (close) controller.close()
      },
    }),
    { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
  )

const jsonResponse = (payload: unknown, status: number): Response =>
  new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

/** 桩 fetch 并返回记录器 */
const stubFetch = (handler: () => Response | Promise<Response>) => {
  const stub = stubTransport(handler)
  vi.stubGlobal('fetch', stub.fetch)
  return stub
}

/** 收集 onEvent 收到的事件 */
const collect = (): { events: AssistStreamEvent[]; onEvent: (event: AssistStreamEvent) => void } => {
  const events: AssistStreamEvent[] = []
  return { events, onEvent: (event) => events.push(event) }
}

beforeEach(() => {
  setAuthTokenProvider(() => null)
  setSessionExpiredHandler(() => {})
})

afterEach(() => {
  setAuthTokenProvider(() => null)
  setSessionExpiredHandler(() => {})
  vi.unstubAllGlobals()
})

describe('parseSseFrame · 单帧解析', () => {
  it('取 event 与 data 字段', () => {
    expect(parseSseFrame(`event: token\ndata: {"text":"你好"}`)).toEqual({
      event: 'token',
      data: '{"text":"你好"}',
    })
  })

  it('注释帧(keep-alive)与空帧不算事件,返回 null', () => {
    expect(parseSseFrame(': keep-alive')).toBeNull()
    expect(parseSseFrame(': keep-alive\n: 心跳')).toBeNull()
    expect(parseSseFrame('')).toBeNull()
  })

  it('缺省 event 归 SSE 规范的 message;多行 data 以 \\n 连接;兼容 CRLF', () => {
    expect(parseSseFrame('data: a\ndata: b')).toEqual({ event: 'message', data: 'a\nb' })
    expect(parseSseFrame('event: token\r\ndata: {"text":"x"}')).toEqual({
      event: 'token',
      data: '{"text":"x"}',
    })
    // 字段值前最多去掉一个空格
    expect(parseSseFrame('data:  two-spaces')).toEqual({ event: 'message', data: ' two-spaces' })
  })
})

describe('createSseFrameDecoder · 半帧分片', () => {
  it('chunk 边界切在帧中间时,凑齐一帧才回调', () => {
    const frames: SseRawFrame[] = []
    const decoder = createSseFrameDecoder((frame) => frames.push(frame))

    decoder.push(`event: token\ndata: {"text":"a"}\n\nevent: tok`)
    expect(frames).toHaveLength(1)

    decoder.push(`en\ndata: {"text":"b"}\n\n`)
    expect(frames.map((frame) => frame.data)).toEqual(['{"text":"a"}', '{"text":"b"}'])
    expect(frames.map((frame) => frame.event)).toEqual(['token', 'token'])
  })

  it('注释帧被丢弃,不影响后续帧;flush 交出没有尾随空行的最后一帧', () => {
    const frames: SseRawFrame[] = []
    const decoder = createSseFrameDecoder((frame) => frames.push(frame))

    decoder.push(`${KEEP_ALIVE}event: done\ndata: {"reply":"ok"}`)
    // 注释帧被丢弃,且 done 帧没有尾随空行 —— flush 之前不算一帧
    expect(frames).toHaveLength(0)

    decoder.flush()
    expect(frames.map((frame) => frame.event)).toEqual(['done'])
  })
})

describe('toAssistStreamEvent · 四类帧', () => {
  it('token / action 返回对应事件', () => {
    expect(toAssistStreamEvent({ event: 'token', data: '{"text":"你好"}' })).toEqual({
      type: 'token',
      text: '你好',
    })
    expect(toAssistStreamEvent({ event: 'action', data: JSON.stringify(ACTION) })).toEqual({
      type: 'action',
      action: ACTION,
    })
  })

  it('done 返回完整 ChatReply', () => {
    expect(toAssistStreamEvent({ event: 'done', data: JSON.stringify(DONE_REPLY) })).toEqual({
      type: 'done',
      reply: DONE_REPLY,
    })
  })

  it('error 帧抛 ApiError,保留业务码 / traceId 并按 mapCodeToKind 分类', () => {
    const error = (() => {
      try {
        toAssistStreamEvent({
          event: 'error',
          data: JSON.stringify({ code: 4003, message: '大模型服务失败', data: null, traceId: 'trace-1' }),
        })
      } catch (caught) {
        return caught
      }
      return null
    })()

    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({
      kind: 'business',
      code: 4003,
      status: 200,
      traceId: 'trace-1',
      message: '大模型服务失败',
    })
  })

  it('未知事件与非法 data 的处理:未知事件忽略,非法 JSON 视为断流', () => {
    expect(toAssistStreamEvent({ event: 'heartbeat', data: '{}' })).toBeNull()
    expect(() => toAssistStreamEvent({ event: 'token', data: 'not-json' })).toThrowError(ApiError)
  })
})

describe('streamAssistChat · 正常流', () => {
  it('逐帧回调 token / action / done,忽略 keep-alive,返回 done 帧的 ChatReply', async () => {
    const stub = stubFetch(() =>
      sseResponse([
        KEEP_ALIVE,
        sseToken('已为您'),
        KEEP_ALIVE,
        sseToken('找到「我要投诉」。'),
        sseAction(ACTION),
        sseDone(DONE_REPLY),
      ]),
    )
    const { events, onEvent } = collect()

    const reply = await streamAssistChat(BODY, { onEvent })

    expect(reply).toEqual(DONE_REPLY)
    expect(events.map((event) => event.type)).toEqual(['token', 'token', 'action', 'done'])
    expect(events[0]).toEqual({ type: 'token', text: '已为您' })
    expect(events[1]).toEqual({ type: 'token', text: '找到「我要投诉」。' })
    expect(events[2]).toEqual({ type: 'action', action: ACTION })

    const [call] = stub.calls
    expect(call.url).toBe(CHAT_URL)
    expect(String(call.init.method).toUpperCase()).toBe('POST')
    expect(call.init.body).toBe(JSON.stringify(BODY))
    expect(call.init.credentials).toBe('same-origin')
    expect(call.init.headers).toMatchObject({
      Accept: 'text/event-stream',
      'Content-Type': 'application/json',
    })
    expect(String((call.init.headers as Record<string, string>)['X-Request-Id'])).toMatch(
      /^[A-Za-z0-9._-]+$/,
    )
  })

  it('复用 request() 的令牌来源:注入后带 Bearer 鉴权头;空令牌 / provider 抛异常不带', async () => {
    let stub = stubFetch(() => sseResponse([sseDone(DONE_REPLY)]))
    setAuthTokenProvider(async () => 'tk-123')

    await streamAssistChat(BODY)

    expect((stub.lastCall()?.init.headers as Record<string, string>).Authorization).toBe(
      'Bearer tk-123',
    )

    stub = stubFetch(() => sseResponse([sseDone(DONE_REPLY)]))
    setAuthTokenProvider(() => '')
    await streamAssistChat(BODY)
    expect((stub.lastCall()?.init.headers as Record<string, string>).Authorization).toBeUndefined()

    stub = stubFetch(() => sseResponse([sseDone(DONE_REPLY)]))
    setAuthTokenProvider(() => {
      throw new Error('令牌源不可用')
    })
    await streamAssistChat(BODY)
    expect((stub.lastCall()?.init.headers as Record<string, string>).Authorization).toBeUndefined()
  })

  it('base URL 复用 resolveApiConfig 的环境变量口径(与 request.test.ts 同样给纯函数传快照)', async () => {
    // 为什么用 `env` 而不是 `vi.stubEnv`:Vitest 2 的 `vi.stubEnv` 只写 `process.env`,
    // 触不到模块里的 `import.meta.env`(G1 的这条用例因此拿到相对 URL 而失败)。
    // 这里把同一份环境快照交给 `resolveApiConfig`,生产路径仍是不传 `env` 时读 `readApiEnv()`。
    const stub = stubFetch(() => sseResponse([sseDone(DONE_REPLY)]))

    await streamAssistChat(BODY, { env: { VITE_API_BASE_URL: 'https://gw.example/api/' } })

    expect(stub.lastCall()?.url).toBe('https://gw.example/api/assist/chat')
  })

  it('data 跨 chunk 的半帧分片(含 UTF-8 多字节字符被切开)仍能逐帧还原', async () => {
    const text = `${sseToken('你好')}${KEEP_ALIVE}${sseDone(DONE_REPLY)}`
    const bytes = encoder.encode(text)
    // 切在「你」的 UTF-8 三字节中间,再切在 `data` 与 JSON 之间
    const firstCut = encoder.encode(`event: token\ndata: {"text":"`).length + 1
    const secondCut = firstCut + encoder.encode('你好"}').length + 4

    stubFetch(() => sseResponse([bytes.slice(0, firstCut), bytes.slice(firstCut, secondCut), bytes.slice(secondCut)]))
    const { events, onEvent } = collect()

    const reply = await streamAssistChat(BODY, { onEvent })

    expect(events[0]).toEqual({ type: 'token', text: '你好' })
    expect(reply).toEqual(DONE_REPLY)
  })

  it('done 帧之后流仍未关闭时也立即返回,并取消 reader', async () => {
    stubFetch(() => sseResponse([sseDone(DONE_REPLY)], false))

    await expect(streamAssistChat(BODY)).resolves.toEqual(DONE_REPLY)
  })
})

describe('streamAssistChat · 失败分类', () => {
  it('error 帧(HTTP 200)抛 ApiError:4003 归 business、2004 归 rate-limited', async () => {
    stubFetch(() => sseResponse([sseToken('前半段'), sseError({ code: 4003, message: '大模型服务失败' })]))

    const error = await streamAssistChat(BODY).catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ kind: 'business', code: 4003, status: 200, message: '大模型服务失败' })

    stubFetch(() =>
      sseResponse([
        sseError({ code: 2004, message: '请求过于频繁，请稍后重试', traceId: 'trace-429' }),
      ]),
    )

    await expect(streamAssistChat(BODY)).rejects.toMatchObject({
      kind: 'rate-limited',
      code: 2004,
      traceId: 'trace-429',
    })
  })

  it('401 抛 unauthenticated 并通知既有 sessionExpiredHandler;502 + 4003 仍按信封业务码分类', async () => {
    const expired = vi.fn()
    setSessionExpiredHandler(expired)

    stubFetch(() => jsonResponse({ code: 2001, message: '登录已过期，请重新登录' }, 401))
    await expect(streamAssistChat(BODY)).rejects.toMatchObject({
      kind: 'unauthenticated',
      code: 2001,
      status: 401,
    })
    expect(expired).toHaveBeenCalledTimes(1)

    stubFetch(() => jsonResponse({ code: 4003, message: '大模型服务失败', data: null }, 502))
    await expect(streamAssistChat(BODY)).rejects.toMatchObject({
      kind: 'business',
      code: 4003,
      status: 502,
    })
    // 非 401 的业务失败不触发会话失效
    expect(expired).toHaveBeenCalledTimes(1)
  })

  it('401 且响应体不是信封时也归 unauthenticated(与 request() 的口径一致)', async () => {
    const expired = vi.fn()
    setSessionExpiredHandler(expired)
    stubFetch(() => new Response('unauthorized', { status: 401 }))

    await expect(streamAssistChat(BODY)).rejects.toMatchObject({
      kind: 'unauthenticated',
      status: 401,
    })
    expect(expired).toHaveBeenCalledTimes(1)
  })

  it('非 2xx 且响应体不是信封时归 http 错误', async () => {
    stubFetch(() => new Response('<html>bad gateway</html>', { status: 503 }))

    await expect(streamAssistChat(BODY)).rejects.toMatchObject({
      kind: 'http',
      status: 503,
      message: '请求失败(HTTP 503)',
    })
  })

  it('done 帧前断流抛 network 错误,由调用方决定回退', async () => {
    stubFetch(() => sseResponse([sseToken('只到一半')]))

    await expect(streamAssistChat(BODY)).rejects.toMatchObject({
      kind: 'network',
      message: '网络异常,请检查网络后重试',
    })
  })

  it('fetch 抛异常归 network 错误', async () => {
    stubFetch(() => {
      throw new TypeError('Failed to fetch')
    })

    await expect(streamAssistChat(BODY)).rejects.toMatchObject({
      kind: 'network',
      message: '网络异常,请检查网络后重试',
    })
  })
})

describe('streamAssistChat · AbortSignal 取消', () => {
  it('调用前已取消:不发起请求,抛可捕获的 ApiError', async () => {
    const controller = new AbortController()
    controller.abort()
    const stub = stubFetch(() => sseResponse([sseDone(DONE_REPLY)]))

    await expect(streamAssistChat(BODY, { signal: controller.signal })).rejects.toMatchObject({
      kind: 'network',
      message: '请求已取消',
    })
    expect(stub.calls).toHaveLength(0)
  })

  it('fetch 返回后才取消:不会悬挂在读流上,同样抛取消 ApiError', async () => {
    const controller = new AbortController()
    stubFetch(() => {
      controller.abort()
      return sseResponse([sseToken('晚到的分片')], false)
    })

    await expect(streamAssistChat(BODY, { signal: controller.signal })).rejects.toMatchObject({
      kind: 'network',
      message: '请求已取消',
    })
  })

  it('流读取中取消:reader 立即结束,只抛 ApiError(无未捕获异常)', async () => {
    const controller = new AbortController()
    stubFetch(() => sseResponse([sseToken('第一段')], false))

    let releaseFirstEvent: () => void = () => {}
    const firstEvent = new Promise<void>((resolve) => {
      releaseFirstEvent = resolve
    })

    const pending = streamAssistChat(BODY, {
      signal: controller.signal,
      onEvent: (event) => {
        if (event.type === 'token') releaseFirstEvent()
      },
    })

    await firstEvent
    controller.abort()

    await expect(pending).rejects.toMatchObject({ kind: 'network', message: '请求已取消' })
    expect(controller.signal.aborted).toBe(true)
  })
})