/**
 * 指标卡状态分支用例(openspec 变更 add-manage-backoffice-pages · 任务 4.1)。
 *
 * 页面用例覆盖 success / error / unavailable 三条主路径;本文件补齐卡片的
 * loading / forbidden / empty 分支,确保「一张卡只消费自己的 RequestState」
 * 与「0 条待办整卡不渲染」的边界在组件级也有断言。
 */
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { ReactElement } from 'react'
import { toEmpty, toLoading, toSuccess } from '@minsheng/api-client'
import { DashboardMetricCard } from './DashboardMetricCard'
import type { MetricPresentation } from './metricModel'

/** 渲染卡片:统一包一层 MemoryRouter(成功态含下钻链接) */
function renderCard(node: ReactElement): void {
  render(<MemoryRouter>{node}</MemoryRouter>)
}

/** 正常展示值:非 0 计数 */
const presentCount = (count: number): MetricPresentation | null =>
  count > 0 ? { value: String(count), unit: '单' } : null

afterEach(() => {
  cleanup()
})

describe('DashboardMetricCard 状态分支', () => {
  it('loading:同一结构占位卡,aria-busy 标记正在取数', () => {
    renderCard(
      <DashboardMetricCard
        label="待发货"
        testId="card-loading"
        to="/manage/orders?status=PAID"
        state={toLoading<number>()}
        onRetry={() => {}}
        present={presentCount}
      />,
    )

    const card = screen.getByTestId('card-loading')
    expect(card.dataset.state).toBe('loading')
    expect(card.getAttribute('aria-busy')).toBe('true')
    expect(screen.getByText('正在取数…')).toBeTruthy()
  })

  it('success 且计数为 0:整卡不渲染(不是「0 条」空卡)', () => {
    renderCard(
      <DashboardMetricCard
        label="待发货"
        testId="card-zero"
        to="/manage/orders?status=PAID"
        state={toSuccess(0)}
        onRetry={() => {}}
        present={presentCount}
      />,
    )

    expect(screen.queryByTestId('card-zero')).toBeNull()
    expect(screen.queryByText(/0 条/)).toBeNull()
  })

  it('forbidden:说明无权限,不给无效的重试按钮', () => {
    renderCard(
      <DashboardMetricCard
        label="待发货"
        testId="card-forbidden"
        to="/manage/orders?status=PAID"
        state={{ status: 'forbidden', message: '无权限' }}
        onRetry={() => {}}
        present={presentCount}
      />,
    )

    const card = screen.getByTestId('card-forbidden')
    expect(card.dataset.state).toBe('forbidden')
    expect(screen.getByText('当前账号无权查看待发货')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '重试' })).toBeNull()
  })

  it('empty:按没有该待办处理,不留空卡', () => {
    renderCard(
      <DashboardMetricCard
        label="待验收"
        testId="card-empty"
        to="/manage/orders?status=PENDING_ACCEPTANCE"
        state={toEmpty<number>()}
        onRetry={() => {}}
        present={presentCount}
      />,
    )

    expect(screen.queryByTestId('card-empty')).toBeNull()
  })
})
