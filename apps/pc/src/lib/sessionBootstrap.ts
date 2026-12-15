/**
 * 桌面客户端启动引导(openspec/changes/add-desktop-session-bootstrap)。
 *
 * 解决的问题:刷新凭据只有 `HttpOnly` Cookie 一条通道,重启后页面的内存会话天然是空的;
 * 不做引导就会停在登录页,而服务端其实仍认这个会话(见 `add-electron-desktop-packaging` 3.3)。
 *
 * 本模块只做编排,不做 IO:探针、存储、换发、会话回填都由调用方注入(`SessionGate`),
 * 因此四类结论可以在单测里逐条构造,不需要真启动 Electron。
 *
 * 四类结论(design.md D8):
 * - `restored`:换发成功并已回填会话;
 * - `no-credential`:本地没有「曾登录」提示,直接落登录页,**不发任何请求**;
 * - `expired`:服务端明确拒绝,清掉提示标记(会话由调用方清理),落登录页且**不重试**;
 * - `unavailable`:超时或传输异常,放行到登录页,不动提示标记(下次启动还有机会)。
 */
import type { RenewedSession, SessionRenewResult } from '@minsheng/api-client'
import type { Role } from '@minsheng/shared'
import { loginLandingRoute } from '../routes/registry'
import { LOGIN_PATH } from '../routes/paths'

export type SessionBootstrapOutcome = 'restored' | 'no-credential' | 'expired' | 'unavailable'

/**
 * 引导期换发上限:契约层的 `request()` 默认 15s,后端挂掉时会表现成「客户端卡死」。
 * 启动路径显式压到 3s,超时按 `unavailable` 放行(design.md D4/D7)。
 */
export const BOOTSTRAP_TIMEOUT_MS = 3000

/** 引导依赖(全部可注入,便于单测逐条构造结论) */
export interface SessionBootstrapDeps {
  /** 本地是否有「曾登录」提示标记(D3) */
  readonly hasCredential: () => boolean
  /** 主动换发,复用 `@minsheng/api-client` 的单飞入口(D4) */
  readonly renew: (options: { timeoutMs: number }) => Promise<SessionRenewResult>
  /** 换发成功后回填会话(令牌 + 账户号 + 角色) */
  readonly restore: (session: RenewedSession) => void
  /** 换发成功:置位提示标记 */
  readonly markCredential: () => void
  /** 凭据被拒:清除提示标记 */
  readonly clearCredential: () => void
  /** 结论观察点(默认只在开发期输出结论码,不含任何凭据内容) */
  readonly log?: (outcome: SessionBootstrapOutcome) => void
}

/** 默认观察点:仅开发期输出结论码,生产环境静默(D8) */
const defaultLog = (outcome: SessionBootstrapOutcome): void => {
  if ((import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV === true) {
    // 只输出结论码:令牌、刷新凭据、Cookie 头都不得出现在日志里(R-06)
    console.info('[session-bootstrap]', outcome)
  }
}

/**
 * 给一次异步工作加超时上限:超时返回 `fallback`,不取消底层请求
 * (换发在途请求由 api-client 单飞持有,这里只负责不阻塞首屏)。
 */
async function withTimeout<T>(work: Promise<T>, timeoutMs: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback), timeoutMs)
  })
  try {
    return await Promise.race([work, timeout])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

/**
 * 执行一次启动引导。**假定已确认处于桌面运行时**——探针判定放在 `SessionGate`,
 * 因为「不是桌面端」不是一个引导结论,而是根本不进入引导。
 */
export async function bootstrapSession(
  deps: SessionBootstrapDeps,
): Promise<SessionBootstrapOutcome> {
  const report = deps.log ?? defaultLog

  if (!deps.hasCredential()) {
    report('no-credential')
    return 'no-credential'
  }

  const result = await withTimeout<SessionRenewResult>(
    deps.renew({ timeoutMs: BOOTSTRAP_TIMEOUT_MS }),
    BOOTSTRAP_TIMEOUT_MS,
    { outcome: 'error', session: null },
  )

  if (result.outcome === 'renewed' && result.session !== null) {
    deps.restore(result.session)
    deps.markCredential()
    report('restored')
    return 'restored'
  }

  if (result.outcome === 'rejected') {
    // 凭据确实失效:清标记,交给调用方清会话;不重试(D4)
    deps.clearCredential()
    report('expired')
    return 'expired'
  }

  // 超时 / 网络异常:不清标记,下次启动还有机会
  report('unavailable')
  return 'unavailable'
}

/**
 * 启动恢复成功后的落点(design.md D6):只有在**入口位**才按主角色导航,
 * 可进入的深链保留原路径,不把用户从收藏的页面拽走。
 *
 * 落地路由取自注册表 `loginLandingRoute(primaryRole)`——与登录页同一条映射,
 * 不另写第二份「角色 → 路由」表;启动期没有来路(`from`)可用,
 * 等价于登录页 `resolveRedirectTarget(null, role)` 的分支。
 *
 * @returns 需要导航的目标路由;`null` 表示保持当前路径
 */
export function resolveBootstrapLanding(
  pathname: string,
  primaryRole: Role | null,
): string | null {
  if (primaryRole === null) return null
  if (pathname !== '/' && pathname !== LOGIN_PATH) return null
  return loginLandingRoute(primaryRole)
}
