/**
 * 直连适配器传输(openspec 变更 complete-miniprogram-consumer 7.2)。
 *
 * 为什么需要它:`setTransportAdapter(adapter)` 过去把调用方给的适配器塞进 axios 的
 * `adapter` 槽位,于是「注入一个不依赖 axios 的适配器」这件事本身反而要求构建图里必须有
 * `axios-client.ts`——小程序端因此被迫把浏览器传输库一起打进来。本模块把这条路径改成
 * 一次直接的函数调用:请求参数原样交给适配器,结果归一成 `TransportResult`,
 * 不引 axios,也不另建第二套请求实现(信封拆解、鉴权、幂等键仍在 `request.ts`)。
 *
 * 口径与 axios 适配器完全一致:
 * - 交给适配器的 `headers` 是普通字符串字典,`data` 是已序列化的 JSON 文本;
 * - 状态码原样透传(4xx/5xx 也交给 `request.ts` 读信封,等价于 axios 的 `validateStatus: () => true`);
 * - 空响应体与无法解析的文本都按「无响应体」处理;
 * - 失败只归一成 `TransportError` 的三种 kind;适配器自己抛的 `TransportError` 原样上抛
 *   (它比这里更清楚是超时还是取消)。
 */
import { TransportError } from './types'
import type {
  Transport,
  TransportAdapter,
  TransportAdapterConfig,
  TransportAdapterResponse,
  TransportRequest,
  TransportResult,
} from './types'

/** 与 axios 适配器同一口径:空文本与无法解析的文本都按「无响应体」处理 */
const normalizeBody = (data: unknown): unknown => {
  if (typeof data !== 'string') return data
  if (data.trim() === '') return undefined
  try {
    return JSON.parse(data) as unknown
  } catch {
    return undefined
  }
}

/**
 * 适配器失败的归一(与 `axios-client.ts` 的三个 kind 一一对应)。
 *
 * 适配器按既有契约用错误码表达「超时 / 取消」(`ECONNABORTED` / `ETIMEDOUT` / `ERR_CANCELED`),
 * 小程序适配器则直接抛 `TransportError`;两种形态都在这里收口,`request.ts` 只认三种 kind。
 */
const toTransportError = (error: unknown): TransportError => {
  if (error instanceof TransportError) return error
  const code = (error as { code?: unknown } | null | undefined)?.code
  if (code === 'ERR_CANCELED') return new TransportError('cancelled', error)
  if (code === 'ECONNABORTED' || code === 'ETIMEDOUT') return new TransportError('timeout', error)
  return new TransportError('network', error)
}

/**
 * 把 `TransportAdapter` 包成 `Transport`:一次调用换一次适配器调用。
 *
 * 每个适配器独立成一个 `Transport`,因此「注入适配器」与「切换传输实现」仍是同一个注入点,
 * `request.ts` 不需要知道适配器来自 uni.request、内存桩还是别的运行时。
 */
export const createAdapterTransport = (adapter: TransportAdapter): Transport => {
  return async (request: TransportRequest): Promise<TransportResult> => {
    // 与 uni 适配器同口径:发出前已取消就不再下发
    if (request.signal?.aborted === true) {
      throw new TransportError('cancelled', new Error('请求在发出前已被取消'))
    }

    const config: TransportAdapterConfig = {
      url: request.url,
      method: request.method,
      headers: { ...request.headers },
      data: request.body,
      timeout: request.timeoutMs,
      signal: request.signal,
      withCredentials: request.withCredentials,
    }

    let response: TransportAdapterResponse
    try {
      response = await adapter(config)
    } catch (error) {
      throw toTransportError(error)
    }

    return { status: response.status, body: normalizeBody(response.data) }
  }
}