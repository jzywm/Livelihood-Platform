import { UiThemeProvider } from '@minsheng/ui'
import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
// 应用级视觉基线(任务 1.1,design.md D4):body/#root 归零、铺满视口、border-box、
// 原生按钮字体继承、页面底色取 --color-bg-page。全应用只在此处引入一次;
// 页面 MUST NOT 自行重置这些基线(见该变更 spec「应用级视觉基线由外壳统一提供」)。
// 放在最后一个 import:它只写元素选择器与 #root,不需要抢在任何模块之前生效。
import './styles/base.css'

/**
 * 联调通道开关(openspec/changes/add-frontend-api-layer 任务 5.1 / 5.3)。
 *
 * 该常量由 `vite.config.ts` 的 `define` 在**构建期**替换成字面量
 * `command === 'serve' && VITE_MSW_ENABLED === 'true'`:
 * - 开发且显式打开 → `true`,走下面的动态 import 启动 MSW;
 * - 其余情况(含一切生产构建)→ `false`,`if (false)` 分支被 Rollup 摇掉,
 *   `./mocks/*` 与 `msw` 不会出现在产物里(5.3 的「产物中 grep -c msw = 0」由此保证)。
 *
 * 为什么用构建期常量而不是运行期读 `import.meta.env`:运行期判断要求先把模块打进产物
 * 再在执行时跳过,动态 import 的 chunk 仍会生成;构建期常量才能让打包器彻底删除。
 */
declare const __MSW_ENABLED__: boolean

const mount = (): void => {
  // UiThemeProvider 是设计令牌的唯一注入点(tasks 2.4 / spec「组件库与主题的唯一入口」):
  // 全应用只在此处挂一次,页面 MUST NOT 自行包 ConfigProvider。
  // 挂在 StrictMode 内层:令牌只影响渲染,不需要 StrictMode 的双调用语义去覆盖。
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <UiThemeProvider>
        <App />
      </UiThemeProvider>
    </React.StrictMode>,
  )
}

/**
 * 启动顺序:先起联调通道(若开启),再挂载页面 ——
 * 否则首屏请求可能跑在 worker 生效之前,导致开发期出现「偶发直连网关」。
 *
 * 三个条件的写法各有分工,缺一不可:
 * 1. `import.meta.env.DEV` 打头:生产构建里它被替换成字面量 `false`,`false && …` 在
 *    **打包期**即为死分支,Rollup 不会把 `./mocks/browser` 记为依赖,也就不会产出 mocks chunk
 *    (5.3 的「产物中 grep -c msw = 0」由此保证,且不依赖对 `typeof` 的折叠);
 * 2. `typeof __MSW_ENABLED__ !== 'undefined'`:该常量只由 `apps/pc/vite.config.ts` 的
 *    `define` 注入;测试走仓库根的 `vitest.config.ts`(没有这条 define),裸引用会抛
 *    ReferenceError 并让 `#root` 挂不上,`typeof` 守卫让这条路径安全跳过;
 * 3. `__MSW_ENABLED__`:真正的开关值(dev 且 `VITE_MSW_ENABLED=true` 时为 true)。
 */
const bootstrap = async (): Promise<void> => {
  if (import.meta.env.DEV && typeof __MSW_ENABLED__ !== 'undefined' && __MSW_ENABLED__) {
    const { enableMocking } = await import('./mocks/browser')
    await enableMocking()
  }
  mount()
}

void bootstrap()