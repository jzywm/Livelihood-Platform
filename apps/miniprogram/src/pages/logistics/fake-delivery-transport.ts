/**
 * P-09 单测的传输层替身(implement-delivery-realtime 8.2)。
 *
 * 为什么替身落在传输层:`logistics-data.ts` 现在调 `@minsheng/api-client` 里**既有**的端点函数
 * (`getOrdersTrack` / `getOrdersRiderLocation`),页面侧不再有「注入 request」的缝,也不该有 ——
 * 页面取数必须走真接口。单测把假适配器注入 `setTransportAdapter`,于是跑的是**真实链路**:
 *
 *   端点函数 → `request()`(拼路径 / 注入头 / 解信封 / 映射业务码)→ 假适配器
 *
 * 因此断言里的 URL 就是页面真会发出的地址(如 `/delivery/orders/D-…/rider-location`),
 * 既验证「走真接口」,又不需要 localhost:8084 真跑(D6:本期不用 SSE,前端短轮询)。
 *
 * 响应口径:
 * - `okBody(data)` → `200` + `code=0` 信封,`request()` 解出 `data`;
 * - `failBody(422, 3007, …)` → `request()` 抛 `code=3007` 的 `ApiError`(送达切断);
 * - `networkDown()` → 适配器抛 `TransportError`,由 `request()` 归成 `kind=network` 的 `ApiError`。
 */

import { TransportError, setTransportAdapter } from '@minsheng/api-client'
import type { TransportAdapter, TransportAdapterResponse } from '@minsheng/api-client'

/** 假适配器收到的一次请求(单测据此断言路径 / 方法 / 请求头) */
export interface DeliveryFakeCall {
  readonly method: string
  /** 已由 `request()` 拼好的请求地址(base URL 为空,故是 `/delivery/...` 相对路径) */
  readonly url: string
  readonly headers: Readonly<Record<string, string>>
}

/** 处理一次请求:返回一封 HTTP 响应(成功与 422+3007 都由信封表达),或抛 `TransportError` 模拟断网 */
export type DeliveryFakeHandler = (
  call: DeliveryFakeCall,
  seq: number,
) => TransportAdapterResponse | Promise<TransportAdapterResponse>

/** 一次装配好的假传输:记录请求 + 注入 / 撤销 */
export interface DeliveryFakeTransport {
  /** 所有已发出的请求(按时间顺序) */
  readonly calls: DeliveryFakeCall[]
  /** 所有已发出的请求地址(与 `calls` 同序) */
  readonly urls: readonly string[]
  /** 历史轨迹请求数(`GET …/track`) */
  readonly trackCalls: () => number
  /** 实时位置请求数(`GET …/rider-location`) */
  readonly locationCalls: () => number
  /** 注入假适配器(每个用例一次) */
  readonly install: () => void
  /** 撤销注入:回到默认传输,不把替身漏给同进程的其它用例 */
  readonly restore: () => void
}

/** 成功信封:与后端 `Envelope` 同形,`code=0` */
export const okBody = (data: unknown): TransportAdapterResponse => ({
  status: 200,
  data: {
    code: 0,
    message: 'ok',
    data,
    traceId: 'test-trace-1',
    timestamp: '2026-11-29T12:00:00Z',
  },
})

/** 失败信封:非 0 业务码由 `request()` 映射成对应 kind 的 `ApiError`(3007 → 送达切断) */
export const failBody = (
  status: number,
  code: number,
  message: string,
  data: unknown = null,
): TransportAdapterResponse => ({
  status,
  data: {
    code,
    message,
    data,
    traceId: 'test-trace-1',
    timestamp: '2026-11-29T12:00:00Z',
  },
})

/** 断网:适配器抛 `TransportError`,由 `request()` 归成 `kind=network` 的 `ApiError` */
export const networkDown = (): never => {
  throw new TransportError('network', new Error('offline'))
}

/** 装配一次假传输:每条请求都交给 `handler`,`seq` 是该 URL 的第几次调用 */
export const createDeliveryTransport = (handler: DeliveryFakeHandler): DeliveryFakeTransport => {
  const calls: DeliveryFakeCall[] = []

  const adapter: TransportAdapter = async (config) => {
    const call: DeliveryFakeCall = {
      method: config.method,
      url: config.url,
      headers: { ...config.headers },
    }
    const seq = calls.filter((item) => item.url === call.url).length + 1
    calls.push(call)
    return handler(call, seq)
  }

  return {
    calls,
    get urls() {
      return calls.map((call) => call.url)
    },
    trackCalls: () => calls.filter((call) => call.url.endsWith('/track')).length,
    locationCalls: () => calls.filter((call) => call.url.endsWith('/rider-location')).length,
    install: () => setTransportAdapter(adapter),
    restore: () => setTransportAdapter(null),
  }
}
