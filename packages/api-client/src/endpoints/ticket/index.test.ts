import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ApiError } from '../../error'
import { deriveEndpointNames } from '../../internal'
import type { EndpointOperation } from '../../internal/naming'
import { API_CODE_SUCCESS, setTransportAdapter } from '../../request'
import type { TransportAdapterConfig } from '../../transport'
import * as ticketApi from './index'

/**
 * ticket 服务端点模块的表驱动用例(tasks 3.6)。
 *
 * 每个导出函数至少一条「路径 / 方法 / 参数正确 + 返回值经 `request()` 解包」用例;
 * 另加两条结构性用例:运行时导出恰好 12 个函数、函数名与 `src/internal/naming.ts`
 * 派生器逐个一致(名字不是在本模块手抄的),以及一条「失败由 `request()` 统一抛 ApiError」。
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
  readonly method: 'GET' | 'POST'
  /** 契约路径(`{ticketId}` 是类型键,不是真实地址) */
  readonly path: string
  /** 真实请求地址:路径参数已替换、查询参数已拼好 */
  readonly url: string
  readonly call: () => Promise<unknown>
  /** 请求体(GET 无请求体时为 `undefined`) */
  readonly body?: unknown
  /** 契约形状的响应 `data`(断言「返回值已解包」) */
  readonly data: unknown
}

const CASES: readonly EndpointCase[] = [
  {
    name: 'createComplaint',
    method: 'POST',
    path: '/ticket/complaint',
    url: '/ticket/complaint',
    call: () =>
      ticketApi.createComplaint({
        merchantId: 'm_20260825001',
        category: 'COUNTERFEIT',
        content: '购买的农药疑似假冒,包装与正品不符',
        traceCode: 'MS20260901A001',
      }),
    body: {
      merchantId: 'm_20260825001',
      category: 'COUNTERFEIT',
      content: '购买的农药疑似假冒,包装与正品不符',
      traceCode: 'MS20260901A001',
    },
    data: { ticketId: 'C-20260901', status: 'SUBMITTED' },
  },
  {
    name: 'listTicketsMine',
    method: 'GET',
    path: '/ticket/tickets/mine',
    url: '/ticket/tickets/mine?page=1&pageSize=20&status=PROCESSING',
    call: () => ticketApi.listTicketsMine({ page: 1, pageSize: 20, status: 'PROCESSING' }),
    data: { list: [], total: 0, page: 1, pageSize: 20 },
  },
  {
    name: 'listTicketsPending',
    method: 'GET',
    path: '/ticket/tickets/pending',
    url: '/ticket/tickets/pending?page=2&pageSize=10',
    call: () => ticketApi.listTicketsPending({ page: 2, pageSize: 10 }),
    data: {
      list: [
        {
          ticketId: 'C-20260901',
          ticketType: 'COMPLAINT',
          status: 'PROCESSING',
          createdAt: '2026-09-01T10:00:00Z',
        },
      ],
      total: 1,
      page: 2,
      pageSize: 10,
    },
  },
  {
    name: 'listTicketsAudit',
    method: 'GET',
    path: '/ticket/tickets/audit',
    url: '/ticket/tickets/audit?page=1&dept=MSA',
    call: () => ticketApi.listTicketsAudit({ page: 1, dept: 'MSA' }),
    data: { list: [], total: 0, page: 1, pageSize: 20 },
  },
  {
    name: 'getTickets',
    method: 'GET',
    path: '/ticket/tickets/{ticketId}',
    url: '/ticket/tickets/C-20260901',
    call: () => ticketApi.getTickets('C-20260901'),
    data: {
      ticketId: 'C-20260901',
      ticketType: 'COMPLAINT',
      status: 'PROCESSING',
      timeline: [{ at: '2026-09-01T10:00:00Z', status: 'SUBMITTED', note: '提交投诉' }],
      createdAt: '2026-09-01T10:00:00Z',
    },
  },
  {
    name: 'handleTickets',
    method: 'POST',
    path: '/ticket/tickets/{ticketId}/handle',
    url: '/ticket/tickets/C-20260901/handle',
    call: () =>
      ticketApi.handleTickets('C-20260901', {
        reply: '已为消费者办理全额退款',
        evidenceKeys: ['ticket/C-20260901/refund.png'],
      }),
    body: { reply: '已为消费者办理全额退款', evidenceKeys: ['ticket/C-20260901/refund.png'] },
    data: { ticketId: 'C-20260901', status: 'PROCESSING' },
  },
  {
    name: 'escalateTickets',
    method: 'POST',
    path: '/ticket/tickets/{ticketId}/escalate',
    url: '/ticket/tickets/C-20260901/escalate',
    call: () => ticketApi.escalateTickets('C-20260901', { reason: '商家超时未处理' }),
    body: { reason: '商家超时未处理' },
    data: { ticketId: 'C-20260901', status: 'ESCALATED' },
  },
  {
    name: 'resolveTickets',
    method: 'POST',
    path: '/ticket/tickets/{ticketId}/resolve',
    url: '/ticket/tickets/C-20260901/resolve',
    call: () =>
      ticketApi.resolveTickets('C-20260901', { conclusion: '经查实为假冒产品,已责令下架并处罚' }),
    body: { conclusion: '经查实为假冒产品,已责令下架并处罚' },
    data: { ticketId: 'C-20260901', status: 'CLOSED', publishedAt: '2026-09-05T10:00:00Z' },
  },
  {
    name: 'evaluateTickets',
    method: 'POST',
    path: '/ticket/tickets/{ticketId}/evaluate',
    url: '/ticket/tickets/C-20260901/evaluate',
    call: () => ticketApi.evaluateTickets('C-20260901', { rating: 5, comment: '处理及时,满意' }),
    body: { rating: 5, comment: '处理及时,满意' },
    data: { ticketId: 'C-20260901', evaluatedAt: '2026-09-06T09:00:00Z' },
  },
  {
    name: 'appealTickets',
    method: 'POST',
    path: '/ticket/tickets/{ticketId}/appeal',
    url: '/ticket/tickets/C-20260901/appeal',
    call: () =>
      ticketApi.appealTickets('C-20260901', {
        reason: '差评内容不实,附交易与沟通证据',
        evidenceKeys: ['appeal/C-20260901/chat.png'],
      }),
    body: { reason: '差评内容不实,附交易与沟通证据', evidenceKeys: ['appeal/C-20260901/chat.png'] },
    data: { appealId: 'AP-20260901', status: 'PENDING' },
  },
  {
    name: 'createHotline',
    method: 'POST',
    path: '/ticket/hotline',
    url: '/ticket/hotline',
    call: () =>
      ticketApi.createHotline({
        dept: 'MSA',
        category: 'COMPLAINT',
        content: '小区附近菜市场缺斤少两',
        evidenceKeys: ['hotline/20260901/photo.jpg'],
      }),
    body: {
      dept: 'MSA',
      category: 'COMPLAINT',
      content: '小区附近菜市场缺斤少两',
      evidenceKeys: ['hotline/20260901/photo.jpg'],
    },
    data: { ticketId: 'A-20260901', status: 'SUBMITTED' },
  },
  {
    name: 'createEvidence',
    method: 'POST',
    path: '/ticket/evidence',
    url: '/ticket/evidence',
    call: () => ticketApi.createEvidence({ ticketId: 'C-20260901', purpose: '消费维权' }),
    body: { ticketId: 'C-20260901', purpose: '消费维权' },
    data: {
      evidenceId: 'evd_1a2b3c4d5e6f',
      hash: '7e1b42c9d8a5f3e01',
      downloadUrl: 'https://oss.example.com/evidence/evd_1a2b3c4d5e6f.zip?sign=xxx',
      createdAt: '2026-09-05T12:00:00Z',
    },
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

describe('ticket 端点(契约 12 个 operation)', () => {
  for (const endpointCase of CASES) {
    it(`${endpointCase.name}:${endpointCase.method} ${endpointCase.path} 的路径/方法/参数正确且返回值已解包`, async () => {
      respond = () => envelope(endpointCase.data)

      const result = await endpointCase.call()

      expect(calls).toHaveLength(1)
      const [call] = calls
      expect(call.url).toBe(endpointCase.url)
      // 契约路径里的 `{ticketId}` 只是类型键,真实地址里必须已替换
      expect(call.url).not.toContain('{')
      // 传输层(axios)把 method 规范为小写,断言与大小写无关
      expect(call.method?.toUpperCase()).toBe(endpointCase.method)

      const sentBody = call.data === undefined ? undefined : (JSON.parse(call.data) as unknown)
      expect(sentBody).toEqual(endpointCase.body)

      // 返回值是信封内已解包的 data,不是 Envelope
      expect(result).toEqual(endpointCase.data)
    })
  }

  const listWithoutQuery: readonly { readonly label: string; readonly url: string; readonly call: () => Promise<unknown> }[] = [
    { label: 'listTicketsMine', url: '/ticket/tickets/mine', call: () => ticketApi.listTicketsMine() },
    {
      label: 'listTicketsPending',
      url: '/ticket/tickets/pending',
      call: () => ticketApi.listTicketsPending(),
    },
    {
      label: 'listTicketsAudit',
      url: '/ticket/tickets/audit',
      call: () => ticketApi.listTicketsAudit(),
    },
  ]

  for (const { label, url, call } of listWithoutQuery) {
    it(`${label} 不传查询参数时不拼 \`?\`(与 request() 的 query 选项口径一致)`, async () => {
      respond = () => envelope({ list: [], total: 0, page: 1, pageSize: 20 })

      await call()

      expect(calls[0].url).toBe(url)
    })
  }

  it('业务失败由 request() 统一抛 ApiError,端点不另做错误处理', async () => {
    respond = () => ({ status: 200, data: { code: 3007, message: '状态不允许该操作', data: null } })

    await expect(ticketApi.createEvidence({ ticketId: 'C-20260901' })).rejects.toMatchObject({
      kind: 'business',
      code: 3007,
      message: '状态不允许该操作',
    })
    await expect(ticketApi.createEvidence({ ticketId: 'C-20260901' })).rejects.toBeInstanceOf(
      ApiError,
    )
  })
})

describe('ticket 端点的导出面与命名', () => {
  it('运行时导出恰好 12 个函数(类型导出不计入)', () => {
    const exportedFunctions = Object.entries(ticketApi).filter(
      ([, value]) => typeof value === 'function',
    )
    expect(exportedFunctions).toHaveLength(12)
    expect(exportedFunctions.map(([name]) => name).sort()).toEqual(
      CASES.map((endpointCase) => endpointCase.name).sort(),
    )
  })

  it('12 个函数名全部由 internal/naming.ts 派生器给出(无覆写、无同名冲突后缀)', () => {
    const operations: readonly EndpointOperation[] = CASES.map(({ method, path }) => ({
      method,
      path,
    }))

    const derived = deriveEndpointNames(operations)

    expect(derived).toHaveLength(12)
    expect(derived.map((endpoint) => endpoint.name)).toEqual(
      CASES.map((endpointCase) => endpointCase.name),
    )
    expect(derived.every((endpoint) => !endpoint.overridden)).toBe(true)
    expect(new Set(derived.map((endpoint) => endpoint.name)).size).toBe(12)

    const api = ticketApi as unknown as Record<string, unknown>
    for (const endpointCase of CASES) {
      expect(typeof api[endpointCase.name]).toBe('function')
    }
  })
})