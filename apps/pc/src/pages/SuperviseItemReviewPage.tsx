import { useCallback, useEffect, useState } from 'react'
import { PageLayout, SectionTitle, designTokens } from '@minsheng/ui'
import { ApiError, prod as prodApi } from '@minsheng/api-client'
import { Role } from '@minsheng/shared'
import { useSessionStore } from '../stores/sessionStore'

type ReviewItem = NonNullable<
  NonNullable<Awaited<ReturnType<typeof prodApi.listItemsReview>>['list']>[number]
>

const cell = { padding: designTokens.space['2'], textAlign: 'left', borderBottom: `1px solid ${designTokens.color.border}` } as const

function errorText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 1002) return '驳回理由为空或超过 255 字'
    if (error.code === 3007) return '该商品当前状态不允许审核，请刷新列表'
    if (error.code === 3006) return '商品不存在或已被删除'
    if (error.code === 2002) return '当前账号无权审核商品'
  }
  return '操作失败，请稍后重试'
}

/** R-23 商品审核：仅 REGULATOR 可见可调，通过→LISTED、驳回→DRAFT。 */
export function SuperviseItemReviewPage() {
  const role = useSessionStore((state) => state.role)
  const [items, setItems] = useState<readonly ReviewItem[]>([])
  const [loading, setLoading] = useState(true)
  const [feedback, setFeedback] = useState('')
  const [rejectingId, setRejectingId] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const [submittingId, setSubmittingId] = useState<string | null>(null)

  const load = useCallback(async (): Promise<void> => {
    setLoading(true)
    try {
      const page = await prodApi.listItemsReview({ page: 1, pageSize: 20 })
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
      <PageLayout title="商品审核" testId="supervise-item-review-page">
        <p role="alert">无权限访问商品审核</p>
      </PageLayout>
    )
  }

  const review = async (itemId: string, action: 'APPROVE' | 'REJECT'): Promise<void> => {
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
    setSubmittingId(itemId)
    try {
      await prodApi.reviewItems(
        itemId,
        action === 'APPROVE' ? { action: 'APPROVE' } : { action: 'REJECT', reason: reason.trim() },
        `prod.review:${crypto.randomUUID()}`,
      )
      setItems((current) => current.filter((item) => item.itemId !== itemId))
      setRejectingId(null)
      setReason('')
      setFeedback(action === 'APPROVE' ? '已通过审核' : '已驳回')
    } catch (error) {
      setFeedback(errorText(error))
    } finally {
      setSubmittingId(null)
    }
  }

  return (
    <PageLayout title="商品审核" testId="supervise-item-review-page">
      <SectionTitle>待审核商品</SectionTitle>
      {feedback ? <p role="status" data-testid="item-review-feedback">{feedback}</p> : null}
      {loading ? (
        <p>加载中…</p>
      ) : items.length === 0 ? (
        <p data-testid="item-review-empty">暂无待审核商品</p>
      ) : (
        <table data-testid="item-review-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              <th style={cell}>商品编号</th>
              <th style={cell}>名称</th>
              <th style={cell}>品类</th>
              <th style={cell}>价格</th>
              <th style={cell}>单位</th>
              <th style={cell}>提交时间</th>
              <th style={cell}>操作</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.itemId} data-item-id={item.itemId}>
                <td style={cell}>{item.itemId}</td>
                <td style={cell}>{item.name}</td>
                <td style={cell}>{item.category}</td>
                <td style={cell}>{item.price}</td>
                <td style={cell}>{item.unit}</td>
                <td style={cell}>{item.createdAt}</td>
                <td style={cell}>
                  <button type="button" disabled={submittingId === item.itemId} onClick={() => void review(item.itemId, 'APPROVE')}>通过</button>
                  <button type="button" disabled={submittingId === item.itemId} onClick={() => { setRejectingId(item.itemId); setReason('') }}>驳回</button>
                  {rejectingId === item.itemId ? (
                    <div>
                      <input aria-label="驳回理由" value={reason} placeholder="驳回理由（必填，≤255字）" onChange={(e) => setReason(e.target.value)} />
                      <button type="button" onClick={() => void review(item.itemId, 'REJECT')}>确认驳回</button>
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

export default SuperviseItemReviewPage
