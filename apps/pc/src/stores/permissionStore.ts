import { create } from 'zustand'
import type { Role, RouteScope } from '@minsheng/shared'
import { scopeOfRole } from '../routes/paths'
import { useSessionStore } from './sessionStore'

/**
 * 权限 store —— 角色判定与工作台前缀准入的唯一 React 读入口。
 *
 * 单一事实源纪律:角色由 shared 的 auth 持有、由 sessionStore 写入。本 store 不自己写 auth,
 * 只订阅 sessionStore 的镜像并提供 hasRole / hasAnyRole / canEnterScope,
 * 避免每个页面各写一遍「角色 → 可见菜单/可进前缀」的判断。
 * 不保存令牌,不读写浏览器本地存储(06 §2)。
 *
 * 角色模型为集合(refactor-multi-end-routing design.md D3):判定一律对集合成立,
 * 任一角色满足即放行;`role` 只是 `primaryRole` 的只读别名,保留既有单值读法。
 */
export interface PermissionState {
  roles: readonly Role[]
  primaryRole: Role | null
  /** `primaryRole` 的只读别名(既有页面按单值读角色) */
  role: Role | null
  roleLoading: boolean
}

export interface PermissionQueries {
  hasRole(role: Role): boolean
  hasAnyRole(roles: readonly Role[]): boolean
  /**
   * 角色集合中是否存在任一角色其工作台前缀落在该端(裁决 R-6:
   * 能力域前缀按角色显式登记于 `paths.ts` 的 `ROLE_SCOPE`,不由落地路由反推)。
   */
  canEnterScope(scope: RouteScope): boolean
}

export interface PermissionActions {
  /** 角色集合回填的唯一写入口:委托 sessionStore,由它落到 shared auth */
  setRoles(roles: readonly Role[], primaryRole?: Role | null): void
  clearRoles(): void
  setPrimaryRole(role: Role | null): void
}

export type PermissionStore = PermissionState & PermissionQueries & PermissionActions

export const usePermissionStore = create<PermissionStore>()((_set, get) => ({
  roles: useSessionStore.getState().roles,
  primaryRole: useSessionStore.getState().primaryRole,
  role: useSessionStore.getState().role,
  roleLoading: useSessionStore.getState().roleLoading,
  hasRole: (role) => get().roles.includes(role),
  hasAnyRole: (roles) => get().roles.some((current) => roles.includes(current)),
  canEnterScope: (scope) => get().roles.some((role) => scopeOfRole(role) === scope),
  setRoles: (roles, primaryRole) => useSessionStore.getState().setRoles(roles, primaryRole),
  clearRoles: () => useSessionStore.getState().clearRoles(),
  setPrimaryRole: (role) => useSessionStore.getState().setPrimaryRole(role),
}))

// 角色只在 sessionStore 一处写入,这里用订阅做单向镜像,避免两份角色态各自演化
useSessionStore.subscribe((next, prev) => {
  if (
    next.roles !== prev.roles ||
    next.primaryRole !== prev.primaryRole ||
    next.roleLoading !== prev.roleLoading
  ) {
    usePermissionStore.setState({
      roles: next.roles,
      primaryRole: next.primaryRole,
      role: next.primaryRole,
      roleLoading: next.roleLoading,
    })
  }
})

export const selectPermissionRole = (state: PermissionStore): Role | null => state.role
export const selectPermissionRoles = (state: PermissionStore): readonly Role[] => state.roles
export const selectPermissionPrimaryRole = (state: PermissionStore): Role | null =>
  state.primaryRole
export const selectPermissionRoleLoading = (state: PermissionStore): boolean => state.roleLoading
/** 主角色所属工作台前缀(null = 消费根命名空间,不属于任何角色专属前缀) */
export const selectHomeScope = (state: PermissionStore): RouteScope | null =>
  state.primaryRole === null ? null : scopeOfRole(state.primaryRole)