import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { AppHeader } from './AppHeader'
import type { AppHeaderScope } from './AppHeader'

afterEach(cleanup)

/** 两场景:装配层按「消费(全员)+ 角色所属工作台」算出的典型形态 */
const TWO_SCOPES: AppHeaderScope[] = [
  { key: '/', label: '消费工作台' },
  { key: '/manage', label: '经营工作台' },
]

describe('AppHeader(顶栏,tasks 1.4)', () => {
  it('单角色不渲染场景切换:scopes 只有一项时切换器不出现,其余入口照常可用', () => {
    render(
      <AppHeader
        brand="民生甄选"
        scopes={[{ key: '/', label: '消费工作台' }]}
        currentScope="/"
        onScan={() => {}}
        onOpenFeeDisclosure={() => {}}
        search={<input aria-label="全局搜索" />}
      />,
    )

    expect(screen.queryByRole('navigation', { name: '场景切换' })).toBeNull()
    expect(screen.getByRole('button', { name: '扫码验真' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '费率公示' })).toBeTruthy()
    expect(screen.getByRole('textbox', { name: '全局搜索' })).toBeTruthy()
  })

  it('未读数角标可达可访问名称:角标并入按钮名称,本身对读屏隐藏;封顶显示 99+', () => {
    const { rerender } = render(
      <AppHeader brand="民生甄选" unreadCount={3} onOpenMessages={() => {}} />,
    )

    const messages = screen.getByRole('button', { name: '消息，3 条未读' })
    expect(messages.querySelector('[data-unread]')?.textContent).toBe('3')
    expect(messages.querySelector('[data-unread]')?.getAttribute('aria-hidden')).toBe('true')

    rerender(<AppHeader brand="民生甄选" unreadCount={0} onOpenMessages={() => {}} />)
    expect(screen.getByRole('button', { name: '消息' })).toBeTruthy()
    expect(screen.queryByText('0')).toBeNull()

    rerender(<AppHeader brand="民生甄选" unreadCount={120} onOpenMessages={() => {}} />)
    expect(screen.getByRole('button', { name: '消息，120 条未读' })).toBeTruthy()
    expect(screen.getByText('99+')).toBeTruthy()
  })

  it('槽位缺省不渲染空壳:只给品牌时顶栏无按钮、无切换器、无搜索与个人中心', () => {
    const { container } = render(<AppHeader brand="民生甄选" />)

    expect(screen.getByText('民生甄选')).toBeTruthy()
    expect(container.querySelector('button')).toBeNull()
    expect(container.querySelector('nav')).toBeNull()
    expect(container.querySelector('[data-header-search]')).toBeNull()
    expect(container.querySelector('[data-header-account]')).toBeNull()
  })

  it('多场景渲染切换器:当前场景带 data-current,点击其他场景回调其 key', () => {
    const onScopeChange = vi.fn()
    render(
      <AppHeader
        brand="民生甄选"
        scopes={TWO_SCOPES}
        currentScope="/manage"
        onScopeChange={onScopeChange}
        account={<a href="/me/account">个人中心</a>}
      />,
    )

    const current = screen.getByRole('button', { name: '经营工作台' })
    expect(current.dataset.current).toBe('true')
    expect(current.getAttribute('aria-current')).toBe('true')
    expect(screen.getByRole('button', { name: '消费工作台' }).dataset.current).toBeUndefined()
    expect(screen.getByRole('link', { name: '个人中心' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '消费工作台' }))
    expect(onScopeChange).toHaveBeenCalledTimes(1)
    expect(onScopeChange).toHaveBeenCalledWith('/')
  })
})
