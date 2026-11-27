/**
 * 证照 OCR 的置信度与轮询口径(openspec 变更 add-manage-backoffice-pages · 任务 3.1 / 3.2;
 * design.md D5 / D7;spec Requirement「证照上传与 OCR 结果」)。
 *
 * 本文件只放**纯函数与具名常量**,不放 React、不发请求,便于页面、轮询 hook 与测试共用同一份口径:
 * - `LOW_CONFIDENCE_THRESHOLD`:低置信阈值,取自 design.md D7 父 agent 裁决(0~1 归一);
 * - `OCR_POLL_INTERVAL_MS` / `OCR_POLL_MAX_ATTEMPTS`:固定间隔 2s、上限 15 次(约 30s 判超时),
 *   取自 design.md D7 父 agent 裁决;
 * - `isLowConfidence` / `requiresManualReview`:低置信判定的唯一实现——阈值比较只在这里写一次,
 *   页面与测试都引用它,不硬编码字面量;
 * - `asOcrResult`:契约 `TaskResult.result` 是四种任务结果的联合,按 OCR 的形状收窄,
 *   不收窄就只能靠断言强转(生成物没有把 `type` 与 `result` 做成判别联合)。
 *
 * 口径来源与缺口:
 * - 阈值 0.8 是 design.md D7 的裁决值;`docs/requirements/29-AI能力中心需求.md` §阈值 给的是
 *   视觉审核的三档(高≥0.9 / 中0.7~0.9 / 低<0.7),与本裁决不同,本组按 D7 执行(记入 DEVIATION);
 * - 「需人工复核」文案取自 spec「低置信结果 MUST 提示人工复核」,不另造通过/不通过判定;
 *   AI 只出预审结果,人工核验兜底是产品口径(`docs/_source/产品设计文档.md` §5.12.1.2)。
 */
import type {
  CertificateOcrField,
  CertificateOcrRequest,
  CertificateOcrResult,
  CertificateOcrTask,
} from './data'

/**
 * 低置信阈值(design.md D7 裁决:0.8,0~1 归一)。
 *
 * 语义:`confidence < LOW_CONFIDENCE_THRESHOLD` 即低置信。恰好等于阈值**不算**低置信
 * (边界样本由 `ocr.test.ts` 固定住),避免把「刚刚达标」误判为需复核。
 */
export const LOW_CONFIDENCE_THRESHOLD = 0.8

/** OCR 任务轮询间隔(design.md D7 裁决:固定 2s) */
export const OCR_POLL_INTERVAL_MS = 2_000

/** OCR 任务轮询上限次数(design.md D7 裁决:15 次,约 30s 判超时;到次数即停止,不无限轮询) */
export const OCR_POLL_MAX_ATTEMPTS = 15

/** 证照类型(契约 `DocType`),表单选项与请求体共用同一个类型,不另写 DTO */
export type CertificateDocType = CertificateOcrRequest['docType']

/**
 * 单字段是否低置信:低于阈值即需人工复核。
 * 阈值比较只在本函数内出现,页面与测试 MUST 引用本函数 / 常量。
 */
export function isLowConfidence(confidence: number): boolean {
  return confidence < LOW_CONFIDENCE_THRESHOLD
}

/**
 * 取 OCR 识别结果(仅在确实是 OCR 结果时返回)。
 *
 * `TaskResult.result` 是 OCR / 视觉审核 / 后厨 / 风险预测四种结果的联合,生成物没有按
 * `type` 做判别,故用形状判据收窄:OCR 结果必有 `fields` 与 `matchResult`。
 */
export function asOcrResult(task: CertificateOcrTask): CertificateOcrResult | undefined {
  const result = task.result
  if (result === undefined) return undefined
  if (task.type !== 'OCR') return undefined
  if ('fields' in result && 'matchResult' in result) return result as CertificateOcrResult
  return undefined
}

/** 识别结果里低于阈值的字段(渲染层据此逐字段标注;空数组表示无低置信字段) */
export function lowConfidenceFields(
  result: CertificateOcrResult | undefined,
): readonly CertificateOcrField[] {
  return result === undefined ? [] : result.fields.filter((field) => isLowConfidence(field.confidence))
}

/**
 * 结果是否需要人工复核(design.md D7 / spec「低置信提示复核」)。
 *
 * 四条触发路径,任一条成立即需复核:
 * 1. 任务状态 `MANUAL_REVIEW`(服务端已转人工);
 * 2. 结果显式 `needsManualReview === true`(服务端置信度分级结论);
 * 3. 存在单字段置信度低于阈值(前端兜底:服务端漏标也不能自动判定通过);
 * 4. 任务终态但没有可展示的 OCR 结果(无依据就不能判通过)。
 *
 * `PROCESSING` / `FAILED` 不是「需复核」而是「未完成 / 失败」,由调用方按状态分支,
 * 故这里对这两种状态返回 false,避免把失败态渲染成复核态。
 */
export function requiresManualReview(task: CertificateOcrTask): boolean {
  if (task.status === 'PROCESSING' || task.status === 'FAILED') return false
  if (task.status === 'MANUAL_REVIEW') return true

  const result = asOcrResult(task)
  if (result === undefined) return true
  if (result.needsManualReview === true) return true
  return result.fields.some((field) => isLowConfidence(field.confidence))
}

/**
 * OCR 任务失败原因:优先用契约给出的异步业务码(生成物 `TaskResult.errorCode`)。
 *
 * 契约未定义错误码 → 中文文案的映射表,故这里只做机械拼接,不自拟业务解释;
 * 服务端经 `request()` 抛出的 `ApiError.message` 才直接作为失败原因展示。
 */
export function ocrTaskFailureReason(task: CertificateOcrTask): string {
  return task.errorCode === undefined
    ? 'OCR 任务失败(未返回错误码)'
    : `OCR 任务失败(错误码 ${task.errorCode})`
}

/** 置信度展示:百分比保留一位小数,避免 0.799 被四舍五入成看起来达标的 80% */
export function formatConfidence(confidence: number): string {
  return `${(confidence * 100).toFixed(1)}%`
}