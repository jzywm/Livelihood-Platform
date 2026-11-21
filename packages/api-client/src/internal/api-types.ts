/**
 * 端点函数的类型工具(openspec/changes/add-frontend-api-layer tasks 2.1、design.md D4)。
 *
 * 全部从 `src/generated` 的契约生成物机械取用,不手写同形类型:
 * - `ApiData<Path, Method>`:取该 path/method 的 **200** 响应体内 `Envelope` 的 `data`;
 * - `ApiBody<Path, Method>`:取该 path/method 的 requestBody 的 `application/json` 体。
 *
 * 口径:
 * - 生成物把成功响应写成 `Envelope & { data?: X }`,故 `ApiData` 直接等于业务数据 `X`;
 *   端点函数返回 `Promise<ApiData<...>>` 即可——信封已在传输层 `request()` 内解开
 *   (design.md D4:不让每个调用点自己判 `code`)。
 * - 只认 `200` 与 `application/json`:14 份契约实测无 201/204、无非 JSON 的请求/响应体。
 *   无 200 响应或无 JSON 请求体时结果为 `never`,误用会在编译期暴露。
 * - `Method` 大小写不敏感:`ApiData<P, 'GET'>` 与 `ApiData<P, 'get'>` 等价。
 * - 14 份契约的路径键自带服务前缀且实测无重复(188 个键),故按并集取键;
 *   网关生成物不属于业务服务,不在并集内(其 `paths` 仍由包根单独导出)。
 *
 * 用法(完整示例见 `src/internal/endpoint-usage.test.ts`):
 *   export const listWalletFlows = (
 *     query: WalletFlowQuery,
 *   ): Promise<ApiData<'/acc/wallet/flows', 'get'>> =>
 *     request<ApiData<'/acc/wallet/flows', 'get'>>('/acc/wallet/flows', { method: 'GET', query })
 */

import type {
  acc,
  aicore,
  assist,
  civic,
  cred,
  dash,
  delivery,
  emp,
  prod,
  profile,
  settle,
  ticket,
  trace,
  trade,
} from '../generated'

/** 契约生成物支持的方法键(小写,与 openapi-typescript 的输出一致) */
export type ApiMethod = 'get' | 'post' | 'put' | 'patch' | 'delete'

/** 14 份业务服务契约 `paths` 的并集;服务前缀天然隔离同名 schema(D2) */
type ServicePaths = acc.paths &
  aicore.paths &
  assist.paths &
  civic.paths &
  cred.paths &
  dash.paths &
  delivery.paths &
  emp.paths &
  prod.paths &
  profile.paths &
  settle.paths &
  ticket.paths &
  trace.paths &
  trade.paths

/** 可用的契约路径键(全部业务服务;可用作端点函数的 Path 参数) */
export type ApiPathKey = keyof ServicePaths

/** 取某 path 的某个 method 的 operation 类型;方法不存在时得到 never */
type OperationOf<P extends ApiPathKey, M extends string> = Lowercase<M> extends ApiMethod
  ? ServicePaths[P][Lowercase<M> & keyof ServicePaths[P]]
  : never

/** 取 operation 的 200 响应(其余状态码不参与数据推导) */
type OkResponseOf<Operation> = Operation extends { responses: { 200: infer Response } }
  ? Response
  : never

/** 取 `application/json` 承载的内容;没有则为 never */
type JsonContentOf<Carrier> = Carrier extends { content: { 'application/json': infer Content } }
  ? Content
  : never

/** 取 `Envelope` 的 data;`Exclude` 去掉可选属性带来的 undefined */
type DataOf<Content> = Content extends { data?: infer Data } ? Exclude<Data, undefined> : never

/** 取 operation 的请求体载体(`requestBody?: never` 时为 never) */
type RequestBodyOf<Operation> = Operation extends { requestBody: infer Body } ? Body : never

/**
 * 某 path/method 的成功响应数据(200 响应体内 `Envelope.data`)。
 *
 * 例:`ApiData<'/trade/orders', 'get'>` = `trade.components['schemas']['OrderPage']`。
 */
export type ApiData<P extends ApiPathKey, M extends string> = DataOf<
  JsonContentOf<OkResponseOf<OperationOf<P, M>>>
>

/**
 * 某 path/method 的请求体(JSON 体);无请求体时为 `never`。
 *
 * 例:`ApiBody<'/trade/orders', 'post'>` = `trade.components['schemas']['OrderCreateRequest']`。
 */
export type ApiBody<P extends ApiPathKey, M extends string> = JsonContentOf<
  RequestBodyOf<OperationOf<P, M>>
>