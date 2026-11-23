import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { Role, clearSession, setSession } from '@minsheng/shared'
import { AssistantDock } from './AssistantDock'
import { useSessionStore } from '../../stores/sessionStore'
import { ROUTE_REGISTRY } from '../../routes/registry'
import type { RouteEntry } from '../../routes/registry'

/**
 * 问一问挂载位 + 助手 J-02 可跳转目标(tasks 3.3)。
 *
 * 组件自 tasks 3.3 起消费路由环境(`useNavigate`)与角色集合镜像(`permissionStore`),
 * 故所有用例统一在 `MemoryRouter` 内渲染;跳转断言沿用仓库既有的 `LocationProbe` 探针
 * (写法同 RootLayout.test / QuickEntries.test)。
 *
 * 参数化白名单页(S-02 `/shops/:id`、S-06 `/trace/:code`)是路由模板,不是可落地地址:
 * 它们只作为「需在对话中指定对象」的提示项出现,不得渲染成按钮、不得调用 confirm、不得导航。
 * 已验收注册表里这两条属技术底座、不在白名单,故该行为由本文件的 mutation 用例临时构造覆盖。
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

/**
 * 用例内临时改注册表后的还原动作：用例自身 `finally` 还原一次，`afterEach` 再兜底一次，
 * 保证任一条用例中途失败也不会把改动漏给其它用例（沿 `routes/router.test.tsx` /
 * `layouts/RootLayout.test.tsx` 的 mutation 写法：`RouteEntry` 字段是 readonly，
 * 但注册表数组可原地换元素，用展开构造替换后的条目）。
 */
const pendingRestores: Array<() => void> = []

function restoreRegistry(): void {
  while (pendingRestores.length > 0) pendingRestores.pop()?.()
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  clearSession()
  useSessionStore.getState().logout()
  restoreRegistry()
})

/** 常驻按钮:可访问名称「问一问」(线框 G-10 收起态文案) */
const dockButton = (): HTMLButtonElement =>
  screen.getByRole('button', { name: '问一问' }) as HTMLButtonElement

/** 抽屉占位说明(任务 5.1:内容组件待 ASSIST 前端变更交付) */
const PLACEHOLDER_TEXT = '助手对话内容组件待 ASSIST 前端变更交付。'

/** 抽屉内可点击目标地标(只包含精确路径条目,参数化页不进这里) */
const jumpNav = (): HTMLElement | null =>
  screen.queryByRole('navigation', { name: '助手可跳转页面' })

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

/**
 * 已验收白名单 = PC 主线 ∩ 注册表标注可跳 ∩ 当前用户可进入（design.md D5）：
 * - 经营侧：[M-01, M-22, M-25]（注册表顺序）；
 * - 监管侧：[R-01, R-02, R-11]（注册表顺序）；
 * - CONSUMER / SUPPLIER / OPERATOR / WORKER / RIDER：白名单为空。
 * 底座页（含原白名单 S-02）与非 PC 承载页（含原白名单 M-10 / R-05 / R-12 / O-01）都不再出现。
 */
const MERCHANT_TARGET_NAMES = ['经营工作台', '商品上架管理', '订单管理（发货/收款/退货）'] as const
const REGULATOR_TARGET_NAMES = ['监管工作台', '全量档案核验', '资金流水审计'] as const
/** 经营端精确路径目标 M-22「商品上架管理」`/manage/products`：确认后跳转的落地目标 */
const EXACT_TARGET_M22 = '商品上架管理'
const EXACT_TARGET_M22_PATH = '/manage/products'
/** 参数化白名单页在已验收注册表里属技术底座（delivery = base），仅供 mutation 用例构造临时白名单 */
const PARAM_TARGET_S02 = '一店一档档案公开页'
/** 非 PC 承载 / 越权目标：任何角色都不得出现（原白名单 R-05、R-12、O-01） */
const OTHER_SCOPE_TARGET_NAMES = ['预警看板', '工单分派/升级', '配送运营工作台'] as const
/** S-01 `/shops` 未标注「白名单可跳」:即便全员可见也不得成为助手目标 */
const NON_WHITELIST_NAME = '商户搜索/列表'
/** 参数化目标提示文案的固定后缀 */
const PARAM_HINT = '需在对话中指定对象'
/** 无目标时的说明文案(不渲染空地标,给一句可理解的话) */
const EMPTY_TARGETS_TEXT = '当前账号暂无可跳转页面'

/** 跳转地标内的可点击目标名(顺序即渲染顺序,用于断言注册表顺序) */
function jumpTargetNames(): string[] {
  const nav = jumpNav()
  return nav === null
    ? []
    : within(nav)
        .getAllByRole('button')
        .map((button) => button.textContent ?? '')
}

describe('助手 J-02 可跳转目标(tasks 3.3 / spec platform-frontend-assistant-jump)', () => {
  it('仅 CONSUMER:白名单为空,不渲染参数化提示与跳转地标,改给一句可理解的说明', async () => {
    loginAs([Role.CONSUMER], Role.CONSUMER)
    // 无目标时不应有按钮可点:点击更不得弹确认、不得导航
    const confirmSpy = vi.spyOn(window, 'confirm')
    renderDock()

    await openDrawer()

    // 白名单为空:没有可点击地标,也没有参数化提示项
    expect(jumpNav()).toBeNull()
    expect(jumpTargetNames()).toEqual([])
    expect(paramItems()).toHaveLength(0)
    // 但必须给一句可理解的说明,而不是空白
    expect(screen.getByText(EMPTY_TARGETS_TEXT)).toBeTruthy()
    expect(screen.getByText(PLACEHOLDER_TEXT)).toBeTruthy()

    // 越权 / 非 PC 承载目标不出现(原白名单 M-10 / R-05 / R-12 / O-01)
    expect(screen.queryByRole('button', { name: EXACT_TARGET_M22 })).toBeNull()
    for (const name of OTHER_SCOPE_TARGET_NAMES) {
      expect(screen.queryByRole('button', { name })).toBeNull()
    }
    // 非白名单页 S-01 与本就不在 PC 交付面的参数化页也不得出现
    expect(screen.queryByRole('button', { name: NON_WHITELIST_NAME })).toBeNull()
    expect(screen.queryByRole('button', { name: PARAM_TARGET_S02 })).toBeNull()
    expect(paramItems()).toHaveLength(0)
    expect(confirmSpy).not.toHaveBeenCalled()
    expect(currentPath()).toBe('/')

    // OPERATOR 同样不在 PC 交付面(其角色域无主线条目):口径一致为空
    await act(async () => {
      loginAs([Role.OPERATOR], Role.OPERATOR)
    })
    expect(await screen.findByText(EMPTY_TARGETS_TEXT)).toBeTruthy()
    expect(jumpNav()).toBeNull()
    expect(jumpTargetNames()).toEqual([])
    expect(paramItems()).toHaveLength(0)
    expect(screen.queryByRole('button', { name: '配送运营工作台' })).toBeNull()
    expect(confirmSpy).not.toHaveBeenCalled()
    expect(currentPath()).toBe('/')
  })

  /**
   * 参数化页「可见但不可点击」的覆盖靠 mutation 保住:已验收注册表里 S-02(`/shops/:id`)属技术底座,
   * 不在白名单;用例内临时把它的交付归属改成 PC 主线(只改注册表字段,不动 whitelist.ts / registry.ts),
   * 断言它作为参数化目标出现、不可点击、点击不确认也不导航(尤其不导航到 `/shops/:id` 模板字面量)。
   */
  it('参数化白名单页:可见但不可点击,不导航模板字面量(spec「参数化页仅提示」)', async () => {
    const registry = ROUTE_REGISTRY as unknown as RouteEntry[]
    const index = registry.findIndex((entry) => entry.pageId === 'S-02')
    const original = registry[index]
    if (original === undefined) throw new Error('注册表缺少 S-02')
    const restore = () => {
      registry[index] = original
    }
    pendingRestores.push(restore)

    loginAs([Role.CONSUMER], Role.CONSUMER)
    const confirmSpy = vi.spyOn(window, 'confirm')
    try {
      // 只改交付归属(base → in-scope):不新增清单、不改实现
      registry[index] = { ...original, delivery: 'in-scope' }
      renderDock()
      await openDrawer()

      const items = paramItems()
      expect(items).toHaveLength(1)
      expect(items[0]?.textContent).toContain(PARAM_TARGET_S02)
      expect(items[0]?.textContent).toContain(PARAM_HINT)
      // 不是按钮:参数化页不得渲染为可点击控件
      expect(items[0]?.tagName).not.toBe('BUTTON')
      expect(items[0]?.querySelector('button')).toBeNull()
      expect(screen.queryByRole('button', { name: PARAM_TARGET_S02 })).toBeNull()
      // 只有参数化目标:不渲染空跳转地标,也不说「暂无可跳转页面」
      expect(jumpNav()).toBeNull()
      expect(screen.queryByText(EMPTY_TARGETS_TEXT)).toBeNull()

      // 点击提示项:不调用 confirm、不导航,更不落到模板字面量 `/shops/:id`
      fireEvent.click(items[0] as HTMLElement)
      expect(confirmSpy).not.toHaveBeenCalled()
      expect(currentPath()).toBe('/')
      expect(currentPath()).not.toBe('/shops/:id')
      expect(currentPath()).not.toContain(':')
    } finally {
      restore()
      cleanup()
    }
  }, 20_000)

  it('无任何角色时:不渲染空地标与参数化提示,改给一句可理解的说明', async () => {
    renderDock()

    await openDrawer()

    expect(jumpNav()).toBeNull()
    expect(jumpTargetNames()).toEqual([])
    expect(paramItems()).toHaveLength(0)
    expect(screen.getByText(EMPTY_TARGETS_TEXT)).toBeTruthy()
  })

  it('确认中取消:停在当前页,地址不变(spec「用户取消不跳转」)', async () => {
    loginAs([Role.MERCHANT], Role.MERCHANT)
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false)
    renderDock()

    await openDrawer()
    // 经营侧目标 = 注册表顺序的 3 条主线条目
    expect(jumpTargetNames()).toEqual([...MERCHANT_TARGET_NAMES])
    expect(currentPath()).toBe('/')

    // M-22 是精确路径目标:可点击,点击先确认
    fireEvent.click(screen.getByRole('button', { name: EXACT_TARGET_M22 }))

    expect(confirmSpy).toHaveBeenCalledTimes(1)
    const message = confirmSpy.mock.calls[0]?.[0] ?? ''
    expect(message).toContain(EXACT_TARGET_M22)
    // 取消:地址不变
    expect(currentPath()).toBe('/')
  })

  it('确认后跳转:地址变为目标路径,且不跳模板字面量(spec「用户确认后跳转」)', async () => {
    loginAs([Role.MERCHANT], Role.MERCHANT)
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)
    renderDock()

    await openDrawer()
    expect(jumpTargetNames()).toEqual([...MERCHANT_TARGET_NAMES])
    expect(currentPath()).toBe('/')

    fireEvent.click(screen.getByRole('button', { name: EXACT_TARGET_M22 }))

    expect(confirmSpy).toHaveBeenCalledTimes(1)
    // M-22 注册表 path 是精确路径 `/manage/products`(不含 `:` 动态段)
    expect(currentPath()).toBe(EXACT_TARGET_M22_PATH)
    expect(currentPath()).not.toContain(':')
  })

  it('角色集合变化后目标实时更新:列表随角色切换(spec「角色变化后目标更新」)', async () => {
    loginAs([Role.CONSUMER], Role.CONSUMER)
    renderDock()

    await openDrawer()
    // 消费角色在 PC 交付面无主线条目:空列表 + 说明文案
    expect(jumpNav()).toBeNull()
    expect(jumpTargetNames()).toEqual([])
    expect(paramItems()).toHaveLength(0)
    expect(screen.getByText(EMPTY_TARGETS_TEXT)).toBeTruthy()

    // 换成经营角色:目标实时变为经营 3 条(顺序即注册表顺序),监管目标不出现
    await act(async () => {
      loginAs([Role.MERCHANT], Role.MERCHANT)
    })
    await waitFor(() => expect(jumpTargetNames()).toEqual([...MERCHANT_TARGET_NAMES]))
    expect(jumpNav()).not.toBeNull()
    for (const name of REGULATOR_TARGET_NAMES) {
      expect(screen.queryByRole('button', { name })).toBeNull()
    }
    expect(screen.queryByText(EMPTY_TARGETS_TEXT)).toBeNull()
    expect(paramItems()).toHaveLength(0)

    // 再换成监管角色:经营目标 MUST NOT 保留,监管 3 条按注册表顺序出现
    await act(async () => {
      loginAs([Role.REGULATOR], Role.REGULATOR)
    })
    await waitFor(() => expect(jumpTargetNames()).toEqual([...REGULATOR_TARGET_NAMES]))
    expect(jumpNav()).not.toBeNull()
    for (const name of MERCHANT_TARGET_NAMES) {
      expect(screen.queryByRole('button', { name })).toBeNull()
    }
    expect(screen.queryByText(EMPTY_TARGETS_TEXT)).toBeNull()
    expect(paramItems()).toHaveLength(0)
  })
})
