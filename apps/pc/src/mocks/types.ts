/**
 * 联调通道的类型工具(openspec/changes/add-frontend-api-layer 任务 5.2)。
 *
 * 只经 `@minsheng/api-client` 的**公开导出**(各服务的 `ContractPaths`)重新推导契约类型:
 * - 不深引包内 `internal/api-types`(那是包内实现细节,不是对外契约);
 * - 不手写同形 DTO(spec「手写同形类型被检出」)。
 *
 * 数据集声明为 `MockData<…>` 后,**结构不合法会在 `pnpm typecheck` 阶段失败** —— 这正是
 * 「列表端点与详情端点可返回结构合法数据」的可执行证据,而不是靠人眼比对契约。
 *
 * 用法(见 `handlers/settle.ts`):
 *   type Paths = settle.ContractPaths
 *   type PayrollPage = MockData<Paths, '/settle/payrolls', 'get'>
 *   const payrolls: PayrollPage['list'] = [ … ]
 */

/** 取 `content` 的 `application/json` 载体 */
type JsonContent<Carrier> = Carrier extends { 'application/json': infer Body } ? Body : never

/** 取 operation 的 200 响应(其余状态码不参与数据推导,与端点层 ApiData 同口径) */
type OkResponse<Operation> = Operation extends { responses: { 200: infer Response } }
  ? Response
  : never

/** 取 200 响应里的 JSON 载体;无 content 时为 never */
type OkJson<Operation> = OkResponse<Operation> extends { content: infer Carrier }
  ? JsonContent<Carrier>
  : never

/** 取 `Envelope` 的 data,并去掉可选属性带来的 undefined */
type EnvelopeData<Content> = Content extends { data?: infer Data } ? Exclude<Data, undefined> : never

/**
 * 某 path/method 的 200 响应体全文(即生成物里的 `Envelope & { data?: X }`)。
 *
 * 给「需要信封本身而不只是 data」的地方用(`mocks/envelope.ts` 拼响应)。
 * 成员集合来自生成物,调用方只做 `Omit`/索引取值,不手写字段。
 */
export type MockResponseBody<Paths, P extends keyof Paths, M extends string> = OkJson<
  Paths[P][M & keyof Paths[P]]
>

/**
 * 某 path/method 的成功响应业务数据(200 响应体内 `Envelope.data`)。
 *
 * `Paths` 传某服务的 `ContractPaths`,服务前缀天然隔离同名 schema,不跨服务复用结构。
 */
export type MockData<Paths, P extends keyof Paths, M extends string> = EnvelopeData<
  OkJson<Paths[P][M & keyof Paths[P]]>
>

/** 某 path/method 的请求体(JSON 体);无请求体时为 never */
export type MockBody<Paths, P extends keyof Paths, M extends string> =
  Paths[P][M & keyof Paths[P]] extends { requestBody: infer RequestBody }
    ? RequestBody extends { content: infer Carrier }
      ? JsonContent<Carrier>
      : never
    : never