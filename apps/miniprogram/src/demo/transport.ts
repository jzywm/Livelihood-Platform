/**
 * 演示通道的传输适配器(任务 1.6;spec「契约导出的演示数据与标注」;design.md D3)。
 *
 * 它与 1.2 组的 `createUniTransportAdapter` **同签名**(都是 `@minsheng/api-client` 的
 * `TransportAdapter`),因此由 `setTransportAdapter` 这一个注入点切换,页面零改动:
 * - 命中演示路由:直接返回一封与后端同形的信封,**不下发任何 `uni.request`**;
 * - 未命中演示路由:交回真实适配器(活动列表等真接口与演示数据可以同页共存);
 * - 开关关闭 / 生产构建:整体交回真实适配器(`enabled: false` 时不动任何逻辑)。
 *
 * 日志口径与真实适配器一致(路径 / 状态码 / `traceId`),`traceId` 带 `demo-` 前缀,
 * 排障时一眼看出这次请求走的是演示通道;令牌与请求体一律不进日志。
 */

import { TransportError } from '@minsheng/api-client/src/transport'
import type {
  TransportAdapter,
  TransportAdapterConfig,
  TransportAdapterResponse,
} from '@minsheng/api-client/src/transport'
import { logRequest } from '../request/logger'
import { matchDemoRoute, toRequestPath } from './routes'

/** 演示适配器的装配参数 */
export interface DemoTransportOptions {
  /** 是否启用演示数据;false 时所有请求都交回真实适配器(生产构建固定 false) */
  readonly enabled: boolean
  /**
   * 真实传输适配器(与 1.2 组注入的是同一个 `createUniTransportAdapter` 实例)。
   * 未命中演示路由时用它兜底,含浏览器换发槽 `/acc/auth/refresh` 的既有处理。
   */
  readonly fallback: TransportAdapter
}

/** 请求体是已序列化的 JSON 文本;无法解析时按「无请求体」处理(与真实适配器口径一致) */
const parseBody = (data: string | undefined): unknown => {
  if (data === undefined || data.trim() === '') return undefined
  try {
    return JSON.parse(data) as unknown
  } catch {
    return undefined
  }
}

/** 从演示信封读 `traceId`,只认字符串(与 `transport.ts` 的 `readTraceId` 同一口径) */
const readTraceId = (body: unknown): string | null => {
  if (typeof body !== 'object' || body === null) return null
  const traceId = (body as { traceId?: unknown }).traceId
  return typeof traceId === 'string' && traceId !== '' ? traceId : null
}

/**
 * 创建演示适配器。
 *
 * 注意:命中演示路由时**不会**调用 `fallback`,因此不发网络请求 —— 这正是
 * 「单测断言未发请求」的一条验收口径。
 */
export const createDemoTransportAdapter = (options: DemoTransportOptions): TransportAdapter => {
  return async (config: TransportAdapterConfig): Promise<TransportAdapterResponse> => {
    if (!options.enabled) return options.fallback(config)

    const matched = matchDemoRoute(config.method, config.url)
    if (matched === null) return options.fallback(config)

    if (config.signal?.aborted === true) {
      throw new TransportError('cancelled', new Error('请求在发出前已被取消'))
    }

    const response = matched.route.respond({
      params: matched.params,
      query: matched.query,
      body: parseBody(config.data),
    })

    logRequest({
      path: toRequestPath(config.url),
      status: response.status,
      traceId: readTraceId(response.data),
    })

    return response
  }
}
