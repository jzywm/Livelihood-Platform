# Design

## Context

动机与范围见 `proposal.md`。本文件只记录「怎么做」的既有事实与决策依据。

约束来自三处，且互相咬合：

- **渲染层按「同源 http 页面」设计，且这条设计不可动**。`apps/pc/src/app/App.tsx:45` 使用 `BrowserRouter`（history 模式），路由树由 `apps/pc/src/routes/registry.ts`（120 条 `pageId`）经 `routes/pages.ts`（17 条顶层映射、18 个已实现页面，其余由唯一占位 `PagePlaceholder` 承接）派生，`NotFoundPage` 以 `path="*"` 嵌在 `/` 的子路由内。`packages/api-client/src/request.ts` 的会话是内存态单例（`packages/api-client/src/auth/sessionStore.ts`），刷新令牌走 `request.ts:162` 的 `/acc/auth/refresh`，请求默认 `withCredentials`；接口基址来自构建期 `VITE_API_BASE_URL`（含 `/api/v1`）。
- **服务端的同源判定依赖「Host 原样」**。`services/acc/src/main/java/com/msz/acc/infrastructure/auth/OriginValidator.java:52-69`：无 Origin 且无 Referer 放行；否则若 `isSameOrigin(candidate, requestOrigin)` 为真直接放行（`:65`），跨源才查 `acc.session.allowed-origins` 白名单，不在则 401 + 错误码 2001。`services/acc/src/main/java/com/msz/acc/controller/AuthController.java:184-209` 的 `requestOrigin()` 在**没有** `X-Forwarded-Proto` / `X-Forwarded-Host` 时取 `Scheme + ServerName + ServerPort`，即 Java 侧看到的 Host。凭据由 `SessionCookie.java` 下发（HttpOnly、Secure、`SameSite` 取 `AccProperties.java:215` 的 `cookieSameSite`，默认 `Lax`，`Path=/api/v1/acc/auth`）。
- **dev 期现状恰好就是「同源代理」**。`apps/pc/vite.config.ts:77` 的 `resolveDevProxy(apiBaseUrl)` 在 `changeOrigin:false` 下把 `/api/v1` 代理到网关，浏览器同源、Host 透传，服务端按同源直通。也就是说：**能跑通 dev 的那套同源语义，桌面端必须原样复刻**，而不是另起一套 CORS 白名单。

因此 file:// 载入是唯一不能走的路：它同时破坏路由（pathname 变成 `dist` 绝对路径）、Origin（变成 `null`，与 `requestOrigin()` 不等 → 401）、凭据发送（`SameSite=Lax` 不随跨站请求发送）与接口基址（相对路径打到 `file://`）。三个故障同根，不能逐个打补丁。

## Goals / Non-Goals

**Goals:**

- 一个安装包在任意环境双击启动即用，换后端只改本地配置文件，不需要重新打包。
- 渲染层与后端校验逻辑零改动：`apps/pc/src/**`、`packages/api-client/**`、ACC 的 `OriginValidator` / `AuthController`、网关配置均不改。
- 主进程零第三方运行时依赖（只用 `electron` 与 node 内置模块），使 pnpm 的 node_modules 提升问题不进入打包范围。
- 交付物可验收：五连冒烟作为唯一判定标准，避免「能跑但说不清」的口头验收。

**Non-Goals:**

- 不做代码签名、公证、自动更新、增量更新与回滚通道（P2，见 proposal）。
- 不做 Windows CI 打包与内网分发；不在本变更内新增 CI job。
- 不改渲染层为 hash 路由，也不引入 SSR / 静态预渲染。
- 不做多平台产物（macOS / Linux），不做安装器付费选项与品牌化向导。

## Decisions

### 1. 主进程内置回环本地服务，托管静态资源并反代接口（选定），而非 file:// + hash 路由

主进程启动后监听 `127.0.0.1:17321`，同时承担三件事：托管 `dist` 静态文件、对前端路由做 SPA 回落、把 `/api/v1/*` 反代到配置的网关地址。反代**显式把 `Host` 设为 `127.0.0.1:17321`**，且**不注入 `X-Forwarded-Proto` / `X-Forwarded-Host`**。

理由：渲染层看到的来源与它发出的 Origin 完全一致，`OriginValidator.java:65` 的同源直通分支直接命中，网关不需要 CORS、`acc.session.allowed-origins` 不需要加条目；`SameSite=Lax` 的 Cookie 因为同站而正常随请求发送。`resolveDevProxy`（`apps/pc/vite.config.ts:77`）已验证这套语义在 dev 下可行，桌面端只是把同一件事搬到主进程。

被否决的备选：

- **file:// + HashRouter**：改动 `App.tsx` 与路由测试，删掉 `VITE_API_BASE_URL` 语义，且 Origin 仍为 `null`，必须同时在网关加 CORS 白名单、在 ACC 加 `allowed-origins` 条目、放宽 `SameSite=None` 与 `cookie-secure=false` —— 四处安全放宽换一个「少一个端口」。否决。
- **`webSecurity: false` / `disableWebSecurity`**：一笔关掉同源策略，等于用安全红线换打包便利，且会让 CSP 失效。否决。
- **自定义协议 `app://`（`protocol.handle`）+ 渲染层改相对接口路径**：Chromium 对自定义协议的同源与 Cookie 归属另有规则，握手成本高于本题收益，且仍需反代才能带 Cookie。否决。

### 2. 端口固定为 `17321`，配单实例锁

Cookie 与 `localStorage` 按 origin 归属，**端口一变即丢登录态**，所以端口不能随机。用 `app.requestSingleInstanceLock()` 保证只有一个实例；第二个进程触发 `second-instance` 后聚焦已有窗口并退出。端口被占用时给出可读对话框（含端口号与占用排查提示），**不自动换端口**（换端口 = 悄悄丢会话，比启动失败更难排查）。

备选：随机端口 + 把端口写回配置文件。会引入「配置漂移 + 会话失效」的二阶问题，否决。

### 3. 后端地址运行时配置，构建期基址改相对路径

配置位置：`%APPDATA%/民生甄选/config.json`（`app.getPath('userData')` 下），内容形如 `{"apiBaseUrl":"http://localhost:8081/api/v1"}`。主进程读它，取出 origin 与路径前缀交给反代；同时监听文件变化以便改完重启即生效。

构建期：`VITE_API_BASE_URL` 从「绝对地址」改为相对前缀 `/api/v1`（`.env.production` 或构建命令注入）。这样**一个安装包通吃所有环境**，避免「测试包连不上生产、生产包不敢乱发」的经典事故。配置缺失/不可解析时，主进程以默认值 + 可读提示启动，并允许 MSW demo 模式继续可用。

备选：构建期注入绝对地址、每个环境出一个包。包数量随环境数增长、发布流程容易拿错包，否决。另一备选是首启向导，属于 P2 产品化，本次不做。

### 4. 打包范围收敛为 `electron + dist + package.json`，用 electron-builder 配置文件而非 package.json 内联

新增 `apps/pc/electron-builder.yml`：`appId: cn.minsheng.zhenxuan`、`productName: 民生甄选`、`asar: true`、`files: [electron/**, dist/**, package.json]`、`directories.buildResources: build`、Windows 目标 `nsis + portable`、`win.icon: build/icon.ico`（256×256）。

现状要点：`apps/pc/package.json` 的 devDependencies **已有** `electron-builder ^25.1.8` 与 `electron:build`（`npm run build && electron-builder`），但**仓库里没有任何 electron-builder 配置**，等于全默认行为——产物名、appId、打包内容都不受控，且会把 monorepo 的 `node_modules` 卷进 asar。本次只补配置文件与图标，不新增依赖。主进程只 `require('electron')` 与 node 内置模块，因此 `files` 不必带 `node_modules`，绕开 pnpm 提升/符号链接的打包坑。

备选：`electron-forge`（配置链更长、与现有 devDependencies 不匹配）、`@electron/packager`（无安装包与免安装包双形态），否决。

### 5. 入口页面补 CSP meta，而不是主进程用 `session.defaultSession.webRequest` 注入

在 `apps/pc/index.html` 加 `<meta http-equiv="Content-Security-Policy">`：`default-src 'self'`、`script-src 'self'`、`style-src 'self' 'unsafe-inline'`（antd 运行时注入样式必需）、`img-src 'self' data: blob:`、`font-src 'self' data:`、`connect-src 'self'`。因为页面与接口同源，`connect-src 'self'` 就够，额外地址只需在运行时追加（P2）。

理由：S-6（`docs/requirements/产品需求文档.md:1204`）明确点出 CSP 缺口，而 meta 方案一份声明对 dev 与打包都生效、可被 `index.html` 的构建期检查覆盖。备选是主进程拦截响应头，但静态服务自己发出的响应更直接，且 dev 期（Vite 直出）拿不到同一份头，反而造成两套口径。否决。

注意 antd 需要的 `style-src 'unsafe-inline'` 是**唯一**保留的放宽项，需在交付说明里写明理由，避免后来者顺手扩到 `script-src`。

### 6. 保留 `loadURL` 分支给 dev，新增 `loadURL(http://127.0.0.1:17321)` 给打包态

`electron/main.cjs` 现状是 dev-only：有 `VITE_DEV_SERVER_URL` 就 `loadURL`，否则无分支。重写后：dev（设置了 `VITE_DEV_SERVER_URL`）继续直连 5173；打包态先起本地承载再 `loadURL(http://127.0.0.1:17321/)`。`electron:preview` 脚本用于「跑一遍打包产物的真实路径而不打安装包」，是 P0 的主要调试入口（`npm run build` + `electron .`）。

### 7. 交付节奏按 P0 / P1 切分，P2 留给独立的后续变更

- **P0（能双击跑）**：`electron-builder.yml`、图标、本地承载服务（静态 + 反代）、主进程改造、脚本与根脚本透传、`electron:preview`。
- **P1（接真后端可用）**：SPA 回落与深链、CSP、固定端口与单实例、Cookie 持久化实测与降级开关、启动失败提示、日志落盘、五连冒烟。
- **P2（不属本次）**：签名、自动更新通道校验、防逆向加固、Windows CI 打包、灰度分发。

理由：P0 不依赖后端可用性即可验证「能启动」，P1 才需要真网关与 ACC；把两者混在一个 PR 里会让「白屏」和「401」两类故障交叉出现，排查成本翻倍。

## Risks / Trade-offs

- **`http://127.0.0.1` 下 ACC 的 `Secure` Cookie 是否被 Chromium 接受** → `127.0.0.1` 属「potentially trustworthy」范围，Chromium 通常接受，但不能靠推断：P0/P1 必须实测「登录 → 刷新接口 → 重启」三步。若不成立，用既有服务端开关 `acc.session.cookie-secure=false`（配置项，不改代码）兜底，并在交付说明标注该环境降级。
- **重启后「页面层」仍回登录页** → 承载层与 Cookie 层之外还差一步「启动时静默续期」，属渲染层职责，按边界不由本变更承接：**渲染层引导由 `add-desktop-session-bootstrap` 承接**（`SessionGate` + `apps/pc/src/lib/sessionBootstrap.ts`，复用 `renewSession` 的单飞）。该变更落地后回勾本变更 3.3 / 5.1 并复跑五连。
- **固定端口与用户机器上的其他服务冲突** → 单实例锁 + 占用时给可读提示（含端口号）；拒绝自动换端口，避免会话静默失效。文档写明占用排查方法。
- **SPA 回落误吞接口路径**（把 `/api/v1/*` 也回落到 index.html） → 路由顺序固定：先匹配 `/api/v1` 前缀走反代，其次静态文件，最后回落到入口页；这条顺序作为 P1 的可测试项。
- **构建产物里混入 MSW**（`noMockInBuild` 的 `MOCK_ARTIFACT_MARKERS` 检查） → 打包脚本沿用既有 `build`（已含该检查），不新开旁路命令；若检查失败必须先修 mock 边界再打包。
- **主进程代码不在 TypeScript 检查范围**（`apps/pc/tsconfig.json` 只 include `src`）→ 主进程保持 CommonJS + 少量 JSDoc，改动集中三个文件；不把它纳入 tsc 范围，避免为壳代码改 tsconfig 影响全仓 typecheck。
- **`asar` 内相对路径** → 静态根用 `path.join(__dirname, '..', 'dist')`，并在启动时校验 `index.html` 存在，缺失走可读错误提示而不是白屏。
- **CSP 与 antd 的内联样式冲突**（若误删 `'unsafe-inline'`） → 收到 `style-src` 一档；交付说明与代码注释都写明「该放宽是 antd 运行时样式所需，不得扩散到 `script-src`」。
- **本变更不改推送发布流程** → 手动更新意味着用户可能长期停在旧版；在交付说明与后续 P2 变更中显式承接，不假装已有更新通道。

## Migration Plan

1. **不改变现有开发流**：`pnpm dev:pc`、`pnpm dev:pc:electron`、`pnpm build:pc` 语义不变；新增脚本只做加法（`electron:preview`，以及安装包入口）。
2. **P0 落地顺序**：先写本地承载与主进程（可用 `electron:preview` 在无安装包状态下验证）→ 再补 `electron-builder.yml` 与图标 → 最后出包。出包前先 `pnpm --filter @minsheng/pc build` 确认 mock 边界检查通过。
3. **回滚**：删除 `%APPDATA%/民生甄选/config.json` 与卸载产物即可回到 Web 使用；仓库侧回滚限于 `apps/pc/electron/**`、`electron-builder.yml`、`build/icon.ico`、`index.html` 的 CSP 段与两个 `package.json` 的脚本，不触及 `apps/pc/src`，因此不会影响 Web 主线发布。
4. **验收**：五连冒烟（spec 中的「交付前通过五连冒烟」）全部通过并留存证据；任一失败即回到 P0/P1 修复，不进入分发。

## Open Questions

- 应用图标与产品名是否需要与品牌侧现有素材统一（当前计划用 256×256 `.ico` 占位，正式素材到位后替换，不影响打包结论）。
- 后续 P2 的更新通道是走对象存储直链还是自建更新服务，需要与部署侧一起定，本变更不预设。
- 是否需要为「内网离线部署」预留一个不含本地演示模式的构建变体，可在 P2 一并确定。
