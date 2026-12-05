/**
 * emp 服务端点(openspec/changes/add-frontend-api-layer 任务 3.5)。
 *
 * 契约 `services/emp/docs/openapi.yaml` 的 11 个前端 operation,每个一个具名导出异步函数;
 * 函数名由 `src/internal/naming.ts` 的 `deriveEndpointNames` 按「方法 + 路径」机械派生
 * (design.md D3,`nameOverrides` 保持为空),故本文件不再手写一份「路径 → 函数名」映射表。
 *
 * 调用契约(spec「接口端点模块的组织与调用契约」):
 * - 入参/出参类型全部取自生成物:`ApiData<'/path', 'method'>` / `ApiBody<'/path', 'method'>`
 *   与 `emp.paths[...]`,不手写同形 DTO;
 * - 一律经 `request()` 发请求(唯一数据访问层),不自带第二套传输或错误处理;
 * - GET 用 `query`、写操作用 `body`;路径参数手工拼进 URL(契约路径里的 `{param}` 只是类型键);
 * - 返回值是 `request()` 已解包的 `Envelope.data`(design.md D4),调用方不再判 `code`。
 *
 * 幂等:本服务契约的写操作(入职登记 / 打卡 / 补卡 / 补卡确认 / 互评)都不是资金类,
 * 也不在契约声明 `Idempotency-Key` 的 8 条写接口表(`src/idempotency.ts`)内,
 * 故端点函数不引入 `idempotencyKey` 形参;键由传输层按既有规则处理。
 *
 * 契约里的 `x-external-interfaces`(GET /emp/attendance/summary,服务端间)不在本页导出:
 * 它不在 `paths` 中,前端永远不调。
 */

import type { emp } from '../../generated'
import type { ApiBody, ApiData } from '../../internal'
import { request } from '../../request'

/**
 * 本服务的契约命名空间随端点函数一起从包根导出(complete-miniprogram-consumer 7.1):
 * 端侧写 `import type { emp } from '@minsheng/api-client'`,再取 `emp.components` /
 * `emp.paths`,不再深导入 `src/generated/emp`。
 */
export type * from '../../generated/emp'

/** 本服务的契约 `paths` 类型(端点函数 Path 参数的来源;服务前缀 emp 已含在其中) */
export type ContractPaths = emp.paths

/** GET /emp/employments 的查询参数(分页 + 用工状态筛选),类型取自生成物 */
type EmploymentListQuery = NonNullable<
  emp.paths['/emp/employments']['get']['parameters']['query']
>

/** GET /emp/attendance 的查询参数(用工关系 + 月份必填,分页可选),类型取自生成物 */
type AttendanceListQuery = NonNullable<emp.paths['/emp/attendance']['get']['parameters']['query']>

/** GET /emp/reviews 的查询参数(分页 + 互评状态筛选),类型取自生成物 */
type ReviewListQuery = NonNullable<emp.paths['/emp/reviews']['get']['parameters']['query']>

/** GET /emp/jobs 的查询参数(分页 + 行业/城市筛选),类型取自生成物 */
type JobListQuery = NonNullable<emp.paths['/emp/jobs']['get']['parameters']['query']>

// ── 用工关系与入职核验(C-01)────────────────────────────────────────────────

/** 入职登记(防童工年龄核验):年龄 <16 由服务端强制拦截并留痕,`blocked=true` 时同样成功返回 */
export const createEmployment = (
  body: ApiBody<'/emp/employment', 'post'>,
): Promise<ApiData<'/emp/employment', 'post'>> =>
  request<ApiData<'/emp/employment', 'post'>>('/emp/employment', { method: 'POST', body })

/** 用工关系列表(员工 / 岗位 / 工时 / 今日打卡状态,分页 + 状态筛选) */
export const listEmployments = (
  query: EmploymentListQuery = {},
): Promise<ApiData<'/emp/employments', 'get'>> =>
  request<ApiData<'/emp/employments', 'get'>>('/emp/employments', { method: 'GET', query })

// ── 打卡记工时(C-02)──────────────────────────────────────────────────────

/** 打卡(上班 / 下班):工时自动累计,作为 SETTLE 代付的考勤校验依据 */
export const createAttendance = (
  body: ApiBody<'/emp/attendance', 'post'>,
): Promise<ApiData<'/emp/attendance', 'post'>> =>
  request<ApiData<'/emp/attendance', 'post'>>('/emp/attendance', { method: 'POST', body })

/** 打卡记录与工时查询(按用工关系 + 月份,分页 + 月度累计工时) */
export const listAttendance = (
  query: AttendanceListQuery,
): Promise<ApiData<'/emp/attendance', 'get'>> =>
  request<ApiData<'/emp/attendance', 'get'>>('/emp/attendance', { method: 'GET', query })

/** 补卡申请(漏打卡留痕):无缺卡记录不可补,返回待雇主确认的申请号 */
export const createAttendanceMakeup = (
  body: ApiBody<'/emp/attendance/makeup', 'post'>,
): Promise<ApiData<'/emp/attendance/makeup', 'post'>> =>
  request<ApiData<'/emp/attendance/makeup', 'post'>>('/emp/attendance/makeup', {
    method: 'POST',
    body,
  })

/** 雇主确认补卡(通过 / 驳回):`makeupId` 是路径参数,契约里的 `{makeupId}` 只是类型键 */
export const reviewAttendanceMakeup = (
  makeupId: string,
  body: ApiBody<'/emp/attendance/makeup/{makeupId}/review', 'post'>,
): Promise<ApiData<'/emp/attendance/makeup/{makeupId}/review', 'post'>> =>
  request<ApiData<'/emp/attendance/makeup/{makeupId}/review', 'post'>>(
    `/emp/attendance/makeup/${makeupId}/review`,
    { method: 'POST', body },
  )

// ── 劳务信用双向互评(I-02)───────────────────────────────────────────────

/**
 * 劳务信用双向互评(评分 + 评价内容 + 可选证据)。
 *
 * 派生器对 `POST /emp/review` 取末段动作词 `review`,得到裸动词名 `review`
 * (见 naming.ts `ACTION_SEGMENTS`);语义不自然但属既定派生规则,`nameOverrides`
 * 默认留空,故不在本文件自行改名(候选覆写 `createReview` 已登记在 NEEDS)。
 */
export const review = (
  body: ApiBody<'/emp/review', 'post'>,
): Promise<ApiData<'/emp/review', 'post'>> =>
  request<ApiData<'/emp/review', 'post'>>('/emp/review', { method: 'POST', body })

/** 互评记录列表(待互评 / 已互评,分页 + 状态筛选) */
export const listReviews = (
  query: ReviewListQuery = {},
): Promise<ApiData<'/emp/reviews', 'get'>> =>
  request<ApiData<'/emp/reviews', 'get'>>('/emp/reviews', { method: 'GET', query })

// ── 劳务信用查询(I-02)───────────────────────────────────────────────────

/** 指定主体的劳务信用构成:`subjectId` 是路径参数(商户或人员编号) */
export const getLaborCredit = (
  subjectId: string,
): Promise<ApiData<'/emp/labor-credit/{subjectId}', 'get'>> =>
  request<ApiData<'/emp/labor-credit/{subjectId}', 'get'>>(
    `/emp/labor-credit/${subjectId}`,
    { method: 'GET' },
  )

/** 我的劳务信用(按登录主体自动定位老板侧 / 工作者侧构成,无入参) */
export const listLaborCreditMine = (): Promise<ApiData<'/emp/labor-credit/mine', 'get'>> =>
  request<ApiData<'/emp/labor-credit/mine', 'get'>>('/emp/labor-credit/mine', { method: 'GET' })

// ── 招工求职(E-03,M2 占位)───────────────────────────────────────────────

/** 招工求职列表(分页 + 行业 / 城市筛选;M2 占位,口径待评审) */
export const listJobs = (query: JobListQuery = {}): Promise<ApiData<'/emp/jobs', 'get'>> =>
  request<ApiData<'/emp/jobs', 'get'>>('/emp/jobs', { method: 'GET', query })