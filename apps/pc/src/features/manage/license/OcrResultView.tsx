/**
 * 证照 OCR 结果区(openspec 变更 add-manage-backoffice-pages · 任务 3.1 / 3.2;spec
 * Requirement「证照上传与 OCR 结果」;design.md D5 / D7)。
 *
 * 纯展示件:只按 `useOcrFlow` 给出的阶段渲染,不发请求、不读路由、不持业务状态。
 *
 * 三态停止与出口(3.1):
 * - polling:展示「识别中」与已查询次数(上限来自 `OCR_POLL_MAX_ATTEMPTS`),不再提供提交入口;
 * - timeout:展示「识别超时」+「重新查询」,入口调用 `onRetry`(同一任务重查,不是新任务);
 * - failed:展示失败原因 + 重试入口(查询失败给「重新查询」,创建 / 任务失败给「重新提交」);
 * - succeeded:展示字段 / 置信度 / 核验结论,不再轮询。
 *
 * 低置信判定(3.2):判定一律经 `requiresManualReview`(阈值常量只来自 `ocr.ts`),
 * 命中时只出现「需人工复核」,**不出现「已通过」**;只有全部字段达标且服务端未标记时
 * 才展示「已通过」。低置信字段逐行加「低置信」标注,便于人工核对具体是哪一行。
 */
import type { CSSProperties } from 'react'
import { designTokens } from '@minsheng/ui'
import type { CertificateOcrTask } from './data'
import type { OcrFlowPhase, OcrRetryMode } from './useOcrFlow'
import {
  asOcrResult,
  formatConfidence,
  isLowConfidence,
  LOW_CONFIDENCE_THRESHOLD,
  OCR_POLL_MAX_ATTEMPTS,
  requiresManualReview,
} from './ocr'

export interface OcrResultViewProps {
  readonly phase: OcrFlowPhase
  readonly task: CertificateOcrTask | null
  readonly reason: string | null
  readonly attempts: number
  readonly retryMode: OcrRetryMode | null
  readonly onRetry: () => void
}

const ROOT_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['3'],
  padding: designTokens.space['4'],
  border: `1px solid ${designTokens.color.border}`,
  borderRadius: designTokens.radius.md,
  background: designTokens.color.bgContainer,
}

const TITLE_STYLE: CSSProperties = {
  margin: 0,
  fontSize: designTokens.fontSize.lg,
  fontWeight: 600,
  color: designTokens.color.text,
}

const HINT_STYLE: CSSProperties = {
  margin: 0,
  fontSize: designTokens.fontSize.md,
  color: designTokens.color.textSecondary,
}

const STATUS_ROW_STYLE: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: designTokens.space['2'],
  margin: 0,
  fontSize: designTokens.fontSize.md,
  color: designTokens.color.text,
}

const PASSED_VERDICT_STYLE: CSSProperties = {
  paddingInline: designTokens.space['2'],
  paddingBlock: designTokens.space['1'],
  borderRadius: designTokens.radius.sm,
  background: designTokens.color.successBg,
  color: designTokens.color.success,
  fontWeight: 600,
}

const REVIEW_VERDICT_STYLE: CSSProperties = {
  ...PASSED_VERDICT_STYLE,
  background: designTokens.color.warningBg,
  color: designTokens.color.warning,
}

const ERROR_VERDICT_STYLE: CSSProperties = {
  ...PASSED_VERDICT_STYLE,
  background: designTokens.color.errorBg,
  color: designTokens.color.error,
}

const SECTION_TITLE_STYLE: CSSProperties = {
  margin: 0,
  fontSize: designTokens.fontSize.md,
  fontWeight: 600,
  color: designTokens.color.text,
}

const TABLE_STYLE: CSSProperties = {
  width: '100%',
  borderCollapse: 'collapse',
  fontSize: designTokens.fontSize.md,
}

const CELL_STYLE: CSSProperties = {
  paddingBlock: designTokens.space['2'],
  paddingInline: designTokens.space['2'],
  borderBottom: `1px solid ${designTokens.color.divider}`,
  textAlign: 'left',
  color: designTokens.color.text,
}

const HEADER_CELL_STYLE: CSSProperties = {
  ...CELL_STYLE,
  color: designTokens.color.textTertiary,
  fontWeight: 500,
}

const LOW_BADGE_STYLE: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  paddingInline: designTokens.space['1'],
  borderRadius: designTokens.radius.sm,
  background: designTokens.color.warningBg,
  color: designTokens.color.warning,
  fontSize: designTokens.fontSize.xs,
  whiteSpace: 'nowrap',
}

const LIST_STYLE: CSSProperties = {
  margin: 0,
  paddingInlineStart: designTokens.space['5'],
  color: designTokens.color.textSecondary,
  fontSize: designTokens.fontSize.md,
}

const ACTION_STYLE: CSSProperties = {
  alignSelf: 'flex-start',
  paddingInline: designTokens.space['4'],
  paddingBlock: designTokens.space['2'],
  border: `1px solid ${designTokens.color.primary}`,
  borderRadius: designTokens.radius.sm,
  background: designTokens.color.bgContainer,
  color: designTokens.color.primary,
  fontSize: designTokens.fontSize.md,
  cursor: 'pointer',
}

/** 状态标题与说明的固定文案:spec 只定「提示人工复核 / 失败原因 / 重试入口」,其余为界面提示语 */
const IDLE_HINT = '尚未提交 OCR 任务；选择证照图像并开始预审后，这里显示识别字段与置信度。'
const SUBMITTING_HINT = '正在创建 OCR 任务…'
const POLLING_PREFIX = '识别中…已查询'
const TIMEOUT_TITLE = '识别超时'
const TIMEOUT_DESCRIPTION = `已查询 ${OCR_POLL_MAX_ATTEMPTS} 次仍未返回结果，已停止轮询。`
const FAILED_TITLE = '识别失败'
const MANUAL_REVIEW_TITLE = '需人工复核'
const PASSED_TITLE = '已通过'
const EMPTY_RESULT_HINT = '任务已完成，但未返回可展示的识别字段。'

/** 阈值展示:由常量派生,页面不写死 80 这个字面量 */
const THRESHOLD_TEXT = `${(LOW_CONFIDENCE_THRESHOLD * 100).toFixed(1)}%`

/** 终态成功但无结果时的兜底:没有识别依据就不能判通过(requiresManualReview 已按此返回 true) */
function ResultFields({ task }: { task: CertificateOcrTask }) {
  const result = asOcrResult(task)

  if (result === undefined) {
    return <p style={HINT_STYLE}>{EMPTY_RESULT_HINT}</p>
  }

  return (
    <>
      <table style={TABLE_STYLE} data-testid="ocr-fields">
        <caption style={SECTION_TITLE_STYLE}>识别字段</caption>
        <thead>
          <tr>
            <th scope="col" style={HEADER_CELL_STYLE}>
              字段
            </th>
            <th scope="col" style={HEADER_CELL_STYLE}>
              识别值
            </th>
            <th scope="col" style={HEADER_CELL_STYLE}>
              置信度
            </th>
            <th scope="col" style={HEADER_CELL_STYLE}>
              判定
            </th>
          </tr>
        </thead>
        <tbody>
          {result.fields.map((field) => {
            const low = isLowConfidence(field.confidence)
            return (
              <tr key={field.fieldName} data-low-confidence={low ? 'true' : undefined}>
                <th scope="row" style={CELL_STYLE}>
                  {field.fieldName}
                </th>
                <td style={CELL_STYLE}>{field.value}</td>
                <td style={CELL_STYLE}>{formatConfidence(field.confidence)}</td>
                <td style={CELL_STYLE}>{low ? <span style={LOW_BADGE_STYLE}>低置信</span> : null}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <p style={HINT_STYLE}>
        <span style={SECTION_TITLE_STYLE}>核验结论：</span>
        {result.matchResult.summary}
      </p>
      {result.matchResult.suggestions !== undefined && result.matchResult.suggestions.length > 0 ? (
        <ul style={LIST_STYLE}>
          {result.matchResult.suggestions.map((suggestion) => (
            <li key={suggestion}>{suggestion}</li>
          ))}
        </ul>
      ) : null}
    </>
  )
}

/** 成功 / 转人工终态:先判低置信,再决定「需人工复核」或「已通过」 */
function SucceededBody({ task }: { task: CertificateOcrTask }) {
  const manual = requiresManualReview(task)

  return (
    <>
      {manual ? (
        <>
          <p style={STATUS_ROW_STYLE}>
            <strong style={REVIEW_VERDICT_STYLE} data-testid="ocr-verdict">
              {MANUAL_REVIEW_TITLE}
            </strong>
            <span>
              识别置信度低于 {THRESHOLD_TEXT}（或服务端标记需人工复核）；AI 结果仅作预审，
              请人工核对下列字段后再决定是否通过。
            </span>
          </p>
        </>
      ) : (
        <p style={STATUS_ROW_STYLE}>
          <strong style={PASSED_VERDICT_STYLE} data-testid="ocr-verdict">
            {PASSED_TITLE}
          </strong>
          <span>识别置信度均不低于 {THRESHOLD_TEXT}，且服务端未标记需人工复核。</span>
        </p>
      )}
      <ResultFields task={task} />
    </>
  )
}

export function OcrResultView({
  phase,
  task,
  reason,
  attempts,
  retryMode,
  onRetry,
}: OcrResultViewProps) {
  return (
    <section aria-label="OCR 结果" data-testid="ocr-result" style={ROOT_STYLE}>
      <h2 style={TITLE_STYLE}>OCR 结果</h2>
      {phase === 'idle' ? <p style={HINT_STYLE}>{IDLE_HINT}</p> : null}
      {phase === 'submitting' ? <p style={HINT_STYLE}>{SUBMITTING_HINT}</p> : null}
      {phase === 'polling' ? (
        <p style={HINT_STYLE} data-testid="ocr-polling">
          {POLLING_PREFIX}
          {Math.min(attempts + 1, OCR_POLL_MAX_ATTEMPTS)} / {OCR_POLL_MAX_ATTEMPTS} 次
        </p>
      ) : null}
      {phase === 'timeout' ? (
        <>
          <p style={STATUS_ROW_STYLE}>
            <strong style={ERROR_VERDICT_STYLE} data-testid="ocr-verdict">
              {TIMEOUT_TITLE}
            </strong>
            <span>{TIMEOUT_DESCRIPTION}</span>
          </p>
          <button type="button" style={ACTION_STYLE} onClick={onRetry}>
            重新查询
          </button>
        </>
      ) : null}
      {phase === 'failed' ? (
        <>
          <p style={STATUS_ROW_STYLE}>
            <strong style={ERROR_VERDICT_STYLE} data-testid="ocr-verdict">
              {FAILED_TITLE}
            </strong>
            <span>{reason ?? '未返回失败原因'}</span>
          </p>
          <button type="button" style={ACTION_STYLE} onClick={onRetry}>
            {retryMode === 'poll' ? '重新查询' : '重新提交'}
          </button>
        </>
      ) : null}
      {phase === 'succeeded' && task !== null ? <SucceededBody task={task} /> : null}
    </section>
  )
}

export default OcrResultView