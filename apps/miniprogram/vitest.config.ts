import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'

// 小程序侧独立测试配置:根 vitest.config.ts 只覆盖 apps/pc 与 packages/*,
// 本工程用 jsdom + Vue 3 插件跑逻辑层单测;页面 e2e 由开发者工具点验,不进本配置。
export default defineConfig({
  plugins: [vue()],
  // 测试中性化 base URL(任务 8.4):不依赖本机未跟踪的 .env.local,
  // 也不依赖外部 VITE_API_BASE_URL 覆盖,单测里的 base URL 固定为空。
  // Vitest 会把 `import.meta.env.*` 的 define 转写为主进程 process.env
  // (vitest:project 的 deleteDefineConfig),且该 hook 在 Vite loadEnv 之前执行,
  // 因此这里能覆盖 .env.local 的值。值用 '/' 而非 '':Windows 上给 process.env
  // 赋空串会删除该键,反而让 .env.local 的值重新生效;resolveApiConfig 会剥掉
  // 尾斜杠,baseUrl 仍为空字符串。只作用于 Vitest,不影响 uni 生产构建。
  define: {
    'import.meta.env.VITE_API_BASE_URL': JSON.stringify('/'),
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.{test,spec}.ts'],
    exclude: ['**/node_modules/**', '**/e2e/**'],
  },
})
