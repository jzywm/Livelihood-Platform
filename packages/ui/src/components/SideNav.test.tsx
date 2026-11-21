import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { SideNav } from './SideNav'
import type { SideNavGroup } from './SideNav'

afterEach(cleanup)

const GROUPS: SideNavGroup[] = [
  {
    key: 'workbench',
    label: '工作台',
    items: [
      { key: '/', label: '消费工作台' },
      { key: '/manage', label: '经营工作台' },
    ],
  },
  {
    key: 'supervise',
    label: '监管',
    items: [{ key: '/supervise', label: '监管工作台' }],
  },
]

describe('SideNav(侧边导航,tasks 1.5)', () => {
  it('role=navigation 存在,选中项带 data-selected 与可访问名称,未选中项不带', () => {
    render(<SideNav groups={GROUPS} selectedKey="/manage" />)

    expect(screen.getByRole('navigation', { name: '侧边导航' })).toBeTruthy()

    const selected = screen.getByRole('button', { name: '经营工作台' })
    expect(selected.dataset.selected).toBe('true')
    expect(selected.getAttribute('aria-current')).toBe('page')

    const unselected = screen.getByRole('button', { name: '消费工作台' })
    expect(unselected.dataset.selected).toBeUndefined()
    expect(unselected.getAttribute('aria-current')).toBeNull()
  })

  it('折叠态下分组标题不丢失,菜单项仍可按名称访问(data-collapsed 标记)', () => {
    render(<SideNav groups={GROUPS} selectedKey="/" collapsed />)

    const nav = screen.getByRole('navigation', { name: '侧边导航' })
    expect(nav.dataset.collapsed).toBe('true')
    // 分组标题仍在(视觉隐藏的是菜单项文字,不是分组)
    expect(screen.getByText('工作台')).toBeTruthy()
    expect(screen.getByText('监管')).toBeTruthy()
    // 菜单项可访问名称保留(clip 隐藏的文字仍进可访问树)
    expect(screen.getByRole('button', { name: '经营工作台' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '监管工作台' })).toBeTruthy()
  })

  it('点击菜单项回调其 key;未提供 onSelect 时不报错', () => {
    const onSelect = vi.fn()
    const first = render(<SideNav groups={GROUPS} onSelect={onSelect} />)

    fireEvent.click(first.getByRole('button', { name: '监管工作台' }))
    expect(onSelect).toHaveBeenCalledTimes(1)
    expect(onSelect).toHaveBeenCalledWith('/supervise')
    first.unmount()

    // 未提供 onSelect:点击不抛错,按钮仍在
    const second = render(<SideNav groups={GROUPS} />)
    fireEvent.click(second.getByRole('button', { name: '消费工作台' }))
    expect(second.getByRole('button', { name: '消费工作台' })).toBeTruthy()
  })

  it('ariaLabel 可覆盖为其他可访问名称(装配层按角色命名)', () => {
    render(<SideNav groups={GROUPS} ariaLabel="监管端侧边导航" />)

    expect(screen.getByRole('navigation', { name: '监管端侧边导航' })).toBeTruthy()
    expect(screen.queryByRole('navigation', { name: '侧边导航' })).toBeNull()
  })
})
