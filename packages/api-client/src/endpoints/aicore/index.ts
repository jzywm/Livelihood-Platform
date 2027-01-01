/**
 * aicore(AI 中台:OCR / 视觉审核 / 后厨识别 / 风险预测)服务端点模块
 * (openspec/changes/add-frontend-api-layer tasks 3.14、design.md D3/D4)。
 *
 * 契约 `services/aicore/docs/openapi.yaml` 的 11 个 operation 各对应一个具名导出函数:
 *
 *   POST /aicore/ocr                                  createOcr
 *   POST /aicore/ocr/tasks/{taskId}/corrections       createOcrTasksCorrections
 *   GET  /aicore/tasks/{taskId}                       getTasks
 *   GET  /aicore/vision/reviews                       listVisionReviews
 *   POST /aicore/vision/reviews                       createVisionReviews
 *   GET  /aicore/vision/reviews/{reviewId}            getVisionReviews
 *   POST /aicore/vision/reviews/{reviewId}/verdict    createVisionReviewsVerdict
 *   POST /aicore/vision/qa                            createVisionQa
 *   GET  /aicore/kitchen/anomalies                    listKitchenAnomalies
 *   GET  /aicore/risk/merchants                       listRiskMerchants
 *   POST /aicore/risk/predict                         predictRisk
 *
 * 函数名一律由 `src/internal/naming.ts` 的 `deriveEndpointNames` 机械派生(`nameOverrides` 留空);
 * 逐个名字与派生器的对照断言在同目录 `index.test.ts`,不在此手抄命名规则。
 *
 * 调用契约(spec「接口端点模块的组织与调用契约」):
 * - 入参与出参类型全部取自生成物:`ApiData<'/aicore/…', 'get'|'post'>` /
 *   `ApiBody<'/aicore/…', 'post'>` 复用 `src/internal/api-types.ts`,查询参数与路径参数类型
 *   直接点号访问 `aicore.paths[…]['parameters']`,不手写同形 DTO;
 * - 一律经 `src/request.ts` 的 `request()` 发请求:信封解包、业务码映射、鉴权头与链路标识
 *   都由该层负责,本模块不自带第二套传输或错误处理;
 * - GET 用 `query`,写操作用 `body`,路径参数(`{taskId}` / `{reviewId}`)手工拼进 URL。
 *
 * 未实现的接口(tasks 3.14:SSE 与二进制下载类只登记不实现,归属后续变更):
 * - SSE:本服务契约无 `text/event-stream` 响应(异步任务统一走 `GET /aicore/tasks/{taskId}`
 *   轮询,天然不需要流式通道)。
 * - 二进制下载类:本服务契约无此类 operation(无 `application/octet-stream` / 附件下载响应)。
 * - 契约形状限制(不是「未实现」,但需后续变更收口):`POST /aicore/ocr` 的成功响应是
 *   **202** 而非 200,而 `ApiData` 只读 200,故该函数的返回值类型从生成物的 202 响应节点
 *   按同一条推导取得(见下方 `OcrAccepted`);让 `ApiData` 覆盖 2xx 属「端点类型工具扩展」
 *   变更(`src/internal/**` 不在本组写域)。
 *
 * 幂等键:aicore 11 个 operation 均不在 `src/idempotency.ts` 的 `IDEMPOTENT_WRITES` 表内、
 * 也无资金类写操作,故本模块不接收 `idempotencyKey`;纠错接口契约声明的可选
 * `Idempotency-Key` 头由传输层按既有规则补键(端点层不生成兜底键)。
 */

import type { aicore } from '../../generated'
import type { ApiBody, ApiData } from '../../internal/api-types'
import { request } from '../../request'

/**
 * 本服务的契约命名空间随端点函数一起从包根导出(complete-miniprogram-consumer 7.1):
 * 端侧写 `import type { aicore } from '@minsheng/api-client'`,再取 `aicore.components` /
 * `aicore.paths`,不再深导入 `src/generated/aicore`。
 */
export type * from '../../generated/aicore'

/** 本服务的契约 `paths` 类型(端点函数 Path 参数的来源;服务前缀 aicore 已含在其中) */
export type ContractPaths = aicore.paths

// ── 查询参数与路径参数类型:一律取生成物,不另写 DTO ────────────────────────────

/** 异步任务号(契约 `GET /aicore/tasks/{taskId}` 的路径参数) */
type TaskId = aicore.paths['/aicore/tasks/{taskId}']['get']['parameters']['path']['taskId']

/** 视觉审核记录号(契约 `GET /aicore/vision/reviews/{reviewId}` 的路径参数) */
type ReviewId =
  aicore.paths['/aicore/vision/reviews/{reviewId}']['get']['parameters']['path']['reviewId']

/** 视觉审核工作台列表查询参数(`GET /aicore/vision/reviews`) */
type VisionReviewsQuery = NonNullable<
  aicore.paths['/aicore/vision/reviews']['get']['parameters']['query']
>

/** 后厨异常标记列表查询参数(`GET /aicore/kitchen/anomalies`) */
type KitchenAnomaliesQuery = NonNullable<
  aicore.paths['/aicore/kitchen/anomalies']['get']['parameters']['query']
>

/** 风险商户列表查询参数(`GET /aicore/risk/merchants`) */
type RiskMerchantsQuery = NonNullable<
  aicore.paths['/aicore/risk/merchants']['get']['parameters']['query']
>

/**
 * `POST /aicore/ocr` 的受理结果:该 operation 的成功响应是 **202**(不是 200),
 * `ApiData` 只解 200,故按同一条推导直接取生成物 202 响应节点里 `Envelope.data`
 * (不是手写同形类型;见文件头「未实现的接口」第三条)。
 */
type OcrAccepted = Exclude<
  aicore.paths['/aicore/ocr']['post']['responses'][202]['content']['application/json']['data'],
  undefined
>

// ── 证照 OCR(K-01)────────────────────────────────────────────────────────────

/**
 * 提交证照 OCR 核验任务(异步受理,返回 202 + taskId,前端轮询 `GET /aicore/tasks/{taskId}`)。
 *
 * 契约:`POST /aicore/ocr` → 202 `TaskAccepted`。
 */
export const createOcr = (body: ApiBody<'/aicore/ocr', 'post'>): Promise<OcrAccepted> =>
  request<OcrAccepted>('/aicore/ocr', { method: 'POST', body })

/**
 * 提交证照 OCR 字段级人工核验纠错(纠错语料只增不改;`aiValue` / `confidence` 由服务端回填)。
 *
 * 契约:`POST /aicore/ocr/tasks/{taskId}/corrections` → `CorrectionResult`。
 */
export const createOcrTasksCorrections = (
  taskId: TaskId,
  body: ApiBody<'/aicore/ocr/tasks/{taskId}/corrections', 'post'>,
): Promise<ApiData<'/aicore/ocr/tasks/{taskId}/corrections', 'post'>> =>
  request<ApiData<'/aicore/ocr/tasks/{taskId}/corrections', 'post'>>(
    `/aicore/ocr/tasks/${taskId}/corrections`,
    { method: 'POST', body },
  )

// ── 异步任务队列(K-02)────────────────────────────────────────────────────────

/**
 * 查询异步 AI 任务进度与结果(OCR / 视觉审核 / 后厨识别 / 风险预测统一轮询入口)。
 *
 * 契约:`GET /aicore/tasks/{taskId}` → `TaskResult`。
 */
export const getTasks = (taskId: TaskId): Promise<ApiData<'/aicore/tasks/{taskId}', 'get'>> =>
  request<ApiData<'/aicore/tasks/{taskId}', 'get'>>(`/aicore/tasks/${taskId}`, { method: 'GET' })

// ── 视觉审核工作台(K-03)──────────────────────────────────────────────────────

/**
 * 视觉审核工作台列表(按状态 / 置信度分级 / 业务类型 / 时间范围筛选,分页)。
 *
 * 契约:`GET /aicore/vision/reviews` → `VisionReviewPage`。
 */
export const listVisionReviews = (
  query: VisionReviewsQuery = {},
): Promise<ApiData<'/aicore/vision/reviews', 'get'>> =>
  request<ApiData<'/aicore/vision/reviews', 'get'>>('/aicore/vision/reviews', {
    method: 'GET',
    query,
  })

/**
 * 提交视觉合规审核任务(1~9 张 OSS 对象键,异步受理返回 taskId)。
 *
 * 契约:`POST /aicore/vision/reviews` → `TaskAccepted`。
 */
export const createVisionReviews = (
  body: ApiBody<'/aicore/vision/reviews', 'post'>,
): Promise<ApiData<'/aicore/vision/reviews', 'post'>> =>
  request<ApiData<'/aicore/vision/reviews', 'post'>>('/aicore/vision/reviews', {
    method: 'POST',
    body,
  })

/**
 * 视觉审核详情(疑似问题标记 + 复核留痕)。
 *
 * 契约:`GET /aicore/vision/reviews/{reviewId}` → `VisionReviewDetail`。
 */
export const getVisionReviews = (
  reviewId: ReviewId,
): Promise<ApiData<'/aicore/vision/reviews/{reviewId}', 'get'>> =>
  request<ApiData<'/aicore/vision/reviews/{reviewId}', 'get'>>(
    `/aicore/vision/reviews/${reviewId}`,
    { method: 'GET' },
  )

/**
 * 提交人工复核结论(CONFIRM / REFER / REJECT / ARCHIVE;AI 只出标记,人工决策)。
 *
 * 契约:`POST /aicore/vision/reviews/{reviewId}/verdict` → `VerdictResult`。
 */
export const createVisionReviewsVerdict = (
  reviewId: ReviewId,
  body: ApiBody<'/aicore/vision/reviews/{reviewId}/verdict', 'post'>,
): Promise<ApiData<'/aicore/vision/reviews/{reviewId}/verdict', 'post'>> =>
  request<ApiData<'/aicore/vision/reviews/{reviewId}/verdict', 'post'>>(
    `/aicore/vision/reviews/${reviewId}/verdict`,
    { method: 'POST', body },
  )

// ── 图像问答(K-04)────────────────────────────────────────────────────────────

/**
 * 图像问答(拍照提问,同步短应答;返回的 `disclaimer` 前端必须展示)。
 *
 * 契约:`POST /aicore/vision/qa` → `VisionQaResult`。
 */
export const createVisionQa = (
  body: ApiBody<'/aicore/vision/qa', 'post'>,
): Promise<ApiData<'/aicore/vision/qa', 'post'>> =>
  request<ApiData<'/aicore/vision/qa', 'post'>>('/aicore/vision/qa', { method: 'POST', body })

// ── 后厨直播异常(K-05)────────────────────────────────────────────────────────

/**
 * 后厨直播异常标记列表(按状态 / 商户 / 检出时间筛选,分页;需监管角色)。
 *
 * 契约:`GET /aicore/kitchen/anomalies` → `KitchenAnomalyPage`。
 */
export const listKitchenAnomalies = (
  query: KitchenAnomaliesQuery = {},
): Promise<ApiData<'/aicore/kitchen/anomalies', 'get'>> =>
  request<ApiData<'/aicore/kitchen/anomalies', 'get'>>('/aicore/kitchen/anomalies', {
    method: 'GET',
    query,
  })

// ── 风险预测(K-06 占位)───────────────────────────────────────────────────────

/**
 * 风险商户预测列表(按风险等级 / 商户 / 预测时间筛选,分页;需监管角色)。
 *
 * 契约:`GET /aicore/risk/merchants` → `RiskMerchantPage`。
 */
export const listRiskMerchants = (
  query: RiskMerchantsQuery = {},
): Promise<ApiData<'/aicore/risk/merchants', 'get'>> =>
  request<ApiData<'/aicore/risk/merchants', 'get'>>('/aicore/risk/merchants', {
    method: 'GET',
    query,
  })

/**
 * 单商户风险预测(平台自建模型;返回风险分 / 等级 / 因子与处置建议)。
 *
 * 契约:`POST /aicore/risk/predict` → `RiskPredictResult`。
 */
export const predictRisk = (
  body: ApiBody<'/aicore/risk/predict', 'post'>,
): Promise<ApiData<'/aicore/risk/predict', 'post'>> =>
  request<ApiData<'/aicore/risk/predict', 'post'>>('/aicore/risk/predict', { method: 'POST', body })

// ── 证照图像直传凭证(K-01)────────────────────────────────────────────────────

/** 申请证照图像直传凭证:POST /aicore/ocr/uploads → { imageKey, uploadUrl }。 */
export const createOcrUploads = (
  body: ApiBody<'/aicore/ocr/uploads', 'post'>,
): Promise<ApiData<'/aicore/ocr/uploads', 'post'>> =>
  request<ApiData<'/aicore/ocr/uploads', 'post'>>('/aicore/ocr/uploads', {
    method: 'POST',
    body,
  })

/**
 * 按直传凭证把证照文件 POST 到 mock OSS / 真实 OSS 的 uploadUrl（multipart 字段 `file`）。
 *
 * 直传地址由 `POST /aicore/ocr/uploads` 返回，不走业务网关与 JSON 信封，
 * 因此不经过 `request()` 的 JSON 序列化；页面不得自行发请求，统一从本包调用。
 */
export const uploadOcrImage = async (uploadUrl: string, file: File): Promise<void> => {
  const form = new FormData()
  form.append('file', file)
  const response = await fetch(uploadUrl, { method: 'POST', body: form })
  if (!response.ok) throw new Error(`证照上传失败（HTTP ${response.status}）`)
}
