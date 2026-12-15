import { create } from 'zustand'
import {
  clearSession,
  getPrimaryRole,
  getRoles,
  isAuthenticated,
  setPrimaryRole as writePrimaryRoleToAuth,
  setRoles as writeRolesToAuth,
  setSession,
} from '@minsheng/shared'
import type { Role } from '@minsheng/shared'
import { clearIntentRecords } from '../lib/intentStorage'
import { clearSessionHint } from '../lib/sessionHint'

/**
 * 会话 store —— 只做 React 侧投影 + 登录/登出动作编排。
 *
 * 单一事实源纪律(apps/docs/05 §6、06 §2、spec「环境差异与密钥边界」):
 * - 令牌与角色的持有者始终是 `packages/shared` 的 auth 模块(非 React、纯内存态);
 * - 本 store 不保存令牌副本(state 中没有 token 字段);唯一触碰浏览器存储的是
 *   登出/换号时清理幂等意图记录(safeStorage 的 `msz:intent:` 键,见 lib/intentStorage),
 *   不读写任何令牌——令牌落到浏览器可读存储违反 06 §2 的 MUST(敏感值只驻留内存);
 * - 所有写操作一律委托给 shared 的 setSession / setRoles / setPrimaryRole / clearSession,
 *   本 store 只镜像结果,供组件订阅(shared 的 auth 不是响应式的,镜像就是这一层唯一的增量价值);
 * - 角色模型为集合(refactor-multi-end-routing design.md D3),`role` 只是 `primaryRole` 的
 *   只读别名,保留它是为了不波及其它页面既有的单值读法;
 * - 非 React 侧读当前值(纯函数、请求拦截器)用 useSessionStore.getState()。
 */
export interface SessionState {
  /** 是否已登录,镜像自 shared 的 isAuthenticated() */
  authenticated: boolean
  /** 当前用户标识(非敏感值;令牌不在此) */
  userId: string | null
  /** 角色集合只读镜像,事实源为 shared 的 auth */
  roles: readonly Role[]
  /** 主角色(登录落地依据),事实源为 shared 的 auth */
  primaryRole: Role | null
  /** `primaryRole` 的只读别名:避免波及按单值读角色的页面(design.md D3 兼容面) */
  role: Role | null
  /** 角色加载态:登录后到服务端回填角色前为 true,守卫据此放行等待 */
  roleLoading: boolean
  /**
   * 启动引导未决态:桌面端启动后、静默续期结论出来之前为 true。
   * 守卫据此**不判未登录**(不跳转、不给无权限态),避免首帧闪一下登录页。
   */
  bootstrapping: boolean
}

export interface SessionActions {
  /**
   * 登录编排:令牌只写给 shared auth。
   * 未同时给出角色集合时置 roleLoading=true(等待服务端回填),给出则加载态直接结束。
   */
  login(input: {
    token: string
    roles?: readonly Role[]
    primaryRole?: Role | null
    userId?: string | null
  }): void
  /** 登出编排:清 shared auth 与本 store 镜像 */
  logout(): void
  /**
   * 演示身份登录(**仅本地演示**,任务 4.1、design.md D6):把 `MERCHANT` / `REGULATOR`
   * 经会话层注入,落地路由由注册表 `loginLandingRoute(primaryRole)` 派生。
   *
   * 令牌用的是本模块内的占位常量 `DEMO_ACCESS_TOKEN`(值为 `demo-access-token`):
   * **仅用于本地演示,不是真实凭据、不落盘**(不写 localStorage / sessionStorage);
   * 真实令牌仍由登录接口下发。
   * 实现**只调既有 `login`**,不新开会话通道、不绕过守卫:MUST NOT 被当成权限开关,
   * 守卫仍按目标前缀的 `requiredRoles` 与当前角色集合求交,未持有对应角色时照常给无权限态。
   *
   * 本地演示(4.1 验收面只有会话层,无 UI 入口;store 经 `apps/pc/src/stores/index.ts` 导出):
   * ```ts
   * // 浏览器控制台(Vite dev 服务,base 为 '/'),两种身份二选一:
   * (await import('/src/stores/index.ts')).useSessionStore.getState().loginAsDemo('MERCHANT')
   * (await import('/src/stores/index.ts')).useSessionStore.getState().loginAsDemo('REGULATOR')
   * ```
   */
  loginAsDemo(role: DemoRole): void
  /** 角色集合回填(服务端返回后调用);primaryRole 缺省时保留既有主角色(不按集合顺序猜) */
  setRoles(roles: readonly Role[], primaryRole?: Role | null): void
  /** 丢弃当前角色集合与主角色(如切换账号),不影响登录态 */
  clearRoles(): void
  /** 主角色回填:切换登录落地 / 场景切换时使用 */
  setPrimaryRole(role: Role | null): void
  setUserId(userId: string | null): void
  setRoleLoading(loading: boolean): void
  /** 标记启动引导的未决/结束(由 `SessionGate` 驱动) */
  setBootstrapping(bootstrapping: boolean): void
  /** 从 shared auth 重新同步一次真相(外部写入、令牌过期后) */
  syncFromAuth(): void
}

export type SessionStore = SessionState & SessionActions

/**
 * 可经演示登录注入的后台身份(任务 4.1、design.md D6):
 * 经营端 `MERCHANT` 与监管端 `REGULATOR` 两种,其余角色不开放演示入口。
 *
 * 注意落地路由不在此声明——`MERCHANT → /workspace`、`REGULATOR → /supervise` 由注册表的
 * `loginLandingRoute(primaryRole)` 派生,本 store MUST NOT 另写一份路径映射(单一事实源)。
 */
export type DemoRole = Extract<Role, 'MERCHANT' | 'REGULATOR'>

/** 角色集合为空即视为「尚未回填」,此时 roleLoading 为 true(R6:守卫放行等待) */
const loadingOf = (roles: readonly Role[]): boolean => roles.length === 0

/**
 * 演示登录的占位令牌(仅本地演示):**不是真实凭据**,也不进任何浏览器存储,
 * 只用于满足会话的「已建立」前提(`isAuthenticated()`);真实令牌仍由登录接口下发。
 * 演示登录与真实登录共用同一套守卫判定,故它不构成权限旁路。
 */
const DEMO_ACCESS_TOKEN = 'demo-access-token'

export const useSessionStore = create<SessionStore>()((set, get) => ({
  authenticated: isAuthenticated(),
  userId: null,
  roles: getRoles(),
  primaryRole: getPrimaryRole(),
  role: getPrimaryRole(),
  roleLoading: false,
  bootstrapping: false,
  login: ({ token, roles = [], primaryRole = null, userId = null }) => {
    const previousUserId = get().userId
    setSession({ token, roles, primaryRole })
    // 账号切换:上一账号的未知意图不得被下一账号读到或复用(spec「幂等意图按账号隔离」)。
    // 只在旧账号确定且确实变化时清理;登录动作本身不写存储(sessionStorage.length 仍为 0)。
    // 刷新后首次登录时 previousUserId 为 null,不清理,以便同一账号恢复未知意图(3.6)。
    if (previousUserId !== null && previousUserId !== userId) {
      clearIntentRecords(previousUserId)
    }
    const nextRoles = getRoles()
    const nextPrimary = getPrimaryRole()
    set({
      authenticated: isAuthenticated(),
      userId,
      roles: nextRoles,
      primaryRole: nextPrimary,
      role: nextPrimary,
      roleLoading: loadingOf(nextRoles),
    })
  },
  logout: () => {
    const previousUserId = get().userId
    clearSession()
    // 登出即清除「曾登录」提示:下次启动不该再尝试用已吊销的凭据续期(design.md D3)
    clearSessionHint()
    // 登出即清:上一账号的键 MUST NOT 被下一次登录复用(design.md D6、spec 账号隔离)
    clearIntentRecords(previousUserId)
    set({ authenticated: false, userId: null, roles: [], primaryRole: null, role: null, roleLoading: false })
  },
  loginAsDemo: (role) => {
    // 仅本地演示:只调既有 login,不新开会话通道、不绕过守卫(判定见 SessionActions.loginAsDemo)。
    // 令牌只写给 shared auth,store 只镜像结果;角色集合整体替换(不叠加),
    // 故演示切换不会把上一个身份一起带进来。
    get().login({ token: DEMO_ACCESS_TOKEN, roles: [role], primaryRole: role })
  },
  setRoles: (roles, primaryRole) => {
    // 先落主角色、再落集合:shared 的 setRoles 会把「既有主角色」并回集合,
    // 顺序反过来会把上一个账号的主角色带进新集合(幂等意图按账号隔离,角色同理)。
    if (primaryRole !== undefined) {
      writePrimaryRoleToAuth(primaryRole)
    }
    writeRolesToAuth(roles)
    const nextRoles = getRoles()
    const nextPrimary = getPrimaryRole()
    set({
      roles: nextRoles,
      primaryRole: nextPrimary,
      role: nextPrimary,
      roleLoading: loadingOf(nextRoles),
    })
  },
  clearRoles: () => {
    // 同一条不变量:先把主角色清掉,再清集合,否则被并回的旧主角色会留在集合里
    writePrimaryRoleToAuth(null)
    writeRolesToAuth([])
    set({ roles: [], primaryRole: null, role: null, roleLoading: true })
  },
  setPrimaryRole: (role) => {
    writePrimaryRoleToAuth(role)
    const nextRoles = getRoles()
    set({ roles: nextRoles, primaryRole: role, role, roleLoading: loadingOf(nextRoles) })
  },
  setUserId: (userId) => set({ userId }),
  setRoleLoading: (roleLoading) => set({ roleLoading }),
  setBootstrapping: (bootstrapping) => set({ bootstrapping }),
  syncFromAuth: () => {
    const nextRoles = getRoles()
    const nextPrimary = getPrimaryRole()
    set({ authenticated: isAuthenticated(), roles: nextRoles, primaryRole: nextPrimary, role: nextPrimary })
  },
}))

export const selectAuthenticated = (state: SessionStore): boolean => state.authenticated
export const selectUserId = (state: SessionStore): string | null => state.userId
export const selectRoles = (state: SessionStore): readonly Role[] => state.roles
export const selectPrimaryRole = (state: SessionStore): Role | null => state.primaryRole
/** `primaryRole` 的别名选择器(既有页面按单值订阅时仍可用) */
export const selectRole = (state: SessionStore): Role | null => state.role
export const selectRoleLoading = (state: SessionStore): boolean => state.roleLoading
export const selectBootstrapping = (state: SessionStore): boolean => state.bootstrapping
