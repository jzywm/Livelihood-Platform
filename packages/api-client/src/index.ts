export * from './error'
export * from './state'
export * from './idempotency'
export * from './request'
export type { components, operations, paths, webhooks } from './generated/gateway'

// ── 业务服务端点:按服务命名空间叠加导出(openspec/changes/add-frontend-api-layer 任务 2.3)──
// 既有 `paths` / `components` / `operations` 仍指向网关生成物,以上各行未改动。
// 用法:`import { acc } from '@minsheng/api-client'`,再调用 `acc.<端点函数>`;
// 各命名空间的实现由 W2 的 14 个服务组填在 `src/endpoints/<服务>/` 内。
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
