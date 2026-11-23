/**
 * 客户端状态统一出口(apps/docs/05 §6):会话 / 权限 / 界面三块,页面只从这里引入。
 * 三块各自独立文件(订阅粒度不同,合并一个 store 会让界面态变化引发会话订阅方重渲染)。
 * 令牌不在任何一块里保存,也不落浏览器本地存储(见 sessionStore 注释与 apps/docs/06 §2)。
 */
export {
  useSessionStore,
  selectAuthenticated,
  selectUserId,
  selectRoles,
  selectPrimaryRole,
  selectRole,
  selectRoleLoading,
} from './sessionStore'
export type { DemoRole, SessionActions, SessionState, SessionStore } from './sessionStore'

export {
  usePermissionStore,
  selectPermissionRole,
  selectPermissionRoles,
  selectPermissionPrimaryRole,
  selectPermissionRoleLoading,
  selectHomeScope,
} from './permissionStore'
export type {
  PermissionActions,
  PermissionQueries,
  PermissionState,
  PermissionStore,
} from './permissionStore'

export { useUiStore, selectSidebarCollapsed, selectWorkbenchTitle, DEFAULT_WORKBENCH_TITLE } from './uiStore'
export type { UiActions, UiState, UiStore } from './uiStore'