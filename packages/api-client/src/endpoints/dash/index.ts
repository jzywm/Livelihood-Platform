/**
 * dash(监管看板 / 费率公示 / 消费券)服务端点模块 —— openspec/changes/add-frontend-api-layer 任务 3.10。
 *
 * 覆盖 `services/dash/docs/openapi.yaml` 的 8 个 operation,一个 operation 一个具名导出异步函数;
 * 函数名由 `src/internal/naming.ts` 的 `deriveEndpointName` / `deriveEndpointNames` 机械派生
 * (design.md D3),本文件不另起命名规则、不改 `nameOverrides`:
 *
 *   GET    /dash/fees                      listFees
 *   GET    /dash/alerts                    listAlerts
 *   POST   /dash/alerts/{alertId}/dispose  disposeAlerts
 *   GET    /dash/rating                    listRating
 *   POST   /dash/coupon/issue              issueCoupon
 *   POST   /dash/coupons/claim             claimCoupons
 *   GET    /dash/coupons/mine              listCouponsMine
 *   POST   /dash/coupon/redeem             redeemCoupon
 *
 * 调用契约(spec「接口端点模块的组织与调用契约」):
 * - 入参出参类型全部取自生成物:`ApiData<'/dash/…', 'get'|'post'>` / `ApiBody<'/dash/…', 'post'>`,
 *   `query` 的类型也取 `dash.paths[…]['get']['parameters']['query']`,不手写同形类型;
 * - 一律经 `request()` 发请求(唯一数据访问层),不自带传输、判码或错误处理——业务码由
 *   `request()` 统一映射成 `ApiError`,信封也在它内部解开,端点直接返回 `data`;
 * - GET 走 `query`,写操作走 `body`;路径参数(`{alertId}`)手工拼进 URL,`{param}` 只是类型键;
 * - 消费券发券 / 领取 / 核销三笔写操作支持并原样透传 `idempotencyKey`:券面额与结算抵扣(R-01
 *   平台不沉淀资金)属重复提交敏感的资金类写操作,键由意图层生成(`src/idempotency.ts` D7),
 *   本模块只透传、不生成兜底键。其中 `POST /dash/coupons/claim` 是契约声明 `Idempotency-Key`
 *   的 8 条写接口之一,不给键时由传输层按契约口径处理。
 *
 * 派生名与契约语义的出入(登记在交付 NEEDS,不在本文件造特例):
 * - `listCouponsMine` 是「我的消费券」列表,按资源段派生得到,语序不如 `listMyCoupons` 自然;
 * - `listRating` 的分级监管是分页列表,路径资源段为单数 `rating`(无动态段),派生器按集合给
 *   `list*`、按资源段原样拼,故不是 `listRatings`;
 * - `disposeAlerts` 处置的是单条预警(路径含 `{alertId}`),动作段派生用前置资源段复数,读起来
 *   像批量处置。
 * 以上均为派生器的可接受结果,`nameOverrides` 保持空表(design.md D3「默认空表」)。
 */

import type { dash } from '../../generated'
import type { ApiBody, ApiData } from '../../internal/api-types'
import { request } from '../../request'

/**
 * 本服务的契约命名空间随端点函数一起从包根导出(complete-miniprogram-consumer 7.1):
 * 端侧写 `import type { dash } from '@minsheng/api-client'`,再取 `dash.components` /
 * `dash.paths`,不再深导入 `src/generated/dash`。
 */
export type * from '../../generated/dash'

/** 本服务的契约 `paths` 类型(端点函数 Path 参数的来源;服务前缀 dash 已含在其中) */
export type ContractPaths = dash.paths

/** 写操作的调用选项(消费券类写操作透传幂等键,键由意图层给出) */
export interface DashWriteOptions {
  /**
   * 幂等键:原样透传为 `Idempotency-Key` 头,重放时复用同一把键;
   * 本模块不生成兜底键(design.md / `src/idempotency.ts` D7)。
   */
  readonly idempotencyKey?: string
}

// ── 查询参数类型:一律取生成物,不另写 DTO ──────────────────────────────────────

/** 费率公示的查询参数(品类筛选) */
type FeesQuery = NonNullable<dash.paths['/dash/fees']['get']['parameters']['query']>

/** 预警列表的查询参数(分页 + 类型 / 等级 / 状态筛选) */
type AlertsQuery = NonNullable<dash.paths['/dash/alerts']['get']['parameters']['query']>

/** 分级监管列表的查询参数(分页 + 信用分区间) */
type RatingQuery = NonNullable<dash.paths['/dash/rating']['get']['parameters']['query']>

/** 我的消费券列表的查询参数(分页 + 券状态筛选) */
type CouponsMineQuery = NonNullable<dash.paths['/dash/coupons/mine']['get']['parameters']['query']>

// ── 费率 / 抽成公开公示(P-01 / F-05)──────────────────────────────────────────

/**
 * 费率 / 抽成公开公示页【M1 · P-01/F-05】:GET /dash/fees。
 *
 * 公开接口(契约 `security: []`,免登录);返回分品类费率表与调整规则,平台只做公示载体、
 * 不做隐性扣费。`category` 缺省返回全部品类。
 */
export const listFees = (query: FeesQuery = {}): Promise<ApiData<'/dash/fees', 'get'>> =>
  request<ApiData<'/dash/fees', 'get'>>('/dash/fees', { method: 'GET', query })

// ── 监管预警(A-08)────────────────────────────────────────────────────────────

/**
 * 预警列表【M1 基础 / M2 完整 · A-08】:GET /dash/alerts。
 *
 * 监管角色可见全量、商户可见本人相关(2002 由后端拦截);预警只推送线索、不自动执法(C8)。
 */
export const listAlerts = (query: AlertsQuery = {}): Promise<ApiData<'/dash/alerts', 'get'>> =>
  request<ApiData<'/dash/alerts', 'get'>>('/dash/alerts', { method: 'GET', query })

/**
 * 预警处置(人工复核留痕)【M1 · A-08】:POST /dash/alerts/{alertId}/dispose。
 *
 * 已处置重复提交 → 3007、需监管角色 → 2002,均由 `request()` 统一抛 `ApiError`,本函数不判码;
 * 契约未对该接口声明 `Idempotency-Key`(处置结论留痕、非资金类写操作),故不接收幂等键。
 */
export const disposeAlerts = (
  alertId: string,
  body: ApiBody<'/dash/alerts/{alertId}/dispose', 'post'>,
): Promise<ApiData<'/dash/alerts/{alertId}/dispose', 'post'>> =>
  request<ApiData<'/dash/alerts/{alertId}/dispose', 'post'>>(`/dash/alerts/${alertId}/dispose`, {
    method: 'POST',
    body,
  })

// ── 分级监管(A-08 完整 / M2)──────────────────────────────────────────────────

/**
 * 分级监管列表【M2 · A-08】:GET /dash/rating。
 *
 * 信用分区间筛选,低分多查 / 高分少查;画像风险由 PROFILE 供给;需监管角色(2002)。
 */
export const listRating = (query: RatingQuery = {}): Promise<ApiData<'/dash/rating', 'get'>> =>
  request<ApiData<'/dash/rating', 'get'>>('/dash/rating', { method: 'GET', query })

// ── 民生消费券(P-07)──────────────────────────────────────────────────────────

/**
 * 消费券发券(政府授权)【M2 · P-07】:POST /dash/coupon/issue。
 *
 * 发券需政府授权号(`authorizedBy`);券为优惠凭证、结算抵扣,平台不沉淀资金(R-01);
 * 批次重复发券 → 3007。重复提交敏感,支持透传幂等键。
 */
export const issueCoupon = (
  body: ApiBody<'/dash/coupon/issue', 'post'>,
  options: DashWriteOptions = {},
): Promise<ApiData<'/dash/coupon/issue', 'post'>> =>
  request<ApiData<'/dash/coupon/issue', 'post'>>('/dash/coupon/issue', {
    method: 'POST',
    body,
    idempotencyKey: options.idempotencyKey,
  })

/**
 * 消费券领取【M2 · P-07】:POST /dash/coupons/claim。
 *
 * 契约声明 `Idempotency-Key`(重复提交同一请求 → 3008 幂等返回原券);未实名 → 3001、
 * 已领取同批次 / 批次领完 → 3007。键由意图层给出,本函数原样透传。
 */
export const claimCoupons = (
  body: ApiBody<'/dash/coupons/claim', 'post'>,
  options: DashWriteOptions = {},
): Promise<ApiData<'/dash/coupons/claim', 'post'>> =>
  request<ApiData<'/dash/coupons/claim', 'post'>>('/dash/coupons/claim', {
    method: 'POST',
    body,
    idempotencyKey: options.idempotencyKey,
  })

/**
 * 我的消费券列表【M2 · P-07】:GET /dash/coupons/mine。
 *
 * 券码展示 + 使用记录,按券状态(可使用 / 已用 / 过期)筛选并分页;仅本人可见(2002)。
 */
export const listCouponsMine = (
  query: CouponsMineQuery = {},
): Promise<ApiData<'/dash/coupons/mine', 'get'>> =>
  request<ApiData<'/dash/coupons/mine', 'get'>>('/dash/coupons/mine', { method: 'GET', query })

/**
 * 消费券核销(到店扫码)【M2 · P-07】:POST /dash/coupon/redeem。
 *
 * 核销留痕可审计;重复核销 / 券过期 → 3007、券不存在 → 3006;折扣进入结算抵扣(SETTLE 对账
 * 补差),属资金类写操作,支持透传幂等键。
 */
export const redeemCoupon = (
  body: ApiBody<'/dash/coupon/redeem', 'post'>,
  options: DashWriteOptions = {},
): Promise<ApiData<'/dash/coupon/redeem', 'post'>> =>
  request<ApiData<'/dash/coupon/redeem', 'post'>>('/dash/coupon/redeem', {
    method: 'POST',
    body,
    idempotencyKey: options.idempotencyKey,
  })
