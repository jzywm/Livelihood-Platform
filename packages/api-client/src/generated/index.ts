/**
 * 14 份业务契约生成物的命名空间聚合入口(openspec 变更 add-frontend-utils / design.md D1)。
 *
 * 每份生成文件都导出同名的 `paths` / `components` / `operations` / `webhooks`,
 * 直接转发会互相覆盖(14 份契约里 Envelope、PageResult 等 schema 同名),故按服务聚合:
 *
 *   import type { acc } from '@minsheng/api-client/src/generated'
 *   type SessionView = acc.components['schemas']['SessionView']
 *
 * 只做类型转发,不导出任何裸符号(避免同名冲突);若要让 `@minsheng/api-client`
 * 顶层入口也暴露命名空间,需在 src/index.ts 追加同名转发,本文件不自行决定入口面。
 * 新增服务时与
 * packages/api-client/scripts/gen-types.mjs 的 BUSINESS_SERVICES 同步增行。
 * 网关生成物仍在 ./gateway(由 src/index.ts 单独导出),不在本聚合内。
 */
export type * as acc from './acc'
export type * as aicore from './aicore'
export type * as assist from './assist'
export type * as civic from './civic'
export type * as cred from './cred'
export type * as dash from './dash'
export type * as delivery from './delivery'
export type * as emp from './emp'
export type * as prod from './prod'
export type * as profile from './profile'
export type * as settle from './settle'
export type * as ticket from './ticket'
export type * as trace from './trace'
export type * as trade from './trade'
