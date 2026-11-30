/**
 * 登录页的演示会话(任务 1.5;R6-b 要求:登录页本任务只做占位壳)。
 *
 * 真实登录(手机号 + 人机验证两步、票据一次性)归任务 2.1;本组只提供一枚**明确标注演示**的
 * 会话,让「登录成功 → 回到来路 / 无来路落首页」两条分支在 H5 点验与单测里都能走通:
 * - 令牌串一律以 `demo.` 开头、账户 id 为 `acc_demo`,一眼可辨不是真实凭据;
 * - 按钮只在 `VITE_MP_DEMO_ENABLED === 'true'` 时渲染(复用 1.6 的演示开关口径);
 * - 落点一律经 `resolvePostLoginRoute` 判定:有效来路 → 来路;无来路 / 非法来路 → 首页。
 */

import { readDemoEnv, resolveDemoEnabled } from '../../demo/switch'
import type { DemoEnvSnapshot } from '../../demo/switch'
import { saveSession } from '../../session'
import type { ClientSessionView } from '../../session'
import { reLaunchTo, resolvePostLoginRoute } from '../../router'

/** 演示令牌前缀:任何一处看到都以 `demo.` 开头,不会与真实凭据混淆 */
export const DEMO_SESSION_MARKER = 'demo'

/** 演示账户 id(与真实 `acc_<id>` 口径区分开) */
export const DEMO_ACCOUNT_ID = 'acc_demo'

/** 演示会话有效期取口径值(access 900 秒、refresh 7 天),便于后续 2.1 直接替换成真实登录 */
export const DEMO_ACCESS_EXPIRES_IN = 900
export const DEMO_REFRESH_EXPIRES_IN = 604800

/** 构造演示会话:形状即 `ClientSessionView`,字段与契约一致 */
export const createDemoSession = (now: number = Date.now()): ClientSessionView => ({
  accessToken: `${DEMO_SESSION_MARKER}.access.${now}`,
  tokenType: 'Bearer',
  expiresIn: DEMO_ACCESS_EXPIRES_IN,
  accountId: DEMO_ACCOUNT_ID,
  role: 'CONSUMER',
  refreshToken: `${DEMO_SESSION_MARKER}.refresh.${now}`,
  refreshExpiresIn: DEMO_REFRESH_EXPIRES_IN,
})

/** 「演示:完成登录」按钮是否渲染:只有非生产构建且开关为字面量 'true' 才渲染 */
export const shouldRenderDemoLoginButton = (env: DemoEnvSnapshot = readDemoEnv()): boolean =>
  resolveDemoEnabled(env)

/** 演示登录的依赖(单测注入,生产走本地存储 + 页面栈跳转) */
export interface DemoLoginDeps {
  readonly save?: (session: ClientSessionView) => void
  readonly navigate?: (url: string) => void
}

/**
 * 演示登录:写入演示会话 → 回跳落点。
 * 落点由 `resolvePostLoginRoute` 给出(有来路回原目标,无来路落首页),返回该落点便于断言。
 */
export const completeDemoLogin = (
  recordedReturnTo?: string | null,
  deps: DemoLoginDeps = {},
): string => {
  const target = resolvePostLoginRoute(recordedReturnTo)
  const save = deps.save ?? saveSession
  save(createDemoSession())
  const navigate = deps.navigate ?? reLaunchTo
  navigate(target)
  return target
}
