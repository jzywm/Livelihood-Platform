/**
 * 助手联调 fixture（openspec 变更 add-assistant-dock 任务 6.1 / 6.2）。
 *
 * 唯一事实源：`handlers/assist.ts` 的 8 个 operation 与 `handlers/handlers.test.ts` 的用例
 * **共用本文件**，页面与测试都不得另写 `reply` / `candidates` 常量（任务 6.2 的验收点）。
 *
 * 形状纪律（与 `handlers/profile.ts` 同一口径）：
 * - 每个数据块都注解为 `MockData<…>` / `MockBody<…>`（由 `packages/api-client` 的生成物推导），
 *   字段写错在 `pnpm typecheck` 阶段就红，不靠人眼比对；
 * - 字段与取值逐条对齐 `services/assist/docs/openapi.yaml` 的 `components/schemas`
 *   （`ChatReply` / `ChatAction` / `Citation` / `NavigateResult` / `RecommendResult` /
 *   `Candidate` / `GuideResult` / `ClarifyQuestion` / `GuideComparison` / `OperateResult` /
 *   `OperateStep` / `QuickAction` / `QuickActionsResult` / `FeedbackResult` / `SessionClearResult`），
 *   一律 camelCase；
 * - SSE 帧格式以 `services/assist/src/assist/api/chat.py` 为准：
 *   `event: token|action|done|error` + `data: <JSON>`，空行结束一帧，`: keep-alive` 是注释帧。
 *
 * 数据来源与取舍：
 * - 快捷卡照抄 `services/assist/src/assist/core/config.py` 的 `assist.quick-actions` 缺省配置
 *   （key / label / intent / icon 与可见角色逐条一致），角色用平台 `Role` 枚举的**大写**取值；
 * - 推荐候选照抄 `services/assist/src/assist/provider/mock_catalog.py` 的三条达标演示数据
 *   （信用 92 / 88 / 85、溯源完整），并沿用 40/30/20/10 规则排序后的顺序；
 * - 跳转与代做的 `route` 取 `apps/pc/src/routes/registry.ts` 的 PC 真实路径
 *   （`/complaints/new`、`/complaints`），**不沿用** ASSIST 缺省配置里已过期的
 *   `/complain/create`、`/complain/list` —— 前端跳转前会用注册表反查（`findAssistantTarget`），
 *   填一个注册表里不存在的路径只会让动作卡永远不可达（该配置漂移已登记在交付 NEEDS）。
 *   代做（operate）另受前端助手白名单约束：只有 6 条 in-scope 页面（M-01 / M-22 / M-25 /
 *   R-01 / R-02 / R-11）可作为可跳转目标；S-09 `/complaints/new` 属 `shared/out-of-scope`，
 *   故消费者投诉的 `complaint` 代做结果只给步骤、**不下发 `route`**（design D10）。
 *
 * 使用边界：本文件只给联调通道（`mocks/**`）与测试用。生产组件 MUST NOT import 它，
 * 否则演示数据会被打进生产包；组件里的回复、候选、快捷卡一律来自接口响应。
 */
import type { assist } from '@minsheng/api-client'
import type { Role } from '@minsheng/shared'
import type { MockBody, MockData } from '../types'

type Paths = assist.ContractPaths

// ── 契约类型锚点（只索引生成物，不手写同形 DTO）──────────────────────────────

/** `POST /assist/chat` 请求体（`ChatRequest`） */
export type ChatRequestBody = MockBody<Paths, '/assist/chat', 'post'>
/** `POST /assist/chat` 的 JSON 应答（`ChatReply`） */
export type ChatReplyData = MockData<Paths, '/assist/chat', 'post'>
/** `ChatReply.actions[]`（`ChatAction`） */
export type ChatActionData = NonNullable<ChatReplyData['actions']>[number]
/** `DELETE /assist/session` 应答（`SessionClearResult`） */
export type SessionClearData = MockData<Paths, '/assist/session', 'delete'>
/** `POST /assist/navigate` 请求体（`NavigateRequest`） */
export type NavigateRequestBody = MockBody<Paths, '/assist/navigate', 'post'>
/** `POST /assist/navigate` 应答（`NavigateResult`） */
export type NavigateResultData = MockData<Paths, '/assist/navigate', 'post'>
/** `POST /assist/recommend` 请求体（`RecommendRequest`） */
export type RecommendRequestBody = MockBody<Paths, '/assist/recommend', 'post'>
/** `POST /assist/recommend` 应答（`RecommendResult`） */
export type RecommendResultData = MockData<Paths, '/assist/recommend', 'post'>
/** 推荐模式（契约 v1.2.0 `RecommendResult.mode`） */
export type RecommendModeCode = 'PERSONALIZED' | 'GENERAL'
/** 降级来源码（契约 v1.2.0 `RecommendResult.degraded`，未降级为 `null`） */
export type RecommendDegradedCode =
  | 'page_fallback'
  | 'llm'
  | 'profile_missing'
  | 'personalization_off'
  | 'insufficient'
/**
 * 契约 v1.2.0 的 `RecommendResult` 完整应答：生成物暂未收录 `mode` / `degraded` /
 * `demo` / `personalized`（缺口已回报），mock 侧先按 openapi 1.2.0 补齐四字段，
 * 两字段口径与 `services/assist/docs/openapi.yaml` 一致，生成物更新后应改为直接取 `RecommendResultData`。
 */
export type RecommendResultMockData = RecommendResultData & {
  readonly mode: RecommendModeCode
  readonly degraded: RecommendDegradedCode | null
  readonly demo: boolean
  readonly personalized: boolean
}
/** `RecommendResult.candidates[]`（`Candidate`） */
export type CandidateData = RecommendResultData['candidates'][number]
/** `POST /assist/guide` 请求体（`GuideRequest`） */
export type GuideRequestBody = MockBody<Paths, '/assist/guide', 'post'>
/** `POST /assist/guide` 应答（`GuideResult`） */
export type GuideResultData = MockData<Paths, '/assist/guide', 'post'>
/** `GuideResult.clarifications[]`（`ClarifyQuestion`） */
export type ClarifyQuestionData = NonNullable<GuideResultData['clarifications']>[number]
/** `GuideResult.comparisons[]`（`GuideComparison`） */
export type GuideComparisonData = NonNullable<GuideResultData['comparisons']>[number]
/** `POST /assist/operate` 请求体（`OperateRequest`） */
export type OperateRequestBody = MockBody<Paths, '/assist/operate', 'post'>
/** `POST /assist/operate` 应答（`OperateResult`） */
export type OperateResultData = MockData<Paths, '/assist/operate', 'post'>
/** `OperateResult.steps[]`（`OperateStep`） */
export type OperateStepData = NonNullable<OperateResultData['steps']>[number]
/** `GET /assist/quick-actions` 应答（`QuickActionsResult`） */
export type QuickActionsData = MockData<Paths, '/assist/quick-actions', 'get'>
/** `QuickActionsResult.actions[]`（`QuickAction`） */
export type QuickActionData = QuickActionsData['actions'][number]
/** `POST /assist/feedback` 请求体（`FeedbackRequest`） */
export type FeedbackRequestBody = MockBody<Paths, '/assist/feedback', 'post'>
/** `POST /assist/feedback` 应答（`FeedbackResult`） */
export type FeedbackResultData = MockData<Paths, '/assist/feedback', 'post'>

// ── 公共常量 ────────────────────────────────────────────────────────────────

/** 合规标注（`ChatReply.disclaimer` 必填，前端必须展示；取值同契约示例与后端 `OperateResult.disclaimer`） */
export const ASSIST_DISCLAIMER = '平台助手生成，请以页面信息为准'

/** 缺省会话号（`ChatReply.sessionId`；请求带 `sessionId` 时由 handler 回显请求值） */
export const DEFAULT_SESSION_ID = 'sess_8f7e6d5c4b3a'

/** SSE 响应头：契约 `text/event-stream`；`X-Accel-Buffering: no` 与后端 `SSE_HEADERS` 一致（防代理缓冲） */
export const SSE_HEADERS: Readonly<Record<string, string>> = {
  'Content-Type': 'text/event-stream; charset=utf-8',
  'Cache-Control': 'no-cache',
  'X-Accel-Buffering': 'no',
}

/** SSE 注释帧（后端等待 LLM 期间的保活帧，`chat.py` 的 `": keep-alive\n\n"`） */
export const SSE_KEEP_ALIVE_FRAME = ': keep-alive\n\n'

/**
 * 一帧 SSE 文本：`event: <name>` + `data: <JSON>` + 空行（`chat.py` 的 `_sse` 同款）。
 * `error` 帧的 data 是完整信封（含 `code`），HTTP 状态按契约保持 200。
 */
export const sseFrameOf = (event: 'token' | 'action' | 'done' | 'error', data: unknown): string =>
  `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`

/**
 * 把一条完整 `ChatReply` 渲染成 SSE 静态流：保活注释帧 → ≥2 个 `token` 增量帧 → 每个动作一帧 `action`
 * → 一帧 `done`（data 为完整 `ChatReply`）。
 *
 * 分片口径与 `chat.py` 一致（`step = max(1, len(text) // 3)`），所以 token 帧数不少于 3；
 * 帧是**静态**的（不做计时下发），联调时逐帧渲染由消费方的流式解析负责。
 */
export const sseBodyOf = (reply: ChatReplyData): string => {
  const text = reply.reply
  const step = Math.max(1, Math.floor(text.length / 3) || 1)
  const frames: string[] = [SSE_KEEP_ALIVE_FRAME]
  for (let index = 0; index < text.length; index += step) {
    frames.push(sseFrameOf('token', { text: text.slice(index, index + step) }))
  }
  for (const action of reply.actions ?? []) frames.push(sseFrameOf('action', action))
  frames.push(sseFrameOf('done', reply))
  return frames.join('')
}

// ── 对话（POST /assist/chat）────────────────────────────────────────────────

/** 投诉类问题的回答文本（纯文本，不含 Markdown/HTML：渲染口径见 design.md D6） */
const COMPLAINT_REPLY_TEXT =
  '投诉可以直接在平台发起：1）进入「我要投诉」→ 2）选择商户 → 3）选择投诉类别 → 4）附上订单与凭证提交；' +
  '提交后可在「我的投诉」看进度，平台 48 小时内处理，超时自动升级市场监管。以页面为准。'

/** 推荐类问题的回答文本（M1 候选是演示数据，回答里如实标注） */
const RECOMMEND_REPLY_TEXT =
  '按「信用 40% + 溯源 30% + 价格 20% + 好评 10%」的规则排序，' +
  '当前有 3 个达标的在售选项（演示数据）：五常大米 5kg、非转基因食用油 5L、高筋面粉 10kg。' +
  '理由与价格都来自页面，以页面为准。'

/** 兜底回答（意图无法识别：给 FAQ 建议与人工入口，不纯 AI 硬答，J-05） */
const FALLBACK_REPLY_TEXT =
  '这个问题我暂时没有把握回答。你可以换个说法，或到「帮助中心」查看常见问题；' +
  '需要人工协助可拨打平台热线或提交工单（G-01）。以页面为准。'

/**
 * 投诉回答（`ChatReply.required` = messageId / reply / disclaimer）：
 * 带一条 `NAVIGATE` 动作卡（`route` 为注册表真实路径 `/complaints/new`，`needConfirm=true`）。
 */
export const complaintReplyOf = (sessionId: string = DEFAULT_SESSION_ID): ChatReplyData => ({
  messageId: 'msg_g6_complaint_0001',
  sessionId,
  reply: COMPLAINT_REPLY_TEXT,
  intent: 'complaint',
  intentType: 'NAVIGATE',
  citations: [
    {
      source: 'PDD §5.5.2 投诉直达流程（D-02）',
      title: '投诉直达',
      text: '选商户 → 选类别 → 附证据，≤3 步提交',
    },
  ],
  suggestions: ['投诉需要准备什么材料？', '怎么查看投诉进度？'],
  actions: [
    {
      type: 'NAVIGATE',
      title: '已为您找到「我要投诉」，点击直达',
      route: '/complaints/new',
      needConfirm: true,
    },
  ],
  disclaimer: ASSIST_DISCLAIMER,
})

/**
 * 推荐回答：带一条 `RECOMMEND` 动作卡（不带 route；候选由 `POST /assist/recommend` 下发）。
 * `params` 是推荐请求的筛选条件（任务 8.4）：PC 助手按契约 `RecommendRequest` 收窄后请求，
 * 缺省时 `trustedOnly=false`、仅带 `trustedOnly`，与小程序首页默认请求体一致。
 */
export const recommendReplyOf = (sessionId: string = DEFAULT_SESSION_ID): ChatReplyData => ({
  messageId: 'msg_g6_recommend_0001',
  sessionId,
  reply: RECOMMEND_REPLY_TEXT,
  intent: 'recommend',
  intentType: 'RECOMMEND',
  suggestions: ['只要放心供应商的', '预算 100 元以内'],
  actions: [
    {
      type: 'RECOMMEND',
      title: '为您找到 3 个达标的在售选项（演示数据）',
      params: { category: '食材', trustedOnly: false },
    },
  ],
  disclaimer: ASSIST_DISCLAIMER,
})

/** 兜底回答：`intentType=FALLBACK`，无动作卡，只给追问建议（FAQ + 人工入口） */
export const fallbackReplyOf = (sessionId: string = DEFAULT_SESSION_ID): ChatReplyData => ({
  messageId: 'msg_g6_fallback_0001',
  sessionId,
  reply: FALLBACK_REPLY_TEXT,
  intent: 'fallback',
  intentType: 'FALLBACK',
  suggestions: ['怎么投诉一家店？', '怎么查看我的信用分？'],
  actions: [],
  disclaimer: ASSIST_DISCLAIMER,
})

/**
 * 按用户输入选一条契约形状的回答（关键词命中，与后端意图分类的**演示**等价物）：
 * 投诉/退款/举报 → `NAVIGATE` 回答；推荐/买/选/挑/找/附近 → `RECOMMEND` 回答；其余 → `FALLBACK` 回答。
 * 同时接受意图键形态（`complaint*` / `recommend` / `nearby_store`），因为快捷卡（J-15）可以按 `intent`
 * 发起对话（spec「点击快捷卡发起对话或执行」）。
 * 真实意图分类与 FAQ 命中在 ASSIST 服务内（`service/intent.py`、`service/faq.py`），本函数只是联调替身。
 */
export const chatReplyFor = (
  message: string,
  sessionId: string = DEFAULT_SESSION_ID,
): ChatReplyData => {
  const question = message.trim()
  if (/^complaint/i.test(question) || /投诉|退款|举报/.test(question)) {
    return complaintReplyOf(sessionId)
  }
  if (/^(recommend|nearby_store)/i.test(question) || /推荐|买|选|挑|找|附近/.test(question)) {
    return recommendReplyOf(sessionId)
  }
  return fallbackReplyOf(sessionId)
}

// ── 会话（DELETE /assist/session）────────────────────────────────────────────

/** 清空会话（`SessionClearResult.required` = status，枚举只有 `CLEARED`） */
export const SESSION_CLEAR_RESULT: SessionClearData = { status: 'CLEARED' }

// ── 意图跳转（POST /assist/navigate）─────────────────────────────────────────

/**
 * 白名单意图 → 跳转结果（`NavigateResult.required` = route / needConfirm）。
 * `confirmText` 与 `title` 都是可选字段，这里按后端配置补齐：确认文案含目标页名。
 */
export const NAVIGATE_RESULTS: ReadonlyMap<string, NavigateResultData> = new Map<
  string,
  NavigateResultData
>([
  [
    'complaint',
    {
      route: '/complaints/new',
      needConfirm: true,
      confirmText: '即将前往「我要投诉」，确认跳转？',
      title: '我要投诉',
    },
  ],
  [
    'complaint_progress',
    {
      route: '/complaints',
      needConfirm: true,
      confirmText: '即将前往「我的投诉」，确认跳转？',
      title: '我的投诉',
    },
  ],
])

/** 取跳转结果；未登记意图返回 `null`（handler 据此回落契约的 3006「未找到可跳转的页面」） */
export const navigateResultOf = (intent: string): NavigateResultData | null =>
  NAVIGATE_RESULTS.get(intent) ?? null

// ── 推荐（POST /assist/recommend）───────────────────────────────────────────

/** 候选信用分阈值（契约「候选 = 在售 + 供应商信用分 ≥ 80」，2026-09-11 已定档） */
export const CANDIDATE_CREDIT_THRESHOLD = 80

/** 「只看放心供应商」（`trustedOnly=true`）的信用分口径，与 ASSIST `mock_catalog.py` 一致 */
export const TRUSTED_CREDIT_THRESHOLD = 90

/** 候选不足时的如实提示（契约 `RecommendResult.notice` 示例文案） */
export const INSUFFICIENT_NOTICE =
  '当前品类符合「放心」标准的在售商品较少，已为您展示最接近的选项'

/**
 * 三条达标演示候选（`Candidate.required` = itemId / name / price / creditScore / traceComplete / reasons）。
 * 数据照抄 ASSIST `mock_catalog.py` 的 `item_food_rice_001` / `item_food_oil_002` / `item_flour_003`，
 * 顺序即 40/30/20/10 规则排序后的结果；`reviewRate` 落在契约 0~1 区间。
 */
export const DEMO_CANDIDATES: readonly CandidateData[] = [
  {
    itemId: 'item_food_rice_001',
    name: '五常大米 5kg',
    category: '食材',
    price: 59.9,
    creditScore: 92,
    traceComplete: true,
    reviewRate: 0.96,
    reasons: ['供应商信用分 92（≥80）', '溯源链完整', '好评率 96%', '规则排序：非竞价、无付费置顶'],
  },
  {
    itemId: 'item_food_oil_002',
    name: '非转基因食用油 5L',
    category: '食材',
    price: 79,
    creditScore: 88,
    traceComplete: true,
    reviewRate: 0.94,
    reasons: ['供应商信用分 88（≥80）', '溯源链完整', '好评率 94%', '价格 79 元，同类中等'],
  },
  {
    itemId: 'item_flour_003',
    name: '高筋面粉 10kg',
    category: '食材',
    price: 45,
    creditScore: 85,
    traceComplete: true,
    reviewRate: 0.9,
    reasons: ['供应商信用分 85（≥80）', '溯源链完整', '好评率 90%', '价格 45 元，同类最低'],
  },
]

/** 全部不达标的品类（演示候选不足分支：酒类唯一候选信用分 60，被 ≥80 阈值过滤） */
export const INSUFFICIENT_CATEGORY = '酒类'

/**
 * 按请求构造推荐结果：
 * - `category` 是 `INSUFFICIENT_CATEGORY`（酒类）时，如实返回空候选 + `insufficient=true` + `notice`，不硬凑；
 * - `trustedOnly=true` 时只保留信用分 ≥ 90 的候选（T-06 放心供应商标识的 M1 取数口径）；
 * - 其余按 `CANDIDATE_CREDIT_THRESHOLD` 过滤（演示候选全部达标，故常态是 3 条）。
 * 预算（`budgetMin` / `budgetMax`）与画像权重不在 mock 内合成：排序在 ASSIST 服务内，联调不复刻。
 *
 * v1.2.0 字段取演示口径（M1 未接画像权重，design D5）：
 * - 常态：`mode=GENERAL`、`degraded=profile_missing`、`demo=true`、`personalized=false`，
 *   3 条演示候选与小程序首页候选 itemId、顺序一致（AC-17 的 mock 层确定性）；
 * - 候选不足：`mode=GENERAL`、`degraded=insufficient`、`demo=false`、`personalized=false`。
 */
export const recommendResultFor = (request: RecommendRequestBody): RecommendResultMockData => {
  if (request.category?.trim() === INSUFFICIENT_CATEGORY) {
    return {
      candidates: [],
      insufficient: true,
      notice: INSUFFICIENT_NOTICE,
      mode: 'GENERAL',
      degraded: 'insufficient',
      demo: false,
      personalized: false,
    }
  }
  const threshold = request.trustedOnly === true ? TRUSTED_CREDIT_THRESHOLD : CANDIDATE_CREDIT_THRESHOLD
  const candidates = DEMO_CANDIDATES.filter((candidate) => candidate.creditScore >= threshold)
  if (candidates.length === 0) {
    return {
      candidates: [],
      insufficient: true,
      notice: INSUFFICIENT_NOTICE,
      mode: 'GENERAL',
      degraded: 'insufficient',
      demo: false,
      personalized: false,
    }
  }
  return {
    candidates: [...candidates],
    insufficient: false,
    mode: 'GENERAL',
    degraded: 'profile_missing',
    demo: true,
    personalized: false,
  }
}

// ── 澄清式导购（POST /assist/guide）──────────────────────────────────────────

/**
 * 模板化追问（`ClarifyQuestion.required` = key / question / skippable）：
 * 用途 / 预算 / 给谁用三项，都可跳过（契约「未提供 answers 时返回模板化追问」）。
 */
export const GUIDE_CLARIFICATIONS: readonly ClarifyQuestionData[] = [
  {
    key: 'purpose',
    question: '大概做什么用途？',
    options: ['农资', '食材', '家政', '维修'],
    skippable: true,
  },
  { key: 'budget', question: '预算大概多少？', options: ['100 元以内', '100~500 元', '500 元以上'], skippable: true },
  { key: 'recipient', question: '给谁用？', options: ['自己家用', '店铺经营', '送人'], skippable: true },
]

/**
 * ≤5 个带理由的透明对比（`GuideComparison.required` 全部字段齐备）：
 * 三条演示对比，理由按「信用 / 溯源 / 价格 / 好评」四维给出，不写推荐分数。
 */
export const GUIDE_COMPARISONS: readonly GuideComparisonData[] = [
  {
    itemId: 'item_flour_003',
    name: '高筋面粉 10kg',
    price: 45,
    creditScore: 85,
    traceComplete: true,
    reviewRate: 0.9,
    reasons: ['价格低于同类 12%', '信用分 85', '溯源完整', '好评率 90%'],
  },
  {
    itemId: 'item_food_rice_001',
    name: '五常大米 5kg',
    price: 59.9,
    creditScore: 92,
    traceComplete: true,
    reviewRate: 0.96,
    reasons: ['信用分 92（三者最高）', '溯源完整', '好评率 96%', '价格同类中等'],
  },
  {
    itemId: 'item_food_oil_002',
    name: '非转基因食用油 5L',
    price: 79,
    creditScore: 88,
    traceComplete: true,
    reviewRate: 0.94,
    reasons: ['信用分 88', '溯源完整', '好评率 94%', '容量更大，单价更低'],
  },
]

/** 追问答案里是否有非空取值（空对象或全空字符串等价于「没答」，仍返回追问） */
const hasAnswers = (answers: GuideRequestBody['answers']): boolean =>
  answers !== undefined &&
  Object.values(answers).some((value) => typeof value === 'string' && value.trim() !== '')

/**
 * 按请求构造导购结果（`GuideResult` 两个字段都可选，二者互斥出现）：
 * 未提供有效 `answers` → `clarifications`；已提供（或全部跳过）→ 最多 5 条 `comparisons`。
 */
export const guideResultFor = (request: GuideRequestBody): GuideResultData =>
  hasAnswers(request.answers)
    ? { comparisons: [...GUIDE_COMPARISONS] }
    : { clarifications: [...GUIDE_CLARIFICATIONS] }

// ── 一键代做（POST /assist/operate）──────────────────────────────────────────

/**
 * 意图 → 代做结果（`OperateResult.required` = autoExecute）：
 * - `complaint`（消费者「我要投诉」）在 A 阶段**不是**可代做的白名单安全操作：
 *   S-09 `/complaints/new` 属 `shared/out-of-scope`，不在前端助手白名单（`assistantWhitelistFor`
 *   只认 `delivery === 'in-scope'` 的 6 条页面），design D10 已裁决「消费者投诉只走 FAQ +
 *   人工入口/步骤，不承诺跳转」。因此如实返回 `autoExecute=false` + 步骤卡，**不下发
 *   `route` / `highlight`** —— 下发一个白名单外的 route 只会让 ActionCards 渲染出「目标不可达」的
 *   OPERATE 卡（G5 报告的 mock fixture 白名单漂移）；步骤卡里的路径只作说明文案，这里不填
 *   `OperateStep.route`，避免被读成可跳转目标；
 * - `complaint_progress` 同样不是安全操作：`autoExecute=false`，只给步骤卡（`OperateStep.required` = no / text）。
 */
export const OPERATE_RESULTS: ReadonlyMap<string, OperateResultData> = new Map<
  string,
  OperateResultData
>([
  [
    'complaint',
    {
      autoExecute: false,
      steps: [
        { no: 1, text: '在首页点击「我要投诉」入口，进入发起投诉页（S-09）' },
        { no: 2, text: '选择要投诉的商户，再选择投诉类别' },
        { no: 3, text: '附上订单与凭证后提交' },
        { no: 4, text: '到「我的投诉」查看进度；平台 48 小时内处理，超时自动升级市场监管' },
      ],
      disclaimer: ASSIST_DISCLAIMER,
    },
  ],
  [
    'complaint_progress',
    {
      autoExecute: false,
      steps: [
        { no: 1, text: '点击左侧「我的投诉」，进入投诉列表', route: '/complaints' },
        { no: 2, text: '按页面提示补充取证或材料' },
      ],
      disclaimer: ASSIST_DISCLAIMER,
    },
  ],
])

/** 取代做结果；未登记意图返回 `null`（handler 据此回落契约的 3006「未找到可代做的操作」） */
export const operateResultOf = (intent: string): OperateResultData | null =>
  OPERATE_RESULTS.get(intent) ?? null

// ── 快捷操作卡（GET /assist/quick-actions）───────────────────────────────────

/** 一张卡 + 可见角色（`roles` 只是联调侧过滤条件，不属于契约 `QuickAction`，不下发） */
interface QuickActionEntry {
  readonly card: QuickActionData
  readonly roles: readonly Role[]
}

/**
 * 快捷卡目录：逐条照抄 ASSIST `core/config.py` 的 `assist.quick-actions` 缺省配置
 * （key / label / intent / icon / roles 全部一致），顺序即下发给前端的渲染顺序。
 * 角色不可用的卡片不下发（契约与 spec「角色不可用的卡片 MUST NOT 出现在界面上」）。
 */
const QUICK_ACTION_CATALOG: readonly QuickActionEntry[] = [
  {
    card: { key: 'nearby_store', label: '帮我找附近的店', intent: 'recommend', icon: 'store' },
    roles: ['CONSUMER'],
  },
  {
    card: { key: 'complaint_quick', label: '我要投诉', intent: 'complaint', icon: 'report' },
    roles: ['CONSUMER', 'WORKER'],
  },
  {
    card: { key: 'credit_quick', label: '看看我的信用分', intent: 'credit_check', icon: 'credit' },
    roles: ['CONSUMER', 'WORKER'],
  },
  {
    card: { key: 'trace_scan', label: '扫码验真', intent: 'trace_check', icon: 'scan' },
    roles: ['CONSUMER', 'SUPPLIER'],
  },
  {
    card: { key: 'merchant_onboard', label: '怎么入驻建档', intent: 'merchant_onboard_how', icon: 'document' },
    roles: ['MERCHANT'],
  },
  {
    card: { key: 'regulator_todo', label: '看预警与待办', intent: 'regulator_alerts', icon: 'alert' },
    roles: ['REGULATOR'],
  },
]

/**
 * 按当前角色集合下发快捷卡：取「任一角色可见」的卡，保持目录顺序并按 `key` 去重。
 * 多角色账号（一人多角色）拿到的是并集，与 spec「按当前登录角色下发」一致 —— 角色清单由调用方传入，
 * 本文件不判断登录态、也不自己读 store。
 */
export const quickActionsFor = (roles: readonly Role[]): QuickActionData[] => {
  const seen = new Set<string>()
  const cards: QuickActionData[] = []
  for (const entry of QUICK_ACTION_CATALOG) {
    if (seen.has(entry.card.key)) continue
    if (!entry.roles.some((role) => roles.includes(role))) continue
    seen.add(entry.card.key)
    cards.push({ ...entry.card })
  }
  return cards
}

/** 单角色版本（handler 按主角色取卡时的便捷入口） */
export const quickActionsForRole = (role: Role): QuickActionData[] => quickActionsFor([role])

// ── 反馈（POST /assist/feedback）────────────────────────────────────────────

/** 反馈提交结果（`FeedbackResult.required` = status，枚举只有 `RECEIVED`） */
export const FEEDBACK_RESULT: FeedbackResultData = { status: 'RECEIVED' }
