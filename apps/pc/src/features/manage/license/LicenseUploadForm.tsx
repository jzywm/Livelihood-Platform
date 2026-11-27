/**
 * 证照上传区(openspec 变更 add-manage-backoffice-pages · 任务 3.1;spec Requirement
 * 「证照上传与 OCR 结果」;design.md D5 / D7)。
 *
 * 纯展示件:表单值(证照类型 / 已选文件)由页面持有,本组件只渲染与回调,
 * 不做上传请求、不拼 URL、不读路由。
 *
 * 上传通道的事实(记入交付 NEEDS):
 * - `cred` / `aicore` 端点层没有 OSS 直传签名端点,`OcrRequest.imageKey` 在真实链路里应由
 *   「前端 OSS 直传后回传的对象键」提供;契约与端点层都没有这一步,故本组按父 agent 裁决
 *   跑通「选择文件 → 直接创建 OCR 任务」主链路:文件选择只回填 `imageKey`(占位对象键,
 *   由页面派生),图像字节不发往任何地址 —— 不臆造上传接口、不绕过端点层自拼 `request()`。
 * - 上传控件复用 `@minsheng/ui` 的 `Upload`(受控、无内建请求、失败可重试),失败原因与
 *   「重试」按钮由它按 item 状态渲染,不在本组件另写一套。
 * - 失败语义(W2 GAP 2):创建失败 / 查询失败 / 任务失败都落 error,条目不得显示成成功态;
 *   「重试」与结果区的重新查询 / 重新提交走同一条 `useOcrFlow.retry`。
 */
import type { CSSProperties, ChangeEvent } from 'react'
import { designTokens, Upload } from '@minsheng/ui'
import type { UploadItem } from '@minsheng/ui'
import type { OcrFlowPhase } from './useOcrFlow'
import type { CertificateDocType } from './ocr'
import type { SelectedCertificateFile } from './types'

/** 上传条目的核验结论三档(与 `UploadItem['verification']` 同源,不另立枚举) */
export type UploadVerification = UploadItem['verification']

export interface LicenseUploadFormProps {
  /** 证照类型(契约 `DocType`);失败后保留,不随失败重置 */
  readonly docType: CertificateDocType
  readonly onDocTypeChange: (docType: CertificateDocType) => void
  /** 已选文件;失败后保留,用户不必重新选择 */
  readonly file: SelectedCertificateFile | null
  readonly onSelectFiles: (files: File[]) => void
  /** 当前 OCR 流程阶段:决定上传条目的状态与提交入口可用性 */
  readonly phase: OcrFlowPhase
  /** 失败原因(创建失败 / 查询失败时由数据层抛出的 message) */
  readonly reason: string | null
  /** 失败重试:与结果区的重新查询 / 重新提交走同一条 `useOcrFlow.retry` */
  readonly onRetry: () => void
  readonly onSubmit: () => void
  /** 上传条目的核验结论:待核验 / 合规;超时与低置信都停在待核验 */
  readonly verification: UploadVerification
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

const FIELD_ROW_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['1'],
  maxWidth: '320px',
}

const LABEL_STYLE: CSSProperties = {
  fontSize: designTokens.fontSize.md,
  color: designTokens.color.textSecondary,
}

const SELECT_STYLE: CSSProperties = {
  paddingInline: designTokens.space['2'],
  paddingBlock: designTokens.space['1'],
  border: `1px solid ${designTokens.color.border}`,
  borderRadius: designTokens.radius.sm,
  background: designTokens.color.bgContainer,
  color: designTokens.color.text,
  fontSize: designTokens.fontSize.md,
}

const ACTION_STYLE: CSSProperties = {
  alignSelf: 'flex-start',
  paddingInline: designTokens.space['4'],
  paddingBlock: designTokens.space['2'],
  border: 'none',
  borderRadius: designTokens.radius.sm,
  background: designTokens.color.primary,
  color: designTokens.color.textOnPrimary,
  fontSize: designTokens.fontSize.md,
  cursor: 'pointer',
}

const ACTION_DISABLED_STYLE: CSSProperties = {
  ...ACTION_STYLE,
  background: designTokens.color.textDisabled,
  cursor: 'not-allowed',
}

/** 证照类型选项:文案为界面标签,值取契约枚举原值(不改写契约) */
const DOC_TYPE_OPTIONS: readonly { readonly value: CertificateDocType; readonly label: string }[] = [
  { value: 'BUSINESS_LICENSE', label: '营业执照' },
  { value: 'PERMIT', label: '经营许可证' },
  { value: 'INSPECTION_REPORT', label: '检测报告' },
]

/** 证照类型控件 id(单页唯一实例) */
const DOC_TYPE_INPUT_ID = 'license-doc-type'

/**
 * 上传条目状态:
 * - 任何失败(创建失败 / 查询失败 / 任务失败)一律 error —— 失败态不得同时显示为成功,
 *   否则用户会看到「绿勾 + 失败原因」的矛盾表达(W2 GAP 2);
 * - 提交中 uploading,轮询 / 超时 / 成功都 success(核验结论另由 verification 表达)。
 */
function uploadItemStatus(phase: OcrFlowPhase): UploadItem['status'] {
  if (phase === 'submitting') return 'uploading'
  if (phase === 'failed') return 'error'
  if (phase === 'polling' || phase === 'succeeded' || phase === 'timeout') return 'success'
  return 'pending'
}

export function LicenseUploadForm({
  docType,
  onDocTypeChange,
  file,
  onSelectFiles,
  phase,
  reason,
  onRetry,
  onSubmit,
  verification,
}: LicenseUploadFormProps) {
  const items: readonly UploadItem[] =
    file === null
      ? []
      : [
          {
            key: file.imageKey,
            name: file.name,
            status: uploadItemStatus(phase),
            ...(verification === undefined ? {} : { verification }),
            ...(phase === 'failed' ? { failureReason: reason ?? '上传失败(未返回原因)' } : {}),
          },
        ]

  const busy = phase === 'submitting' || phase === 'polling'
  const submitDisabled = file === null || busy

  const handleDocTypeChange = (event: ChangeEvent<HTMLSelectElement>) => {
    const next = DOC_TYPE_OPTIONS.find((option) => option.value === event.target.value)
    if (next !== undefined) onDocTypeChange(next.value)
  }

  return (
    <section aria-label="证照上传" data-testid="license-upload" style={ROOT_STYLE}>
      <h2 style={TITLE_STYLE}>证照上传</h2>
      <div style={FIELD_ROW_STYLE}>
        <label htmlFor={DOC_TYPE_INPUT_ID} style={LABEL_STYLE}>
          证照类型
        </label>
        <select
          id={DOC_TYPE_INPUT_ID}
          value={docType}
          onChange={handleDocTypeChange}
          style={SELECT_STYLE}
        >
          {DOC_TYPE_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>
      <Upload
        label="证照图像"
        testId="license-upload-images"
        items={items}
        onSelect={onSelectFiles}
        onRetry={onRetry}
        accept="image/*,.pdf"
        triggerText="选择证照图像"
      />
      <button
        type="button"
        onClick={onSubmit}
        disabled={submitDisabled}
        style={submitDisabled ? ACTION_DISABLED_STYLE : ACTION_STYLE}
      >
        {phase === 'submitting' ? '正在提交…' : '开始 OCR 预审'}
      </button>
    </section>
  )
}

export default LicenseUploadForm