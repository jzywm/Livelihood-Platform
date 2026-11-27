/**
 * 档案维护表单(M-03;openspec 变更 add-manage-backoffice-pages · 任务 2.1、
 * spec「档案与价目表维护」、design.md D1 / D6)。
 *
 * 职责边界:
 * - **只做档案字段**:可编辑项取 A-03 `MerchantUpdateRequest` 的 `scope` / `contact`
 *   (证照图像上传归 M-04,不在本页造第二个上传入口);
 * - **判脏在提交前**:`buildMerchantProfileUpdate` 返回 `null` 时只提示「未做任何修改」,
 *   MUST NOT 调用写函数、MUST NOT 发请求(父 agent 裁决:用变更追踪,不靠按钮 disabled 掩盖);
 * - **保存经意图层**:键由 `useIntentKey` 给出(场景 `cred.profile`),以第三参数交给
 *   `saveMerchantProfile`,由端点函数落成 `Idempotency-Key`;本组件不生成、不轮换键;
 * - **结果可核对**:成功后展示服务端返回的 `updatedAt`;失败 / 未知按意图层的三分类展示,
 *   未知态锁定提交入口,确认「记录中没有」后仍用同一把键重提(D5)。
 *
 * 契约缺口(交付 NEEDS):CRED-5 的 `MerchantDetail` 没有 `scope` / `contact` 回显字段,
 * 故本表单不从档案数据预填,也不显示「当前值」;只显示 CRED-5 已有的主体信息(名称 / 品类 /
 * 执照 / 有效期)作为上下文,编辑字段留给用户主动填写。
 */
import { useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import type { cred } from '@minsheng/api-client/src/generated'
import { designTokens } from '@minsheng/ui'
import { DATE_PLACEHOLDER, formatDate, formatDateTime } from '@minsheng/shared'
import { useIntentKey } from '../../../hooks/useIntentKey'
import { saveMerchantProfile } from './data'
import type { MerchantProfileUpdateResult } from './data'
import {
  CRED_PROFILE_INTENT,
  EMPTY_ARCHIVE_DRAFT,
  NO_CHANGE_MESSAGE,
  SAVE_FAILED_FALLBACK,
  SAVE_UNKNOWN_FALLBACK,
  buildArchiveIntentPayload,
  buildMerchantProfileUpdate,
  describeSaveFailure,
  normalizeArchiveDraft,
} from './model'
import type { ArchiveDraft, SaveFeedback } from './model'

type MerchantArchive = cred.components['schemas']['MerchantArchive']

/** 字段长度上限逐字取契约(A-03 `scope.maxLength=2000`、`contact.maxLength=100`) */
const SCOPE_MAX_LENGTH = 2000
const CONTACT_MAX_LENGTH = 100

/** 表单与字段的可访问名称 / 定位标识:断言与读屏共用同一处文本 */
const FORM_LABEL = '商户档案维护表单'
const SCOPE_LABEL = '经营范围'
const CONTACT_LABEL = '联系方式'

const SECTION_TITLE = '档案维护'

/** 区块根:纵向排列「标题 + 主体信息 + 表单 + 反馈」 */
const ROOT_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['4'],
}

const TITLE_STYLE: CSSProperties = {
  margin: 0,
  fontSize: designTokens.fontSize.lg,
  fontWeight: 600,
  color: designTokens.color.text,
}

/** 主体信息:两列键值对,窄屏可换行 */
const SUMMARY_STYLE: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
  gap: designTokens.space['3'],
  margin: 0,
  padding: designTokens.space['4'],
  border: `1px solid ${designTokens.color.border}`,
  borderRadius: designTokens.radius.md,
  background: designTokens.color.bgContainer,
}

const SUMMARY_TERM_STYLE: CSSProperties = {
  fontSize: designTokens.fontSize.sm,
  color: designTokens.color.textTertiary,
}

const SUMMARY_VALUE_STYLE: CSSProperties = {
  margin: `${designTokens.space['1']} 0 0`,
  fontSize: designTokens.fontSize.md,
  color: designTokens.color.text,
}

const FORM_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['4'],
}

const FIELD_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['2'],
}

const LABEL_STYLE: CSSProperties = {
  fontSize: designTokens.fontSize.md,
  color: designTokens.color.textSecondary,
}

const CONTROL_STYLE: CSSProperties = {
  boxSizing: 'border-box',
  width: '100%',
  padding: `${designTokens.space['2']} ${designTokens.space['3']}`,
  border: `1px solid ${designTokens.color.border}`,
  borderRadius: designTokens.radius.md,
  background: designTokens.color.bgContainer,
  color: designTokens.color.text,
  fontSize: designTokens.fontSize.md,
  fontFamily: designTokens.fontFamily.sans,
}

const NOTE_STYLE: CSSProperties = {
  margin: 0,
  fontSize: designTokens.fontSize.sm,
  color: designTokens.color.textTertiary,
  lineHeight: designTokens.lineHeight.bodySmall,
}

const actionsStyle: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: designTokens.space['3'],
}

/** 主按钮:白底卡片里唯一的主色动作(03 §2.1「一页一个主色按钮」的区块级收敛) */
const PRIMARY_BUTTON_STYLE: CSSProperties = {
  padding: `${designTokens.space['2']} ${designTokens.space['5']}`,
  border: 'none',
  borderRadius: designTokens.radius.md,
  background: designTokens.color.primary,
  color: designTokens.color.textOnPrimary,
  fontSize: designTokens.fontSize.md,
  cursor: 'pointer',
}

const SECONDARY_BUTTON_STYLE: CSSProperties = {
  padding: `${designTokens.space['2']} ${designTokens.space['4']}`,
  border: `1px solid ${designTokens.color.border}`,
  borderRadius: designTokens.radius.md,
  background: designTokens.color.bgContainer,
  color: designTokens.color.text,
  fontSize: designTokens.fontSize.md,
  cursor: 'pointer',
}

/** 反馈行:成功 / 未改动与失败共用布局,颜色由 tone 决定 */
function feedbackStyle(tone: SaveFeedback['tone']): CSSProperties {
  return {
    margin: 0,
    fontSize: designTokens.fontSize.md,
    color: tone === 'error' ? designTokens.color.error : designTokens.color.textSecondary,
  }
}

/** 主体信息里的一项:缺失时用统一的「—」占位,不写自造文案 */
function SummaryItem({ term, value }: { term: string; value: string }) {
  return (
    <div>
      <dt style={SUMMARY_TERM_STYLE}>{term}</dt>
      <dd style={SUMMARY_VALUE_STYLE}>{value}</dd>
    </div>
  )
}

/**
 * 档案上下文(只读):取 CRED-5 已有的归档字段,不回显契约没有的维护字段。
 * 缺失的档案对象整块显示「暂不可用」,不逐项伪造空值。
 */
function ArchiveSummary({ archive }: { archive: MerchantArchive | undefined }) {
  if (archive === undefined) {
    return (
      <p data-testid="manage-profile-archive-summary-empty" style={NOTE_STYLE}>
        档案主体信息暂不可用。
      </p>
    )
  }

  return (
    <dl data-testid="manage-profile-archive-summary" style={SUMMARY_STYLE}>
      <SummaryItem term="商户名称" value={archive.name || DATE_PLACEHOLDER} />
      <SummaryItem term="品类" value={archive.category || DATE_PLACEHOLDER} />
      <SummaryItem term="营业执照" value={archive.license?.licenseNo || DATE_PLACEHOLDER} />
      <SummaryItem term="执照有效期" value={formatDate(archive.license?.validTo)} />
    </dl>
  )
}

export interface ArchiveFormProps {
  /** 当前商户编号(CRED-5 路径参数) */
  readonly merchantId: string
  /** 当前档案主体(CRED-5 `MerchantDetail.archive`),只作只读上下文 */
  readonly archive?: MerchantArchive
  /** 意图记录的路由标识:刷新后按 route + 指纹恢复未知意图 */
  readonly route: string
}

/**
 * 档案维护表单:受控草稿 + 基线快照 + 意图键提交。
 *
 * 基线在保存成功后回写为「本次提交的值」,因此保存后不改字段再点保存不会重复提交;
 * 若提交期间用户继续编辑,基线只回写服务端已确认的部分,新编辑仍保持「未保存」。
 */
export function ArchiveForm({ merchantId, archive, route }: ArchiveFormProps) {
  const [draft, setDraft] = useState<ArchiveDraft>(EMPTY_ARCHIVE_DRAFT)
  const [baseline, setBaseline] = useState<ArchiveDraft>(EMPTY_ARCHIVE_DRAFT)
  const [feedback, setFeedback] = useState<SaveFeedback | null>(null)

  // 结果与失败原因从提交任务里带出:`submit` 只回三分类,不回业务数据与 message
  const submittedResultRef = useRef<MerchantProfileUpdateResult | null>(null)
  const failureRef = useRef<string | null>(null)
  // 用带显式返回类型的读取函数,避免 TS 把 ref 的 current 按「本函数内只赋过 null」窄化成 never
  const readSubmittedResult = (): MerchantProfileUpdateResult | null => submittedResultRef.current

  const payload = buildArchiveIntentPayload(draft, baseline)
  const intent = useIntentKey({ intent: CRED_PROFILE_INTENT, payload, route })

  const submitting = intent.phase === 'submitting'
  const locked = intent.phase === 'unknown'

  const updateDraft = (patch: Partial<ArchiveDraft>) => {
    setDraft((current) => ({ ...current, ...patch }))
  }

  const handleSubmit = async () => {
    const body = buildMerchantProfileUpdate(draft, baseline)
    if (body === null) {
      // 未改动不提交:不碰 submit、不碰写函数,只给可感知反馈
      setFeedback({ tone: 'info', text: NO_CHANGE_MESSAGE })
      return
    }

    setFeedback(null)
    submittedResultRef.current = null
    failureRef.current = null

    const outcome = await intent.submit(async ({ key }) => {
      try {
        const result = await saveMerchantProfile(merchantId, body, key)
        submittedResultRef.current = result
        // 显式回 200/0:意图层只认「成功」,业务数据另存于 ref 供成功提示核对
        return { status: 200, code: 0 }
      } catch (cause) {
        failureRef.current = describeSaveFailure(cause)
        throw cause
      }
    })

    if (outcome === 'success') {
      // 基线只回写服务端已确认的字段;提交期间的新编辑仍算未保存
      setBaseline((current) =>
        normalizeArchiveDraft({
          scope: body.scope ?? current.scope,
          contact: body.contact ?? current.contact,
        }),
      )
      const updatedAt = readSubmittedResult()?.updatedAt
      setFeedback({
        tone: 'success',
        text:
          updatedAt === undefined
            ? '档案已保存。'
            : `档案已保存（更新时间：${formatDateTime(updatedAt)}）。`,
      })
      return
    }

    if (outcome === 'failed' || outcome === 'unknown') {
      setFeedback({
        tone: 'error',
        text:
          failureRef.current ??
          (outcome === 'unknown' ? SAVE_UNKNOWN_FALLBACK : SAVE_FAILED_FALLBACK),
      })
    }
  }

  return (
    <div data-testid="manage-profile-archive-editor" style={ROOT_STYLE}>
      <h2 style={TITLE_STYLE}>{SECTION_TITLE}</h2>
      <ArchiveSummary archive={archive} />

      <form
        aria-label={FORM_LABEL}
        style={FORM_STYLE}
        onSubmit={(event) => {
          event.preventDefault()
          void handleSubmit()
        }}
      >
        <div style={FIELD_STYLE}>
          <label htmlFor="manage-profile-scope" style={LABEL_STYLE}>
            {SCOPE_LABEL}
          </label>
          <textarea
            id="manage-profile-scope"
            aria-label={SCOPE_LABEL}
            value={draft.scope}
            maxLength={SCOPE_MAX_LENGTH}
            rows={3}
            placeholder="填写新的经营范围；不填写则不修改"
            onChange={(event) => updateDraft({ scope: event.target.value })}
            style={CONTROL_STYLE}
          />
        </div>

        <div style={FIELD_STYLE}>
          <label htmlFor="manage-profile-contact" style={LABEL_STYLE}>
            {CONTACT_LABEL}
          </label>
          <input
            id="manage-profile-contact"
            aria-label={CONTACT_LABEL}
            type="text"
            value={draft.contact}
            maxLength={CONTACT_MAX_LENGTH}
            autoComplete="off"
            placeholder="填写新的联系方式；不填写则不修改"
            onChange={(event) => updateDraft({ contact: event.target.value })}
            style={CONTROL_STYLE}
          />
        </div>

        <p data-testid="manage-profile-archive-no-echo" style={NOTE_STYLE}>
          档案查询接口不返回经营范围与联系方式，页面不做回显；仅提交本次填写的字段。
        </p>

        <div style={actionsStyle}>
          <button type="submit" disabled={submitting || locked} style={PRIMARY_BUTTON_STYLE}>
            {submitting ? '保存中…' : '保存档案'}
          </button>
          {locked ? (
            <button
              type="button"
              onClick={intent.acknowledgeMissing}
              style={SECONDARY_BUTTON_STYLE}
            >
              确认记录中没有，继续提交
            </button>
          ) : null}
        </div>
      </form>

      {feedback === null ? null : (
        <p
          data-testid="manage-profile-archive-feedback"
          role={feedback.tone === 'error' ? 'alert' : 'status'}
          style={feedbackStyle(feedback.tone)}
        >
          {feedback.text}
        </p>
      )}
    </div>
  )
}

export default ArchiveForm