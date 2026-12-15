/**
 * 「本地可能持有刷新凭据」的非敏感提示标记(openspec/changes/add-desktop-session-bootstrap
 * design.md D3)。
 *
 * 为什么需要它:刷新令牌只走 `HttpOnly` Cookie,页面读不到,因此无法直接判断「有没有票」。
 * 如果不加判据就在每次启动时无条件调一次换发,全新安装的每次首发都会打一条 401,
 * 把鉴权失败监控打成噪声。标记只回答「上次在本机登录过且没有登出」。
 *
 * 边界(安全):
 * - 值固定为 `'1'`,键名固定;不存令牌、账户号、角色或任何可识别个人的信息;
 * - 存 `localStorage`(桌面端跨进程重启保留);读取失败(隐私模式、配额、被禁用)
 *   一律按「没有标记」处理,不抛错;
 * - 与 Cookie 失配的两个方向都自愈:标记在而凭据已失效 → 换发被拒 → 清标记 + 清会话;
 *   标记丢而凭据仍有效 → 少恢复一次,用户重新登录即可,不产生错误状态。
 */
export const SESSION_HINT_KEY = 'minsheng.desktop.session-hint'

/** 标记唯一取值:存在即「可能持有凭据」 */
const SESSION_HINT_VALUE = '1'

/** 只依赖最小存储面,便于单测注入内存实现 */
export type HintStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

/** 默认存储:取 `localStorage`;不可用时返回 null(调用方按「没有标记」处理) */
const defaultStorage = (): HintStorage | null => {
  try {
    return globalThis.localStorage ?? null
  } catch {
    return null
  }
}

/** 是否可能持有本地凭据(存储不可读时返回 false) */
export function hasSessionHint(storage: HintStorage | null = defaultStorage()): boolean {
  if (storage === null) return false
  try {
    return storage.getItem(SESSION_HINT_KEY) === SESSION_HINT_VALUE
  } catch {
    return false
  }
}

/** 置位:登录成功、续期成功后调用 */
export function markSessionHint(storage: HintStorage | null = defaultStorage()): void {
  if (storage === null) return
  try {
    storage.setItem(SESSION_HINT_KEY, SESSION_HINT_VALUE)
  } catch {
    // 写不进去只影响「下次启动少恢复一次」,不影响本次会话
  }
}

/** 清除:登出、凭据失效后调用 */
export function clearSessionHint(storage: HintStorage | null = defaultStorage()): void {
  if (storage === null) return
  try {
    storage.removeItem(SESSION_HINT_KEY)
  } catch {
    // 同 markSessionHint:存储故障不得打断登出
  }
}
