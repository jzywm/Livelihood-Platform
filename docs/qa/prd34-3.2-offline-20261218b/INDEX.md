# PRD34 3.2 / AC-04 H5 双击可打开证据（W113）

- 生成时间：2026-12-18（本机时间，UTC+8；JSON generatedAt 为 UTC）
- 范围：`成果/06-启动包/h5/index.html`（单文件产物）
- 结论口径：在 Chrome 默认安全策略下，以 `file://` 打开交付副本，首屏渲染成功、无白屏、无外部静态资源请求、无 `CorsDisabledScheme`、无 CORS 失败、无未捕获异常；错误态文案与重试入口可见。
- **重要口径：本次是等价验证，不是人工双击；断网是不可用代理模拟，不是物理断网；截图未经目视核对，仅留存。**

**上一轮证据因使用 `--allow-file-access-from-files` 且未披露，已作废。** 旧目录 `docs/qa/prd34-3.2-offline-20261218/` 保留不删，作为 superseded 记录，不再作为验收依据。

## 1. 本次构建改了什么

W113 的改动只有两个文件（均在允许范围内）：

1. 新增 `apps/miniprogram/build/inlineH5ForFileProtocol.js`（构建插件，仅 `UNI_PLATFORM=h5` 的 build 生效）：
   - 在 `config` 阶段：`build.modulePreload=false`、`cssCodeSplit=false`、`assetsInlineLimit=100*1024*1024`、`rollupOptions.output.format='iife'`、`inlineDynamicImports=true`、`manualChunks=undefined`。
   - 在 `generateBundle`（`order:'post'`）阶段：把入口 JS 与所有 `<link rel="stylesheet">` 内联进 `index.html`，移除 `type="module"`、`crossorigin` 与对 `./assets/*` 的 script/link 引用；删除已内联的 chunk，并校验无 `type="module"`、无 `assets/` 引用、无残留 js/css 文件。
   - 主内联脚本先移除原占位，再插入到 `</body>` 前，等价于原 `<script type="module">` 的 defer 执行时机，避免在 `<head>` 提前执行时 `#app` 尚未解析。
   - 插入脚本使用函数替换（`String.replace` 的 replacer 函数），避免脚本源码中的 `$&`、`` $` ``、`$'` 被当作替换模式展开（该问题曾在 W113 首轮构建中出现，已修复并重新构建）。
2. 修改 `apps/miniprogram/vite.config.js`：
   - 新增 `import { inlineH5ForFileProtocol } from './build/inlineH5ForFileProtocol.js'`；
   - `plugins` 改为 `[uni(), disableUniH5ShadowPreload(), inlineH5ForFileProtocol()]`。
   - 说明：当前工作区 `vite.config.js` 中 `base: './'` 与 `disableUniH5ShadowPreload` 是 W113 之前已有的改动，不是本轮新增；`package.json`、`src/manifest.json` 本轮未改。

未改动项：`apps/miniprogram/src/**` 业务逻辑、`.env.local`、任何 Java/Python 源码、PRD、`tasks.md`。未勾 `tasks.md` 3.2。构建未引入 CDN 或外部请求。

构建命令与退出码：

```bash
pnpm --filter @minsheng/miniprogram build:h5 > docs/qa/prd34-3.2-offline-20261218b/build-h5.log 2>&1
# BUILD_EXIT=0
# 日志末尾：DONE  Build complete.
```

产物审计（构建后、复制前后）：

- 新文件数：1（只有 `index.html`）
- 总字节数：577,772
- `index.html` 字节数：577,772
- SHA-256：`0ee9b5fc88431e0c7092c471d5e9059d068af0660d92e02ed5767fda3c973998`
- HTML 内 `<script>` 2 个（`<head>` 里 coverSupport + `</body>` 前主脚本），无 `type="module"`、无 `crossorigin`、无外部 script/CSS 引用。
- 从 `apps/miniprogram/dist/build/h5/` 全量复制到 `成果/06-启动包/h5/`（复制前清空旧文件），两边各 1 个文件、各 577,772 字节，SHA-256 完全一致；见 `copy-consistency.txt`、`sha256-dist.txt`、`sha256-copy.txt`。

## 2. Chrome 启动参数原文

Chrome 版本：`Google Chrome 158.0.8127.109`（`C:/Program Files/Google/Chrome/Application/chrome.exe`）。

### 2.1 离线（file:// + 默认安全策略）

```text
C:/Program Files/Google/Chrome/Application/chrome.exe --headless=new --disable-gpu --hide-scrollbars --no-first-run --no-default-browser-check --disable-extensions --disable-background-networking --proxy-server=http://127.0.0.1:9 --proxy-bypass-list=<-loopback> --remote-debugging-port=9355 about:blank
```

- 未传 `--allow-file-access-from-files`、`--disable-web-security`、`--user-data-dir`（`forbiddenArgsPresent=[]`）。
- 打开地址：`file:///C:/soft/progrom/Livelihood-Platform/%E6%88%90%E6%9E%9C/06-%E5%90%AF%E5%8A%A8%E5%8C%85/h5/index.html`。
- 断网方式：不可用代理 `http://127.0.0.1:9` + `--proxy-bypass-list=<-loopback>`，让所有 http(s) 请求（含 CORS 预检）在网络层失败；`cdpOffline=false`，未使用 CDP offline；**不是物理断网**。
- 存储重置：通过 CDP `Page.addScriptToEvaluateOnNewDocument` 在应用脚本运行前清空 localStorage/sessionStorage，模拟全新会话（不传 `--user-data-dir`）。

### 2.2 在线（http://127.0.0.1:5173，验证不回退）

```text
C:/Program Files/Google/Chrome/Application/chrome.exe --headless=new --disable-gpu --hide-scrollbars --no-first-run --no-default-browser-check --disable-extensions --disable-background-networking --remote-debugging-port=9363 about:blank
```

- 未传任何放宽安全策略参数。
- 静态站：脚本内启动自建静态站 `http://127.0.0.1:5173`，只读托管 `成果/06-启动包/h5/index.html`；首页请求 `/` 返回 200；浏览器默认请求的 `/favicon.ico` 由该**自建静态站**返回 204（产物本身不含 favicon，未计为产物静态资源，不产生 404）。若用通用静态服务器（如 `python -m http.server`），浏览器自动发起的 `/favicon.ico` 会 404，但那是浏览器自动请求、不是产物静态子资源，交付包本就不带 favicon。
- 网关：`http://127.0.0.1:8081`（原有服务，未停止）；CORS 白名单包含 `http://127.0.0.1:5173`。
- 流程：先打开 `http://127.0.0.1:5173/`（首页守卫 401 后跳登录），再以 hash 导航到 `#/pages/login/index`；请求均由页面自身代码发出，未手写 fetch、未 mock 接口。

## 3. 默认策略离线验证结果（11 项计数）

命令与退出码：

```bash
node docs/qa/prd34-3.2-offline-20261218b/offline-check.mjs > docs/qa/prd34-3.2-offline-20261218b/PRD34-3.2-offline-run.log 2>&1
# OFFLINE_EXIT=0
# 日志末尾：FAILED_CHECKS=[]
```

| 指标 | 值 |
| --- | --- |
| `staticTotal` | 0 |
| `static200` | 0 |
| `static404` | 0 |
| `staticFailures` | 0 |
| `options` | 4 |
| `rejectedOptions` | 0 |
| `blockedOptions` | 0 |
| `corsFailures` | 0 |
| `runtimeExceptions` | 0 |
| `unhandledRejectionCount` | 0 |
| `CorsDisabledScheme` 数 | 0 |

统计口径说明：

- `staticTotal` 只统计 `file://` 下的外部静态子资源请求，不包含顶层 `index.html` 文档请求；本次文档请求单列为 1 条，状态 200、type=Document。
- 因为 JS/CSS 已全部内联，`staticRequestUrls=[]`，所以 `staticTotal=0`，含义是「资源已内联、无外部静态请求」，不是「未统计」。
- 本目录的 `staticRequests` 口径已排除 Document 请求；与旧目录 `...20261218/` 的口径不同，旧目录仅作为 superseded 保留，数字不可与本目录直接混比。

其他计数：`total=9`、`file=1`、`document=1`、`http=8`、`business=8`、`externalHttp=0`、`failedBusiness=8`、`failedOptions=4`、`failedPages=4`、`successfulBusinessResponses=0`、`windowErrorEvents=0`、`pageUncaughtExceptionCount=0`。

业务请求 8 条（4 条页面请求 + 4 条 OPTIONS）全部 `net::ERR_PROXY_CONNECTION_FAILED`；`CORS_FAILURES=[]`、`CORS_DISABLED_SCHEME=[]`。

页面结果：

- `appRendered=true`、`pageLoaded=true`、`documentLoaded=true`。
- 最终 title=`登录`，`appChildCount=1`，`finalState.appHtmlLength=2727`。
- 最终 bodyText：`登录 登录 登录成功后将返回来路：/pages/home/index ! 网络连接失败 请检查网络连接后重试 重新加载 网络异常,请检查网络后重试`
- 错误态文案：`! 网络连接失败 请检查网络连接后重试 重新加载`；`exactPhrasePresent=true`、`networkErrorPanelVisible=true`、`retryEntryVisible=true`。
- 首屏文案检查（`firstScreenCopyChecks`）全部 pass。

## 4. 在线不回退结果

命令与退出码：

```bash
node docs/qa/prd34-3.2-offline-20261218b/online-check.mjs > docs/qa/prd34-3.2-offline-20261218b/PRD34-3.2-online-run.log 2>&1
# ONLINE_EXIT=0
```

- `HOME_DONE=true`、`LOGIN_DONE=true`。
- 首页文档 GET `/` 返回 200；`staticServerNo404=true`（自建静态站口径，见 §2.2）；无外部请求。
- 8081 业务请求共 **9** 条 = 5 条非预检（3 条首页 401 + 2 条 captcha GET 200）+ **4** 条 OPTIONS（全部 200）；`REJECTED_OPTIONS=0`、`CORS_FAILURES=0`。
- 每条非预检请求均带 `Origin: http://127.0.0.1:5173`，响应 `access-control-allow-origin: http://127.0.0.1:5173`。
- 首页首屏与登录页均可达；登录页 title=`登录`，bodyText 含手机号、人机验证、换一张、图形验证码、登录按钮。
- `runtimeExceptions=0`、`unhandledRejectionCount=0`、`UNHANDLED_IN_PAGE=[]`、`EXCEPTIONS=[]`。
- 与 W106 3.3 的结论（5 条非预检 + 4 条 OPTIONS、拒绝 OPTIONS=0、CORS 失败=0、无运行时异常）一致，不冲突。

## 5. 截图说明

- 本场景只有一个可截图状态：登录页 + 错误态面板 + 重试入口。
- 本目录只有 **1 张** PNG：`PRD34-3.2-offline-20261218-2120-first-screen-login.png`（55,776 字节，SHA-256 `0635a1721e3e5c34114b90f5629eeda425525668b1ab6b58d3fad43e8d68b97f`），为该状态全页截图。
- **截图未经目视核对，仅留存。** 页面是否渲染以 JSON 中的 DOM/文本/请求计数和 checks 为准。
- 该 PNG 与 W112 旧目录中同一登录首屏帧的字节相同（同一场景、同一视口）；本目录只保留这一张全页图，没有同帧重复命名，也没有另一次运行。

## 6. 证据文件（绝对路径）

- `C:\soft\progrom\Livelihood-Platform\docs\qa\prd34-3.2-offline-20261218b\INDEX.md`
- `C:\soft\progrom\Livelihood-Platform\docs\qa\prd34-3.2-offline-20261218b\build-h5.log`
- `C:\soft\progrom\Livelihood-Platform\docs\qa\prd34-3.2-offline-20261218b\offline-check.mjs`
- `C:\soft\progrom\Livelihood-Platform\docs\qa\prd34-3.2-offline-20261218b\PRD34-3.2-offline-result.json`
- `C:\soft\progrom\Livelihood-Platform\docs\qa\prd34-3.2-offline-20261218b\PRD34-3.2-offline-run.log`
- `C:\soft\progrom\Livelihood-Platform\docs\qa\prd34-3.2-offline-20261218b\PRD34-3.2-offline-20261218-2120-first-screen-login.png`
- `C:\soft\progrom\Livelihood-Platform\docs\qa\prd34-3.2-offline-20261218b\online-check.mjs`
- `C:\soft\progrom\Livelihood-Platform\docs\qa\prd34-3.2-offline-20261218b\PRD34-3.2-online-result.json`
- `C:\soft\progrom\Livelihood-Platform\docs\qa\prd34-3.2-offline-20261218b\PRD34-3.2-online-run.log`
- `C:\soft\progrom\Livelihood-Platform\docs\qa\prd34-3.2-offline-20261218b\sha256-dist.txt`
- `C:\soft\progrom\Livelihood-Platform\docs\qa\prd34-3.2-offline-20261218b\sha256-copy.txt`
- `C:\soft\progrom\Livelihood-Platform\docs\qa\prd34-3.2-offline-20261218b\copy-consistency.txt`
- 交付副本：`C:\soft\progrom\Livelihood-Platform\成果\06-启动包\h5\index.html`
- 构建产物：`C:\soft\progrom\Livelihood-Platform\apps\miniprogram\dist\build\h5\index.html`
- 旧（superseded，保留不删）：`C:\soft\progrom\Livelihood-Platform\docs\qa\prd34-3.2-offline-20261218\`

## 7. 订正记录

- 2026-12-18 21:40 订正：验收官 #W114 指出两处证据文字精度问题——① `PRD34-3.2-offline-result.json` 的 `artifact.audit.inlineStyleCount` 原为 1，产物实际有 2 个 `<style>`（uni-app 样式块 + 构建注入的 `<style data-offline="disable-uni-shadow-preload">`），已改为 2；② `/favicon.ico` 的 204 说明是自建静态站口径，已补充通用静态服务器下会 404 的说明。本次**未重跑构建/离线/在线验证，判据数值与结论均不变**。
