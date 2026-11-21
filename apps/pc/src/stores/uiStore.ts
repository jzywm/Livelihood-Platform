import { create } from 'zustand'

/**
 * 界面 store —— 纯 UI 态(侧边导航折叠、当前工作台标题)。
 * 与鉴权无关:这里不得承载令牌、角色或其它敏感值(06 §2),也不持久化到浏览器存储
 * (刷新回到默认值是可接受的取舍;状态优先组件状态 + hooks,只有跨组件共享这一档才上升到这里,
 * apps/docs/05 §6)。
 */
export interface UiState {
  sidebarCollapsed: boolean
  workbenchTitle: string
}

export interface UiActions {
  toggleSidebar(): void
  setSidebarCollapsed(collapsed: boolean): void
  setWorkbenchTitle(title: string): void
  /** 回到默认界面态(登出、切换工作台时用) */
  reset(): void
}

/** 默认工作台标题(与产品名一致;不另立文案常量) */
export const DEFAULT_WORKBENCH_TITLE = '民生甄选'

export type UiStore = UiState & UiActions

export const useUiStore = create<UiStore>()((set) => ({
  sidebarCollapsed: false,
  workbenchTitle: DEFAULT_WORKBENCH_TITLE,
  toggleSidebar: () => set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
  setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
  setWorkbenchTitle: (workbenchTitle) => set({ workbenchTitle }),
  reset: () => set({ sidebarCollapsed: false, workbenchTitle: DEFAULT_WORKBENCH_TITLE }),
}))

export const selectSidebarCollapsed = (state: UiStore): boolean => state.sidebarCollapsed
export const selectWorkbenchTitle = (state: UiStore): string => state.workbenchTitle
