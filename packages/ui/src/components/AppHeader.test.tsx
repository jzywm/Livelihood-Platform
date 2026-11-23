import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { AppHeader } from './AppHeader'
import type { AppHeaderScope } from './AppHeader'

// tasks 2.1:顶栏内部改由 antd 外壳件承载(design.md D1)——根节点是 `Layout.Header`,
// 消息未读数走 `Badge`,个人中心槽由 `Dropdown` 承接触发体。对外的 `AppHeaderProps` 与
// 既有 `data-*`、文案、回调语义一律不变(design.md D2/D3),故四个用例的意图与例数保持不变,
// 只补结构断言(header 标签 / Dropdown 触发体 / Badge 计数)。
// tasks 2.5 N5/N6 补测:前四例覆盖收窄面 N1–N4;N5(账号下拉固化、菜单项恒空)与
// N6(className/style/theme 不外露)此前无用例,本文件末两例补齐,例数由 4 增至 6。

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
        testId="app-header-under-test"
      />,
    )

    // 结构断言:根节点仍是 header 地标,但已换成 antd `Layout.Header`;
    // `testId` 字段照旧落到 data-testid(签名不变、消费点不变)。
    const header = screen.getByRole('banner')
    expect(header.tagName).toBe('HEADER')
    expect(header.classList.contains('ant-layout-header')).toBe(true)
    expect(header.getAttribute('data-testid')).toBe('app-header-under-test')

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
    // 结构断言:计数由 antd `Badge` 渲染(.ant-badge-count),包裹层仍对读屏隐藏
    const badgeCount = messages.querySelector('.ant-badge-count')
    expect(badgeCount).not.toBeNull()
    expect(badgeCount?.textContent).toBe('3')
    expect(messages.querySelector('[data-unread]')?.textContent).toBe('3')
    expect(messages.querySelector('[data-unread]')?.getAttribute('aria-hidden')).toBe('true')

    rerender(<AppHeader brand="民生甄选" unreadCount={0} onOpenMessages={() => {}} />)
    expect(screen.getByRole('button', { name: '消息' })).toBeTruthy()
    expect(screen.queryByText('0')).toBeNull()
    // 未读为 0 时不渲染角标(showZero 保持关闭)
    expect(messages.querySelector('.ant-badge-count')).toBeNull()

    rerender(<AppHeader brand="民生甄选" unreadCount={120} onOpenMessages={() => {}} />)
    expect(screen.getByRole('button', { name: '消息，120 条未读' })).toBeTruthy()
    // Badge 的 overflowCount 保持 99:封顶显示 99+,与改前一致
    expect(messages.querySelector('[data-unread]')?.textContent).toBe('99+')
    expect(screen.getByText('99+')).toBeTruthy()
  })

  it('槽位缺省不渲染空壳:只给品牌时顶栏无按钮、无切换器、无搜索与个人中心', () => {
    const { container } = render(<AppHeader brand="民生甄选" />)

    expect(screen.getByText('民生甄选')).toBeTruthy()
    // 结构断言:外壳根节点已是 antd `Layout.Header`
    expect(container.querySelector('header.ant-layout-header')).not.toBeNull()
    expect(container.querySelector('button')).toBeNull()
    expect(container.querySelector('nav')).toBeNull()
    expect(container.querySelector('[data-header-search]')).toBeNull()
    expect(container.querySelector('[data-header-account]')).toBeNull()
    // account 缺省时连 Dropdown 触发体都不渲染(不留空壳)
    expect(container.querySelector('.ant-dropdown-trigger')).toBeNull()
  })

  it('多场景渲染切换器:当前场景带 data-current,点击其他场景回调其 key', () => {
    const onScopeChange = vi.fn()
    const { container } = render(
      <AppHeader
        brand="民生甄选"
        scopes={TWO_SCOPES}
        currentScope="/manage"
        onScopeChange={onScopeChange}
        account={<a href="/me/account">个人中心</a>}
      />,
    )

    // 结构断言:个人中心槽是 antd `Dropdown` 的触发体(类名由 Dropdown 注入),
    // 账号节点仍是调用方传入的原样内容(不透传底层属性)
    const accountSlot = container.querySelector('[data-header-account]')
    expect(accountSlot).not.toBeNull()
    expect(accountSlot?.classList.contains('ant-dropdown-trigger')).toBe(true)

    const current = screen.getByRole('button', { name: '经营工作台' })
    expect(current.dataset.current).toBe('true')
    expect(current.getAttribute('aria-current')).toBe('true')
    expect(screen.getByRole('button', { name: '消费工作台' }).dataset.current).toBeUndefined()
    expect(screen.getByRole('link', { name: '个人中心' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '消费工作台' }))
    expect(onScopeChange).toHaveBeenCalledTimes(1)
    expect(onScopeChange).toHaveBeenCalledWith('/')
  })

  // 收窄面 N5(README §5.1.2):`AppHeaderProps` 只有 `account` 触发体、没有账号菜单字段,
  // 故内部 `Dropdown` 的 `items` 恒为空数组,`trigger` 固定为 click、`placement` 固定为
  // bottomRight。这里断言「有 account 时有触发体,但开合不产生任何菜单项、也不抛错」。
  it('账号菜单项恒空、开合不崩:有 account 时触发体存在,点击、聚焦与悬停都不出菜单项', () => {
    const { container } = render(
      <AppHeader
        brand="民生甄选"
        account={
          <button type="button" aria-label="个人中心">
            个人中心
          </button>
        }
      />,
    )

    // 触发体存在:account 节点由 Dropdown 包裹(`ant-dropdown-trigger` 由 Dropdown 注入)
    const trigger = container.querySelector('[data-header-account]')
    expect(trigger).not.toBeNull()
    expect(trigger?.classList.contains('ant-dropdown-trigger')).toBe(true)
    expect(screen.getByLabelText('个人中心')).toBeTruthy()

    // 未交互时没有任何菜单项:菜单项在 props 层没有来源,不臆造下拉文案
    expect(screen.queryAllByRole('menuitem')).toHaveLength(0)

    // 开合不崩:click 是唯一开合方式(trigger 固定为 click),点击后仍无菜单项
    expect(() => {
      fireEvent.click(trigger as Element)
    }).not.toThrow()
    expect(screen.queryAllByRole('menuitem')).toHaveLength(0)
    expect(container.querySelectorAll('.ant-dropdown-menu-item')).toHaveLength(0)

    // 聚焦触发体同样不展开菜单(开合不崩),也不抛错
    expect(() => {
      fireEvent.focus(screen.getByLabelText('个人中心'))
    }).not.toThrow()
    expect(screen.queryAllByRole('menuitem')).toHaveLength(0)

    // 收窄的触发方式:悬停不打开(若放宽为 hover 触发,此断言会先失败)
    expect(() => {
      fireEvent.mouseEnter(trigger as Element)
    }).not.toThrow()
    expect(screen.queryAllByRole('menuitem')).toHaveLength(0)
  })

  // 收窄面 N6(README §5.1.2):根节点固定为 `Layout.Header`,尺寸/底色/边框/行高由封装层
  // 固化,`className` / `style` / `theme` / `prefixCls` 不开放 —— 页面不得覆写外观。这是类型层
  // 收窄,由 `pnpm typecheck`(packages/ui/tsconfig.json 含 src)兜住;约束若被放宽,下面四行
  // 不再报错,`@ts-expect-error` 会以「未使用的指令」反过来让 tsc 失败。
  it('页面不得覆写外观:className / style / theme / prefixCls 不在 AppHeaderProps 里,类型层拒绝编译', () => {
    // @ts-expect-error 外观由封装层固化(56px、白底、1px 下边框),页面不得用 className 覆写
    const withClassName = <AppHeader className="page-header" />
    // @ts-expect-error 内联 style 同样不开放:13 页共享同一视觉基线
    const withStyle = <AppHeader style={{ background: 'red' }} />
    // @ts-expect-error theme 不开放:配色只能来自上游 ThemeProvider / 令牌
    const withTheme = <AppHeader theme={{ token: { colorBgContainer: 'red' } }} />
    // @ts-expect-error prefixCls 不开放:类名前缀是外壳契约,页面不得换一套 skin
    const withPrefixCls = <AppHeader prefixCls="page" />

    // 仅验证类型层:四处反例都不可赋值,运行期不会渲染它们
    expect([withClassName, withStyle, withTheme, withPrefixCls]).toHaveLength(4)
  })
})
