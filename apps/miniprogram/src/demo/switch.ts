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

/** Node / 单测环境的 `process`(小程序运行时没有它,取不到就当作没有) */
interface NodeProcess {
  readonly env?: Record<string, string | undefined>
}

/**
 * Node 侧的环境变量。
 *
 * 构建期变量由 Vite 注入 `import.meta.env`(与 `src/request/index.ts` 读法一致);
 * 逻辑层单测跑在 Node 下,变量落在 `process.env`(`vi.stubEnv` 也写在这里)。
 * 两处都读,**构建期优先**,因此生产构建的判定不受 Node 侧残留变量影响。
 */
const readNodeEnv = (): DemoEnvSnapshot | null => {
  const env = (globalThis as { process?: NodeProcess }).process?.env
  if (env === undefined) return null
  return {
    VITE_MP_DEMO_ENABLED: env.VITE_MP_DEMO_ENABLED,
    MODE: env.MODE,
    PROD: env.NODE_ENV === 'production' ? true : undefined,
  }
}

/** 读当前环境快照(构建期 Vite 变量优先,其次 Node 侧变量) */
export const readDemoEnv = (): DemoEnvSnapshot => {
  const viteEnv = (import.meta as unknown as { env?: DemoEnvSnapshot }).env ?? {}
  const nodeEnv = readNodeEnv()
  if (nodeEnv === null) return viteEnv
  return {
    VITE_MP_DEMO_ENABLED: viteEnv.VITE_MP_DEMO_ENABLED ?? nodeEnv.VITE_MP_DEMO_ENABLED,
    MODE: viteEnv.MODE ?? nodeEnv.MODE,
    PROD: viteEnv.PROD ?? nodeEnv.PROD,
  }
}

/** 当前是否启用演示数据通道 */
export const isDemoEnabled = (): boolean => resolveDemoEnabled(readDemoEnv())
