import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { ExamplePage } from './ExamplePage'

afterEach(cleanup)

describe('示例页(tasks 2.4 验证路径)', () => {
  it('有数据时经 ui 渲染表格行', () => {
    render(<ExamplePage />)

    expect(screen.getByRole('heading', { name: '示例页 · 工单列表' })).toBeTruthy()
    expect(screen.getByText('薪资拖欠投诉')).toBeTruthy()
    expect(screen.getAllByRole('row')).toHaveLength(4)
  })

  it('无数据时渲染空态文案,不残留数据行', () => {
    render(<ExamplePage rows={[]} />)

    expect(screen.getByText('暂无工单,去发起投诉')).toBeTruthy()
    expect(screen.queryByText('薪资拖欠投诉')).toBeNull()
  })
})
