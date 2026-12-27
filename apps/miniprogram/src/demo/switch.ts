/**
 * 演示数据通道开关(任务 1.6;spec「契约导出的演示数据与标注」;design.md D3)。
 *
 * 口径固定(R5):环境变量名 `VITE_MP_DEMO_ENABLED`,只有字面量 `'true'` 才启用;
 * 未设置 / `'false'` / 生产构建一律关闭。变量登记在 `apps/miniprogram/.env.example`(另一组维护),
 * 本组只读,不改该文件、不在 `package.json` 里加变量。
 *
 * 生产构建必须关闭:演示数据不得记为联调通过,生产包不得带演示数据。
 * `resolveDemoEnabled` 对 `PROD === true` 或 `MODE === 'production'` 直接返回 false,
 * 与 PC 侧 `VITE_MSW_ENABLED` 的既有口径一致(`.env.example` 注释写明「生产构建一律忽略该变量」)。
 */

/** 开关的环境变量名(口径固定,不得改名) */
export const DEMO_SWITCH_ENV = 'VITE_MP_DEMO_ENABLED'

/** 只声明本组读到的环境变量,避免把 Vite 的 `ImportMetaEnv` 类型依赖带进逻辑层单测 */
export interface DemoEnvSnapshot {
  readonly VITE_MP_DEMO_ENABLED?: string
  readonly MODE?: string
  readonly PROD?: boolean
}

/** 生产构建判定:Vite 的 `PROD` 或 `MODE` 任一命中即视为生产 */
export const isProductionBuild = (env: DemoEnvSnapshot): boolean =>
  env.PROD === true || env.MODE === 'production'

/**
 * 纯函数:由环境快照判定演示通道是否启用。
 * 只有「非生产构建 + 变量为字面量 'true'」才启用;其余一切取值(含 `'TRUE'`、`'1'`、空串)都关闭。
 */
export const resolveDemoEnabled = (env: DemoEnvSnapshot): boolean =>
  !isProductionBuild(env) && env[DEMO_SWITCH_ENV] === 'true'

/**
 * 仅测试模式可用的 Node `process.env` 读取。
 *
 * Vitest 2.1.9 的 `vi.stubEnv` 只写 `process.env`,不会更新 `import.meta.env`;
 * 为保住既有 `transport.spec.ts` 用例且不改测试配置,这里只在 `MODE === 'test'` 时回退。
 * 生产构建中 `import.meta.env.MODE` 被替换为 `'production'`,该分支会被剔除。
 */
declare const process: { readonly env?: Record<string, string | undefined> }

const readTestEnv = (): DemoEnvSnapshot | null => {
  if (import.meta.env.MODE !== 'test') return null
  if (typeof process === 'undefined') return null
  const nodeEnv = process.env
  if (nodeEnv === undefined) return null
  return {
    VITE_MP_DEMO_ENABLED: nodeEnv.VITE_MP_DEMO_ENABLED,
    MODE: nodeEnv.MODE,
    PROD: nodeEnv.NODE_ENV === 'production' ? true : undefined,
  }
}

/**
 * 读当前环境快照。
 *
 * 构建期以 Vite 变量为准;测试模式优先取 `process.env`,让 `vi.stubEnv`
 * 能覆盖 `.env.local` 里已经加载的空值。该差异只在 `MODE === 'test'` 分支生效。
 */
export const readDemoEnv = (): DemoEnvSnapshot => {
  const viteEnv = (import.meta as unknown as { env?: DemoEnvSnapshot }).env ?? {}
  const testEnv = readTestEnv()
  if (testEnv === null) return viteEnv
  return {
    VITE_MP_DEMO_ENABLED: testEnv.VITE_MP_DEMO_ENABLED ?? viteEnv.VITE_MP_DEMO_ENABLED,
    MODE: testEnv.MODE ?? viteEnv.MODE,
    PROD: testEnv.PROD ?? viteEnv.PROD,
  }
}

/** 当前是否启用演示数据通道 */
export const isDemoEnabled = (): boolean => resolveDemoEnabled(readDemoEnv())
