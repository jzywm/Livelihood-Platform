/**
 * 写操作结果提示(openspec/changes/add-frontend-utils tasks 3.5、
 * spec「未知结果不得按失败处理」)。
 *
 * 三种可展示态:
 * - unknown:显示「仍在处理中」、记录入口与 danger 二次确认;确认前提交按钮 disabled,
 *   且不提供任何自动重试入口;
 * - failed:按 `describeCode` 的统一映射展示标题与动作(3008 等未知码不会走到这里);
 * - submitting:提交中,按钮保持 disabled。
 *
 * success 按 tasks 3.5 的口径不渲染(页面自行做成功跳转/提示);idle 只渲染提交按钮。
 * 「查看记录」默认指向个人中心钱包流水,页面应传入本业务自己的记录路由。
 *
 * tasks 2.4:submitting/unknown 态的处理中文案改用 ui Spin 呈现(入参不变)。
 */
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Spin } from '@minsheng/ui'
import { describeCode } from '@minsheng/shared'
import type { IntentPhase } from '@minsheng/api-client'

/** 未知态缺省的记录入口:个人中心·钱包与流水(G-07 /me/wallet);页面必须按业务覆盖 */
export const DEFAULT_INTENT_RECORDS_HREF = '/me/wallet'

/** 失败态展示所需的最小错误信息(与 useIntentKey 的 error 字段兼容) */
export interface SubmitOutcomeError {
  readonly code?: number | null
  readonly traceId?: string | null
}

export interface SubmitOutcomeProps {
  /** useIntentKey 返回的阶段 */
  readonly phase: IntentPhase
  /** 失败/未知态的最近分类入参;失败态据此查 describeCode */
  readonly error?: SubmitOutcomeError | null
  /** 「查看记录」链接目标,缺省 DEFAULT_INTENT_RECORDS_HREF */
  readonly recordsHref?: string
  /** 提交动作;给出时组件渲染提交按钮(页面也可自行渲染并只用本组件展示状态) */
  readonly onSubmit?: () => void
  /** 提交按钮文案 */
  readonly submitLabel?: string
  /** 外部禁用(如必填未完成);未确认的未知态始终 disabled */
  readonly submitDisabled?: boolean
  /** 用户完成「记录中没有」二次确认后的回调:由意图层解锁；重提仍复用同一把键 */
  readonly onAcknowledgeMissing?: () => void
}

/** 失败态没有业务码时的兜底文案:仍给可执行动作,不呈现空白 */
const FALLBACK_FAILED = {
  title: '提交失败',
  action: '请稍后重试；若持续失败请携带链路标识联系客服',
  tone: 'error',
  detail: undefined,
} as const

export function SubmitOutcome({
  phase,
  error,
  recordsHref = DEFAULT_INTENT_RECORDS_HREF,
  onSubmit,
  submitLabel = '提交',
  submitDisabled = false,
  onAcknowledgeMissing,
}: SubmitOutcomeProps) {
  const [confirming, setConfirming] = useState(false)
  const [acknowledged, setAcknowledged] = useState(false)

  // 阶段离开 unknown 后清掉确认态,避免下一次未知沿用上一次的「已确认」
  useEffect(() => {
    if (phase !== 'unknown') {
      setConfirming(false)
      setAcknowledged(false)
    }
  }, [phase])

  const submitButton =
    onSubmit === undefined ? null : (
      <button
        type="button"
        onClick={onSubmit}
        disabled={submitDisabled || phase === 'submitting' || (phase === 'unknown' && !acknowledged)}
      >
        {submitLabel}
      </button>
    )

  if (phase === 'success') return null

  if (phase === 'idle') return submitButton

  if (phase === 'submitting') {
    return (
      <div data-phase="submitting">
        {/* tasks 2.4:ui Spin 无子元素时渲染 role="status" aria-live="polite" + tip 文本
            (与原内联结构等价),并补足 03 §2.1「异步操作期间 loading」的视觉表达 */}
        <Spin tip="正在提交，请勿重复操作。" />
        {submitButton}
      </div>
    )
  }

  if (phase === 'failed') {
    const code = typeof error?.code === 'number' ? error.code : undefined
    const traceId = typeof error?.traceId === 'string' ? error.traceId : undefined
    const copy = code === undefined ? FALLBACK_FAILED : describeCode(code, traceId)
    return (
      <div data-phase="failed" data-tone={copy.tone}>
        <div role="alert">
          <h3>{copy.title}</h3>
          <p>{copy.action}</p>
          {copy.detail === undefined ? null : <p>{copy.detail}</p>}
        </div>
        {submitButton}
      </div>
    )
  }

  // phase === 'unknown':结果未知,提交入口保持锁定,直到用户完成二次确认
  const handleConfirm = () => {
    setConfirming(false)
    setAcknowledged(true)
    onAcknowledgeMissing?.()
  }

  return (
    <div data-phase="unknown">
      {/* tasks 2.4:Spin 无子元素时渲染 role="status"+tip(与原结构等价);后续引导文案保持原文 */}
      <Spin tip="这笔操作仍在处理中" />
      <p>请先查看记录确认结果；确认前请不要重复提交。</p>

      <p>
        <Link to={recordsHref}>查看记录</Link>
      </p>

      {acknowledged ? (
        <p>已确认记录中没有该笔，可重新提交。</p>
      ) : confirming ? (
        <div role="alertdialog" aria-label="确认重新提交">
          <p>确认记录中确实没有这笔操作？确认后将使用同一把键重新提交，服务端会回放首次结果。</p>
          <button type="button" className="danger" onClick={handleConfirm}>
            确认继续提交
          </button>
          <button type="button" onClick={() => setConfirming(false)}>
            取消
          </button>
        </div>
      ) : (
        <button type="button" className="danger" onClick={() => setConfirming(true)}>
          我确认记录中没有，继续提交
        </button>
      )}

      {submitButton}
    </div>
  )
}

export default SubmitOutcome
