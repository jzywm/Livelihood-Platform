import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'

// 小程序侧独立测试配置:根 vitest.config.ts 只覆盖 apps/pc 与 packages/*,
// 本工程用 jsdom + Vue 3 插件跑逻辑层单测;页面 e2e 由开发者工具点验,不进本配置。
export default defineConfig({
  plugins: [vue()],
  test: {
    environment: 'jsdom',
    include: ['src/**/*.{test,spec}.ts'],
    exclude: ['**/node_modules/**', '**/e2e/**'],
  },
})
