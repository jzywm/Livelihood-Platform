import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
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

describe('SideNav(侧边导航,tasks 2.2)', () => {
  it('导航地标可被 getByRole 命中,当前项带 aria-current="page" 与 data-item-key/data-selected', () => {
    render(<SideNav groups={GROUPS} selectedKey="/manage" />)

    // 导航地标(design.md D3:antd Menu 只给 ul[role=menu],地标由外层 <nav> 提供)
    const nav = screen.getByRole('navigation', { name: '侧边导航' })
    expect(nav).toBeTruthy()
    // 当前项:antd 菜单项是 menuitem,按可访问名称命中
    const current = within(nav).getByRole('menuitem', { name: '经营工作台' })
    expect(current.getAttribute('aria-current')).toBe('page')
    expect(current.dataset.itemKey).toBe('/manage')
    expect(current.dataset.selected).toBe('true')

    // 未选中项:不冒充当前页,也不带选中数据属性
    const other = within(nav).getByRole('menuitem', { name: '消费工作台' })
    expect(other.dataset.itemKey).toBe('/')
    expect(other.dataset.selected).toBeUndefined()
    expect(other.getAttribute('aria-current')).toBeNull()
  })

  it('折叠态 data-collapsed 标记、分组标题与菜单项可访问名称保留,data-group-key 不丢', () => {
    render(<SideNav groups={GROUPS} selectedKey="/" collapsed />)

    const nav = screen.getByRole('navigation', { name: '侧边导航' })
    expect(nav.dataset.collapsed).toBe('true')
    // 分组标题仍在,且 data-group-key 落在包含标题的分组容器上(装配层/外壳断言口径)
    const workbenchTitle = within(nav).getByText('工作台')
    expect(workbenchTitle.closest('[data-group-key]')?.getAttribute('data-group-key')).toBe(
      'workbench',
    )
    expect(within(nav).getByText('监管')).toBeTruthy()
    expect(nav.querySelectorAll('[data-group-key]')).toHaveLength(2)
    // 菜单项文字视觉隐藏,但可访问名称保留(仍可按 menuitem + 名称命中)
    expect(within(nav).getByRole('menuitem', { name: '经营工作台' })).toBeTruthy()
    expect(within(nav).getByRole('menuitem', { name: '监管工作台' })).toBeTruthy()
  })

  it('点击菜单项回调其 key;未提供 onSelect 时不报错', () => {
    const onSelect = vi.fn()
    const first = render(<SideNav groups={GROUPS} onSelect={onSelect} />)

    fireEvent.click(first.getByRole('menuitem', { name: '监管工作台' }))
    expect(onSelect).toHaveBeenCalledTimes(1)
    expect(onSelect).toHaveBeenCalledWith('/supervise')
    first.unmount()

    // 未提供 onSelect:点击不抛错,菜单项仍在
    const second = render(<SideNav groups={GROUPS} />)
    fireEvent.click(second.getByRole('menuitem', { name: '消费工作台' }))
    expect(second.getByRole('menuitem', { name: '消费工作台' })).toBeTruthy()
  })

  it('ariaLabel 可覆盖为其他可访问名称(装配层按角色命名)', () => {
    render(<SideNav groups={GROUPS} ariaLabel="监管端侧边导航" />)

    expect(screen.getByRole('navigation', { name: '监管端侧边导航' })).toBeTruthy()
    expect(screen.queryByRole('navigation', { name: '侧边导航' })).toBeNull()
  })
})