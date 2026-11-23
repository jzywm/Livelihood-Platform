import { create } from 'zustand'
import { persist } from 'zustand/middleware'

/**
 * 界面 store —— 纯 UI 态(侧边导航折叠、当前工作台标题)。
 * 与鉴权无关:这里不得承载令牌、角色或其它敏感值(06 §2)。
 *
 * 持久化范围(design.md D9-2):只有 `sidebarCollapsed` 落 localStorage(key `msz-ui`,version 1),
 * 让「折叠后刷新仍保持」成立;`workbenchTitle` 不落盘,仍随会话与登出经 `reset()` 回默认,
 * 避免把工作台标题变成跨会话脏值。持久化的唯一用途是刷新后还原折叠态,故 `partialize` 收窄到一项。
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

/** 持久化键与版本:键名带应用前缀,版本用于后续迁移(design.md D9-2) */
export const UI_STORAGE_KEY = 'msz-ui'
export const UI_STORAGE_VERSION = 1

export type UiStore = UiState & UiActions

export const useUiStore = create<UiStore>()(
  persist(
    (set) => ({
      sidebarCollapsed: false,
      workbenchTitle: DEFAULT_WORKBENCH_TITLE,
      toggleSidebar: () => set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
      setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
      setWorkbenchTitle: (workbenchTitle) => set({ workbenchTitle }),
      reset: () => set({ sidebarCollapsed: false, workbenchTitle: DEFAULT_WORKBENCH_TITLE }),
    }),
    {
      name: UI_STORAGE_KEY,
      version: UI_STORAGE_VERSION,
      // 只落折叠态:workbenchTitle 与会话相关,刷新回到默认值是可接受(也是期望)的取舍
      partialize: (state) => ({ sidebarCollapsed: state.sidebarCollapsed }),
    },
  ),
)

export const selectSidebarCollapsed = (state: UiStore): boolean => state.sidebarCollapsed
export const selectWorkbenchTitle = (state: UiStore): string => state.workbenchTitle