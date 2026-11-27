import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ApiError } from '../../error'
import { deriveEndpointNames } from '../../internal'
import type { EndpointOperation } from '../../internal/naming'
import { API_CODE_SUCCESS, setTransportAdapter } from '../../request'
import type { TransportAdapterConfig } from '../../transport'
import * as assistApi from './index'
import { streamAssistChat } from './sse'

/**
 * assist 服务端点模块的表驱动用例(tasks 3.14)。
 *
 * 每个导出函数至少一条「路径 / 方法 / 参数正确 + 返回值经 `request()` 解包」用例;
 * 另加两条结构性用例:运行时导出为 8 个契约端点 + 1 个 SSE 通道函数、契约端点函数名与
 * `src/internal/naming.ts` 派生器逐个一致(名字不是在本模块手抄的),以及一条
 * 「失败由 `request()` 统一抛 ApiError」。
 *
 * `POST /assist/chat` 的 SSE 模式(`stream=true`)由同目录 `sse.ts` 的 `streamAssistChat`
 * 承担(tasks 1.1),帧解析、半帧分片与取消的用例在 `sse.test.ts`;本文件只覆盖
 * `stream=false` 的 JSON 应答与 SSE 导出的接线。
 *
 * 传输层用 `setTransportAdapter` 注入内存适配器(与 `request.test.ts` /
 * `internal/endpoint-usage.test.ts` 同一个既有注入点),不落真实网络。
 */

interface RecordedCall {
  readonly url: string
  readonly method?: string
  readonly data?: string
}

interface AdapterResult {
  readonly status: number
  readonly data: unknown
}

let calls: RecordedCall[] = []
let respond: (call: RecordedCall) => AdapterResult = () => ({
  status: 200,
  data: { code: API_CODE_SUCCESS, message: 'ok', data: null },
})

const testAdapter = async (config: TransportAdapterConfig): Promise<AdapterResult> => {
  const call: RecordedCall = { url: config.url, method: config.method, data: config.data }
  calls.push(call)
  return respond(call)
}

/** 成功信封;`data` 由各用例按端点补 */
const envelope = (data: unknown, code: number = API_CODE_SUCCESS): AdapterResult => ({
  status: 200,
  data: { code, message: 'ok', data },
})

/** 一条端点的用例:契约方法 / 契约路径 / 真实请求地址 / 调用 / 契约形状响应体 */
interface EndpointCase {
  /** 端点函数名(由 `internal/naming.ts` 派生,测试会与派生器结果二次比对) */
  readonly name: string
  readonly method: 'GET' | 'POST' | 'DELETE'
  /** 契约路径(`{param}` 是类型键,不是真实地址;本服务路径无动态段) */
  readonly path: string
  /** 真实请求地址 */
  readonly url: string
  readonly call: () => Promise<unknown>
  /** 请求体(无请求体时为 `undefined`) */
  readonly body?: unknown
  /** 契约形状的响应 `data`(断言「返回值已解包」) */
  readonly data: unknown
}

const CASES: readonly EndpointCase[] = [
  {
    name: 'chat',
    method: 'POST',
    path: '/assist/chat',
    url: '/assist/chat',
    call: () =>
      assistApi.chat({
        sessionId: 'sess_8f7e6d5c4b3a',
        message: '怎么投诉一家店？',
        stream: false,
      }),
    body: { sessionId: 'sess_8f7e6d5c4b3a', message: '怎么投诉一家店？', stream: false },
    data: {
      messageId: 'msg_1a2b3c4d5e6f',
      sessionId: 'sess_8f7e6d5c4b3a',
      reply: '已为您找到「我要投诉」，点击直达。',
      intent: 'complaint',
      intentType: 'NAVIGATE',
      citations: [{ source: '投诉直达流程 D-02', title: '投诉直达' }],
      suggestions: ['怎么提交证据？'],
      actions: [{ type: 'NAVIGATE', title: '已为您找到「我要投诉」', route: '/complain/create' }],
      disclaimer: '平台助手生成，请以页面信息为准',
    },
  },
  {
    name: 'removeSession',
    method: 'DELETE',
    path: '/assist/session',
    url: '/assist/session',
    call: () => assistApi.removeSession(),
    data: { status: 'CLEARED' },
  },
  {
    name: 'navigate',
    method: 'POST',
    path: '/assist/navigate',
    url: '/assist/navigate',
    call: () =>
      assistApi.navigate({ intent: 'complaint', params: { merchantId: 'm_20260825001' } }),
    body: { intent: 'complaint', params: { merchantId: 'm_20260825001' } },
    data: {
      route: '/complain/create',
      needConfirm: true,
      confirmText: '即将前往「我要投诉」，确认跳转？',
      title: '我要投诉',
    },
  },
  {
    name: 'recommend',
    method: 'POST',
    path: '/assist/recommend',
    url: '/assist/recommend',
    call: () =>
      assistApi.recommend({
        category: '食材',
        keyword: '大米',
        budgetMin: 10,
        budgetMax: 100,
        trustedOnly: false,
      }),
    body: {
      category: '食材',
      keyword: '大米',
      budgetMin: 10,
      budgetMax: 100,
      trustedOnly: false,
    },
    data: {
      candidates: [
        {
          itemId: 'item_20260115001',
          name: '五常大米 5kg',
          category: '食材',
          price: 59.9,
          creditScore: 92,
          traceComplete: true,
          reviewRate: 0.96,
          reasons: ['信用分 92（≥80）', '溯源链完整', '同品类价格偏低'],
        },
      ],
      insufficient: false,
    },
  },
  {
    name: 'guide',
    method: 'POST',
    path: '/assist/guide',
    url: '/assist/guide',
    call: () =>
      assistApi.guide({
        query: '帮我选个化肥',
        answers: { purpose: '玉米追肥', budget: '100 元以内', recipient: '自己家用' },
      }),
    body: {
      query: '帮我选个化肥',
      answers: { purpose: '玉米追肥', budget: '100 元以内', recipient: '自己家用' },
    },
    data: {
      clarifications: [
        { key: 'purpose', question: '大概做什么用途？', options: ['玉米追肥'], skippable: true },
      ],
    },
  },
  {
    name: 'operate',
    method: 'POST',
    path: '/assist/operate',
    url: '/assist/operate',
    call: () => assistApi.operate({ intent: 'complaint_create', params: { merchantId: 'm_1' } }),
    body: { intent: 'complaint_create', params: { merchantId: 'm_1' } },
    data: {
      autoExecute: true,
      route: '/complain/create',
      highlight: '#btn-submit-complaint',
      disclaimer: '平台助手生成，请以页面信息为准',
    },
  },
  {
    name: 'listQuickActions',
    method: 'GET',
    path: '/assist/quick-actions',
    url: '/assist/quick-actions',
    call: () => assistApi.listQuickActions(),
    data: {
      actions: [
        { key: 'nearby_store', label: '帮我找附近的店', intent: 'nearby_store', icon: 'store' },
        { key: 'complaint', label: '怎么投诉', intent: 'complaint' },
      ],
    },
  },
  {
    name: 'createFeedback',
    method: 'POST',
    path: '/assist/feedback',
    url: '/assist/feedback',
    call: () =>
      assistApi.createFeedback({
        messageId: 'msg_1a2b3c4d5e6f',
        useful: true,
        comment: '希望步骤更详细',
      }),
    body: { messageId: 'msg_1a2b3c4d5e6f', useful: true, comment: '希望步骤更详细' },
    data: { status: 'RECEIVED' },
  },
]

beforeEach(() => {
  calls = []
  respond = () => envelope(null)
  setTransportAdapter(testAdapter)
})

afterEach(() => {
  setTransportAdapter(null)
})

describe('assist 端点(契约 8 个 operation)', () => {
  for (const endpointCase of CASES) {
    it(`${endpointCase.name}:${endpointCase.method} ${endpointCase.path} 的路径/方法/参数正确且返回值已解包`, async () => {
      respond = () => envelope(endpointCase.data)

      const result = await endpointCase.call()

      expect(calls).toHaveLength(1)
      const [call] = calls
      expect(call.url).toBe(endpointCase.url)
      // 契约路径里的 `{param}` 只是类型键,真实地址里必须已替换(本服务无动态段,作结构护栏)
      expect(call.url).not.toContain('{')
      // 传输层(axios)把 method 规范为小写,断言与大小写无关
      expect(call.method?.toUpperCase()).toBe(endpointCase.method)

      const sentBody = call.data === undefined ? undefined : (JSON.parse(call.data) as unknown)
      expect(sentBody).toEqual(endpointCase.body)

      // 返回值是信封内已解包的 data,不是 Envelope
      expect(result).toEqual(endpointCase.data)
    })
  }

  it('业务失败由 request() 统一抛 ApiError,端点不另做错误处理', async () => {
    respond = () => ({
      status: 200,
      data: { code: 2004, message: '请求过于频繁，请稍后重试', data: null },
    })

    await expect(
      assistApi.chat({ message: '怎么投诉一家店？', stream: false }),
    ).rejects.toMatchObject({
      kind: 'rate-limited',
      code: 2004,
      message: '请求过于频繁，请稍后重试',
    })
    await expect(
      assistApi.chat({ message: '怎么投诉一家店？', stream: false }),
    ).rejects.toBeInstanceOf(ApiError)
  })
})

describe('assist 端点的导出面与命名', () => {
  it('运行时导出为 8 个契约端点 + 1 个 SSE 通道函数(类型导出不计入)', () => {
    const exportedFunctions = Object.entries(assistApi).filter(
      ([, value]) => typeof value === 'function',
    )
    expect(exportedFunctions).toHaveLength(CASES.length + 1)
    expect(exportedFunctions.map(([name]) => name).sort()).toEqual(
      [...CASES.map((endpointCase) => endpointCase.name), 'streamAssistChat'].sort(),
    )
  })

  it('SSE 流式导出由同目录 sse.ts 提供,且不再有第二套令牌来源', () => {
    expect(assistApi.streamAssistChat).toBe(streamAssistChat)
    // G1b:令牌来源统一到 request.ts 的 setAuthTokenProvider,桥接函数已删除
    expect((assistApi as unknown as Record<string, unknown>).setStreamAuthTokenProvider).toBeUndefined()
  })

  it('8 个函数名全部由 internal/naming.ts 派生器给出(无覆写、无同名冲突后缀)', () => {
    const operations: readonly EndpointOperation[] = CASES.map(({ method, path }) => ({
      method,
      path,
    }))

    const derived = deriveEndpointNames(operations)

    expect(derived).toHaveLength(8)
    expect(derived.map((endpoint) => endpoint.name)).toEqual(
      CASES.map((endpointCase) => endpointCase.name),
    )
    expect(derived.every((endpoint) => !endpoint.overridden)).toBe(true)
    expect(new Set(derived.map((endpoint) => endpoint.name)).size).toBe(8)

    const api = assistApi as unknown as Record<string, unknown>
    for (const endpointCase of CASES) {
      expect(typeof api[endpointCase.name]).toBe('function')
    }
  })
})
