import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { FilterBar } from './FilterBar'
import type { FilterItem } from './FilterBar'

afterEach(cleanup)

const ITEMS: FilterItem[] = [
  { key: 'keyword', label: '关键词', type: 'text' },
  {
    key: 'status',
    label: '状态',
    type: 'select',
    options: [
      { value: 'settled', label: '已结算' },
      { value: 'pending', label: '待结算' },
    ],
  },
]

describe('FilterBar(筛选条,tasks 1.3)', () => {
  it('按定义生成控件:文本生成 textbox、下拉生成 combobox,均带 data-filter-key 与可访问名称', () => {
    render(<FilterBar items={ITEMS} values={{}} onChange={vi.fn()} />)

    // 容器可按 search 角色取到(可访问名称取 label,缺省「筛选」)
    expect(screen.getByRole('search', { name: '筛选' })).toBeTruthy()

    const keyword = screen.getByRole('textbox', { name: '关键词' })
    expect(keyword.dataset.filterKey).toBe('keyword')
    expect(keyword.tagName).toBe('INPUT')

    const status = screen.getByRole('combobox', { name: '状态' })
    expect(status.dataset.filterKey).toBe('status')
    expect(status.tagName).toBe('SELECT')

    // 候选项按定义生成
    expect(screen.getByRole('option', { name: '已结算' })).toBeTruthy()
    expect(screen.getByRole('option', { name: '待结算' })).toBeTruthy()
  })

  it('变更回调携带 key 与 value', () => {
    const onChange = vi.fn()
    render(<FilterBar items={ITEMS} values={{ keyword: '', status: 'pending' }} onChange={onChange} />)

    fireEvent.change(screen.getByRole('textbox', { name: '关键词' }), { target: { value: '面馆' } })
    expect(onChange).toHaveBeenLastCalledWith('keyword', '面馆')

    fireEvent.change(screen.getByRole('combobox', { name: '状态' }), { target: { value: 'settled' } })
    expect(onChange).toHaveBeenLastCalledWith('status', 'settled')

    expect(onChange).toHaveBeenCalledTimes(2)
  })

  it('重置回调被调用:给出 onReset 才渲染「重置」按钮', () => {
    const onReset = vi.fn()
    const first = render(<FilterBar items={ITEMS} values={{}} onChange={vi.fn()} onReset={onReset} />)

    fireEvent.click(first.getByRole('button', { name: '重置' }))
    expect(onReset).toHaveBeenCalledTimes(1)
    first.unmount()

    // 未给出 onReset:不渲染重置按钮
    render(<FilterBar items={ITEMS} values={{}} onChange={vi.fn()} />)
    expect(screen.queryByRole('button', { name: '重置' })).toBeNull()
  })

  it('无筛选项时不渲染:不占布局、无空容器', () => {
    const { container } = render(<FilterBar items={[]} values={{}} onChange={vi.fn()} />)

    expect(container.innerHTML).toBe('')
    expect(screen.queryByRole('search')).toBeNull()
  })
})