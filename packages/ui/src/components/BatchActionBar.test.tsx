import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { BatchActionBar } from './BatchActionBar'
import type { BatchAction } from './BatchActionBar'

afterEach(cleanup)

const buildActions = (
  onExport: (keys: readonly string[]) => void,
  onDelete: (keys: readonly string[]) => void,
): BatchAction[] => [
  { key: 'export', label: '导出', onClick: onExport },
  { key: 'delete', label: '删除', danger: true, onClick: onDelete },
]

describe('BatchActionBar(批量动作条,tasks 1.4)', () => {
  it('选中 0 时不渲染:0 与负数都不占布局', () => {
    const zero = render(<BatchActionBar selectedCount={0} actions={buildActions(vi.fn(), vi.fn())} />)
    expect(zero.container.innerHTML).toBe('')
    expect(screen.queryByRole('toolbar')).toBeNull()
    zero.unmount()

    const negative = render(
      <BatchActionBar selectedCount={-1} actions={buildActions(vi.fn(), vi.fn())} />,
    )
    expect(negative.container.innerHTML).toBe('')
  })

  it('呈现选中数量与动作:data-selected-count 与动作按钮齐备', () => {
    render(
      <BatchActionBar
        selectedCount={3}
        actions={buildActions(vi.fn(), vi.fn())}
        selectedKeys={['a', 'b', 'c']}
      />,
    )

    const bar = screen.getByRole('toolbar', { name: '批量操作' })
    expect(bar.dataset.selectedCount).toBe('3')
    expect(bar.dataset.selectedKeys).toBe('a,b,c')
    expect(screen.getByText('已选 3 项')).toBeTruthy()

    expect(screen.getByRole('button', { name: '导出' }).dataset.actionKey).toBe('export')
    expect(screen.getByRole('button', { name: '删除' }).dataset.actionKey).toBe('delete')
  })

  it('动作回调携带选中键:点击后回调收到当前 selectedKeys', () => {
    const onExport = vi.fn()
    const onDelete = vi.fn()
    render(
      <BatchActionBar
        selectedCount={2}
        actions={buildActions(onExport, onDelete)}
        selectedKeys={['r1', 'r2']}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: '导出' }))
    expect(onExport).toHaveBeenCalledTimes(1)
    expect(onExport).toHaveBeenCalledWith(['r1', 'r2'])
    // 只调被点的那个动作
    expect(onDelete).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: '删除' }))
    expect(onDelete).toHaveBeenCalledTimes(1)
    expect(onDelete).toHaveBeenCalledWith(['r1', 'r2'])
  })

  it('未传 selectedKeys 时回调收到空数组', () => {
    const onExport = vi.fn()
    render(<BatchActionBar selectedCount={1} actions={buildActions(onExport, vi.fn())} />)

    fireEvent.click(screen.getByRole('button', { name: '导出' }))
    expect(onExport).toHaveBeenCalledWith([])
  })

  it('danger 动作带 data-danger:危险动作有、普通动作无', () => {
    render(<BatchActionBar selectedCount={1} actions={buildActions(vi.fn(), vi.fn())} />)

    const danger = screen.getByRole('button', { name: '删除' })
    expect(danger.dataset.danger).toBe('true')

    const normal = screen.getByRole('button', { name: '导出' })
    expect(normal.dataset.danger).toBeUndefined()
  })
})