import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { acc } from '../generated'
import { API_CODE_SUCCESS, request, setTransportAdapter } from '../request'
import type { TransportAdapterConfig } from '../transport'
import type { ApiData } from './api-types'

/**
 * W2(14 个服务组)照抄用的端点写法示例:GET 集合 / 带路径参数的 GET 单项 / POST 动作。
 *
 * 三条示例各自遵守本变更的调用契约:
 * - 入参出参类型全部取自生成物(`ApiData` + `acc.paths[...]`),不手写同形类型;
 * - 一律经 `request()` 发请求,不自带第二套传输或错误处理;
 * - 路径参数手工拼进 URL(契约路径的 `{param}` 只是类型键,不是真实请求地址)。
 *
 * W2 落地时把 `const` 改成 `export const`,并在 `src/endpoints/<svc>/index.ts` 汇总导出即可;
 * 测试里的假 adapter 是传输层既有注入点(request.test.ts 同款),不要在生产代码里这样做。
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

beforeEach(() => {
  calls = []
  respond = () => envelope(null)
  setTransportAdapter(testAdapter)
})

afterEach(() => {
  setTransportAdapter(null)
})

// ① GET 集合:查询参数类型同样取自生成物(不要另写 DTO)
type WalletFlowQuery = NonNullable<
  acc.paths['/acc/wallet/flows']['get']['parameters']['query']
>

const listWalletFlows = (
  query: WalletFlowQuery = {},
): Promise<ApiData<'/acc/wallet/flows', 'get'>> =>
  request<ApiData<'/acc/wallet/flows', 'get'>>('/acc/wallet/flows', { method: 'GET', query })

// ② GET 单项(带路径参数):契约路径里的 `{bindingId}` 拼成真实地址
const getWalletBinding = (
  bindingId: string,
): Promise<ApiData<'/acc/wallet/bindings/{bindingId}', 'get'>> =>
  request<ApiData<'/acc/wallet/bindings/{bindingId}', 'get'>>(
    `/acc/wallet/bindings/${bindingId}`,
    { method: 'GET' },
  )

// ③ POST 动作:无请求体;有请求体时用 `ApiBody<'/path', 'post'>` 标注
const confirmDeliveryOrder = (
  orderId: string,
): Promise<ApiData<'/delivery/orders/{orderId}/confirm', 'post'>> =>
  request<ApiData<'/delivery/orders/{orderId}/confirm', 'post'>>(
    `/delivery/orders/${orderId}/confirm`,
    { method: 'POST' },
  )

describe('端点写法示例(GET 集合 / GET 单项 / POST 动作)', () => {
  it('GET 集合:查询参数拼进 URL,返回值是已解包的 data', async () => {
    const page = { items: [], total: 0, page: 1, pageSize: 20 }
    respond = () => envelope(page)

    const result = await listWalletFlows({ page: 1, pageSize: 20 })

    expect(calls).toHaveLength(1)
    expect(calls[0].url).toBe('/acc/wallet/flows?page=1&pageSize=20')
    // 传输层(axios)把 method 规范为小写,断言与大小写无关
    expect(calls[0].method?.toUpperCase()).toBe('GET')
    expect(result).toEqual(page)
  })

  it('GET 单项:路径参数进入 URL,不在函数名里', async () => {
    respond = () => envelope({ bindingId: 'bnd_1', status: 'UNBOUND' })

    const result = await getWalletBinding('bnd_1')

    expect(calls[0].url).toBe('/acc/wallet/bindings/bnd_1')
    // `{bindingId}` 只是契约类型键,真实地址里已替换为值
    expect(calls[0].url).not.toContain('{')
    expect(calls[0].method?.toUpperCase()).toBe('GET')
    expect(result).toEqual({ bindingId: 'bnd_1', status: 'UNBOUND' })
  })

  it('POST 动作:方法为 POST,信封在 request() 内解开', async () => {
    respond = () => envelope({ orderId: 'ord_1', status: 'RECEIVED' })

    const result = await confirmDeliveryOrder('ord_1')

    expect(calls[0].url).toBe('/delivery/orders/ord_1/confirm')
    expect(calls[0].method?.toUpperCase()).toBe('POST')
    expect(result).toEqual({ orderId: 'ord_1', status: 'RECEIVED' })
  })
})