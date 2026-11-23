import { afterEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_WORKBENCH_TITLE,
  UI_STORAGE_KEY,
  UI_STORAGE_VERSION,
  selectSidebarCollapsed,
  selectWorkbenchTitle,
  useUiStore,
} from './uiStore'

afterEach(() => {
  // 先回默认态(会同步写一次持久化),再清存储:不给下一个用例留下上一轮的折叠值
  useUiStore.getState().reset()
  localStorage.clear()
})

/** 读持久化载荷:zustand persist 的落盘形状是 `{ state, version }` */
function persisted(): { state?: Record<string, unknown>; version?: number } {
  const raw = localStorage.getItem(UI_STORAGE_KEY)
  if (raw === null) return {}
  return JSON.parse(raw) as { state?: Record<string, unknown>; version?: number }
}

describe('uiStore:纯界面态', () => {
  it('默认态:侧边导航展开,标题为产品名', () => {
    const store = useUiStore.getState()

    expect(selectSidebarCollapsed(store)).toBe(false)
    expect(selectWorkbenchTitle(store)).toBe(DEFAULT_WORKBENCH_TITLE)
  })

  it('toggleSidebar 来回切换折叠态', () => {
    useUiStore.getState().toggleSidebar()
    expect(useUiStore.getState().sidebarCollapsed).toBe(true)

    useUiStore.getState().toggleSidebar()
    expect(useUiStore.getState().sidebarCollapsed).toBe(false)
  })

  it('setSidebarCollapsed 直接设定折叠态', () => {
    useUiStore.getState().setSidebarCollapsed(true)
    expect(useUiStore.getState().sidebarCollapsed).toBe(true)

    useUiStore.getState().setSidebarCollapsed(false)
    expect(useUiStore.getState().sidebarCollapsed).toBe(false)
  })

  it('setWorkbenchTitle 切换当前工作台标题', () => {
    useUiStore.getState().setWorkbenchTitle('监管工作台')
    expect(useUiStore.getState().workbenchTitle).toBe('监管工作台')
  })

  it('reset 回到默认界面态', () => {
    useUiStore.getState().setSidebarCollapsed(true)
    useUiStore.getState().setWorkbenchTitle('运营工作台')

    useUiStore.getState().reset()

    expect(useUiStore.getState()).toMatchObject({
      sidebarCollapsed: false,
      workbenchTitle: DEFAULT_WORKBENCH_TITLE,
    })
  })
})

/**
 * design.md D9-2:折叠态是唯一落盘项(key `msz-ui`,version 1)。
 * 「折叠后刷新仍保持」的机制就在这里——刷新后 zustand persist 用同一份载荷回填 `sidebarCollapsed`,
 * 外壳再从 store 读折叠态,组件自己不存第二份。
 */
describe('uiStore:折叠态持久化(design.md D9-2)', () => {
  it('折叠态写入持久化键 msz-ui,重复折叠后仍是最新值', () => {
    useUiStore.getState().setSidebarCollapsed(true)

    expect(persisted()).toMatchObject({
      version: UI_STORAGE_VERSION,
      state: { sidebarCollapsed: true },
    })

    useUiStore.getState().setSidebarCollapsed(false)

    expect(persisted().state?.sidebarCollapsed).toBe(false)
  })

  it('workbenchTitle 不进持久化载荷(只落折叠态)', () => {
    useUiStore.getState().setWorkbenchTitle('监管工作台')

    expect(persisted().state).not.toHaveProperty('workbenchTitle')
    // 落盘载荷只有折叠态一项,标题仍只在内存里
    expect(Object.keys(persisted().state ?? {})).toEqual(['sidebarCollapsed'])
  })

  it('reset 后折叠态回默认,持久化值同步更新(登出不会留下折叠态)', () => {
    useUiStore.getState().setSidebarCollapsed(true)

    useUiStore.getState().reset()

    expect(useUiStore.getState().sidebarCollapsed).toBe(false)
    expect(persisted().state?.sidebarCollapsed).toBe(false)
  })
})