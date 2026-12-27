# PRD34 3.2 · AC-04 口径 A 离线等价验证证据（W110）

- 日期：2026-12-18
- 工作目录：`C:\soft\progrom\Livelihood-Platform`
- 依据：`docs/requirements/34-交付打包与压测可视化需求.md` §6.1「AC-04 口径澄清（2026-12-18 19:14，用户选择 A）」；W110 任务。
- 验证对象：交付副本 `C:\soft\progrom\Livelihood-Platform\成果\06-启动包\h5\index.html`（以 `file://` 打开）。
- 约束确认：本次未修改 `apps/miniprogram/src/**`、`apps/miniprogram/.env.local`、`vite.config.js`、网关及任何 Java/Python 源码、PRD、`tasks.md`；未自行勾选 3.2。

**声明：本证据为等价验证、非人工双击、非物理断网。** 验证方式为 Chrome Headless 启动时指定不可用代理 `--proxy-server=http://127.0.0.1:9 --proxy-bypass-list=<-loopback>`，模拟网络不可达；未使用物理断网，也不是人工双击操作。

**截图说明：本场景只有一个可截图状态（登录页 + 错误态 + 重试入口），PNG 一张全页、一张同帧裁剪；截图未经目视核对，仅留存。**

## 1. 构建命令与产物

执行命令（真实退出码已写入 `build-h5.log` 末行）：

```bash
pnpm --filter @minsheng/miniprogram build:h5 > .tmp/w110-h5-build.log 2>&1; echo BUILD_EXIT=$? >> .tmp/w110-h5-build.log
# BUILD_EXIT=0
```

构建证据（详见 `build-info.txt`、`build-h5.log`）：

| 项目 | 实测值 |
| --- | --- |
| 构建命令退出码 | `BUILD_EXIT=0` |
| 构建完成标志 | 日志含 `DONE  Build complete.`，随后为 `BUILD_EXIT=0` |
| 构建产物目录 | `apps/miniprogram/dist/build/h5` |
| 产物文件数 | 48 个文件 |
| 产物总字节数 | 582,637 字节 |
| `index.html` 字节数 | 946 字节 |
| `index.html` SHA-256 | `810a8d57db1ad99832007ee01b778fe5883d36bd8267793f7dd03c67e91fce02` |
| `index.html` mtime | 2026-12-18 19:22:14 +0800 |
| `src` 最新文件 mtime | 2026-12-18 17:45:36 +0800（`apps/miniprogram/src/runtime/navigation.spec.ts`） |
| `src` 最新 mtime 早于产物 mtime | 是（17:45:36 < 19:22:14） |

## 2. 交付副本与一致性

执行命令：

```bash
rm -f '成果/06-启动包/h5/README.md'
cp -R apps/miniprogram/dist/build/h5/. '成果/06-启动包/h5/'
# COPY_EXIT=0
```

原 375 字节占位 `README.md` 已删除；复制后目录包含 `index.html` 与 `assets/`，共 48 个文件。

比对结果：**一致**。

| 检查 | 结果 |
| --- | --- |
| `diff -r apps/miniprogram/dist/build/h5 '成果/06-启动包/h5'` | `DIFF_EXIT=0`，输出为空（`copy-diff.txt` 为 0 字节） |
| 全文件 SHA-256 列表比对（`sha256-dist.txt` 与 `sha256-copy.txt`，各 48 行） | `SHA_DIFF_EXIT=0`，输出为空（`sha256-diff.txt` 为 0 字节） |
| 离线复跑后再次比对 | `DIFF_AFTER_EXIT=0`、`SHA_DIFF_AFTER_EXIT=0`，输出均为空 |
| 副本 `index.html` SHA-256 | `810a8d57db1ad99832007ee01b778fe5883d36bd8267793f7dd03c67e91fce02`（与 dist 相同） |

逐文件比对细节见 `copy-consistency.txt`、`sha256-dist.txt`、`sha256-copy.txt`。

## 3. 离线等价验证

执行命令：

```bash
node 'docs/qa/prd34-3.2-offline-20261218/offline-check.mjs' > 'docs/qa/prd34-3.2-offline-20261218/PRD34-3.2-offline-run.log' 2>&1
OFFLINE_EXIT=$?
echo OFFLINE_EXIT=$OFFLINE_EXIT >> 'docs/qa/prd34-3.2-offline-20261218/PRD34-3.2-offline-run.log'
# OFFLINE_EXIT=0，FAILED_CHECKS=[]
```

验证条件与实测摘要（完整数据见 `PRD34-3.2-offline-result.json`）：

- 目标：`成果/06-启动包/h5/index.html`，`file://` 加载，URL 编码路径见 JSON `url`。
- 断网模拟：Chrome Headless + `--proxy-server=http://127.0.0.1:9 --proxy-bypass-list=<-loopback>`；`offline=true`、`cdpOffline=false`。所有 http(s) 请求（含 CORS 预检）在代理层失败，`file://` 静态资源不受影响。
- 视口：430 × 932，DPR 2，移动端模拟；全新 profile 无会话，首屏稳定等待约 5.6 秒（0.6s 早期快照 + 5s 等待后终态）。
- 首屏：落地登录页（`#/pages/login/index?redirect=...`），document.title=`登录`；`pageLoaded=true`、`appRendered=true`；首屏关键文案断言全部通过（标题 `登录`、页面含 `登录`、含 `登录成功后将返回来路：/pages/home/index`）。
- 错误态：`data-state="error"` 可见，文本为 `! 网络连接失败 请检查网络连接后重试 重新加载`；`errorState.exactPhrasePresent=true`、`errorTextPresent=true`、`networkErrorPanelVisible=true`、`retryEntryVisible=true`。未见白屏。
- 静态资源：12 条 `file://` 请求，200=12、404=0、失败=0；JSON `staticRequestUrls` 共 12 条，**全部为 `file://`**，`allStaticRequestUrlsAreFile=true`。
- 业务请求：8 条 `http://127.0.0.1:8081/...` 请求（4 条 OPTIONS 预检 + 4 条 GET/POST），断网下 8/8 在代理层失败，`successfulBusinessResponses=0`。业务请求 URL 列于 JSON `businessRequestUrls`，为设计上的后端 API 请求，断网失败属 AC-04 口径 A 预期。
- 被拒 OPTIONS：`rejectedOptions=0`（无 OPTIONS 返回 4xx）、`blockedOptions=0`；4 条 OPTIONS 的失败均为 `net::ERR_PROXY_CONNECTION_FAILED`、`blockedReason=null`，不是 4xx 拒绝，也不是浏览器 CORS 拦截。
- CORS 失败：`corsFailures=[]`、`corsFailuresZero=true`；console/log/exception 中无 CORS 错误。
- 未捕获异常：`runtimeExceptions=0`、`windowErrorEvents=0`、`pageUncaughtExceptionCount=0`、`unhandledRejectionCount=0`；JSON `exceptions=[]`、`unhandledRejections=[]`、`unhandledInPage=[]`；`noRuntimeExceptions=true`。
- 保留的旧检查项：`homeThreeSectionsAttempted=true`、`captchaAttempted=true`、`staticResourcesAll200=true`、`noRuntimeExceptions=true`、`pageLoaded=true`、`appRendered=true`。

请求计数（JSON `requestCounts`）：

| 计数项 | 实测值 |
| --- | ---: |
| 总请求数 | 20 |
| 静态资源请求总数 / 200 数 | 12 / 12 |
| 静态资源 404 数 / 失败数 | 0 / 0 |
| 业务请求总数 | 8 |
| OPTIONS 预检总数 | 4 |
| 被拒 OPTIONS 数（4xx 或 blocked/CORS 拦截） | 0 |
| OPTIONS 网络层失败数（断网预期） | 4 |
| 所有业务请求网络层失败数 | 8 |
| 成功到达网关的业务响应数 | 0 |
| CORS 失败数 | 0 |
| CDP 未捕获异常数 / window error 事件数 | 0 / 0 |
| 页面未捕获异常数 / unhandledRejection 数 | 0 / 0 |

## 4. AC-04 口径 A 五条判据判定

| # | 判据（PRD34 §6.1） | 实测值 | 是否成立 |
| --- | --- | --- | --- |
| 1 | 静态资源（HTML/JS/CSS/字体/图片）请求全部成功，404 计数 = 0 | 静态资源请求 12，200=12，404=0，失败=0；`staticResourcesAll200=true`、`staticNo404=true`；12/12 URL 为 `file://` | **成立** |
| 2 | 无被拒预检：OPTIONS 返回 4xx 或被浏览器拦截的计数 = 0 | OPTIONS 共 4 条；`rejectedOptions=0`（无 4xx）、`blockedOptions=0`；4 条 OPTIONS 均在不可用代理下以 `net::ERR_PROXY_CONNECTION_FAILED` 失败，`blockedReason=null`；`noRejectedOptions=true`、`noRejectedPreflight=true` | **成立** |
| 3 | 无 CORS 失败：控制台无 CORS 错误、页面未捕获 CORS 异常 | `corsFailures=[]`、CORS 失败数 0；`noCorsFailures=true`、`corsFailuresZero=true`；console/log/exception 均无 CORS 记录 | **成立** |
| 4 | 无未捕获运行时异常：`noRuntimeExceptions=true`、未处理 Promise 拒绝计数 = 0 | `noRuntimeExceptions=true`；`runtimeExceptions=0`、`windowErrorEvents=0`、`pageUncaughtExceptionCount=0`；`unhandledRejectionCount=0`、`unhandledRejections=[]`、`exceptions=[]` | **成立** |
| 5 | 有可见错误态与重试入口，不得白屏或静默失败 | 终态错误态可见，文案 `! 网络连接失败 请检查网络连接后重试 重新加载`；`errorState.exactPhrasePresent=true`、`networkErrorPanelVisible=true`、`retryEntryVisible=true`、`errorStateVisible=true`、`errorStateAndRetryVisible=true`；`appRendered=true` | **成立** |

说明：第 2 条中的 4 条 OPTIONS 失败，是本次“不可用代理”断网模拟导致的所有 http 业务请求在网络层的统一失败，并非服务端返回 4xx，也非浏览器 CORS/策略拦截（`blockedReason=null`，无 CORS 记录）。这与 AC-04 口径 A「断网下业务请求失败属预期」一致；被拒预检计数按口径为 0。JSON 中同时保留了 `failedOptions=4` 供审计，未将其混同为被拒预检。

## 5. 截图说明（2026-12-18 19:30 订正）

本场景只有一个可截图状态（登录页 + 错误态 + 重试入口），PNG 一张全页、一张同帧裁剪；截图未经目视核对，仅留存。

2026-12-18 19:30 产品经理复核发现原两张 PNG 字节相同（sha256 0635a17…），已合并为全页一张 + 同帧裁剪一张。

- 全页：`PRD34-3.2-offline-20261218-1924-first-screen-login.png`，860 × 1864（视口 430 × 932，DPR 2），55,776 字节，SHA-256 `0635a1721e3e5c34114b90f5629eeda425525668b1ab6b58d3fad43e8d68b97f`；内容为登录页 + 错误态面板 + 重试入口。
- 同帧裁剪：`PRD34-3.2-offline-20261218-1924-error-state-panel.png`，从上述全页图的同一帧按 DPR2 原生像素裁剪错误态面板区域（裁剪框 x=40..822、y=318..909，输出 782 × 591，未缩放、未重采样），24,629 字节，SHA-256 `1c229858f3051da39a8d74a2cf6dad64ea0ca818db745cb4d6d793e63a3fb5a6`。**该图为同帧裁剪，不是第二个状态、不是另一次运行。**
- 本次订正只合并截图并同步 JSON `screenshots` 中两个路径字符串（`home`、`error` 两个值）；未重跑构建或离线验证，JSON 其余字段（计数、checks 等）逐项未改，改后经 `JSON.parse` 校验仍为合法 JSON。

## 6. 证据文件清单（绝对路径）

- `C:\soft\progrom\Livelihood-Platform\docs\qa\prd34-3.2-offline-20261218\INDEX.md`
- `C:\soft\progrom\Livelihood-Platform\docs\qa\prd34-3.2-offline-20261218\PRD34-3.2-offline-result.json`
- `C:\soft\progrom\Livelihood-Platform\docs\qa\prd34-3.2-offline-20261218\PRD34-3.2-offline-run.log`
- `C:\soft\progrom\Livelihood-Platform\docs\qa\prd34-3.2-offline-20261218\PRD34-3.2-offline-20261218-1924-first-screen-login.png`
- `C:\soft\progrom\Livelihood-Platform\docs\qa\prd34-3.2-offline-20261218\PRD34-3.2-offline-20261218-1924-error-state-panel.png`
- `C:\soft\progrom\Livelihood-Platform\docs\qa\prd34-3.2-offline-20261218\offline-check.mjs`
- `C:\soft\progrom\Livelihood-Platform\docs\qa\prd34-3.2-offline-20261218\build-info.txt`
- `C:\soft\progrom\Livelihood-Platform\docs\qa\prd34-3.2-offline-20261218\build-h5.log`
- `C:\soft\progrom\Livelihood-Platform\docs\qa\prd34-3.2-offline-20261218\copy-consistency.txt`
- `C:\soft\progrom\Livelihood-Platform\docs\qa\prd34-3.2-offline-20261218\copy-diff.txt`
- `C:\soft\progrom\Livelihood-Platform\docs\qa\prd34-3.2-offline-20261218\sha256-dist.txt`
- `C:\soft\progrom\Livelihood-Platform\docs\qa\prd34-3.2-offline-20261218\sha256-copy.txt`
- `C:\soft\progrom\Livelihood-Platform\docs\qa\prd34-3.2-offline-20261218\sha256-diff.txt`

交付产物位置：

- `C:\soft\progrom\Livelihood-Platform\成果\06-启动包\h5\index.html`（946 字节）
- `C:\soft\progrom\Livelihood-Platform\成果\06-启动包\h5\assets\`（47 个资源文件，与 `index.html` 合计 48 个文件）

## 7. 结论

**3.2 可勾**。原因：AC-04 口径 A 五条判据均成立（静态资源全部 200 且 404=0；被拒预检计数=0；无 CORS 失败；`noRuntimeExceptions=true` 且 unhandledRejection=0；可见错误态与重试入口、未白屏）；H5 最终产物已复制到交付位置且与 dist 字节一致（48 个文件）；离线等价验证与证据齐全。未自行修改 `tasks.md` 的 3.2，待产品经理勾选。
