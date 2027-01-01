import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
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
    prod: { ...actual.prod, listItemsReview: api.list, reviewItems: api.review },
  }
})

import { SuperviseItemReviewPage } from './SuperviseItemReviewPage'

const ITEM = {
  itemId: 'item_9001',
  name: '有机西红柿',
  category: '食材',
  price: '12.50',
  unit: '斤',
  createdAt: '2027-01-01T10:00:00',
}

function renderPage() {
  return render(
    <MemoryRouter>
      <SuperviseItemReviewPage />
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

describe('R-23 商品上架审核', () => {
  it('渲染六列数据，通过后调用审核接口并移除行', async () => {
    renderPage()
    await screen.findByText('item_9001')
    expect(screen.getByText('有机西红柿')).toBeTruthy()
    expect(screen.getByText('12.50')).toBeTruthy()
    expect(screen.getByText('斤')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '通过' }))
    await waitFor(() => expect(api.review).toHaveBeenCalledTimes(1))
    const [id, body, key] = api.review.mock.calls[0] as [string, unknown, string]
    expect(id).toBe('item_9001')
    expect(body).toEqual({ action: 'APPROVE' })
    expect(key.startsWith('prod.review:')).toBe(true)
    await screen.findByTestId('item-review-empty')
    expect(screen.getByTestId('item-review-empty').textContent).toBe('暂无待审核商品')
  })

  it('驳回理由为空或超过 255 字时前端拦截', async () => {
    renderPage()
    await screen.findByText('item_9001')
    fireEvent.click(screen.getByRole('button', { name: '驳回' }))
    fireEvent.click(screen.getByRole('button', { name: '确认驳回' }))
    expect(screen.getByTestId('item-review-feedback').textContent).toBe('驳回理由必填')
    fireEvent.change(screen.getByLabelText('驳回理由'), { target: { value: 'x'.repeat(256) } })
    fireEvent.click(screen.getByRole('button', { name: '确认驳回' }))
    expect(screen.getByTestId('item-review-feedback').textContent).toBe('驳回理由不能超过 255 字')
    expect(api.review).not.toHaveBeenCalled()
  })

  it('非 REGULATOR 只渲染无权限提示且不请求列表', () => {
    useSessionStore.getState().loginAsDemo('MERCHANT')
    renderPage()
    expect(screen.getByRole('alert').textContent).toBe('无权限访问商品审核')
    expect(api.list).not.toHaveBeenCalled()
  })
})
