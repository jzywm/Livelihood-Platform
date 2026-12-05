/**
 * settle 服务端点模块(openspec/changes/add-frontend-api-layer 任务 3.12)。
 *
 * 覆盖 `services/settle/docs/openapi.yaml` 的 14 个 operation,一个 operation 一个具名导出异步函数;
 * 函数名由 `src/internal/naming.ts` 的 `deriveEndpointNames` 机械派生(design.md D3),
 * `nameOverrides` 保持空表(本服务无一命中覆写):
 *
 *   POST   /settle/payroll/disburse                      disbursePayroll
 *   GET    /settle/payrolls                              listPayrolls
 *   GET    /settle/payrolls/mine                         listPayrollsMine
 *   GET    /settle/payrolls/{payrollId}                  getPayrolls
 *   POST   /settle/payrolls/{payrollId}/confirm          confirmPayrolls
 *   GET    /settle/arrears/warnings                      listArrearsWarnings
 *   POST   /settle/arrears/warnings/{warningId}/urge     urgeArrearsWarnings
 *   POST   /settle/evidence                              createEvidence
 *   GET    /settle/splits                                listSplits
 *   POST   /settle/gig/disburse                          disburseGig
 *   GET    /settle/gig/dues                              listGigDues
 *   GET    /settle/freight/escrows                       listFreightEscrows
 *   POST   /settle/freight/release                       releaseFreight
 *   GET    /settle/flows                                 listFlows
 *
 * 调用契约(spec「接口端点模块的组织与调用契约」):
 * - 入参出参类型全部取自生成物:`ApiData<'/settle/…', 'get'>` / `ApiBody<'/settle/…', 'post'>` /
 *   `settle.paths[…]['parameters']['query']`,不手写同形 DTO;
 * - 一律经 `request()` 发请求,不自带传输、判码或错误处理(信封在 `request()` 内解开);
 * - GET 用 `query`、写操作用 `body`,路径参数(`{payrollId}` / `{warningId}`)手工拼进 URL;
 * - 资金类写操作(disburse payroll / gig disburse / freight release,契约声明 `Idempotency-Key`)
 *   支持并**原样透传** `idempotencyKey`,键由意图层生成(见 `src/idempotency.ts` D7),
 *   本模块不生成兜底键、不换新键;
 * - 契约未声明 `Idempotency-Key` 的写操作(收款确认 / 欠薪催办 / 出证)不接收该参数。
 */

import type { settle } from '../../generated'
import type { ApiBody, ApiData } from '../../internal/api-types'
import { request } from '../../request'

/**
 * 本服务的契约命名空间随端点函数一起从包根导出(complete-miniprogram-consumer 7.1):
 * 端侧写 `import type { settle } from '@minsheng/api-client'`,再取 `settle.components` /
 * `settle.paths`,不再深导入 `src/generated/settle`。
 */
export type * from '../../generated/settle'

/** 本服务的契约 `paths` 类型(端点函数 Path 参数的来源;服务前缀 settle 已含在其中) */
export type ContractPaths = settle.paths

/** 资金类写操作的调用选项 */
export interface SettleWriteOptions {
  /**
   * 幂等键:契约声明 `Idempotency-Key` 的 settle 写接口(payroll / gig / freight 三条资金类链路)
   * 由意图层给出,本模块原样透传;畸形或不给键的后果由传输层按契约口径处理,
   * 端点函数不自行生成、也不在重放时换新键。
   */
  readonly idempotencyKey?: string
}

// ── 查询参数类型:一律取生成物,不另写 DTO ──────────────────────────────────────

type PayrollsQuery = NonNullable<settle.paths['/settle/payrolls']['get']['parameters']['query']>

type PayrollsMineQuery = NonNullable<
  settle.paths['/settle/payrolls/mine']['get']['parameters']['query']
>

type ArrearsWarningsQuery = NonNullable<
  settle.paths['/settle/arrears/warnings']['get']['parameters']['query']
>

type SplitsQuery = NonNullable<settle.paths['/settle/splits']['get']['parameters']['query']>

type GigDuesQuery = NonNullable<settle.paths['/settle/gig/dues']['get']['parameters']['query']>

type FreightEscrowsQuery = NonNullable<
  settle.paths['/settle/freight/escrows']['get']['parameters']['query']
>

type FlowsQuery = NonNullable<settle.paths['/settle/flows']['get']['parameters']['query']>

// ── 工资代付(I-03) ───────────────────────────────────────────────────────────

/**
 * 发起工资代付(第三方持牌通道,平台不碰钱)。
 *
 * 资金类写操作:契约强制 `Idempotency-Key`,键由意图层给出并透传;重复提交由后端按
 * code=3008 返回原代付单。敏感操作可能返回 2003(需二次鉴权),由 `request()` 映射后上抛。
 */
export const disbursePayroll = (
  body: ApiBody<'/settle/payroll/disburse', 'post'>,
  options: SettleWriteOptions = {},
): Promise<ApiData<'/settle/payroll/disburse', 'post'>> =>
  request<ApiData<'/settle/payroll/disburse', 'post'>>('/settle/payroll/disburse', {
    method: 'POST',
    body,
    idempotencyKey: options.idempotencyKey,
  })

/** 代付单列表(发起人视角,线框 M-10;按月份/状态筛选,分页)。 */
export const listPayrolls = (
  query: PayrollsQuery = {},
): Promise<ApiData<'/settle/payrolls', 'get'>> =>
  request<ApiData<'/settle/payrolls', 'get'>>('/settle/payrolls', { method: 'GET', query })

/** 我的工资流水(收款人视角,线框 S-25;按月份/状态筛选,分页)。 */
export const listPayrollsMine = (
  query: PayrollsMineQuery = {},
): Promise<ApiData<'/settle/payrolls/mine', 'get'>> =>
  request<ApiData<'/settle/payrolls/mine', 'get'>>('/settle/payrolls/mine', { method: 'GET', query })

/** 代付单详情(状态/通道交易号/到账时间/考勤校验摘要/存证哈希)。 */
export const getPayrolls = (
  payrollId: string,
): Promise<ApiData<'/settle/payrolls/{payrollId}', 'get'>> =>
  request<ApiData<'/settle/payrolls/{payrollId}', 'get'>>(`/settle/payrolls/${payrollId}`, {
    method: 'GET',
  })

/**
 * 工作者收款确认(已到账 → 完成,联动信用)。
 * 契约未声明 `Idempotency-Key`,故不接收幂等键,也不传请求体。
 */
export const confirmPayrolls = (
  payrollId: string,
): Promise<ApiData<'/settle/payrolls/{payrollId}/confirm', 'post'>> =>
  request<ApiData<'/settle/payrolls/{payrollId}/confirm', 'post'>>(
    `/settle/payrolls/${payrollId}/confirm`,
    { method: 'POST' },
  )

// ── 欠薪预警(I-03) ──────────────────────────────────────────────────────────

/** 欠薪预警列表(应发未发 → 催办中 → 已解决;按角色过滤,分页)。 */
export const listArrearsWarnings = (
  query: ArrearsWarningsQuery = {},
): Promise<ApiData<'/settle/arrears/warnings', 'get'>> =>
  request<ApiData<'/settle/arrears/warnings', 'get'>>('/settle/arrears/warnings', {
    method: 'GET',
    query,
  })

/** 欠薪催办(监管端;预警 → 催办中,记录留痕并触达老板)。契约未声明幂等键。 */
export const urgeArrearsWarnings = (
  warningId: string,
): Promise<ApiData<'/settle/arrears/warnings/{warningId}/urge', 'post'>> =>
  request<ApiData<'/settle/arrears/warnings/{warningId}/urge', 'post'>>(
    `/settle/arrears/warnings/${warningId}/urge`,
    { method: 'POST' },
  )

// ── 证据包出证(P-02) ────────────────────────────────────────────────────────

/** 证据包出证(流水 + 用工/考勤记录,时间戳 + SHA-256 哈希;只增不改)。契约未声明幂等键。 */
export const createEvidence = (
  body: ApiBody<'/settle/evidence', 'post'>,
): Promise<ApiData<'/settle/evidence', 'post'>> =>
  request<ApiData<'/settle/evidence', 'post'>>('/settle/evidence', { method: 'POST', body })

// ── 商品分账(I-04) ──────────────────────────────────────────────────────────

/** 分账流水列表(经营端/监管端按角色过滤;按状态/月份筛选,分页)。 */
export const listSplits = (query: SplitsQuery = {}): Promise<ApiData<'/settle/splits', 'get'>> =>
  request<ApiData<'/settle/splits', 'get'>>('/settle/splits', { method: 'GET', query })

// ── 零工结算(I-05) ──────────────────────────────────────────────────────────

/**
 * 零工劳务结算发起(日结/周结/月结,复用 I-03 代付能力)。
 *
 * 资金类写操作:契约强制 `Idempotency-Key`,由意图层给出并透传,重放复用同一键。
 */
export const disburseGig = (
  body: ApiBody<'/settle/gig/disburse', 'post'>,
  options: SettleWriteOptions = {},
): Promise<ApiData<'/settle/gig/disburse', 'post'>> =>
  request<ApiData<'/settle/gig/disburse', 'post'>>('/settle/gig/disburse', {
    method: 'POST',
    body,
    idempotencyKey: options.idempotencyKey,
  })

/** 应结未结查询(工作者视角;按结算周期聚合,分页)。 */
export const listGigDues = (
  query: GigDuesQuery = {},
): Promise<ApiData<'/settle/gig/dues', 'get'>> =>
  request<ApiData<'/settle/gig/dues', 'get'>>('/settle/gig/dues', { method: 'GET', query })

// ── 运费托管(F-04) ──────────────────────────────────────────────────────────

/** 运费托管单列表(货主/司机视角;按托管状态筛选,分页)。 */
export const listFreightEscrows = (
  query: FreightEscrowsQuery = {},
): Promise<ApiData<'/settle/freight/escrows', 'get'>> =>
  request<ApiData<'/settle/freight/escrows', 'get'>>('/settle/freight/escrows', {
    method: 'GET',
    query,
  })

/**
 * 到货确认放款(托管运费 → 司机账户,留痕存证)。
 *
 * 资金类写操作:契约强制 `Idempotency-Key`,由意图层给出并透传;非托管中状态由后端报 3007。
 */
export const releaseFreight = (
  body: ApiBody<'/settle/freight/release', 'post'>,
  options: SettleWriteOptions = {},
): Promise<ApiData<'/settle/freight/release', 'post'>> =>
  request<ApiData<'/settle/freight/release', 'post'>>('/settle/freight/release', {
    method: 'POST',
    body,
    idempotencyKey: options.idempotencyKey,
  })

// ── 资金流水审计(I-03/I-04) ─────────────────────────────────────────────────

/** 结算流水总览(监管端;代付/分账/零工/运费全业务类型,按类型/状态/月份筛选,分页)。 */
export const listFlows = (query: FlowsQuery = {}): Promise<ApiData<'/settle/flows', 'get'>> =>
  request<ApiData<'/settle/flows', 'get'>>('/settle/flows', { method: 'GET', query })