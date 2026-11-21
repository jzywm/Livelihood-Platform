import { afterEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_WORKBENCH_TITLE,
  selectSidebarCollapsed,
  selectWorkbenchTitle,
  useUiStore,
} from './uiStore'

afterEach(() => {
  useUiStore.getState().reset()
})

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
