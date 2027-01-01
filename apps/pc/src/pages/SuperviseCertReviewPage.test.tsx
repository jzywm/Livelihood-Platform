import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { useSessionStore } from '../stores/sessionStore'

const api = vi.hoisted(() => ({
  list: vi.fn(),
  review: vi.fn(),
}))

vi.mock('@minsheng/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@minsheng/api-client')>()
  return {
    ...actual,
    cred: { ...actual.cred, listMerchantsAudit: api.list, reviewMerchants: api.review },
  }
})

import { SuperviseCertReviewPage } from './SuperviseCertReviewPage'

const ITEM = {
  merchantId: 'm_1001',
  name: '石家庄农资店',
  industry: '农资',
  certStatus: 'UNDER_REVIEW',
  licenseNo: '91130100MA0000001X',
  legalPerson: '张三',
  submittedAt: '2027-01-01T10:00:00',
  creditScore: 0,
}

function renderPage() {
  return render(
    <MemoryRouter>
      <SuperviseCertReviewPage />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  api.list.mockReset().mockResolvedValue({ list: [ITEM], total: 1, page: 1, pageSize: 20 })
  api.review.mockReset().mockResolvedValue({})
  useSessionStore.getState().loginAsDemo('REGULATOR')
})

afterEach(() => {
  cleanup()
  useSessionStore.getState().logout()
  vi.restoreAllMocks()
})

describe('R-03 证照核验', () => {
  it('仅 REGULATOR 取数并渲染脱敏字段与品类（取 industry）', async () => {
    renderPage()
    const row = await screen.findByText('m_1001')
    const tr = row.closest('tr')
    expect(tr).not.toBeNull()
    expect(within(tr as HTMLElement).getByText('911301********001X')).toBeTruthy()
    expect(within(tr as HTMLElement).getByText('张*')).toBeTruthy()
    expect(within(tr as HTMLElement).getByText('农资')).toBeTruthy()
    expect(within(tr as HTMLElement).getByText('核验中')).toBeTruthy()
    expect(api.list).toHaveBeenCalledWith({ auditStatus: 'PENDING', page: 1, pageSize: 20 })
  })

  it('APPROVE 携带幂等键并移除行；驳回空理由前端拦截且不调用接口', async () => {
    renderPage()
    await screen.findByText('m_1001')
    fireEvent.click(screen.getByRole('button', { name: '驳回' }))
    fireEvent.click(screen.getByRole('button', { name: '确认驳回' }))
    expect(api.review).not.toHaveBeenCalled()
    expect(screen.getByTestId('cert-review-feedback').textContent).toBe('驳回理由必填')

    fireEvent.click(screen.getByRole('button', { name: '通过' }))
    await waitFor(() => expect(api.review).toHaveBeenCalledTimes(1))
    const [id, body, key] = api.review.mock.calls[0] as [string, unknown, string]
    expect(id).toBe('m_1001')
    expect(body).toEqual({ action: 'APPROVE' })
    expect(key.startsWith('cred.cert-review:')).toBe(true)
    await screen.findByTestId('cert-review-empty')
    expect(screen.queryByText('m_1001')).toBeNull()
  })

  it('非 REGULATOR 只渲染无权限提示且不请求列表', async () => {
    useSessionStore.getState().loginAsDemo('MERCHANT')
    renderPage()
    expect(screen.getByRole('alert').textContent).toBe('无权限访问证照核验')
    expect(api.list).not.toHaveBeenCalled()
  })
})
