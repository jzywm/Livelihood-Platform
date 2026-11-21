import type { Role } from './status'

/**
 * 内存态会话:令牌 + 角色集合 + 主角色 + 过期时刻。
 *
 * 角色模型为集合(openspec/changes/refactor-multi-end-routing design.md D3):
 * 「一人多角色能力叠加、跨场景零切换」(`apps/docs/页面清单与信息架构.md:32`、`:346`),
 * 单值 `Role | null` 无法表达。主角色单值只用于登录落地(集合无序,不得按数组顺序猜),
 * 由服务端 `/acc/me` 回传(design.md D3)。
 */
interface AuthState {
  token: string | null
  roles: readonly Role[]
  primaryRole: Role | null
  expiresAt: number | null
}

/**
 * 令牌与角色只驻留内存(apps/docs/06 §2/§5、spec「环境差异与密钥边界」):
 * 本模块内部不读写 localStorage / sessionStorage,也不把令牌放进地址栏参数。
 * 需要持久化时必须先经安全方案评审,不得在本模块内自行落地。
 */
let state: AuthState = { token: null, roles: [], primaryRole: null, expiresAt: null }

/** 去重并保持传入顺序(集合无序不代表可以重复;重复值会让计数与判等失真) */
function dedupeRoles(roles: readonly Role[]): readonly Role[] {
  return Array.from(new Set(roles))
}

/**
 * 登录成功或令牌刷新后写入会话;expiresAt 为毫秒时间戳,缺省表示不在前端判定过期。
 *
 * 主角色恒并入角色集合(design.md D3:主角色是集合中的一个),故调用方只给
 * primaryRole 不给 roles 时,集合退化为该单元素集合;两者都给时去重合并。
 */
export function setSession(input: {
  token: string
  roles?: readonly Role[]
  primaryRole?: Role | null
  expiresAt?: number | null
}): void {
  const token = input.token.trim()
  const primaryRole = input.primaryRole ?? null
  const declared = input.roles ?? []
  state = {
    token: token.length > 0 ? token : null,
    roles: dedupeRoles(primaryRole === null ? declared : [...declared, primaryRole]),
    primaryRole,
    expiresAt: input.expiresAt ?? null,
  }
}

/** 只写令牌(角色稍后由 /acc/me 回填);空串等价于清除令牌,已有角色集合保留 */
export function setToken(token: string): void {
  const next = token.trim()
  state = { ...state, token: next.length > 0 ? next : null }
}

/**
 * 回填当前用户的角色集合(来自服务端返回,不从本地存储拼装)。
 * 不按集合顺序推断主角色(design.md D3),主角色另有 setPrimaryRole;
 * 既有主角色恒留在集合内(主角色是集合中的一个,与 setSession 同一不变量),
 * 故传入集合若漏掉它,会被并回而不是被悄悄抹掉。
 */
export function setRoles(roles: readonly Role[]): void {
  const declared = dedupeRoles(roles)
  const primary = state.primaryRole
  state = {
    ...state,
    roles:
      primary === null || declared.includes(primary) ? declared : dedupeRoles([...declared, primary]),
  }
}

/**
 * 回填主角色(登录落地依据,来自 `/acc/me`,见 design.md D3)。
 * 主角色作为集合成员恒并入 roles,与 setSession 保持同一不变量。
 */
export function setPrimaryRole(role: Role | null): void {
  state = {
    ...state,
    primaryRole: role,
    roles: role === null ? state.roles : dedupeRoles([...state.roles, role]),
  }
}

/** 读取当前令牌;未登录为 null */
export function getToken(): string | null {
  return state.token
}

/** 读取当前角色集合;未登录或未回填为空集合(不是 null,调用方无需判空) */
export function getRoles(): readonly Role[] {
  return state.roles
}

/** 读取主角色;未登录或服务端未回传为 null(不得按集合顺序猜测) */
export function getPrimaryRole(): Role | null {
  return state.primaryRole
}

/** 退出登录、令牌失效统一清理:令牌、角色集合、主角色与过期时刻一并清空 */
export function clearSession(): void {
  state = { token: null, roles: [], primaryRole: null, expiresAt: null }
}

/** 是否处于已登录态;传入 now 便于测试过期分支 */
export function isAuthenticated(now: number = Date.now()): boolean {
  if (state.token === null) return false
  if (state.expiresAt === null) return true
  return now < state.expiresAt
}

/** 角色判断:当前角色集合是否包含指定角色 */
export function hasRole(role: Role): boolean {
  return state.roles.includes(role)
}

/** 角色判断:当前角色集合是否与给定集合有交集(多角色共享同一页面的场景) */
export function hasAnyRole(roles: readonly Role[]): boolean {
  return state.roles.some((current) => roles.includes(current))
}

/** 供 packages/api-client 拼装请求头;未登录返回 null */
export function getAuthHeader(): string | null {
  return state.token === null ? null : `Bearer ${state.token}`
}