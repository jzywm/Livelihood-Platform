/**
 * assist(平台助手:对话 / 跳转 / 推荐 / 导购 / 代做)服务端点模块
 * (openspec/changes/add-frontend-api-layer tasks 3.14、design.md D3/D4)。
 *
 * 契约 `services/assist/docs/openapi.yaml` 的 8 个 operation 各对应一个具名导出函数:
 *
 *   POST   /assist/chat             chat(JSON 模式,`stream=false`)
 *   DELETE /assist/session          removeSession
 *   POST   /assist/navigate         navigate
 *   POST   /assist/recommend        recommend
 *   POST   /assist/guide            guide
 *   POST   /assist/operate          operate
 *   GET    /assist/quick-actions    listQuickActions
 *   POST   /assist/feedback         createFeedback
 *
 * `POST /assist/chat` 的 `stream=true` 由**同一 operation** 的流式导出承担(不新增 operation):
 * `streamAssistChat`(SSE 通道,实现在同目录 `sse.ts`)。
 *
 * 8 个契约端点的函数名一律由 `src/internal/naming.ts` 的 `deriveEndpointNames` 机械派生
 * (`nameOverrides` 留空);逐个名字与派生器的对照断言在同目录 `index.test.ts`,不在此手抄命名规则。
 * 流式导出 `streamAssistChat` 不是契约 operation,名字按 design.md D2 固定,不参与派生器。
 *
 * 调用契约(spec「接口端点模块的组织与调用契约」):
 * - 入参与出参类型全部取自生成物:`ApiData<'/assist/…', 'post'>` / `ApiBody<'/assist/…', 'post'>`
 *   复用 `src/internal/api-types.ts`,不手写同形 DTO;
 * - 8 个 JSON 端点一律经 `src/request.ts` 的 `request()` 发请求:信封解包、业务码映射、鉴权头与
 *   链路标识都由该层负责,本模块不自带第二套传输或错误处理;
 * - SSE 通道(`sse.ts`)是同一套口径的流式补充:`request()` 只解 JSON 信封,无法增量读事件流,
 *   故由该文件直接复用 `request.ts` 的 `resolveApiConfig` / `readApiEnv` / `resolveAuthToken` /
 *   `newRequestId` / `notifySessionExpired`(与 `mapCodeToKind`),不复制第二套令牌来源、
 *   base URL 解析或链路标识生成;
 * - 写操作用 `body`;本服务 8 个 operation 均无查询参数与路径参数(路径里没有 `{param}` 段)。
 *
 * 流式通道(tasks 1.1,design.md D2,2026-11-24 起取代「SSE 未实现」的旧说明):
 * - `streamAssistChat(body, { signal, onEvent })` 走 `fetch` + `ReadableStream` 读
 *   `text/event-stream`,逐帧解析 `event: token|action|done|error` 与 `: keep-alive` 注释帧,
 *   `data` 跨 chunk 的半帧由解码器缓存拼接;
 * - 鉴权头、`X-Request-Id`、base URL 与 `request()` 同一口径(直接调 `request.ts` 的导出,
 *   不设第二套令牌来源);`done` 帧返回完整 `ChatReply`,`error` 帧与 401/非 2xx 抛 `ApiError`
 *   (业务码经 `mapCodeToKind`),HTTP 401 另调 `notifySessionExpired()`;由调用方决定是否
 *   回退一次 `stream=false` 的 `chat()`(D2「回退只做一次」);
 * - 既有 8 个 JSON operation 的行为与类型不变;二进制下载类接口本服务契约无此类 operation。
 *
 * 幂等键:assist 8 个 operation 均不在 `src/idempotency.ts` 的 `IDEMPOTENT_WRITES` 表内、
 * 也无资金类写操作,契约未声明 `Idempotency-Key` 请求头,故本模块不接收 `idempotencyKey`。
 */

import type { assist } from '../../generated'
import type { ApiBody, ApiData } from '../../internal/api-types'
import { request } from '../../request'

/**
 * 本服务的契约命名空间随端点函数一起从包根导出(complete-miniprogram-consumer 7.1):
 * 端侧写 `import type { assist } from '@minsheng/api-client'`,再取 `assist.components` /
 * `assist.paths`,不再深导入 `src/generated/assist`。
 */
export type * from '../../generated/assist'

/** 本服务的契约 `paths` 类型(端点函数 Path 参数的来源;服务前缀 assist 已含在其中) */
export type ContractPaths = assist.paths

// ── 对话(J-01/J-04/J-05/J-06)─────────────────────────────────────────────────

/**
 * 助手对话(意图分类 / FAQ / 流式)。
 *
 * 契约:`POST /assist/chat` → `ChatReply`。只实现 `stream=false` 的 JSON 应答;
 * `stream=true` 的 SSE 帧见同目录 `streamAssistChat`(`sse.ts`)。
 */
export const chat = (
  body: ApiBody<'/assist/chat', 'post'>,
): Promise<ApiData<'/assist/chat', 'post'>> =>
  request<ApiData<'/assist/chat', 'post'>>('/assist/chat', { method: 'POST', body })

/** 清空当前会话上下文(仅当前登录用户;服务端另有 30 分钟无操作 TTL)。 */
export const removeSession = (): Promise<ApiData<'/assist/session', 'delete'>> =>
  request<ApiData<'/assist/session', 'delete'>>('/assist/session', { method: 'DELETE' })

// ── 意图执行(J-02/J-03/J-13/J-15)─────────────────────────────────────────────

/**
 * 意图 → 页面跳转(白名单路由;`needConfirm=true` 时前端必须弹二次确认)。
 *
 * 契约:`POST /assist/navigate` → `NavigateResult`。
 */
export const navigate = (
  body: ApiBody<'/assist/navigate', 'post'>,
): Promise<ApiData<'/assist/navigate', 'post'>> =>
  request<ApiData<'/assist/navigate', 'post'>>('/assist/navigate', { method: 'POST', body })

/**
 * 对话内商品推荐(规则排序、理由透明、非竞价)。
 *
 * 契约:`POST /assist/recommend` → `RecommendResult`。
 */
export const recommend = (
  body: ApiBody<'/assist/recommend', 'post'>,
): Promise<ApiData<'/assist/recommend', 'post'>> =>
  request<ApiData<'/assist/recommend', 'post'>>('/assist/recommend', { method: 'POST', body })

/**
 * 澄清式导购(未给 answers 时返回模板化追问,给了之后返回 ≤5 个带理由对比)。
 *
 * 契约:`POST /assist/guide` → `GuideResult`。
 */
export const guide = (
  body: ApiBody<'/assist/guide', 'post'>,
): Promise<ApiData<'/assist/guide', 'post'>> =>
  request<ApiData<'/assist/guide', 'post'>>('/assist/guide', { method: 'POST', body })

/**
 * 一键代做(白名单安全操作返回 route + highlight,非白名单只返回步骤卡)。
 *
 * 契约:`POST /assist/operate` → `OperateResult`。
 */
export const operate = (
  body: ApiBody<'/assist/operate', 'post'>,
): Promise<ApiData<'/assist/operate', 'post'>> =>
  request<ApiData<'/assist/operate', 'post'>>('/assist/operate', { method: 'POST', body })

// ── 快捷卡片与反馈(J-15/J-05)─────────────────────────────────────────────────

/** 快捷操作卡列表(按登录角色下发,角色不可用的卡片不返回)。 */
export const listQuickActions = (): Promise<ApiData<'/assist/quick-actions', 'get'>> =>
  request<ApiData<'/assist/quick-actions', 'get'>>('/assist/quick-actions', { method: 'GET' })

/**
 * 回答评价(有用性反馈,脱敏后用于知识库迭代,不训练第三方模型)。
 *
 * 契约:`POST /assist/feedback` → `FeedbackResult`。
 */
export const createFeedback = (
  body: ApiBody<'/assist/feedback', 'post'>,
): Promise<ApiData<'/assist/feedback', 'post'>> =>
  request<ApiData<'/assist/feedback', 'post'>>('/assist/feedback', { method: 'POST', body })

// ── 对话的 SSE 流式通道(tasks 1.1,design.md D2)────────────────────────────────

/**
 * 流式对话(`stream=true` → `text/event-stream`),逐帧回调并返回 `done` 帧的完整 `ChatReply`。
 * 实现在同目录 `sse.ts`(帧解析、半帧分片、取消与错误映射都在那里)。
 */
export { streamAssistChat } from './sse'
export type {
  AssistActionEvent,
  AssistDoneEvent,
  AssistStreamChatBody,
  AssistStreamEvent,
  AssistTokenEvent,
  SseFrameDecoder,
  SseRawFrame,
  StreamAssistChatOptions,
} from './sse'
