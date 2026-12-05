/**
 * P-08 证照上传页的数据面(任务 2.9;R8:逻辑全部落在 `.ts`,`.vue` 只做装配)。
 *
 * 五条契约口径(出处 `apps/miniprogram/docs/02-页面接口映射.md` §九 与
 * `services/aicore/docs/openapi.yaml`):
 * - 直传签发:`POST /aicore/ocr/uploads`,请求体 = `OcrUploadRequest`(`fileName` + 可选 `docType`),
 *   返回 `OcrUploadTicket`(`imageKey` / `uploadUrl`);
 * - 提交:`POST /aicore/ocr`,请求体 = `OcrRequest`(`imageKey` / `docType` / 可选 `scene`),
 *   成功受理返回 `TaskAccepted`(`taskId` + 固定 `PROCESSING`);
 * - 轮询:`GET /aicore/tasks/{taskId}`,返回 `TaskResult`(`status` 枚举
 *   `PROCESSING` / `SUCCEEDED` / `FAILED` / `MANUAL_REVIEW`,`result` 为 `OcrResult`);
 *   **采纳结论的只读面也在这里**:可选字段 `TaskResult.adopted` / `adoptedAt`;
 * - 采纳/确认(写入,幂等):`POST /aicore/ocr/tasks/{taskId}/adopt`,返回 `OcrAdoptResult`;
 * - 人工纠错(仅低置信结果、且必须由人显式触发):`POST /aicore/ocr/tasks/{taskId}/corrections`。
 *
 * 口径 P-03(OCR 成功码):契约 `POST /aicore/ocr` 的成功档是 **202**(权威口径),
 * 仓库内 Apifox 产物仍写 `200`。统一请求层 `packages/api-client` 的 `unwrap` 按
 * 「任何 2xx + 信封 code=0」判成功,故 202 与 200 都会被接受并进入轮询;本层**不重复**
 * 实现 HTTP 状态判定,只校验受理载荷里的 `taskId` 形状(契约 `pattern`,总长恒 32)。
 *
 * 图像上传(口径 P-42 缺口①的收口):`POST /aicore/ocr/uploads` 先签发对象键与直传地址,
 * 端侧把图片字节直传到该地址之后,才把 `imageKey` 提交给 `POST /aicore/ocr`。
 * 对象键一律取签发结果,页面 MUST NOT 自造 / 拼接 / 篡改(契约 `OcrUploadTicket.imageKey`);
 * 签发结果缺对象键即视为「未取到对象键」,提交层不得以占位值起任务(spec「未取到对象键不提交」)。
 *
 * 采纳结论(口径 P-42 缺口②的收口):写入走 `POST /aicore/ocr/tasks/{taskId}/adopt`(幂等:
 * 同一 `taskId` 重复采纳返回既有结论,不重复落库、不产生第二次时间轴 / 审计副作用);
 * **读取只走** `GET /aicore/tasks/{taskId}` 的只读字段 `TaskResult.adopted` / `adoptedAt`
 * (1.10 起契约提供,均为可选:未采纳 / 非 OCR 任务时缺省,按未采纳呈现)。
 * 端侧 MUST NOT 通过重复调用 adopt 写接口来读取状态——对原本未采纳的任务那会产生真实写副作用
 * (spec「中置信度 MUST 要求人工确认」会被这种读法绕过)。`readAdoption` 只做纯读,不发任何请求。
 */

import { ApiError } from '@minsheng/api-client'
import { request } from '../../../request'
import type { RequestOptions } from '../../../request'
import type { aicore } from '@minsheng/api-client'

/** 契约类型别名(唯一来源 `@minsheng/api-client` 根入口转出的 OpenAPI 生成物) */
export type OcrDocType = aicore.components['schemas']['DocType']
export type OcrScene = aicore.components['schemas']['OcrScene']
export type OcrField = aicore.components['schemas']['OcrField']
export type OcrResult = aicore.components['schemas']['OcrResult']
export type OcrTask = aicore.components['schemas']['TaskResult']
export type OcrTaskStatus = aicore.components['schemas']['TaskStatus']
export type OcrSubmitBody = aicore.components['schemas']['OcrRequest']
export type OcrUploadRequestBody = aicore.components['schemas']['OcrUploadRequest']
export type OcrUploadTicket = aicore.components['schemas']['OcrUploadTicket']
export type OcrAdoptResult = aicore.components['schemas']['OcrAdoptResult']
export type OcrCorrectionRequest = aicore.components['schemas']['CorrectionRequest']
export type OcrCorrectionResult = aicore.components['schemas']['CorrectionResult']

/** 契约 path(与 `docs/02` §九 一一对应;任务号只拼进 path,不改 path 形态) */
export const OCR_SUBMIT_PATH = '/aicore/ocr'
export const OCR_UPLOAD_PATH = '/aicore/ocr/uploads'
export const ocrTaskPath = (taskId: string): string => `/aicore/tasks/${taskId}`
export const ocrAdoptPath = (taskId: string): string => `/aicore/ocr/tasks/${taskId}/adopt`
export const ocrCorrectionsPath = (taskId: string): string =>
  `/aicore/ocr/tasks/${taskId}/corrections`

/** 契约 `TaskAccepted.taskId` 的 pattern(`task_` + 创建月 `YYYYMM` + UUID hex,总长恒 32) */
export const TASK_ID_PATTERN = /^task_[0-9]{6}[0-9a-f]{21}$/

/** 商户端证照预审的场景(契约 `OcrScene` 有值,不由页面发明枚举) */
export const OCR_SCENE: OcrScene = 'MERCHANT_ONBOARDING'

/** 缺省证照类型:营业执照是商户最常上传的一类 */
export const DEFAULT_DOC_TYPE: OcrDocType = 'BUSINESS_LICENSE'

/** 请求注入点:生产用统一请求层,单测可注入假函数 */
export type OcrRequestFn = <T>(path: string, options?: RequestOptions) => Promise<T>

/** 直传注入点:生产把字节传到签发地址,单测注入假上传 */
export type OcrUploader = (ticket: OcrUploadTicket, filePath: string) => Promise<void>

/** 取数依赖:请求与直传各一个注入点 */
export interface OcrDataDeps {
  readonly request?: OcrRequestFn
  readonly upload?: OcrUploader
}

const resolveRequest = (deps: OcrDataDeps): OcrRequestFn => deps.request ?? request
const resolveUploader = (deps: OcrDataDeps): OcrUploader => deps.upload ?? uploadCertificateFile

/* ────────────────────────── 直传签发:文件名清洗与图片选择 ────────────────────────── */

/**
 * 已选证照:只持有本地临时路径与清洗后的展示名。
 * 对象键不在这里派生——它只能来自 `POST /aicore/ocr/uploads` 的签发结果。
 */
export interface OcrPickedImage {
  readonly fileName: string
  /** 本地临时文件路径(直传时原样交给 `uni.uploadFile`) */
  readonly filePath: string
}

/** 清洗后文件名的最大长度(含扩展名);契约 `OcrUploadRequest.fileName` 上限 255,这里更保守 */
export const MAX_FILE_NAME_LENGTH = 80

/** 对象键只接受字母 / 数字 / `.` / `_` / `-`,其余字符替换为 `_` */
const ALLOWED_FILE_NAME_CHAR = /[^A-Za-z0-9._-]/g

/** 路径分隔符(Windows 反斜杠与 POSIX 斜杠都按目录分隔处理) */
const PATH_SEPARATOR = /[\\/]/

/** 空文件名 / 全部被清洗掉时的兜底名 */
const FALLBACK_FILE_NAME = 'image'

/**
 * 把用户选择的文件名清洗成可安全拼进对象键的一段:
 * 取路径最后一段 → 去前导点 → 白名单过滤 → 压缩连续点 → 去尾部点 → 限长。
 * 用户选择是不可信输入,直接拼接会把 `../`、`\`、控制字符带进请求体。
 */
export const sanitizeFileName = (fileName: string): string => {
  const segments = fileName.split(PATH_SEPARATOR)
  const baseName = segments[segments.length - 1] ?? ''
  const sanitized = baseName
    .replace(/^\.+/, '')
    .replace(ALLOWED_FILE_NAME_CHAR, '_')
    .replace(/\.{2,}/g, '.')
  const trimmed = sanitized.replace(/\.+$/, '')
  if (trimmed === '') return FALLBACK_FILE_NAME
  return truncateFileName(trimmed)
}

/** 限长但保留扩展名:超长时截基名,不把 `.jpg` 截掉 */
const truncateFileName = (fileName: string): string => {
  if (fileName.length <= MAX_FILE_NAME_LENGTH) return fileName
  const lastDot = fileName.lastIndexOf('.')
  const extension = lastDot > 0 && fileName.length - lastDot <= 10 ? fileName.slice(lastDot) : ''
  const baseLength = MAX_FILE_NAME_LENGTH - extension.length
  const base = fileName.slice(0, Math.max(baseLength, 1)).replace(/\.+$/, '')
  return `${base === '' ? FALLBACK_FILE_NAME : base}${extension}`
}

/** 从本地临时路径取展示用文件名(取最后一段);空路径回落兜底名 */
const fileNameOfPath = (path: string): string => {
  const segments = path.split(PATH_SEPARATOR)
  const last = segments[segments.length - 1] ?? ''
  return last === '' ? FALLBACK_FILE_NAME : last
}

/**
 * 调起小程序图片选择(相机 / 相册)。
 *
 * 用户取消、运行时无该能力、或选择结果里没有可用临时路径时返回 `null`——没有可直传的字节
 * 就不产生「已选图片」,更不伪造对象键;取消也不当作错误弹给用户。
 * 选择结果里的 `name` 在部分端不存在,回落到临时路径的最后一段。
 */
export const pickCertificateImage = async (): Promise<OcrPickedImage | null> => {
  const picked = await new Promise<UniNamespace.ChooseImageSuccessCallbackResult | null>(
    (resolve) => {
      uni.chooseImage({
        count: 1,
        sizeType: ['compressed'],
        sourceType: ['camera', 'album'],
        success: (value) => resolve(value),
        fail: () => resolve(null),
      })
    },
  )
  if (picked === null) return null

  const candidates = Array.isArray(picked.tempFiles) ? picked.tempFiles : [picked.tempFiles]
  const first = candidates[0] as { path?: unknown; name?: unknown } | undefined
  const filePath = typeof first?.path === 'string' ? first.path : ''
  if (filePath === '') return null
  const chosenName =
    typeof first?.name === 'string' && first.name !== '' ? first.name : fileNameOfPath(filePath)
  return { fileName: sanitizeFileName(chosenName), filePath }
}

/* ────────────────────────── 请求原语(全部经统一请求层) ────────────────────────── */

/**
 * 把图片字节直传到签发地址。生产实现走小程序 `uni.uploadFile`;
 * 失败归一成网络档 `ApiError`,文案由 `describeRequestError` 统一给出。
 */
export const uploadCertificateFile: OcrUploader = (ticket, filePath) =>
  new Promise<void>((resolve, reject) => {
    uni.uploadFile({
      url: ticket.uploadUrl,
      filePath,
      name: 'file',
      success: () => resolve(),
      fail: () =>
        reject(new ApiError('证照图片上传失败，请检查网络后重试', { kind: 'network' })),
    })
  })

/**
 * 校验签发结果:对象键与上传地址缺一不可。
 *
 * 缺对象键时抛 `ApiError` 而**不**回落任何占位值——spec「未取到对象键不提交」要求
 * 这种情况停在「不可提交」,绝不能拿自造的对象键去起 OCR 任务。
 */
export const readUploadTicket = (payload: unknown): OcrUploadTicket => {
  const record = (typeof payload === 'object' && payload !== null ? payload : {}) as {
    imageKey?: unknown
    uploadUrl?: unknown
  }
  const imageKey = typeof record.imageKey === 'string' ? record.imageKey.trim() : ''
  const uploadUrl = typeof record.uploadUrl === 'string' ? record.uploadUrl.trim() : ''
  if (imageKey === '') {
    throw new ApiError('未取到证照对象键，请重新上传后再提交', { kind: 'business' })
  }
  if (uploadUrl === '') {
    throw new ApiError('上传签发结果缺少直传地址，请重试', { kind: 'business' })
  }
  return { imageKey, uploadUrl }
}

/**
 * 申请直传凭证(`POST /aicore/ocr/uploads`)。
 *
 * 请求体只给 `fileName`(契约里 `docType` 是可选项):对象键与扩展名由服务端按文件名生成,
 * 这样用户在签发之后改选证照类型也不会让对象键与提交场景不一致。
 */
export const requestOcrUploadTicket = async (
  fileName: string,
  deps: OcrDataDeps = {},
): Promise<OcrUploadTicket> => {
  const body: OcrUploadRequestBody = { fileName }
  const payload = await resolveRequest(deps)<unknown>(OCR_UPLOAD_PATH, { method: 'POST', body })
  return readUploadTicket(payload)
}

/**
 * 取签发凭证并完成直传,返回可用于 `POST /aicore/ocr` 的对象键。
 *
 * 任一步失败都向上抛:**没有对象键就没有可提交的东西**,调用方据此保持「不可提交」。
 */
export const uploadCertificate = async (
  image: OcrPickedImage,
  deps: OcrDataDeps = {},
): Promise<OcrUploadTicket> => {
  const ticket = await requestOcrUploadTicket(image.fileName, deps)
  await resolveUploader(deps)(ticket, image.filePath)
  return ticket
}

/** 采纳/确认的**写入**:人点击后把结论落服务端(幂等:重复采纳返回既有结论,不重复落库) */
export const adoptOcrTask = async (
  taskId: string,
  deps: OcrDataDeps = {},
): Promise<OcrAdoptResult> =>
  resolveRequest(deps)<OcrAdoptResult>(ocrAdoptPath(taskId), { method: 'POST' })

/** 采纳结论(只读面):`adopted` 为真时 `adoptedAt` 才有意义 */
export interface OcrAdoptionConclusion {
  readonly adopted: boolean
  readonly adoptedAt: string | null
}

/**
 * 从 `TaskResult` 读采纳结论——**纯函数,不发任何请求**。
 *
 * 只读面就是 `GET /aicore/tasks/{taskId}` 的可选字段 `adopted` / `adoptedAt`(契约 1.10)。
 * 两字段缺省(未采纳 / 非 OCR 任务)一律按未采纳呈现:没有 `adopted === true` 就不显示「已采纳」,
 * 更不能为了「读状态」去重复调 adopt 写接口(那会给未采纳的任务落一次真实写入,
 * 绕过 spec「中置信度 MUST 要求人工确认」)。
 */
export const readAdoption = (task: OcrTask): OcrAdoptionConclusion => {
  const adopted = task.adopted === true
  return {
    adopted,
    adoptedAt: adopted && typeof task.adoptedAt === 'string' ? task.adoptedAt : null,
  }
}

/** 受理结果:页面只需要任务号(契约 `TaskAccepted.status` 固定 `PROCESSING`) */
export interface OcrAcceptedTask {
  readonly taskId: string
}

/**
 * 从受理载荷取任务号并按契约 pattern 校验。
 *
 * 缺任务号 / 形态不合法时抛 `ApiError`,文案经 `describeRequestError` 原样展示,
 * 不在页面另造一套错误文案。
 */
export const readAcceptedTaskId = (payload: unknown): string => {
  const record = (typeof payload === 'object' && payload !== null ? payload : {}) as {
    taskId?: unknown
  }
  const taskId = typeof record.taskId === 'string' ? record.taskId : ''
  if (!TASK_ID_PATTERN.test(taskId)) {
    throw new ApiError('OCR 受理结果缺少合法任务号，请重试', { kind: 'business' })
  }
  return taskId
}

/**
 * 提交 OCR 任务(口径 P-03:202 为权威成功码,同时容忍 Apifox 产物的 200;
 * 两者的判定都在统一请求层的 2xx 分支,本函数只校验受理载荷本体的 `taskId`)。
 */
export const submitOcrTask = async (
  body: OcrSubmitBody,
  deps: OcrDataDeps = {},
): Promise<OcrAcceptedTask> => {
  const payload = await resolveRequest(deps)<unknown>(OCR_SUBMIT_PATH, { method: 'POST', body })
  return { taskId: readAcceptedTaskId(payload) }
}

/** 查询一次 OCR 任务状态(每次只取一次,轮询节奏由 `use-ocr.ts` 控制) */
export const fetchOcrTask = async (taskId: string, deps: OcrDataDeps = {}): Promise<OcrTask> =>
  resolveRequest(deps)<OcrTask>(ocrTaskPath(taskId), { method: 'GET' })

/**
 * 提交字段级人工纠错(仅由人显式点击触发;contract 要求一行一字段、未改动字段不提交)。
 * `aiValue` / `confidence` 由服务端从任务结果回填,调用方不传。
 */
export const submitOcrCorrections = async (
  taskId: string,
  fields: readonly OcrCorrectionRequest['fields'][number][],
  deps: OcrDataDeps = {},
): Promise<OcrCorrectionResult> => {
  if (fields.length === 0) {
    throw new ApiError('没有改动的字段，无需提交纠错', { kind: 'business' })
  }
  const body: OcrCorrectionRequest = { fields: [...fields] }
  return resolveRequest(deps)<OcrCorrectionResult>(ocrCorrectionsPath(taskId), {
    method: 'POST',
    body,
  })
}

/**
 * 取 OCR 识别结果:契约 `TaskResult.result` 是四种任务结果的联合
 * (OCR / 视觉审核 / 后厨 / 风险预测),生成物未按 `type` 做判别联合,
 * 故用形状判据收窄(OCR 结果必有 `fields` 与 `matchResult`)。非 OCR 任务返回 `undefined`。
 */
export const asOcrResult = (task: OcrTask): OcrResult | undefined => {
  if (task.type !== 'OCR') return undefined
  const result = task.result
  if (result === undefined) return undefined
  if ('fields' in result && 'matchResult' in result) return result as OcrResult
  return undefined
}
