/**
 * 传输层唯一入口。
 *
 * 对外只暴露三类东西:请求/结果的形状、`TransportError`、以及可注入 adapter 的工厂。
 * axios 的细节(实例、错误码字符串、适配器类型)不出本目录。
 */
export { createAxiosTransport } from './axios-client'
export { createAdapterTransport } from './direct'
export { TransportError } from './types'
export type {
  CreateTransportOptions,
  Transport,
  TransportAdapter,
  TransportAdapterConfig,
  TransportAdapterResponse,
  TransportErrorKind,
  TransportRequest,
  TransportResult,
} from './types'
