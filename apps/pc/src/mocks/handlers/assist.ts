/**
 * assist（平台助手）联调 handler —— 8 个前端 operation 的契约形状响应
 * （openspec 变更 add-assistant-dock 任务 6.1；design.md D8「网络用 MSW 的 8 个 assist handler」）。
 *
 * 覆盖 `services/assist/docs/openapi.yaml` 的**全部 8 个前端 operation**
 * （与 `packages/api-client/src/endpoints/assist/index.ts` 的导出逐条一致）：
 *
 *   POST   /assist/chat            chat（`stream=false` → JSON 信封；`stream=true` → SSE 事件流）
 *   DELETE /assist/session         removeSession（清空当前会话）
 *   POST   /assist/navigate        navigate（白名单路由 + 二次确认标记）
 *   POST   /assist/recommend       recommend（候选 + 透明理由，候选不足 insufficient）
 *   POST   /assist/guide           guide（未答 → 模板追问；已答 → ≤5 条透明对比）
 *   POST   /assist/operate         operate（安全操作 route+highlight；非安全操作只给步骤卡）
 *   GET    /assist/quick-actions   listQuickActions（按登录角色下发）
 *   POST   /assist/feedback        createFeedback（有用性反馈）
 *
 * 三条实现纪律：
 * 1. **形状以契约为唯一事实源**：响应数据全部来自 `mocks/fixtures/assist.ts`，并注解为
 *    `MockData<…>` / `MockBody<…>`（生成物推导），结构写错在 `pnpm typecheck` 阶段就红；
 *    本文件不手写 DTO，也不在页面/组件里硬编码回复或候选（任务 6.2 的单一来源）。
 * 2. **SSE 与后端同口径**：`stream=true` 返回 `Content-Type: text/event-stream` 的**静态**事件流，
 *    帧序为「`: keep-alive` 注释帧 → ≥2 个 `token` 增量帧 → 每个动作一帧 `action` → 一帧 `done`」，
 *    `done` 的 data 是完整 `ChatReply`（`services/assist/src/assist/api/chat.py` 的 `_stream*` 实现）。
 *    流式模式下错误按契约以 `event: error` 帧返回、HTTP 保持 200；JSON 模式下错误走统一信封。
 * 3. **角色只有一个来源**：`GET /assist/quick-actions` 按登录角色下发卡片，角色取自
 *    `@minsheng/shared` 的内存会话（`getRoles()` / `getPrimaryRole()`）—— 与页面判定同源，
 *    本文件不另建角色清单；没有角色时按 `CONSUMER` 兜底（浮窗只在有角色时挂载，兜底只为联调可读）。
 *    演示数据（候选、快捷卡）不做真实候选/真实业务动作的伪装。
 *
 * 与 `handlers/fallback.ts` 的关系：assist 不在 9 个「无后端服务」前缀里，也没有其它 handler 声明
 * `/assist/**`，因此本文件的 8 条 handler 就是 assist 通道的全部承接面（注册位置见 `handlers/index.ts`）。
 * 写操作不维护读回状态（清空会话 / 反馈都不改写后续读接口），会话连续性由前端 `sessionStorage`
 * 承担（design.md D3），契约也未规定清空后的读返回，自拟「清空后空态」会与真实后端分叉。
 */
import { HttpResponse, http } from 'msw'
import { Role, getPrimaryRole, getRoles } from '@minsheng/shared'
import { apiPattern } from '../env'
import { MOCK_TRACE_ID, fail, ok } from '../envelope'
import type { MockEnvelope } from '../envelope'
import { applyScenario, isEmptyScenario, mockScenario } from '../scenario'
import {
  FEEDBACK_RESULT,
  SESSION_CLEAR_RESULT,
  SSE_HEADERS,
  chatReplyFor,
  guideResultFor,
  navigateResultOf,
  operateResultOf,
  quickActionsFor,
  recommendResultFor,
  sseBodyOf,
  sseFrameOf,
} from '../fixtures/assist'
import type {
  ChatRequestBody,
  FeedbackRequestBody,
  GuideRequestBody,
  NavigateRequestBody,
  OperateRequestBody,
  QuickActionsData,
  RecommendRequestBody,
} from '../fixtures/assist'

/** 契约错误码：参数错误（1xxx 分段） */
const CODE_INVALID_ARGUMENT = 1001
/** 契约错误码：对象不存在（3xxx 分段；navigate / operate / feedback 的 404 分支） */
const CODE_NOT_FOUND = 3006
/** 契约错误码：系统内部错误（5xxx 分段；联调场景 error 的兜底码） */
const CODE_INTERNAL = 5000

/** 读请求体：非 JSON / 空体一律按 `null` 处理，不抛给调用方（同 `handlers/profile.ts` 口径） */
const readJsonBody = async (request: Request): Promise<unknown> => {
  try {
    return (await request.json()) as unknown
  } catch {
    return null
  }
}

/** 响应时刻（信封 `timestamp` 用 ISO-8601 UTC 文本；SSE `error` 帧的信封同样用它） */
const nowIso = (): string => new Date().toISOString()

/** 当前登录角色：取角色集合（多角色时按并集下发）；集合为空则退回主角色，仍为空则按 `CONSUMER` */
const currentRoles = (): readonly Role[] => {
  const primary = getPrimaryRole()
  const roles = getRoles()
  if (roles.length > 0) return roles
  return primary === null ? [Role.CONSUMER] : [primary]
}

/** SSE 错误帧：data 为完整信封（含 `code`），HTTP 状态按契约保持 200（`chat.py` 的 error 帧同款） */
const sseErrorResponse = (code: number, message: string): Response => {
  const envelope: MockEnvelope<null> = {
    code: code as MockEnvelope<null>['code'],
    message,
    data: null,
    traceId: MOCK_TRACE_ID,
    timestamp: nowIso(),
  }
  return new HttpResponse(sseFrameOf('error', envelope), { status: 200, headers: SSE_HEADERS })
}

/** 非空字符串判定（请求体的 `intent` / `messageId` / `message` 都按这个口径校验） */
const isNonEmptyString = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() !== ''

export const assistHandlers = [
  /**
   * 助手对话：JSON 与 SSE 双模式（契约 `ChatRequest.stream` 缺省 false）。
   * - 空 `message` → 1001（后端 `InvalidArgument("message 不能为空")` 的同口径）；
   * - `stream=true` → 静态 SSE 事件流（帧序见文件头纪律 2）；`error` 场景也以 error 帧收尾，
   *   让「模型不可用/流内失败」的页面分支可以在本地被真实触发；
   * - `stream=false` → 统一信封 + 完整 `ChatReply`；`sessionId` 回显请求值，缺省用演示会话号。
   */
  http.post(apiPattern('/assist/chat'), async ({ request }) => {
    const raw = await readJsonBody(request)
    const body = (raw ?? {}) as Partial<ChatRequestBody>
    const stream = body.stream === true

    if (stream && mockScenario() === 'error') {
      return sseErrorResponse(CODE_INTERNAL, '联调通道场景：模拟服务端内部错误')
    }
    const blocked = await applyScenario()
    if (blocked !== null) return blocked

    if (!isNonEmptyString(body.message)) {
      return fail(CODE_INVALID_ARGUMENT, 'message 不能为空：对话必须提交一条用户输入')
    }
    const reply = chatReplyFor(
      body.message,
      isNonEmptyString(body.sessionId) ? body.sessionId : undefined,
    )
    if (stream) return new HttpResponse(sseBodyOf(reply), { status: 200, headers: SSE_HEADERS })
    return ok(reply)
  }),

  /** 清空当前会话上下文（幂等：重复调用返回同结果 `CLEARED`，契约 `SessionClearResult`） */
  http.delete(apiPattern('/assist/session'), async () => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked

    return ok(SESSION_CLEAR_RESULT)
  }),

  /**
   * 意图 → 页面跳转（白名单路由 + 二次确认标记）。
   * 缺 `intent` → 1001；意图未登记 → 3006（契约 404「未找到可跳转的页面」）。
   * 真正的白名单反查与二次确认在前端（`features/assistant/whitelist.ts`），本 handler 只给契约形状。
   */
  http.post(apiPattern('/assist/navigate'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked

    const raw = (await readJsonBody(request)) as Partial<NavigateRequestBody> | null
    if (!isNonEmptyString(raw?.intent)) {
      return fail(CODE_INVALID_ARGUMENT, '缺少意图 intent：请提交意图键或自然语言意图')
    }
    const result = navigateResultOf(raw.intent.trim())
    if (result === null) return fail(CODE_NOT_FOUND, '未找到可跳转的页面，请换个说法')
    return ok(result)
  }),

  /**
   * 对话内商品推荐：候选 + 透明理由（非竞价、不杀熟）。
   * 候选不足（酒类演示品类 / `trustedOnly` 过滤后为空）如实返回 `insufficient=true` + `notice`，不硬凑。
   * `RecommendRequest` 在 openapi 1.2.0 中全部字段可选（生成物当前把 `trustedOnly` 标为必填，
   * 契约以 openapi 为准），空体等价于「无筛选」。
   * 应答按 openapi 1.2.0 补齐 `mode` / `degraded` / `demo` / `personalized`（见 mock fixture）。
   */
  http.post(apiPattern('/assist/recommend'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked

    const raw = await readJsonBody(request)
    if (raw !== null && typeof raw !== 'object') {
      return fail(CODE_INVALID_ARGUMENT, '推荐请求体必须是 JSON 对象')
    }
    const body = (raw ?? {}) as RecommendRequestBody
    return ok(recommendResultFor(body))
  }),

  /**
   * 澄清式导购：未提供有效 `answers` 时返回模板化追问，已提供（或全部跳过）后返回 ≤5 条透明对比。
   * `GuideRequest` 全部字段可选，空体等价于「首次提问」，走 clarifications 分支。
   */
  http.post(apiPattern('/assist/guide'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked

    const raw = await readJsonBody(request)
    if (raw !== null && typeof raw !== 'object') {
      return fail(CODE_INVALID_ARGUMENT, '导购请求体必须是 JSON 对象')
    }
    return ok(guideResultFor((raw ?? {}) as GuideRequestBody))
  }),

  /**
   * 一键代做：白名单安全操作返回 `autoExecute=true` + `route` + `highlight`（跳转并高亮目标按钮），
   * 非白名单操作返回 `autoExecute=false` 的步骤卡；缺 `intent` → 1001，意图未登记 → 3006。
   * 消费者投诉（`complaint`）属于后者：S-09 `/complaints/new` 属 `shared/out-of-scope`、不在前端
   * 助手白名单，按 design D10 只给步骤、**不下发 `route`**（否则 ActionCards 只能渲染
   * 「目标不可达」的 OPERATE 卡）。
   */
  http.post(apiPattern('/assist/operate'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked

    const raw = (await readJsonBody(request)) as Partial<OperateRequestBody> | null
    if (!isNonEmptyString(raw?.intent)) {
      return fail(CODE_INVALID_ARGUMENT, '缺少操作意图 intent')
    }
    const result = operateResultOf(raw.intent.trim())
    if (result === null) return fail(CODE_NOT_FOUND, '未找到可代做的操作')
    return ok(result)
  }),

  /**
   * 快捷操作卡：按当前登录角色下发（角色来源见文件头纪律 3；多角色取并集、按 `key` 去重）。
   * `empty` 场景返回空数组（页面渲染快捷卡空态/重试，不阻塞对话输入）。
   */
  http.get(apiPattern('/assist/quick-actions'), async () => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked

    const result: QuickActionsData = {
      actions: isEmptyScenario() ? [] : quickActionsFor(currentRoles()),
    }
    return ok(result)
  }),

  /**
   * 回答评价（有用性反馈）：`FeedbackRequest.required` = messageId / useful。
   * 缺字段或类型不对 → 1001；成功返回 `RECEIVED`。联调通道不维护消息表，任意非空 `messageId` 均受理
   * （`contract` 的 3006「消息不存在」由真实后端判定，不在 mock 里自拟黑名单）。
   */
  http.post(apiPattern('/assist/feedback'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked

    const raw = (await readJsonBody(request)) as Partial<FeedbackRequestBody> | null
    if (!isNonEmptyString(raw?.messageId)) {
      return fail(CODE_INVALID_ARGUMENT, '缺少消息号 messageId：反馈必须指向一条助手回答')
    }
    if (typeof raw?.useful !== 'boolean') {
      return fail(CODE_INVALID_ARGUMENT, '缺少反馈结论 useful：请提交 true（有用）或 false（没用）')
    }
    return ok(FEEDBACK_RESULT)
  }),
]

export default assistHandlers
