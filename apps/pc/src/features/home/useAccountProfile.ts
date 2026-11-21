/**
 * ACC-09 账户信息回填(openspec 变更 add-frontend-home-page · 任务 3.1)。
 *
 * 职责:经统一查询通道消费 `/acc/me`,把「角色 / 用户标识」落到会话层,
 * 并对外透出账户原始出参与角色集合读取位,供场景切换 / 菜单显隐 / 实名状态消费。
 *
 * 依据:
 * - specs/consumer-home/spec.md Requirement「首页访问与鉴权引导」:首页面对全体已登录用户,
 *   角色差异只体现在场景切换与菜单可见性(由 RootLayout / permissionStore 既有口径决定);
 * - design.md D8(取数通道):`useRequestState` 绑定 `queryKeys.acc.listMe`(键唯一来源
 *   `apps/pc/src/query/keys.ts`),页面与模块不各自拼键;
 * - docs/联调口径/pending.md P-15(ACC-09 `role` 单值,`roles` / `primaryRole` 待契约补齐):
 *   本 hook 预留两者的**读取位**——字段存在时按 `primaryRole ?? role` 取值,缺失时回落单值
 *   `role`;`roles` 只作为多角色集合透出,**不按数组顺序猜主角色**(与
 *   refactor-multi-end-routing design.md 的口径一致),契约补齐后无需改调用方。
 *
 * 落位说明(为何在页面而不是应用根):`App.tsx` / `RootLayout` 属在途壳变更
 * (add-frontend-shell-components / refactor-multi-end-routing)范围,本任务不改壳;
 * 角色一旦写入 sessionStore,RootLayout 的场景切换与侧栏会经 permissionStore 的订阅镜像
 * 自动更新,页面级调用一次即可(页面在 App 根内只渲染一次,不会重复取数)。
 *
 * roleLoading 收口(守卫不永久等待):
 * - 成功且角色集合非空 → `setRoles(identity.roles, identity.primaryRole ?? identity.role)`,
 *   其内部即结束 roleLoading;
 * - 成功但角色集合为空(字段均不可识别)→ `setRoleLoading(false)`,**不清空**已有角色;
 * - 失败(网络 / http / 业务错误)→ `setRoleLoading(false)`,**不清空**已有角色;
 *   401(kind === 'unauthenticated')的会话清理与跳登录由既有请求层(sessionExpiredHandler)
 *   与路由守卫负责,本 hook 不重复处理,只收口加载态。
 */
import { useEffect } from 'react'
import type { Role } from '@minsheng/shared'
import { isRole } from '@minsheng/shared'
import type { RequestState } from '@minsheng/api-client'
import { queryKeys, useRequestState } from '../../query'
import { useSessionStore } from '../../stores/sessionStore'
import { fetchAccountProfile } from './data/account'
import type { AccountProfile } from './data/account'

/**
 * 契约待补字段(P-15)的读取形状。
 *
 * 生成物 `Account` 当前只有单值 `role`,故用可选字段交叉而非改写生成类型:
 * 后端按协同约束回传 `roles` / `primaryRole` 后,同一份读取位即可生效,
 * 生成物升版后这两行可删(不影响 hook 的对外形状)。
 */
interface AccountWithRoleSet extends AccountProfile {
  /** 多角色集合(待补契约,P-15);当前缺失 */
  roles?: readonly string[]
  /** 主角色(待补契约,P-15);当前缺失 */
  primaryRole?: string
}

/** 账户的角色读取结果:当前生效角色 + 多角色集合 + 主角色(均为预留能力) */
export interface AccountIdentity {
  /** 当前生效角色:`primaryRole ?? role`,两者都不可识别时为 null */
  role: Role | null
  /** 多角色集合:契约补齐时原样收窄,缺失时退化为单元素集合(或空) */
  roles: readonly Role[]
  /** 主角色:契约补齐且值合法时给出,否则 null */
  primaryRole: Role | null
}

/** 空身份:账户尚未到达(加载 / 失败)时对外给出的稳定值,避免调用方处理 undefined */
const EMPTY_IDENTITY: AccountIdentity = { role: null, roles: [], primaryRole: null }

/**
 * 从账户出参读出角色信息(纯函数,便于单测与复用)。
 *
 * 口径(P-15):`role = primaryRole ?? role`;`roles` 仅透出集合,不参与主角色推断
 * (集合无序,按顺序取首项会在多角色时落错工作台)。
 */
export function readAccountIdentity(account: AccountProfile): AccountIdentity {
  const extended = account as AccountWithRoleSet
  const primaryRole = isRole(extended.primaryRole) ? extended.primaryRole : null
  const fallbackRole = isRole(account.role) ? account.role : null
  const role = primaryRole ?? fallbackRole
  const declaredRoles = (extended.roles ?? []).filter(isRole)
  const roles = declaredRoles.length > 0 ? declaredRoles : role === null ? [] : [role]
  return { role, roles, primaryRole }
}

/** hook 返回值:请求态 + 重试 + 账户原始出参(脱敏字段原样透传)+ 角色读取结果 */
export interface UseAccountProfileResult {
  /** 四态请求态(账户信息不判空,空态不会出现) */
  state: RequestState<AccountProfile>
  /** 失败/空态重试动作(交 DataStateBoundary 的 onRetry 使用) */
  retry: () => void
  /** 成功态的账户原始出参;加载 / 失败时为 null(脱敏字段由后端下发,前端不再加工) */
  account: AccountProfile | null
  /** 角色读取结果(主角色 / 多角色集合 / 回落单值) */
  identity: AccountIdentity
}

/**
 * 消费 `/acc/me`:取数 + 成功后回填会话层(用户标识 / 角色),失败时收口 roleLoading。
 *
 * 注意:本 hook 不订阅会话 store,只调用其 action;回填失败不抛错,由 `state` 表达
 * (页面按需渲染错误态,但首页不因账户接口失败而拒绝渲染——spec「页面不因角色拒绝渲染」)。
 */
export function useAccountProfile(): UseAccountProfileResult {
  const { state, retry } = useRequestState({
    // 查询键唯一来源 `query/keys.ts`(「服务 + 端点」,design.md D8),不在页面内自拼
    queryKey: queryKeys.acc.listMe,
    query: fetchAccountProfile,
  })

  const account = state.status === 'success' ? state.data : null

  useEffect(() => {
    // 用 getState() 取 action:不订阅 store,避免回填动作触发本组件重渲染
    const session = useSessionStore.getState()

    if (account !== null) {
      session.setUserId(account.accountId)
      const { roles, primaryRole, role } = readAccountIdentity(account)
      if (roles.length === 0) {
        // 角色字段全不可识别:结束加载但不覆盖/清空既有角色(避免把可用角色抹成空集合)
        session.setRoleLoading(false)
      } else {
        // 角色模型为集合(design.md D3):集合与主角色一并回填,不按集合顺序猜主角色
        session.setRoles(roles, primaryRole ?? role)
      }
      return
    }

    // 失败(含 401)只收口加载态;既有角色保留,会话清理与跳登录交请求层 / 守卫
    if (state.status === 'error' || state.status === 'forbidden' || state.status === 'empty') {
      session.setRoleLoading(false)
    }
  }, [account, state.status])

  return {
    state,
    retry,
    account,
    identity: account === null ? EMPTY_IDENTITY : readAccountIdentity(account),
  }
}