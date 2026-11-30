/**
 * P-08 证照上传页的数据面(任务 2.9;R8:逻辑全部落在 `.ts`,`.vue` 只做装配)。
 *
 * 三条契约口径(出处 `apps/miniprogram/docs/02-页面接口映射.md` §九 与
 * `services/aicore/docs/openapi.yaml`):
 * - 提交:`POST /aicore/ocr`,请求体 = `OcrRequest`(`imageKey` / `docType` / 可选 `scene`),
 *   成功受理返回 `TaskAccepted`(`taskId` + 固定 `PROCESSING`);
 * - 轮询:`GET /aicore/tasks/{taskId}`,返回 `TaskResult`(`status` 枚举
 *   `PROCESSING` / `SUCCEEDED` / `FAILED` / `MANUAL_REVIEW`,`result` 为 `OcrResult`);
 * - 人工纠错(仅低置信结果、且必须由人显式触发):`POST /aicore/ocr/tasks/{taskId}/corrections`。
 *
 * 口径 P-03(OCR 成功码):契约 `POST /aicore/ocr` 的成功档是 **202**(权威口径),
 * 仓库内 Apifox 产物仍写 `200`。统一请求层 `packages/api-client` 的 `unwrap` 按
 * 「任何 2xx + 信封 code=0」判成功,故 202 与 200 都会被接受并进入轮询;本层**不重复**
 * 实现 HTTP 状态判定,只校验受理载荷里的 `taskId` 形状(契约 `pattern`,总长恒 32)。
 *
 * 图像上传的契约缺口(记入 NEEDS):仓内没有 OSS 直传签名端点,`OcrRequest.imageKey`
 * 在真实链路里应由「前端 OSS 直传后回传的对象键」,本页按 PC 端同一处置(经营端 M-04)
 * 用**占位对象键**跑通「选择图片 → 提交 OCR 任务」主链路:不臆造上传地址、不改
 * `OcrRequest` 形状。接入真实上传端点后只需替换 `certificateImageKey` 一处。
 */

import { ApiError } from '@minsheng/api-client'
import { request } from '../../../request'
import type { RequestOptions } from '../../../request'
import type { aicore } from '@minsheng/api-client/src/generated'

/** 契约类型别名(唯一来源 `@minsheng/api-client/src/generated` 的 OpenAPI 生成物) */
export type OcrDocType = aicore.components['schemas']['DocType']
export type OcrScene = aicore.components['schemas']['OcrScene']
export type OcrField = aicore.components['schemas']['OcrField']
export type OcrResult = aicore.components['schemas']['OcrResult']
export type OcrTask = aicore.components['schemas']['TaskResult']
export type OcrTaskStatus = aicore.components['schemas']['TaskStatus']
export type OcrSubmitBody = aicore.components['schemas']['OcrRequest']
export type OcrCorrectionRequest = aicore.components['schemas']['CorrectionRequest']
export type OcrCorrectionResult = aicore.components['schemas']['CorrectionResult']

/** 契约 path(与 `docs/02` §九 一一对应;任务号只拼进 path,不改 path 形态) */
export const OCR_SUBMIT_PATH = '/aicore/ocr'
export const ocrTaskPath = (taskId: string): string => `/aicore/tasks/${taskId}`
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

/** 取数依赖:只暴露一个可注入的 `request` */
export interface OcrDataDeps {
  readonly request?: OcrRequestFn
}

const resolveRequest = (deps: OcrDataDeps): OcrRequestFn => deps.request ?? request

/* ────────────────────────── 对象键占位(真实 OSS 直传端点缺失) ────────────────────────── */

/**
 * 已选证照:只持有展示名与占位对象键,不把图片字节挂在状态里。
 */
export interface OcrPickedImage {
  readonly fileName: string
  /** 提交给 `POST /aicore/ocr` 的 `imageKey`(清洗后的占位值,见文件头缺口说明) */
  readonly imageKey: string
}

/** 占位对象键前缀:沿用契约示例形状 `cert/oss/…` */
const PLACEHOLDER_IMAGE_KEY_PREFIX = 'cert/oss/'

/** 清洗后文件名的最大长度(含扩展名);占位对象键因此不超过 9 + 80 = 89 字符 */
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

/** 由选择到的文件名派生占位对象键(接入真实 OSS 上传后替换本函数) */
export const certificateImageKey = (fileName: string): string =>
  `${PLACEHOLDER_IMAGE_KEY_PREFIX}${sanitizeFileName(fileName)}`

/** 从本地临时路径取展示用文件名(取最后一段);空路径回落兜底名 */
const fileNameOfPath = (path: string): string => {
  const segments = path.split(PATH_SEPARATOR)
  const last = segments[segments.length - 1] ?? ''
  return last === '' ? FALLBACK_FILE_NAME : last
}

/**
 * 调起小程序图片选择(相机 / 相册)。
 *
 * 用户取消或运行时无该能力时返回 `null`——不伪造对象键,也不把取消当错误弹给用户。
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
  const path = typeof first?.path === 'string' ? first.path : ''
  const chosenName =
    typeof first?.name === 'string' && first.name !== '' ? first.name : fileNameOfPath(path)
  return { fileName: sanitizeFileName(chosenName), imageKey: certificateImageKey(chosenName) }
}

/* ────────────────────────── 请求原语(全部经统一请求层) ────────────────────────── */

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
