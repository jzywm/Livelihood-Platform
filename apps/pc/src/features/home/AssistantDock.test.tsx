import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { Role, clearSession, setSession } from '@minsheng/shared'
import { AssistantDock } from './AssistantDock'
import { useSessionStore } from '../../stores/sessionStore'

/**
 * 问一问挂载位 + 助手 J-02 可跳转目标(tasks 3.3)。
 *
 * 组件自 tasks 3.3 起消费路由环境(`useNavigate`)与角色集合镜像(`permissionStore`),
 * 故所有用例统一在 `MemoryRouter` 内渲染;跳转断言沿用仓库既有的 `LocationProbe` 探针
 * (写法同 RootLayout.test / QuickEntries.test)。
 *
 * 参数化白名单页(S-02 `/shops/:id`、S-06 `/trace/:code`)是路由模板,不是可落地地址:
 * 它们只作为「需在对话中指定对象」的提示项出现,不得渲染成按钮、不得调用 confirm、不得导航。
 */
function LocationProbe() {
  const location = useLocation()
  return <p data-testid="location-probe">{location.pathname}</p>
}

function renderDock() {
  render(
    <MemoryRouter initialEntries={['/']}>
      <AssistantDock />
      <LocationProbe />
    </MemoryRouter>,
  )
}

/**
 * 会话注入:shared auth 是事实源、sessionStore 只是镜像,写完必须 syncFromAuth
 * (permissionStore 再单向镜像 sessionStore,组件订阅的正是这层角色集合)。
 */
function loginAs(roles: readonly Role[], primaryRole: Role = roles[0] ?? Role.CONSUMER) {
  setSession({ token: 'jwt-token', roles, primaryRole })
  useSessionStore.getState().syncFromAuth()
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  clearSession()
  useSessionStore.getState().logout()
})

/** 常驻按钮:可访问名称「问一问」(线框 G-10 收起态文案) */
const dockButton = (): HTMLButtonElement =>
  screen.getByRole('button', { name: '问一问' }) as HTMLButtonElement

/** 抽屉占位说明(任务 5.1:内容组件待 ASSIST 前端变更交付) */
const PLACEHOLDER_TEXT = '助手对话内容组件待 ASSIST 前端变更交付。'

/** 抽屉内可点击目标地标(只包含精确路径条目,参数化页不进这里) */
const jumpNav = (): HTMLElement | null => screen.queryByRole('navigation', { name: '助手可跳转页面' })

/** 参数化目标提示项(不可点击,文案含页面名 +「需在对话中指定对象」) */
const paramItems = (): HTMLElement[] => screen.queryAllByTestId('assistant-param-target')

/** 当前地址(探针读取,未跳转时恒为 `/`) */
const currentPath = (): string | null => screen.getByTestId('location-probe').textContent

/** 打开抽屉并等到容器挂载(antd 挂载有时序,以 findBy 等待) */
async function openDrawer(): Promise<void> {
  fireEvent.click(dockButton())
  expect(await screen.findByTestId('assistant-drawer')).toBeTruthy()
}

describe('问一问挂载位(任务 5.1 / 线框 G-10)', () => {
  it('右侧常驻按钮渲染:屏幕右缘 fixed 定位、可聚焦、默认收起', () => {
    renderDock()

    const button = dockButton()
    // 挂载位结构:屏幕右缘 + position: fixed(G-10 收起态:屏幕右缘竖排侧边按钮)
    expect(button.style.position).toBe('fixed')
    expect(button.style.right).toBe('0px')
    // 可聚焦:键盘可达
    button.focus()
    expect(document.activeElement).toBe(button)
    expect(button.getAttribute('aria-expanded')).toBe('false')
    // 默认收起:Drawer 受控 open=false + destroyOnHidden,内容不渲染、不残留隐藏 DOM
    expect(screen.queryByTestId('assistant-drawer')).toBeNull()
    expect(screen.queryByText(PLACEHOLDER_TEXT)).toBeNull()
  })

  it('点击常驻按钮展开右侧抽屉:容器挂载、占位说明在场', async () => {
    renderDock()

    await openDrawer()

    // 抽屉内占位说明在场(任务 5.1 验收点:挂载位结构断言)
    expect(screen.getByText(PLACEHOLDER_TEXT)).toBeTruthy()
    // 抽屉标题照线框 G-10:「民生小助手(问一问)」
    expect(screen.getByText('民生小助手（问一问）')).toBeTruthy()
    // 按钮开合态同步(常驻按钮承担再点收起,读屏经 aria-expanded 感知)
    expect(dockButton().getAttribute('aria-expanded')).toBe('true')
  })

  it('再点常驻按钮收起:受控 open 回落 false,内容卸载', async () => {
    renderDock()

    await openDrawer()

    fireEvent.click(dockButton())

    // Drawer API 受控口径:open=false + destroyOnHidden → 内容卸载而非隐藏残留
    await waitFor(() => expect(screen.queryByTestId('assistant-drawer')).toBeNull())
    expect(screen.queryByText(PLACEHOLDER_TEXT)).toBeNull()
    expect(dockButton().getAttribute('aria-expanded')).toBe('false')
  })

  it('抽屉自身关闭通道(Esc)走 onClose:挂载位回到收起态', async () => {
    renderDock()

    await openDrawer()

    // Drawer 的受控关闭回调:面板上按 Esc 触发 onClose(与 @minsheng/ui Drawer 测试同口径)
    const panel = document.querySelector('.ant-drawer-content') as HTMLElement
    expect(panel).not.toBeNull()
    fireEvent.keyDown(panel, { key: 'Escape', keyCode: 27 })

    // onClose 已接线:open 回落 false,内容卸载,按钮回到收起态后可再次展开
    await waitFor(() => expect(screen.queryByTestId('assistant-drawer')).toBeNull())
    expect(dockButton().getAttribute('aria-expanded')).toBe('false')
  })
})

/** IA:374 白名单 6 条中,共享能力域的两条(CONSUMER 可达)都是**参数化页**:S-02、S-06 */
const PARAM_TARGET_S02 = '一店一档档案公开页'
const PARAM_TARGET_S06 = '扫码验真/溯源结果页'
const PARAM_TARGET_NAMES = [PARAM_TARGET_S02, PARAM_TARGET_S06]
/** 经营端精确路径目标 M-10「工资代付」`/manage/payroll`:MERCHANT 下可点击 */
const EXACT_TARGET_M10 = '工资代付'
const EXACT_TARGET_M10_PATH = '/manage/payroll'
/** 监管 / 运营目标:仅 CONSUMER 时 MUST NOT 出现(越权目标被过滤) */
const OTHER_SCOPE_TARGET_NAMES = ['预警看板', '工单分派/升级', '配送运营工作台']
/** S-01 `/shops` 未标注「白名单可跳」:即便全员可见也不得成为助手目标 */
const NON_WHITELIST_NAME = '商户搜索/列表'
/** 参数化目标提示文案的固定后缀 */
const PARAM_HINT = '需在对话中指定对象'

describe('助手 J-02 可跳转目标(tasks 3.3 / spec platform-frontend-assistant-jump)', () => {
  it('仅 CONSUMER:共享白名单页是参数化页,可见但不可点击;越权与非白名单页不出现', async () => {
    loginAs([Role.CONSUMER], Role.CONSUMER)
    // 提示项不可点击:点击也不得弹确认、不得导航
    const confirmSpy = vi.spyOn(window, 'confirm')
    renderDock()

    await openDrawer()

    // 参数化白名单页以提示项呈现:文案含页面名 +「需在对话中指定对象」
    const items = paramItems()
    expect(items).toHaveLength(2)
    const hints = items.map((item) => item.textContent ?? '')
    for (const name of PARAM_TARGET_NAMES) {
      expect(hints.some((text) => text.includes(name) && text.includes(PARAM_HINT))).toBe(true)
    }
    // 不是按钮:参数化页不得渲染为可点击控件
    for (const item of items) {
      expect(item.tagName).not.toBe('BUTTON')
      expect(item.querySelector('button')).toBeNull()
    }
    expect(screen.queryByRole('button', { name: /一店一档|扫码验真/ })).toBeNull()
    // 只有参数化目标:不渲染空的跳转地标,也不说「暂无可跳转页面」
    expect(jumpNav()).toBeNull()
    expect(screen.queryByText('当前账号暂无可跳转页面')).toBeNull()

    // 点击提示项:不调用 confirm、不导航
    fireEvent.click(items[0] as HTMLElement)
    expect(confirmSpy).not.toHaveBeenCalled()
    expect(currentPath()).toBe('/')

    // 越权目标被过滤:M-10 / R-05 / R-12 / O-01 不得出现
    expect(screen.queryByRole('button', { name: EXACT_TARGET_M10 })).toBeNull()
    for (const name of OTHER_SCOPE_TARGET_NAMES) {
      expect(screen.queryByRole('button', { name })).toBeNull()
    }
    // 非白名单 / 外部链接:S-01「商户搜索/列表」既不是按钮也不在提示项里
    expect(screen.queryByRole('button', { name: NON_WHITELIST_NAME })).toBeNull()
    expect(hints.join('|')).not.toContain(NON_WHITELIST_NAME)
    expect(hints.join('|')).not.toContain('http')
    // 占位说明仍在(内容组件仍待 ASSIST 变更交付),不被目标列表挤掉
    expect(screen.getByText(PLACEHOLDER_TEXT)).toBeTruthy()
  })

  it('无任何角色时:不渲染空地标与参数化提示,改给一句可理解的说明', async () => {
    renderDock()

    await openDrawer()

    expect(jumpNav()).toBeNull()
    expect(paramItems()).toHaveLength(0)
    expect(screen.getByText('当前账号暂无可跳转页面')).toBeTruthy()
  })

  it('确认中取消:停在当前页,地址不变(spec「用户取消不跳转」)', async () => {
    loginAs([Role.MERCHANT], Role.MERCHANT)
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false)
    renderDock()

    await openDrawer()
    expect(currentPath()).toBe('/')

    // M-10 是精确路径目标:可点击,点击先确认
    fireEvent.click(screen.getByRole('button', { name: EXACT_TARGET_M10 }))

    expect(confirmSpy).toHaveBeenCalledTimes(1)
    const message = confirmSpy.mock.calls[0]?.[0] ?? ''
    expect(message).toContain(EXACT_TARGET_M10)
    expect(currentPath()).toBe('/')
  })

  it('确认后跳转:地址变为目标路径,且不跳模板字面量(spec「用户确认后跳转」)', async () => {
    loginAs([Role.MERCHANT], Role.MERCHANT)
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)
    renderDock()

    await openDrawer()
    expect(currentPath()).toBe('/')

    fireEvent.click(screen.getByRole('button', { name: EXACT_TARGET_M10 }))

    expect(confirmSpy).toHaveBeenCalledTimes(1)
    // M-10 注册表 path 是精确路径 `/manage/payroll`(不含 `:` 动态段)
    expect(currentPath()).toBe(EXACT_TARGET_M10_PATH)
    expect(currentPath()).not.toContain(':')
  })

  it('角色集合变化后目标实时更新:新角色按钮出现,参数化页仍只是提示项(spec「角色变化后目标更新」)', async () => {
    loginAs([Role.CONSUMER], Role.CONSUMER)
    renderDock()

    await openDrawer()
    expect(screen.queryByRole('button', { name: EXACT_TARGET_M10 })).toBeNull()
    expect(paramItems()).toHaveLength(2)

    // 换成经营角色:精确路径目标 M-10 以按钮出现,S-02/S-06 仍不可点击
    await act(async () => {
      loginAs([Role.MERCHANT], Role.MERCHANT)
    })
    expect(await screen.findByRole('button', { name: EXACT_TARGET_M10 })).toBeTruthy()
    expect(jumpNav()).not.toBeNull()
    expect(screen.queryByRole('button', { name: /一店一档|扫码验真/ })).toBeNull()
    expect(paramItems()).toHaveLength(2)

    // 再换成监管角色:经营目标 MUST NOT 保留,监管目标出现
    await act(async () => {
      loginAs([Role.REGULATOR], Role.REGULATOR)
    })
    expect(await screen.findByRole('button', { name: '预警看板' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: EXACT_TARGET_M10 })).toBeNull()
  })
})