/**
 * P-08 证照上传页的纯逻辑(任务 2.9;R8:逻辑在 `.ts`,`.vue` 只装配)。
 *
 * 本文件只放**纯函数与具名常量**,不发请求、不碰定时器,便于页面、控制器与单测共用同一份口径:
 *
 * - **置信度三档**:`confidence >= 0.9` → 可直接采纳;`0.6 <= confidence < 0.9` → 需确认;
 *   `confidence < 0.6` → 需纠错。**阈值待产品定档**:`services/aicore/docs/openapi.yaml`
 *   只声明每字段 `confidence`(0~1)与汇总 `needsManualReview`,**未定义 OCR 的分级阈值**
 *   (同文件 `POST /aicore/vision/reviews` 的 `高 ≥0.9 / 中 0.7~0.9 / 低 <0.7` 是**视觉审核**
 *   的口径,不是 OCR);故本页按父 agent 裁决默认值 0.9 / 0.6 实现,
 *   产品定档后只改这两个常量。
 * - **终态**:契约 `TaskStatus` 的 `SUCCEEDED` / `FAILED` / `MANUAL_REVIEW` 都是终态
 *   (`finishedAt` 的描述即「SUCCEEDED/FAILED/MANUAL_REVIEW 时」),进入终态后不再查询;
 *   `MANUAL_REVIEW` 是「服务端判定置信度不足、转人工」,按最低档「需纠错」呈现。
 * - **AI 只标记不决策(R-05/C8)**:本文件只产出「建议处理态 + 各档动作文案」,
 *   采纳 / 确认 / 纠错都必须由人显式触发;存在任何低置信字段时不得判为可直接采纳。
 * - **口径 P-42(已收口)**:AICORE 已补图片直传签发(`POST /aicore/ocr/uploads`)与采纳持久化
 *   (`POST /aicore/ocr/tasks/{taskId}/adopt`);本文件中的「处理态」仍只是画面状态,
 *   真正的写入在 `ocr-data.ts` 的 `uploadCertificate` / `adoptOcrTask`,由 `use-ocr.ts` 调起;
 *   采纳结论的**读取**只走 `GET /aicore/tasks/{taskId}` 的只读字段
 *   `TaskResult.adopted` / `adoptedAt`(`readAdoption`),MUST NOT 调 adopt 写接口去读状态。
 */

import type { OcrDocType, OcrField, OcrResult, OcrTask, OcrTaskStatus } from './ocr-data'
import { asOcrResult } from './ocr-data'

/* ────────────────────────── 置信度分档 ────────────────────────── */

/**
 * 可直接采纳的下界(含)。**阈值待产品定档**:契约未定义 OCR 分级阈值,
 * 暂取父 agent 裁决默认值 0.9(与视觉审核的「高」一致)。
 */
export const CONFIDENCE_DIRECT_MIN = 0.9

/**
 * 需确认的下界(含),低于它进入「需纠错」。**阈值待产品定档**:
 * 暂取父 agent 裁决默认值 0.6(不是视觉审核的 0.7)。
 */
export const CONFIDENCE_CONFIRM_MIN = 0.6

/** 三档处理态 */
export type OcrTier = 'direct' | 'confirm' | 'correct'

/**
 * 单字段置信度分档(边界含下界):
 * `>= 0.9` 可直接采纳 / `[0.6, 0.9)` 需确认 / `< 0.6` 需纠错。
 * 非有限数(缺字段、脏数据)按最低档处理:没有依据就不判「可直接采纳」。
 */
export const classifyConfidence = (confidence: number): OcrTier => {
  if (!Number.isFinite(confidence)) return 'correct'
  if (confidence >= CONFIDENCE_DIRECT_MIN) return 'direct'
  if (confidence >= CONFIDENCE_CONFIRM_MIN) return 'confirm'
  return 'correct'
}

/** 档位严重度:数值越大越需要人工介入(用于「取更严的一档」) */
const TIER_SEVERITY: Record<OcrTier, number> = { direct: 0, confirm: 1, correct: 2 }

/** 取两档中更严的一档 */
export const widerTier = (left: OcrTier, right: OcrTier): OcrTier =>
  TIER_SEVERITY[left] >= TIER_SEVERITY[right] ? left : right

/** 各档的文案与建议动作(三种处理态的唯一定义处) */
export interface OcrTierCopy {
  /** 处理态名称,spec 原文:可直接采纳 / 需确认 / 需纠错 */
  readonly label: string
  /** 为什么落在这一档、人该做什么 */
  readonly hint: string
  /** 该档唯一动作的按钮文案 */
  readonly action: string
}

export const OCR_TIER_COPY: Record<OcrTier, OcrTierCopy> = {
  direct: {
    label: '可直接采纳',
    hint: `最低字段置信度不低于 ${CONFIDENCE_DIRECT_MIN}，核对无误后可直接采纳`,
    action: '采纳结果',
  },
  confirm: {
    label: '需确认',
    hint: `最低字段置信度在 ${CONFIDENCE_CONFIRM_MIN}~${CONFIDENCE_DIRECT_MIN}，请逐项核对后确认`,
    action: '确认无误',
  },
  correct: {
    label: '需纠错',
    hint: `最低字段置信度低于 ${CONFIDENCE_CONFIRM_MIN}，请按证照原件更正后提交纠错`,
    action: '提交纠错',
  },
}

/* ────────────────────────── 任务终态 ────────────────────────── */

/**
 * OCR 任务轮询间隔。小程序侧契约与 design 未给数值,沿用 PC 端同一产品流程
 * (`add-manage-backoffice-pages` design D7)的裁决值:固定 2s。
 */
export const OCR_POLL_INTERVAL_MS = 2_000

/**
 * OCR 任务轮询上限次数(约 30s 判超时)。连续非终态到该次数即停止,
 * 不无限增长;来源同上(D7 的 15 次)。该节奏属页面策略、非契约字段,已记入交付 NEEDS。
 */
export const OCR_POLL_MAX_ATTEMPTS = 15

/** 任务终态:成功 / 失败 / 转人工(不可识别) */
export const TERMINAL_TASK_STATUSES: readonly OcrTaskStatus[] = [
  'SUCCEEDED',
  'FAILED',
  'MANUAL_REVIEW',
]

/** 是否终态:终态后 MUST 停止轮询(不再发起 `GET /aicore/tasks/{taskId}`) */
export const isTerminalStatus = (status: OcrTaskStatus): boolean =>
  TERMINAL_TASK_STATUSES.includes(status)

/* ────────────────────────── 结果 → 视图 ────────────────────────── */

/** 单字段展示行(值取契约脱敏输出,不改写) */
export interface OcrFieldRow {
  readonly fieldName: string
  readonly value: string
  readonly confidence: number
  readonly confidenceText: string
  readonly tier: OcrTier
}

/** 置信度展示:百分比保留一位小数,避免 0.799 被四舍五入成看起来达标的 80% */
export const formatConfidence = (confidence: number): string =>
  Number.isFinite(confidence) ? `${(confidence * 100).toFixed(1)}%` : '—'

/** 结果里最低的字段置信度;没有字段时返回 `null`(不是 0,不凭空造一个分数) */
export const minConfidence = (fields: readonly OcrField[]): number | null => {
  const [first, ...rest] = fields
  if (first === undefined) return null
  return rest.reduce((min, field) => (field.confidence < min ? field.confidence : min), first.confidence)
}

/**
 * 整单处理态:由**最低字段置信度**决定(最差字段不能被其它高置信字段掩盖),
 * 再叠加两条升档规则:
 * 1. 服务端 `needsManualReview === true` → 至少「需确认」(AI 已标记要人工看);
 * 2. 任务状态 `MANUAL_REVIEW` → 直接「需纠错」(服务端已判置信度不足);
 * 3. 没有可取字段 → 「需纠错」(没有依据就不判通过)。
 */
export const resolveTier = (
  fields: readonly OcrField[],
  needsManualReview: boolean | undefined,
  status: OcrTaskStatus,
): OcrTier => {
  if (status === 'MANUAL_REVIEW') return 'correct'
  const minimum = minConfidence(fields)
  let tier: OcrTier = minimum === null ? 'correct' : classifyConfidence(minimum)
  if (needsManualReview === true) tier = widerTier(tier, 'confirm')
  return tier
}

/** 契约字段 → 展示行(逐字段档位用于在结果里标注哪个字段需要人工看) */
export const toFieldRows = (fields: readonly OcrField[]): readonly OcrFieldRow[] =>
  fields.map((field) => ({
    fieldName: field.fieldName,
    value: field.value,
    confidence: field.confidence,
    confidenceText: formatConfidence(field.confidence),
    tier: classifyConfidence(field.confidence),
  }))

/** 结果区的完整视图模型:三档文案 + 字段行 + 契约给的人工核验提示 */
export interface OcrResultViewModel {
  readonly tier: OcrTier
  readonly tierLabel: string
  readonly tierHint: string
  readonly actionLabel: string
  readonly confidenceText: string
  readonly fields: readonly OcrFieldRow[]
  readonly matchSummary: string
  readonly suggestions: readonly string[]
}

/** 由终态任务构造结果视图(列表为空也给出「需纠错」而不是空白成功态) */
export const buildOcrResultViewModel = (task: OcrTask): OcrResultViewModel => {
  const result: OcrResult | undefined = asOcrResult(task)
  const fields = result?.fields ?? []
  const tier = resolveTier(fields, result?.needsManualReview, task.status)
  const copy = OCR_TIER_COPY[tier]
  const minimum = minConfidence(fields)
  return {
    tier,
    tierLabel: copy.label,
    tierHint: copy.hint,
    actionLabel: copy.action,
    confidenceText: minimum === null ? '—' : formatConfidence(minimum),
    fields: toFieldRows(fields),
    matchSummary: result?.matchResult.summary ?? '',
    suggestions: result?.matchResult.suggestions ?? [],
  }
}

/** 任务进入 `FAILED` 时的原因:机械拼接契约 `errorCode`,不自拟业务解释 */
export const ocrTaskFailureMessage = (task: OcrTask): string =>
  task.errorCode === undefined
    ? 'OCR 任务失败（服务端未返回错误码）'
    : `OCR 任务失败（错误码 ${task.errorCode}）`

/* ────────────────────────── 人工处理态(画面状态,不是网络状态) ────────────────────────── */

/** 人的处理结果:页面只记录人做过什么,不自动改变 */
export type OcrHandling = 'pending' | 'adopted' | 'confirmed' | 'corrected'

/** 处理完成后的说明文案;未处理时为空串 */
export const ocrHandlingText = (handling: OcrHandling): string => {
  switch (handling) {
    case 'adopted':
      return '已采纳（人工确认）'
    case 'confirmed':
      return '已确认（人工核对）'
    case 'corrected':
      return '已提交纠错，等待平台复核'
    default:
      return ''
  }
}

/** 证照类型选项(契约 `DocType` 的三个值;文案是展示名,不新增枚举值) */
export const DOC_TYPE_OPTIONS: readonly { readonly value: OcrDocType; readonly label: string }[] = [
  { value: 'BUSINESS_LICENSE', label: '营业执照' },
  { value: 'PERMIT', label: '许可证' },
  { value: 'INSPECTION_REPORT', label: '检测报告' },
]
