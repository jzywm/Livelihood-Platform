import { useCallback, useEffect, useState } from 'react'
import { PageLayout, SectionTitle, designTokens } from '@minsheng/ui'
import { ApiError, cred as credApi } from '@minsheng/api-client'
import { CertStatusBadge } from '../features/supervise/archives/CertStatusBadge'
import { useSessionStore } from '../stores/sessionStore'
import { Role } from '@minsheng/shared'

type AuditItem = NonNullable<
  NonNullable<Awaited<ReturnType<typeof credApi.listMerchantsAudit>>['list']>[number]
>

const cell = { padding: designTokens.space['2'], textAlign: 'left', borderBottom: `1px solid ${designTokens.color.border}` } as const

/** 契约声明 PENDING 条目已脱敏；前端再做一次兜底，保证明文不会直接出现在页面。 */
export function maskLicenseNo(value: string | undefined): string {
  if (!value) return '—'
  if (value.includes('*')) return value
  if (value.length <= 6) return '******'
  return `${value.slice(0, 6)}${'*'.repeat(Math.max(4, value.length - 10))}${value.slice(-4)}`
}

export function maskLegalPerson(value: string | undefined): string {
  if (!value) return '—'
  if (value.includes('*')) return value
  return `${value.slice(0, 1)}${'*'.repeat(Math.max(1, value.length - 1))}`
}

function errorText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 3007) return '该商户当前状态不允许核验，请刷新列表'
    if (error.code === 3006) return '商户不存在或已被删除'
    if (error.code === 2002) return '当前账号无权审核该证照'
  }
  return '操作失败，请稍后重试'
}

/** R-03 证照核验：只展示 PENDING 商户，执照号与法人姓名均脱敏。 */
export function SuperviseCertReviewPage() {
  const role = useSessionStore((state) => state.role)
  const [items, setItems] = useState<readonly AuditItem[]>([])
  const [loading, setLoading] = useState(true)
  const [feedback, setFeedback] = useState('')
  const [rejectingId, setRejectingId] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const [submittingId, setSubmittingId] = useState<string | null>(null)

  const load = useCallback(async (): Promise<void> => {
    setLoading(true)
    try {
      const page = await credApi.listMerchantsAudit({ auditStatus: 'PENDING', page: 1, pageSize: 20 })
      setItems(page.list ?? [])
    } catch (error) {
      setFeedback(errorText(error))
      setItems([])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (role !== Role.REGULATOR) return
    void load()
  }, [load, role])

  if (role !== Role.REGULATOR) {
    return (
      <PageLayout title="证照核验" testId="supervise-cert-review-page">
        <p role="alert">无权限访问证照核验</p>
      </PageLayout>
    )
  }

  const review = async (merchantId: string, action: 'APPROVE' | 'REJECT'): Promise<void> => {
    if (action === 'REJECT') {
      if (!reason.trim()) {
        setFeedback('驳回理由必填')
        return
      }
      if (reason.length > 255) {
        setFeedback('驳回理由不能超过 255 字')
        return
      }
    }
    setFeedback('')
    setSubmittingId(merchantId)
    try {
      const key = `cred.cert-review:${crypto.randomUUID()}`
      await credApi.reviewMerchants(
        merchantId,
        action === 'APPROVE' ? { action: 'APPROVE' } : { action: 'REJECT', reason: reason.trim() },
        key,
      )
      setItems((current) => current.filter((item) => item.merchantId !== merchantId))
      setRejectingId(null)
      setReason('')
      setFeedback(action === 'APPROVE' ? '已通过核验' : '已驳回')
    } catch (error) {
      setFeedback(errorText(error))
    } finally {
      setSubmittingId(null)
    }
  }

  return (
    <PageLayout title="证照核验" testId="supervise-cert-review-page">
      <SectionTitle>待核验证照</SectionTitle>
      {feedback ? <p role="status" data-testid="cert-review-feedback">{feedback}</p> : null}
      {loading ? (
        <p>加载中…</p>
      ) : items.length === 0 ? (
        <p data-testid="cert-review-empty">暂无待核验证照</p>
      ) : (
        <table data-testid="cert-review-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              <th style={cell}>商户编号</th>
              <th style={cell}>营业执照号</th>
              <th style={cell}>法定代表人</th>
              <th style={cell}>品类</th>
              <th style={cell}>提交时间</th>
              <th style={cell}>证照状态</th>
              <th style={cell}>操作</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.merchantId} data-merchant-id={item.merchantId}>
                <td style={cell}>{item.merchantId}</td>
                <td style={cell}>{maskLicenseNo(item.licenseNo)}</td>
                <td style={cell}>{maskLegalPerson(item.legalPerson)}</td>
                <td style={cell}>{item.industry}</td>
                <td style={cell}>{item.submittedAt ?? '—'}</td>
                <td style={cell}><CertStatusBadge status={item.certStatus} /></td>
                <td style={cell}>
                  <button type="button" disabled={submittingId === item.merchantId} onClick={() => void review(item.merchantId, 'APPROVE')}>通过</button>
                  <button type="button" disabled={submittingId === item.merchantId} onClick={() => { setRejectingId(item.merchantId); setReason('') }}>驳回</button>
                  {rejectingId === item.merchantId ? (
                    <div>
                      <input aria-label="驳回理由" value={reason} placeholder="驳回理由（必填，≤255字）" onChange={(e) => setReason(e.target.value)} />
                      <button type="button" onClick={() => void review(item.merchantId, 'REJECT')}>确认驳回</button>
                    </div>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </PageLayout>
  )
}

export default SuperviseCertReviewPage
