import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  // 小程序组件单测直接 `import './Xxx.vue'`,根配置必须注册 Vue SFC 插件才能收集与编译
  plugins: [vue()],
  test: {
    environment: 'jsdom',
    setupFiles: ['apps/pc/vitest.setup.ts'],
    // 公共包的测试与源码一并纳入:packages/*/src 的用例与 apps/pc 同一次运行;
    // 小程序逻辑层与组件单测也纳入根门禁(change add-miniprogram-consumer 任务 4.1)。
    // 本端小程序测试实际用 `.spec.ts`;`.test.ts` 一并写出,以免后续按 .test 命名时漏收集。
    include: [
      'apps/pc/src/**/*.{test,spec}.{ts,tsx}',
      'packages/*/src/**/*.{test,spec}.{ts,tsx}',
      'apps/miniprogram/src/**/*.{test,spec}.ts',
    ],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary'],
      // 小程序只纳入逻辑层 .ts(页面逻辑/请求/会话/路由/演示适配);.vue 无 SFC 覆盖率口径,不进 include
      include: [
        'apps/pc/src/**/*.{ts,tsx}',
        'packages/*/src/**/*.{ts,tsx}',
        'apps/miniprogram/src/**/*.ts',
      ],
      // 用例、类型声明、测试夹具与测试工具不属于被测逻辑,排除出覆盖率分母
      exclude: [
        '**/*.{test,spec}.{ts,tsx}',
        '**/*.d.ts',
        'apps/miniprogram/src/test/**',
        'apps/miniprogram/src/**/test-fixtures.ts',
        'apps/miniprogram/src/**/test-utils/**',
      ],
      // 行/函数/分支三项均为 80%,低于阈值门禁失败(DEVELOPMENT_CONSTRAINTS.md §3)
      thresholds: {
        lines: 80,
        functions: 80,
        branches: 80,
      },
    },
  },
})
