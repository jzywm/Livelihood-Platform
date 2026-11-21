/**
 * 联调通道的浏览器入口(任务 5.1)。
 *
 * **只在开发期被加载**:`main.tsx` 只在构建期常量 `__MSW_ENABLED__` 为真时才 `import()` 本文件,
 * 而该常量由 `vite.config.ts` 按 `command === 'serve' && VITE_MSW_ENABLED === 'true'` 生成 ——
 * 生产构建里这个分支是 `if (false)`,Rollup 直接摇掉,本文件与 `msw` 不会进入产物(任务 5.3)。
 *
 * 拦截发生在 Service Worker 层(不是 axios adapter),所以 acc / civic 等已有后端的请求
 * 在未命中 handler 时按 `onUnhandledRequest: 'bypass'` 直连网关,两条通道互不覆盖。
 */
import { setupWorker } from 'msw/browser'
import { handlers } from './handlers'
import { MOCK_SCENARIOS, setMockScenario } from './scenario'

const worker = setupWorker(...handlers)

/** 开关打开时启动 worker;返回后页面才挂载,避免首屏请求跑在 worker 生效之前 */
export const enableMocking = async (): Promise<void> => {
  // 单测环境(Vitest,jsdom)没有 Service Worker:`MODE === 'test'` 直接跳过,
  // 否则本地 .env.local 里开着开关时跑 `pnpm test` 会因 worker.start() 失败而误红。
  if (import.meta.env.MODE === 'test') return
  if (!import.meta.env.DEV) return

  await worker.start({ onUnhandledRequest: 'bypass' })

  // 开发便利:控制台可切场景验证页面四态(见 scenario.ts 的表)
  const consoleApi = { scenario: setMockScenario, scenarios: MOCK_SCENARIOS }
  ;(window as unknown as Record<string, unknown>).mswMock = consoleApi

  console.info(
    '[msw] 联调通道已启用(9 个无后端服务)。四态切换:mswMock.scenario("success" | "empty" | "error" | "slow")',
  )
}