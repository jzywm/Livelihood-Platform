/**
 * 查询层唯一出口(openspec/changes/add-frontend-api-layer tasks 4.1–4.3、design.md D5)。
 *
 * 页面从这里取:`queryKeys`(查询键)、`useApiQuery` / `useApiPagedQuery` /
 * `useApiInfiniteQuery`(读)、`useApiMutation`(写 + 查询键失效)。
 * 请求态类型始终是 `@minsheng/api-client` 的 `RequestState`,本层不另定义。
 */
export * from './client'
export * from './keys'
export * from './pagination'
export * from './useApiQuery'
export * from './useApiMutation'
export * from './useApiPagedQuery'
export * from './useApiInfiniteQuery'