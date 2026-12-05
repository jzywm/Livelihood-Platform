export * from './error'
export * from './state'
export * from './idempotency'
export * from './request'
export type { components, operations, paths, webhooks } from './generated/gateway'

// ── 传输层契约与直连注入缝(complete-miniprogram-consumer 7.1 / 7.2)──
// 端侧只准从包根取传输契约,不再深导入 `src/transport`。这里**不**导出 `createAxiosTransport`:
// 根入口的静态依赖图因此不含 `axios-client.ts`,小程序端(注入 `uni.request` 适配器)也就
// 不把浏览器传输库打进首屏;默认的 axios 传输由 `request.ts` 在真正用到时按需动态加载。
export { createAdapterTransport } from './transport/direct'
export { TransportError } from './transport/types'
export type {
  CreateTransportOptions,
  Transport,
  TransportAdapter,
  TransportAdapterConfig,
  TransportAdapterResponse,
  TransportErrorKind,
  TransportRequest,
  TransportResult,
} from './transport/types'

// ── 端点类型工具(openspec/changes/add-frontend-api-layer 任务 2.1)──
// 端侧从包根取 `ApiData` / `ApiBody`,不再深导入 `src/internal`。
export type { ApiBody, ApiData } from './internal/api-types'

// ── 业务服务端点:按服务命名空间叠加导出(openspec/changes/add-frontend-api-layer 任务 2.3)──
// 既有 `paths` / `components` / `operations` / `webhooks` 仍指向网关生成物,以上各行未改动。
// 用法:`import { acc } from '@minsheng/api-client'`,再调用 `acc.<端点函数>`;
// 各命名空间的实现由 W2 的 14 个服务组填在 `src/endpoints/<服务>/` 内。
// 每个命名空间同时携带该服务的契约类型(`acc.components` / `acc.paths` …),故端侧不必
// 再深导入 `src/generated/<服务>`(complete-miniprogram-consumer 7.1)。
export * as acc from './endpoints/acc'
export * as aicore from './endpoints/aicore'
export * as assist from './endpoints/assist'
export * as civic from './endpoints/civic'
export * as cred from './endpoints/cred'
export * as dash from './endpoints/dash'
export * as delivery from './endpoints/delivery'
export * as emp from './endpoints/emp'
export * as prod from './endpoints/prod'
export * as profile from './endpoints/profile'
export * as settle from './endpoints/settle'
export * as ticket from './endpoints/ticket'
export * as trace from './endpoints/trace'
export * as trade from './endpoints/trade'