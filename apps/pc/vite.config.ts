import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { defineConfig, loadEnv } from 'vite'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'

/**
 * 联调通道不进产物的**构建期保证**(openspec/changes/add-frontend-api-layer 任务 5.3)。
 *
 * 三道一起用:
 * 1. `define.__MSW_ENABLED__` 由构建期算出,关闭态是字面量 `false`,
 *    `main.tsx` 里那段动态 import 成为死分支,Rollup 不会生成 mocks chunk;
 * 2. `build.copyPublicDir: false`:`public/` 目前只放 MSW 的 worker 脚本
 *    (`mockServiceWorker.js`,由 `msw init public` 生成),不能在 dist 里出现。
 *    将来若 public/ 需要放真实静态资源,应改为按文件排除(而不是整目录关闭)。
 * 3. `closeBundle` 兜底自检:只要产物里出现联调通道的指纹就**让构建失败**,
 *    避免有人日后把 mock 引回页面却没人发现。
 */
const MOCK_ARTIFACT_MARKERS = ['mock-g18-0000', 'mswMock', 'mockServiceWorker']

const collectFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const full = join(dir, name)
    return statSync(full).isDirectory() ? collectFiles(full) : [full]
  })

const assertNoMockArtifacts = (outDir: string): void => {
  let files: string[]
  try {
    files = collectFiles(outDir)
  } catch {
    return // 没有产物目录时不拦(如纯类型检查)
  }
  const leaked = files.filter((file) =>
    MOCK_ARTIFACT_MARKERS.some((marker) => readFileSync(file, 'utf8').includes(marker)),
  )
  if (leaked.length > 0) {
    throw new Error(
      `生产构建产物中出现了联调通道内容(任务 5.3 不通过):${leaked.join(', ')}。` +
        '请检查 __MSW_ENABLED__ 的 define 与 build.copyPublicDir。',
    )
  }
}

const noMockInBuild = (outDir: string): Plugin => ({
  name: 'minsheng:no-mock-in-build',
  apply: 'build',
  closeBundle() {
    assertNoMockArtifacts(outDir)
  },
})

/**
 * base 随运行形态分流(tasks 3.1「浏览器直接刷新子路由不 404」的落地条件):
 * - 开发/预览(serve,含 vite 与 vite preview)用绝对根 '/'。SPA history fallback 让 /manage/xxx 返回
 *   index.html;其中的资源路径必须是 /assets/index-*.js 才能按根路径取到——若用相对 './',
 *   浏览器在深链下会把它解析成 /manage/assets/...,资源 404,页面无法挂载。
 * - 生产构建(build)保留 './':Electron 套壳以 file:// 加载 dist,必须相对路径。
 * (待补充:若将来 apps/pc 演进为 apps/web 独立 Web 部署,生产 base 也需改为 '/'
 *  ——该二选一在 design.md Open Questions 1 仍未裁定)
 */
export default defineConfig(({ command, mode }) => {
  // VITE_MSW_ENABLED 的登记见 docs/联调口径/env.md E-16 与根 .env.example。
  // 生产构建恒为 false:即使构建机上误留 VITE_MSW_ENABLED=true,也不允许 mock 进产物。
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  const mswEnabled = command === 'serve' && env.VITE_MSW_ENABLED === 'true'

  return {
    base: command === 'serve' ? '/' : './',
    plugins: [react(), noMockInBuild(join(process.cwd(), 'dist'))],
    define: { __MSW_ENABLED__: JSON.stringify(mswEnabled) },
    server: {
      port: 5173,
      strictPort: true,
    },
    build: {
      outDir: 'dist',
      copyPublicDir: false,
    },
  }
})