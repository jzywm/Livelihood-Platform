/**
 * trace 服务端点模块(openspec/changes/add-frontend-api-layer 任务 3.7)。
 *
 * 覆盖 `services/trace/docs/openapi.yaml` 前端可调的 11 个 operation,一个 operation 一个具名
 * 导出异步函数;函数名由 `src/internal/naming.ts` 的 `deriveEndpointNames` 按「方法 + 路径」
 * 机械派生(design.md D3,`nameOverrides` 保持为空):
 *
 *   POST   /trace/supplier                       createSupplier
 *   GET    /trace/suppliers                      listSuppliers
 *   GET    /trace/suppliers/{supplierId}         getSuppliers
 *   POST   /trace/batch                          createBatch
 *   GET    /trace/batches                        listBatches
 *   POST   /trace/batch/{code}/event             createBatchEvent
 *   GET    /trace/scan/{code}                    getScan
 *   GET    /trace/anomalies                      listAnomalies
 *   GET    /trace/inspection                     listInspection
 *   POST   /trace/live                           createLive
 *   GET    /trace/lives                          listLives
 *
 * 调用契约(spec「接口端点模块的组织与调用契约」):
 * - 入参/出参类型全部取自生成物:`ApiData<'/trace/…', 'get'>` / `ApiBody<'/trace/…', 'post'>`
 *   与 `trace.paths[…]['parameters']['query']`,不手写同形 DTO;
 * - 一律经 `request()` 发请求(唯一数据访问层),不自带第二套传输或错误处理;
 * - GET 用 `query`、写操作用 `body`;路径参数(`{supplierId}` / `{code}`)是契约类型键,
 *   真实请求地址里手工替换为值;
 * - 返回值是 `request()` 已解包的 `Envelope.data`(design.md D4),调用方不再判 `code`。
 *
 * 幂等:本服务契约的 4 个写操作(供应商入驻 / 建批次 / 环节上报 / 开播)都不是资金类,
 * 也不在契约声明 `Idempotency-Key` 的 8 条写接口表(`src/idempotency.ts`)内,故端点函数
 * 不引入 `idempotencyKey` 形参;写请求的键由传输层按既有规则处理(端点层不生成兜底键)。
 * 环节上报的「按环节去重」是服务端幂等语义(返回原 eventId),不是前端幂等键契约。
 *
 * 契约里的 `x-external-interfaces`(POST /trace/live/callback,AICORE → TRACE)不在本文件导出:
 * 它不在 `paths` 中,前端永远不调。
 */

import type { trace } from '../../generated'
import type { ApiBody, ApiData } from '../../internal'
import { request } from '../../request'

/**
 * 本服务的契约命名空间随端点函数一起从包根导出(complete-miniprogram-consumer 7.1):
 * 端侧写 `import type { trace } from '@minsheng/api-client'`,再取 `trace.components` /
 * `trace.paths`,不再深导入 `src/generated/trace`。
 */
export type * from '../../generated/trace'

/** 本服务的契约 `paths` 类型(端点函数 Path 参数的来源;服务前缀 trace 已含在其中) */
export type ContractPaths = trace.paths

// ── 查询参数类型:一律取生成物,不另写 DTO ──────────────────────────────────────

/** GET /trace/suppliers 的查询参数(分页 + 品类 / 放心供应商 / 信用分下限筛选) */
type SupplierListQuery = NonNullable<trace.paths['/trace/suppliers']['get']['parameters']['query']>

/** GET /trace/batches 的查询参数(分页 + 品类筛选) */
type BatchListQuery = NonNullable<trace.paths['/trace/batches']['get']['parameters']['query']>

/** GET /trace/anomalies 的查询参数(分页 + 异常类型 / 处理状态筛选) */
type AnomalyListQuery = NonNullable<trace.paths['/trace/anomalies']['get']['parameters']['query']>

/** GET /trace/inspection 的查询参数(分页 + 商户 / 品类筛选) */
type InspectionListQuery = NonNullable<
  trace.paths['/trace/inspection']['get']['parameters']['query']
>

/** GET /trace/lives 的查询参数(分页 + 直播类型 / 状态筛选) */
type LiveListQuery = NonNullable<trace.paths['/trace/lives']['get']['parameters']['query']>

// ── 供应商入驻与信用(T-01 / T-05)─────────────────────────────────────────────

/** 供应商入驻 + 品类资质核验(实名未完成 3001 / 资质不达标 3003 由服务端判)。 */
export const createSupplier = (
  body: ApiBody<'/trace/supplier', 'post'>,
): Promise<ApiData<'/trace/supplier', 'post'>> =>
  request<ApiData<'/trace/supplier', 'post'>>('/trace/supplier', { method: 'POST', body })

/** 供应商列表(信用 / 放心供应商筛选,分页)。 */
export const listSuppliers = (
  query: SupplierListQuery = {},
): Promise<ApiData<'/trace/suppliers', 'get'>> =>
  request<ApiData<'/trace/suppliers', 'get'>>('/trace/suppliers', { method: 'GET', query })

/** 供应商信用档案(四维构成 + 放心标识 + 扣分明细);对象不存在由服务端报 3006。 */
export const getSuppliers = (
  supplierId: string,
): Promise<ApiData<'/trace/suppliers/{supplierId}', 'get'>> =>
  request<ApiData<'/trace/suppliers/{supplierId}', 'get'>>(`/trace/suppliers/${supplierId}`, {
    method: 'GET',
  })

// ── 批次与溯源码(T-08)────────────────────────────────────────────────────────

/** 创建批次并生成溯源码(一物一码 / 一批一码);供应商未入驻由服务端报 3005。 */
export const createBatch = (
  body: ApiBody<'/trace/batch', 'post'>,
): Promise<ApiData<'/trace/batch', 'post'>> =>
  request<ApiData<'/trace/batch', 'post'>>('/trace/batch', { method: 'POST', body })

/** 批次列表(批次号 / 品类 / 溯源码 / 环节进度,分页;仅本人供应商可见)。 */
export const listBatches = (
  query: BatchListQuery = {},
): Promise<ApiData<'/trace/batches', 'get'>> =>
  request<ApiData<'/trace/batches', 'get'>>('/trace/batches', { method: 'GET', query })

/**
 * 环节上报(①批号 ②检测 ③温控 ④终端):按溯源码写入只增不改的环节记录。
 * 重复上报按环节幂等去重(服务端返回原 eventId);溯源码无效由服务端报 3006。
 */
export const createBatchEvent = (
  code: string,
  body: ApiBody<'/trace/batch/{code}/event', 'post'>,
): Promise<ApiData<'/trace/batch/{code}/event', 'post'>> =>
  request<ApiData<'/trace/batch/{code}/event', 'post'>>(`/trace/batch/${code}/event`, {
    method: 'POST',
    body,
  })

// ── 扫码验真(T-09)────────────────────────────────────────────────────────────

/** 扫码验真:返回全链时间轴、断链标注与扫码留痕;溯源码无效由服务端报 3006。 */
export const getScan = (code: string): Promise<ApiData<'/trace/scan/{code}', 'get'>> =>
  request<ApiData<'/trace/scan/{code}', 'get'>>(`/trace/scan/${code}`, { method: 'GET' })

// ── 异常预警(T-10)────────────────────────────────────────────────────────────

/** 溯源异常批次预警列表(监管端监控台;断链 / 重复流通 / 温度超限,分页)。 */
export const listAnomalies = (
  query: AnomalyListQuery = {},
): Promise<ApiData<'/trace/anomalies', 'get'>> =>
  request<ApiData<'/trace/anomalies', 'get'>>('/trace/anomalies', { method: 'GET', query })

// ── 抽检公示(B-03)────────────────────────────────────────────────────────────

/** 抽检结果公示列表(政府抽检 + 平台抽检统一入口,分页)。 */
export const listInspection = (
  query: InspectionListQuery = {},
): Promise<ApiData<'/trace/inspection', 'get'>> =>
  request<ApiData<'/trace/inspection', 'get'>>('/trace/inspection', { method: 'GET', query })

// ── 店铺 / 后厨直播(B-04)─────────────────────────────────────────────────────

/** 商户开播(明厨亮灶 / 店铺实况);未入驻 3005、未授权 3007 由服务端判。 */
export const createLive = (
  body: ApiBody<'/trace/live', 'post'>,
): Promise<ApiData<'/trace/live', 'post'>> =>
  request<ApiData<'/trace/live', 'post'>>('/trace/live', { method: 'POST', body })

/** 直播列表(消费端观看 + 监管抽查,按类型 / 状态筛选,分页)。 */
export const listLives = (
  query: LiveListQuery = {},
): Promise<ApiData<'/trace/lives', 'get'>> =>
  request<ApiData<'/trace/lives', 'get'>>('/trace/lives', { method: 'GET', query })