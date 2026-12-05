/**
 * ticket(投诉/诉求工单)服务端点模块
 * (openspec/changes/add-frontend-api-layer tasks 3.6、design.md D3/D4)。
 *
 * 契约 `services/ticket/docs/openapi.yaml` 的 12 个 operation 各对应一个具名导出函数:
 * - 命名一律由 `src/internal/naming.ts` 的派生器给出(`nameOverrides` 留空):
 *   GET 集合 → `list*`、GET 单项 → `get*`、POST → `create*` / 动作动词 + 资源段;
 *   逐个名字与派生器的对照由同目录 `index.test.ts` 断言,不在此手抄规则;
 * - 入参与出参类型全部取自生成物(`ApiData` / `ApiBody` 复用 `src/internal/api-types.ts`),
 *   查询参数与路径参数类型直接点号访问 `ticket.paths[...]`,不手写同形 DTO;
 * - 一律经 `src/request.ts` 的 `request()` 发请求:信封解包、业务码映射、鉴权头、
 *   链路标识与幂等键都由该层负责,本模块不自带第二套传输或错误处理;
 * - 路径参数手工拼进 URL(契约路径里的 `{ticketId}` 只是类型键),查询参数交给
 *   `request()` 的 `query` 选项拼装。
 *
 * 幂等键:`request()` 只为契约声明了 `Idempotency-Key` 的 8 条写接口要求调用方给键
 * (`src/idempotency.ts` 的 `IDEMPOTENT_WRITES`),ticket 的 8 个写 operation 均不在其中
 * 且无资金类接口,故本模块不透传 `idempotencyKey`(详见交付 NEEDS)。
 */

import type { ticket } from '../../generated'
import type { ApiBody, ApiData } from '../../internal/api-types'
import { request } from '../../request'

/**
 * 本服务的契约命名空间随端点函数一起从包根导出(complete-miniprogram-consumer 7.1):
 * 端侧写 `import type { ticket } from '@minsheng/api-client'`,再取 `ticket.components` /
 * `ticket.paths`,不再深导入 `src/generated/ticket`。
 */
export type * from '../../generated/ticket'

/** 本服务的契约 `paths` 类型(端点函数 Path 参数的来源;服务前缀 ticket 已含在其中) */
export type ContractPaths = ticket.paths

/** 工单号:取自契约路径参数,不在本模块手写同形别名 */
type TicketId = ticket.paths['/ticket/tickets/{ticketId}']['get']['parameters']['path']['ticketId']

/** 我的投诉列表查询参数(契约 `GET /ticket/tickets/mine`) */
type MineQuery = NonNullable<ticket.paths['/ticket/tickets/mine']['get']['parameters']['query']>

/** 商户待处理工单列表查询参数(契约 `GET /ticket/tickets/pending`) */
type PendingQuery = NonNullable<ticket.paths['/ticket/tickets/pending']['get']['parameters']['query']>

/** 监管端工单列表查询参数(契约 `GET /ticket/tickets/audit`) */
type AuditQuery = NonNullable<ticket.paths['/ticket/tickets/audit']['get']['parameters']['query']>

/**
 * 我的投诉列表(S-10,分页,可按状态筛选)。
 *
 * 契约:`GET /ticket/tickets/mine` → `TicketPage`
 */
export const listTicketsMine = (
  query: MineQuery = {},
): Promise<ApiData<'/ticket/tickets/mine', 'get'>> =>
  request<ApiData<'/ticket/tickets/mine', 'get'>>('/ticket/tickets/mine', { method: 'GET', query })

/**
 * 商户待处理工单列表(M-12,48h 限时,分页;仅商户本人可见)。
 *
 * 契约:`GET /ticket/tickets/pending` → `TicketPage`
 */
export const listTicketsPending = (
  query: PendingQuery = {},
): Promise<ApiData<'/ticket/tickets/pending', 'get'>> =>
  request<ApiData<'/ticket/tickets/pending', 'get'>>('/ticket/tickets/pending', {
    method: 'GET',
    query,
  })

/**
 * 监管端工单列表(R-12 分派/升级,按状态/部门筛选,分页;需监管角色)。
 *
 * 契约:`GET /ticket/tickets/audit` → `TicketPage`
 */
export const listTicketsAudit = (
  query: AuditQuery = {},
): Promise<ApiData<'/ticket/tickets/audit', 'get'>> =>
  request<ApiData<'/ticket/tickets/audit', 'get'>>('/ticket/tickets/audit', { method: 'GET', query })

/**
 * 工单详情与进度时间轴(S-11/R-13;仅当事双方/监管可见)。
 *
 * 契约:`GET /ticket/tickets/{ticketId}` → `TicketDetail`
 */
export const getTickets = (
  ticketId: TicketId,
): Promise<ApiData<'/ticket/tickets/{ticketId}', 'get'>> =>
  request<ApiData<'/ticket/tickets/{ticketId}', 'get'>>(`/ticket/tickets/${ticketId}`, {
    method: 'GET',
  })

/**
 * 提交投诉(≤3 步:选商户 → 选类别 → 附证据;含「未成年人违规进入」类别)。
 *
 * 契约:`POST /ticket/complaint` → `ComplaintSubmitResult`
 */
export const createComplaint = (
  body: ApiBody<'/ticket/complaint', 'post'>,
): Promise<ApiData<'/ticket/complaint', 'post'>> =>
  request<ApiData<'/ticket/complaint', 'post'>>('/ticket/complaint', { method: 'POST', body })

/**
 * 商家限时处理投诉(48h:退款/协商等处理结果 + 可附证据,超时自动升级市监)。
 *
 * 契约:`POST /ticket/tickets/{ticketId}/handle` → `HandleResult`
 */
export const handleTickets = (
  ticketId: TicketId,
  body: ApiBody<'/ticket/tickets/{ticketId}/handle', 'post'>,
): Promise<ApiData<'/ticket/tickets/{ticketId}/handle', 'post'>> =>
  request<ApiData<'/ticket/tickets/{ticketId}/handle', 'post'>>(
    `/ticket/tickets/${ticketId}/handle`,
    { method: 'POST', body },
  )

/**
 * 升级市监(商家超时自动升级 / 监管端手动升级,线下联动)。
 *
 * 契约:`POST /ticket/tickets/{ticketId}/escalate` → `EscalateResult`
 */
export const escalateTickets = (
  ticketId: TicketId,
  body: ApiBody<'/ticket/tickets/{ticketId}/escalate', 'post'>,
): Promise<ApiData<'/ticket/tickets/{ticketId}/escalate', 'post'>> =>
  request<ApiData<'/ticket/tickets/{ticketId}/escalate', 'post'>>(
    `/ticket/tickets/${ticketId}/escalate`,
    { method: 'POST', body },
  )

/**
 * 监管办结与结果公示(G-03/R-13:办结结论 + 脱敏公示文案,计入商户信用分)。
 *
 * 契约:`POST /ticket/tickets/{ticketId}/resolve` → `ResolveResult`
 */
export const resolveTickets = (
  ticketId: TicketId,
  body: ApiBody<'/ticket/tickets/{ticketId}/resolve', 'post'>,
): Promise<ApiData<'/ticket/tickets/{ticketId}/resolve', 'post'>> =>
  request<ApiData<'/ticket/tickets/{ticketId}/resolve', 'post'>>(
    `/ticket/tickets/${ticketId}/resolve`,
    { method: 'POST', body },
  )

/**
 * 消费者办结评价(G-01:评分 + 意见;仅投诉/诉求人本人可评)。
 *
 * 契约:`POST /ticket/tickets/{ticketId}/evaluate` → `EvaluateResult`
 */
export const evaluateTickets = (
  ticketId: TicketId,
  body: ApiBody<'/ticket/tickets/{ticketId}/evaluate', 'post'>,
): Promise<ApiData<'/ticket/tickets/{ticketId}/evaluate', 'post'>> =>
  request<ApiData<'/ticket/tickets/{ticketId}/evaluate', 'post'>>(
    `/ticket/tickets/${ticketId}/evaluate`,
    { method: 'POST', body },
  )

/**
 * 恶意差评申诉(D-03:平台凭留存证据仲裁,人工确认后处置)。
 *
 * 契约:`POST /ticket/tickets/{ticketId}/appeal` → `AppealSubmitResult`
 */
export const appealTickets = (
  ticketId: TicketId,
  body: ApiBody<'/ticket/tickets/{ticketId}/appeal', 'post'>,
): Promise<ApiData<'/ticket/tickets/{ticketId}/appeal', 'post'>> =>
  request<ApiData<'/ticket/tickets/{ticketId}/appeal', 'post'>>(
    `/ticket/tickets/${ticketId}/appeal`,
    { method: 'POST', body },
  )

/**
 * 群众热线诉求(S-12:自建工单 + 线下流转,智能分派部门、7 个工作日限时办结)。
 *
 * 契约:`POST /ticket/hotline` → `HotlineSubmitResult`
 */
export const createHotline = (
  body: ApiBody<'/ticket/hotline', 'post'>,
): Promise<ApiData<'/ticket/hotline', 'post'>> =>
  request<ApiData<'/ticket/hotline', 'post'>>('/ticket/hotline', { method: 'POST', body })

/**
 * 投诉证据包出证(P-02:证据时间戳 + SHA-256 哈希,只增不改,供维权/执法调取)。
 *
 * 契约:`POST /ticket/evidence` → `EvidenceResult`
 */
export const createEvidence = (
  body: ApiBody<'/ticket/evidence', 'post'>,
): Promise<ApiData<'/ticket/evidence', 'post'>> =>
  request<ApiData<'/ticket/evidence', 'post'>>('/ticket/evidence', { method: 'POST', body })