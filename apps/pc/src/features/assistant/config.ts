/**
 * 助手浮窗的构建期开关(design.md D5)。
 *
 * 为什么用 `import.meta.env` 而不是运行时配置端点:当前没有公开的运行时配置接口,
 * Nacos 配置只在后端;为一个入口新增配置接口不划算(D5 备选已否)。
 *
 * 为什么不直接写 `import.meta.env.VITE_ASSIST_RECOMMEND_ENABLED`:`apps/pc` 的
 * `tsconfig` 未引入 `vite/client` 类型,直接读会破坏 `pnpm typecheck`;`packages/api-client`
 * 的 `readApiEnv()` 也用同样的收窄写法,这里沿用同一口径(不新增第二套环境读取方式)。
 */

/** 推荐入口开关的变量名(与根 `.env.example`、design.md D5 一致) */
export const RECOMMEND_ENABLED_FLAG = 'VITE_ASSIST_RECOMMEND_ENABLED'

/** 读取构建期环境变量快照的方式与 `packages/api-client/src/request.ts#readApiEnv` 一致 */
const readEnv = (): Record<string, string | undefined> =>
  (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {}

/**
 * 推荐入口是否开启:**默认关闭**。只有显式 `VITE_ASSIST_RECOMMEND_ENABLED=true`
 * 的演示构建才为 `true`;其余任何取值(缺省 / 'false' / 空串)一律关闭。
 */
export function recommendEnabled(): boolean {
  return readEnv()[RECOMMEND_ENABLED_FLAG] === 'true'
}