import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { AppShell } from './AppShell'

// tasks 2.3 / design.md D9-1:`Layout/Sider/Content` 下沉到本包后,这里锁三件事——
// 1) 三个槽位与两个地标(`main` 由外壳给、`nav` 由 SideNav 给且不被吞掉);
// 2) 折叠受控:宽度 200/64 只在 `collapsed` 变化时变,trigger 只回调目标态;
// 3) 侧栏槽缺省时不渲染侧栏与折叠控件(未登录态不出现空壳)。

afterEach(cleanup)

/** 侧栏桩:用带可访问名称的 `nav` 模拟 SideNav,断言外壳不会替换/吞掉这个地标 */
function siderStub() {
  return (
    <nav aria-label="侧边导航">
      <span>任务列表</span>
    </nav>
  )
}

describe('AppShell(后台外壳,tasks 2.3 / design.md D9-1)', () => {
  it('header/sider/children 三槽原位渲染:顶栏在内容之上,内容区仍是 main 地标', () => {
    render(
      <AppShell
        header={<header data-testid="probe-header">顶栏</header>}
        sider={siderStub()}
        testId="shell"
      >
        <p data-testid="probe-content">内容</p>
      </AppShell>,
    )

    const shell = screen.getByTestId('shell')
    expect(shell.classList.contains('ant-layout')).toBe(true)

    const header = screen.getByTestId('probe-header')
    // 顶栏槽在内容槽之前:Layout 纵向排列,先顶栏后横向区
    expect(header.compareDocumentPosition(screen.getByRole('main'))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    )

    // 内容区由 Layout.Content 承担 -> 标签是 main,类名可核对(主地标唯一)
    const main = screen.getByRole('main')
    expect(main.tagName).toBe('MAIN')
    expect(main.classList.contains('ant-layout-content')).toBe(true)
    expect(screen.getByTestId('probe-content')).toBeTruthy()
  })

  it('栏地标不被吞掉:SideNav 的 nav 仍在,折叠控件位于 Sider 底部且带可访问名称', () => {
    render(<AppShell sider={siderStub()} testId="shell" />)

    expect(screen.getByRole('navigation', { name: '侧边导航' })).toBeTruthy()

    const sider = document.querySelector('aside.ant-layout-sider')
    expect(sider).not.toBeNull()
    expect(sider?.contains(screen.getByRole('navigation', { name: '侧边导航' }))).toBe(true)

    // 折叠入口回到 Sider 原生 trigger(位置在 aside 内、底部),不再是全高「收起」条
    const trigger = screen.getByTestId('shell-sider-trigger')
    expect(trigger.closest('.ant-layout-sider-trigger')).not.toBeNull()
    expect(sider?.contains(trigger)).toBe(true)
    expect(trigger.getAttribute('aria-label')).toBe('收起侧边导航')
    expect(trigger.textContent).toBe('收起')
  })

  it('折叠态受控:默认展开 200px,传入 collapsed 后 64px 且 trigger 名称反转', () => {
    const { container, rerender } = render(<AppShell sider={siderStub()} testId="shell" />)

    const sider = container.querySelector<HTMLElement>('aside.ant-layout-sider')
    expect(sider).not.toBeNull()
    expect(sider?.style.width).toBe('200px')

    rerender(<AppShell sider={siderStub()} collapsed testId="shell" />)

    const collapsedSider = container.querySelector<HTMLElement>('aside.ant-layout-sider')
    expect(collapsedSider?.style.width).toBe('64px')
    // 折叠态下侧栏仍在 DOM 里(菜单项文字由 SideNav 视觉隐藏),不整块卸载
    expect(screen.getByRole('navigation', { name: '侧边导航' })).toBeTruthy()
    expect(screen.getByTestId('shell-sider-trigger').getAttribute('aria-label')).toBe(
      '展开侧边导航',
    )
    expect(screen.getByTestId('shell-sider-trigger').textContent).toBe('展开')
  })

  it('trigger 只回调目标态、不自行折叠:onCollapse 收到 true,宽度仍由 collapsed 决定', () => {
    const onCollapse = vi.fn()
    const { container } = render(
      <AppShell sider={siderStub()} collapsed={false} onCollapse={onCollapse} testId="shell" />,
    )

    fireEvent.click(screen.getByTestId('shell-sider-trigger'))

    expect(onCollapse).toHaveBeenCalledTimes(1)
    expect(onCollapse).toHaveBeenCalledWith(true)
    // 受控组件:调用方没有回写 collapsed,宽度不因点击而变化(折叠态唯一事实源在调用方)
    expect(container.querySelector<HTMLElement>('aside.ant-layout-sider')?.style.width).toBe('200px')
  })

  it('侧栏槽缺省:不渲染侧栏与折叠控件,顶栏与内容区照常(未登录态不留空壳)', () => {
    render(
      <AppShell header={<header data-testid="probe-header">顶栏</header>} testId="shell">
        <p>登录页</p>
      </AppShell>,
    )

    expect(document.querySelector('.ant-layout-sider')).toBeNull()
    expect(screen.queryByTestId('shell-sider-trigger')).toBeNull()
    expect(screen.getByTestId('probe-header')).toBeTruthy()
    expect(screen.getByRole('main')).toBeTruthy()
  })
})