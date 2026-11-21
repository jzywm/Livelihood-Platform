import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'jsdom',
    setupFiles: ['apps/pc/vitest.setup.ts'],
    // 公共包的测试与源码一并纳入:packages/*/src 的用例与 apps/pc 同一次运行
    include: [
      'apps/pc/src/**/*.{test,spec}.{ts,tsx}',
      'packages/*/src/**/*.{test,spec}.{ts,tsx}',
    ],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary'],
      include: ['apps/pc/src/**/*.{ts,tsx}', 'packages/*/src/**/*.{ts,tsx}'],
      exclude: ['**/*.{test,spec}.{ts,tsx}', '**/*.d.ts'],
      // 行/函数/分支三项均为 80%,低于阈值门禁失败(DEVELOPMENT_CONSTRAINTS.md §3)
      thresholds: {
        lines: 80,
        functions: 80,
        branches: 80,
      },
    },
  },
})
