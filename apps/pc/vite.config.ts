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
 * 开发态剥掉 `index.html` 里的 CSP meta（openspec/changes/add-electron-desktop-packaging 任务 4.1）。
 *
 * 为什么要剥：`@vitejs/plugin-react` 的开发态在页面里**内联**一段 react-refresh preamble
 * （`<script type="module">import RefreshRuntime …</script>`），而生产构建里不允许出现内联脚本
 * （`script-src 'self'`）。CSP meta 是同一份 index.html，dev 期若不剥掉，页面直接被 CSP 拦成白屏，
 * 与「只在打包态收紧策略」的目标冲突。
 *
 * 边界：**只在 serve 生效**（`apply: 'serve'`）。`vite build` 与 `vite preview` 都不经此插件，
 * 所以打包产物里的 CSP 与 index.html 逐字一致（任务 4.3 的校验依赖这一点），
 * 生产策略的验证必须在 `electron:preview` 或安装包里做，而不是 dev。
 */
const stripCspInServe = (): Plugin => ({
  name: 'minsheng:strip-csp-in-serve',
  apply: 'serve',
  transformIndexHtml(html) {
    return html.replace(
      /[ \t]*<meta\b[^>]*?http-equiv=["']Content-Security-Policy["'][^>]*?>\r?\n?/gi,
      '',
    )
  },
})

/**
 * 开发态同源代理(openspec/changes/adopt-antd-backoffice-shell 任务 3.1,design D6)。
 *
 * 口径出处(不自行发明):
 * - `docs/联调口径/env.md` E-01:`VITE_API_BASE_URL` 是页面取数的唯一入口,默认取值含 `/api/v1`
 *   (`/v1` 去留见 P-01,待拍板);
 * - 同文件 E-09:网关缺省端口 `8081`,即验收用基地址 `http://localhost:8081/api/v1`;
 * - `services/gateway/src/main/resources/application.yml`:路由谓词 `/api/v1/**`。
 *
 * 网关地址**不写死**:target 取 base URL 的 origin,代理前缀取 base URL 的路径段
 * (base 为 `http://localhost:8081/api/v1` 时前缀即 `/api/v1`)。
 * 路径**不做改写**——页面经代理发出的路径与生产直连网关时逐字一致,
 * 这样 P-01 拍板前后都不必替页面决定 `/v1` 的去留。
 *
 * 未配置 `VITE_API_BASE_URL`(或值里没有可转发的 origin / 路径段)时**按需禁用代理**:
 * dev server 照常启动,页面走同源相对地址,不把「没配变量」变成启动失败。
 */
interface DevProxyPlan {
  /** 代理前缀(= base URL 的路径段),同时用作开发态页面看到的基地址 */
  readonly prefix: string
  /** 网关 origin(= base URL 的协议 + 主机 + 端口),不含路径 */
  readonly target: string
}

const resolveDevProxy = (baseUrl: string): DevProxyPlan | null => {
  const trimmed = baseUrl.trim().replace(/\/+$/, '')
  if (trimmed === '') return null

  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return null // 相对地址:没有可转发的 origin
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null

  const prefix = parsed.pathname.replace(/\/+$/, '')
  if (prefix === '') return null // 无路径段:无法确定代理前缀,不猜

  return { prefix, target: parsed.origin }
}

/**
 * base 恒为绝对根 '/'（openspec/changes/add-electron-desktop-packaging 任务 3.1）。
 *
 * 原因：`/manage/xxx` 这类深链刷新时，必须让页面里的资源仍按根路径解析。
 * - SPA history fallback 让 /manage/xxx 返回 index.html；
 * - 资源路径必须是 /assets/index-*.js。若用相对 './'，浏览器在深链下会把它解析成
 *   /manage/assets/...，资源 404，页面无法挂载——桌面端以回环 http 承载后同样如此
 *  （Electron 套壳不再用 file://，见 change 的 design.md 决策 1 与 6）。
 */
export default defineConfig(({ command, mode }) => {
  // VITE_MSW_ENABLED 的登记见 docs/联调口径/env.md E-16 与根 .env.example。
  // 生产构建恒为 false:即使构建机上误留 VITE_MSW_ENABLED=true,也不允许 mock 进产物。
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  const mswEnabled = command === 'serve' && env.VITE_MSW_ENABLED === 'true'

  const apiBaseUrl = (env.VITE_API_BASE_URL ?? '').trim()
  // 只在 dev(serve)启用：生产构建的接口基址由 `.env.production` 固化为相对前缀 `/api/v1`，
  // 运行时由主进程的本地承载按配置反代到网关（见 electron/config.cjs），构建期不再写死网关地址。
  const devProxy = command === 'serve' ? resolveDevProxy(apiBaseUrl) : null
  if (command === 'serve') {
    if (apiBaseUrl === '') {
      console.info('[minsheng] 未设置 VITE_API_BASE_URL:不启用开发代理,页面按同源相对路径取数。')
    } else if (devProxy === null) {
      console.warn(
        `[minsheng] VITE_API_BASE_URL=${apiBaseUrl} 无法派生开发代理` +
          '(需要带路径段的 http(s) 绝对地址),已跳过代理。',
      )
    }
  }

  /**
   * 开发态把页面看到的基地址收敛为路径段(如 `/api/v1`):请求由本机 origin 发出,
   * 交给下面的 `server.proxy` 转发到网关 origin。页面代码零改动,切换仍只经环境变量(D6)。
   * 构建期不改写:生产/Electron 下页面看到的就是配置里的绝对地址。
   */
  const devSameOriginDefine: Record<string, string> =
    devProxy === null
      ? {}
      : { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify(devProxy.prefix) }

  return {
    base: '/',
    plugins: [react(), noMockInBuild(join(process.cwd(), 'dist')), stripCspInServe()],
    define: { __MSW_ENABLED__: JSON.stringify(mswEnabled), ...devSameOriginDefine },
    server: {
      port: 5173,
      strictPort: true,
      ...(devProxy === null
        ? {}
        : {
            proxy: {
              [devProxy.prefix]: {
                target: devProxy.target,
                /**
                 * 保留浏览器侧 Host(与入口 nginx `proxy_set_header Host $host` 同口径),
                 * 不改成网关地址:网关 `PreserveHostHeader` 会把 Host 透给 ACC,而 ACC 的会话来源校验
                 * (R-A15,`AuthController#requestOrigin`)拿 Origin 与「请求自身来源」比对,
                 * changeOrigin: true 会让 refresh/logout 被判成跨源 401。
                 * 代价:dev 直连带 `server_name` 的入口 nginx 时需临时改 true 并补 X-Forwarded-*。
                 */
                changeOrigin: false,
              },
            },
          }),
    },
    build: {
      outDir: 'dist',
      copyPublicDir: false,
    },
  }
})
