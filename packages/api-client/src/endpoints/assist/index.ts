/**
 * assist(平台助手:对话 / 跳转 / 推荐 / 导购 / 代做)服务端点模块
 * (openspec/changes/add-frontend-api-layer tasks 3.14、design.md D3/D4)。
 *
 * 契约 `services/assist/docs/openapi.yaml` 的 8 个 operation 各对应一个具名导出函数:
 *
 *   POST   /assist/chat             chat
 *   DELETE /assist/session          removeSession
 *   POST   /assist/navigate         navigate
 *   POST   /assist/recommend        recommend
 *   POST   /assist/guide            guide
 *   POST   /assist/operate          operate
 *   GET    /assist/quick-actions    listQuickActions
 *   POST   /assist/feedback         createFeedback
 *
 * 函数名一律由 `src/internal/naming.ts` 的 `deriveEndpointNames` 机械派生(`nameOverrides` 留空);
 * 逐个名字与派生器的对照断言在同目录 `index.test.ts`,不在此手抄命名规则。
 *
 * 调用契约(spec「接口端点模块的组织与调用契约」):
 * - 入参与出参类型全部取自生成物:`ApiData<'/assist/…', 'post'>` / `ApiBody<'/assist/…', 'post'>`
 *   复用 `src/internal/api-types.ts`,不手写同形 DTO;
 * - 一律经 `src/request.ts` 的 `request()` 发请求:信封解包、业务码映射、鉴权头与链路标识都由
 *   该层负责,本模块不自带第二套传输或错误处理;
 * - 写操作用 `body`;本服务 8 个 operation 均无查询参数与路径参数(路径里没有 `{param}` 段)。
 *
 * 未实现的接口(tasks 3.14:SSE 与二进制下载类只登记不实现,归属后续变更):
 * - `POST /assist/chat` 的 **SSE 流式模式**(`stream=true` → `text/event-stream`):
 *   本模块只实现 `stream=false`(契约缺省值)的 JSON 模式;流式读取需要传输层按事件帧解析
 *   event-stream,属「流式端点通道」变更,当前 `request()` 只解 JSON 信封。
 * - 二进制下载类接口:本服务契约无此类 operation(无 `application/octet-stream` 响应)。
 *
 * 幂等键:assist 8 个 operation 均不在 `src/idempotency.ts` 的 `IDEMPOTENT_WRITES` 表内、
 * 也无资金类写操作,契约未声明 `Idempotency-Key` 请求头,故本模块不接收 `idempotencyKey`。
 */

import type { assist } from '../../generated'
import type { ApiBody, ApiData } from '../../internal/api-types'
import { request } from '../../request'

/** 本服务的契约 `paths` 类型(端点函数 Path 参数的来源;服务前缀 assist 已含在其中) */
export type ContractPaths = assist.paths

// ── 对话(J-01/J-04/J-05/J-06)─────────────────────────────────────────────────

/**
 * 助手对话(意图分类 / FAQ / 流式)。
 *
 * 契约:`POST /assist/chat` → `ChatReply`。只实现 `stream=false` 的 JSON 应答;
 * `stream=true` 的 SSE 帧见文件头「未实现的接口」。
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
