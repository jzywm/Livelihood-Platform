# Proposal

## Why

仓库里的「Electron 套壳」目前只是一层开发期壳：`apps/pc/electron/main.cjs` 仅把 `VITE_DEV_SERVER_URL` 指向的 Vite 5173 载入窗口，`apps/pc` 没有 `electron-builder` 配置文件、没有应用图标、没有任何可分发产物；`apps/pc/package.json` 的 `electron:build` 落到 electron-builder 的全默认行为，产物名、应用标识、打包内容（会把 monorepo 的 `node_modules` 一并收进 asar）都不受控。也就是说「双击就能跑」这条最基本的交付要求当前无法满足。

这一形态在文档里已是既定交付项而非新增愿望：`docs/requirements/产品需求文档.md:174` 端形态「PC Web 优先，先 Web 后续套壳桌面」；PRD:211 R-11 同口径；PRD:1204 S-6「内容安全策略（CSP）、防点击劫持、Cookie 属性（HttpOnly/Secure/SameSite）;桌面套壳签名、更新通道校验、基础加固」；PRD:1228「桌面套壳版本随 Web 同版演进」；`docs/requirements/非功能需求-信息安全与可靠性专项.md:87` §3.5 要求桌面套壳「签名、自动更新通道校验、防逆向/防调试基础加固」。PC Web 主线已具备可承载的业务面（已实现 18 个页面、120 条路由注册条目），套壳是当前唯一还没有交付形态的一端。

更关键的是「直接打包即坏」：渲染层是按「同源 http 页面」设计的——`apps/pc/src/app/App.tsx:45` 用 `BrowserRouter`（history 模式），`packages/api-client` 的会话是内存态、刷新即掉登录，接口基址来自构建期 `VITE_API_BASE_URL`。一旦用 `loadFile` 载入 `dist/index.html`，协议变成 `file://`，会同时踩三个坑：路由 `path="/"` 匹配不上 `dist` 的绝对路径导致整棵树不匹配而白屏（连兜底页都挂在 `/` 的子路由下）；渲染层 Origin 变成 `null`，与 ACC 会话来源校验的「同源直通」不等且 `SameSite=Lax` 的刷新 Cookie 不随跨站请求发送，登录态必然丢失；接口地址若为相对路径会打到 `file://` 上。因此本次要交付的不是「跑一次 bundle」，而是**一套有边界、可验收的桌面端运行与交付口径**：P0 双击可启动，P1 接真后端可用，P2 的签名与自动更新不在本次。

## What Changes

- **同源本地承载**：Electron 主进程内置 `127.0.0.1` 固定端口的本地服务，托管 `dist` 静态资源并对前端路由做 SPA 回落，`/api/v1/*` 反向代理到网关且保留 `Host` 头。渲染层继续看到「同源 http 页面」，路由、会话、接口基址一行不改，网关不加 CORS、ACC 的会话来源校验逻辑不改。
- **后端地址运行时可配**：安装包内不带死地址，主进程从 `%APPDATA%` 下配置文件读 `apiBaseUrl`，构建期基址改为相对路径，做到一个安装包通吃多环境（换后端只改配置、不重打包）。派生 Origin 前缀的规则与 dev 期代理保持一致。
- **打包配置与资产补齐**：新增 `electron-builder` 配置（appId / productName / asar / 打包范围收敛为 `electron + dist + package.json` / Windows `nsis + portable` 目标）与 256×256 应用图标；脚本补 `electron:preview`（不起 dev server 的本地预览）与一键产出安装包的入口，并从根脚本透传。
- **渲染层安全策略**：为 `apps/pc/index.html` 补 `Content-Security-Policy` meta，闭合 S-6 指出的「无 CSP」缺口（`style-src` 需保留 `'unsafe-inline'` 以兼容 antd 运行时注入样式）。
- **交付冒烟口径**：双击启动 → 首页渲染 → 登录成功 → 重启程序会话仍在 → 深链（非首页）刷新不 404，五条作为 P0/P1 验收。
- **本次明确不做**：代码签名证书与 iOS/macOS 产物（P2）、自动更新通道（P2）、Windows CI 打包流水线与内网分发（P2）、安装器品牌化细节。

## Capabilities

### New Capabilities

- `platform-frontend-desktop-shell`: 桌面外壳能力的运行与交付口径 —— 同源本地承载与 SPA 回落、接口转发与会话来源一致性、运行时后端地址、单实例与固定端口、渲染层安全策略、错误兜底与日志、打包产物与冒烟验收。

### Modified Capabilities

无。渲染层行为（路由、会话、接口基址、页面渲染）不发生变化，`platform-frontend-routing` 与各业务能力的既有 Requirement 均不改动；本次只新增桌面承载这一层能力。

## Impact

- **代码**：`apps/pc/electron/main.cjs`（重写：由 dev-only 壳改为承载 + 单实例锁 + 错误兜底）、新增 `apps/pc/electron/server.cjs`（静态服务 + SPA 回落 + 反向代理）、新增 `apps/pc/electron/config.cjs`（运行时配置读取）、新增 `apps/pc/electron-builder.yml`（当前仓库无此文件，`electron:build` 走的是默认配置）、新增 `apps/pc/build/icon.ico`、`apps/pc/index.html`（补 CSP meta）、`apps/pc/package.json` 与根 `package.json`（脚本）。
- **依赖**：不新增运行时依赖，主进程仅用 `electron` 与 node 内置模块，无需在打包范围里处理 pnpm 的依赖提升；`electron-builder` 已在 `devDependencies`（`^25.1.8`），本次只补配置与资产。
- **不影响**：`apps/pc/src` 下的路由与页面、`packages/api-client` 的接口契约与令牌口径、ACC 服务端（`OriginValidator` 与 `AuthController` 不改）、网关配置与鉴权链路、OpenAPI 契约。
- **已知风险**：`http://127.0.0.1` 属非安全上下文，ACC 下发的 `Secure` Cookie 是否被 Chromium 接受需实测；若被拒，用既有服务端开关 `acc.session.cookie-secure=false` 兜底（服务端配置项，不涉及代码改动），该项列入 P0/P1 验收点。
