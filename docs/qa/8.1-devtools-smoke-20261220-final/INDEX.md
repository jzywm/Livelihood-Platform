# 8.1 冷启动修复后独立复跑（W135）— 证据索引

- 任务：W135（总经理派单 2026-12-20 12:09）按 W121 同口径、新建证据目录独立复跑 8.1 四条路径
- 执行人：软件公司-验收官（独立于研发线）
- 工作目录：`C:\soft\progrom\Livelihood-Platform`
- 目录：`docs/qa/8.1-devtools-smoke-20261220-final/`（本目录全部为新增文件；W121 旧目录 `docs/qa/8.1-devtools-smoke-20261219/` 只读参考，未改写）
- 仓库 HEAD：`97898e3847866a02b0d3211f9ff63089e9fba41f`；`git status --porcelain` 218 行（本轮未修改任何源码/测试/配置/PRD/tasks，未 commit）
- 环境：微信开发者工具（`C:/soft/微信web开发者工具/微信开发者工具.exe`，主进程 PID 12780，`127.0.0.1:18888`）+ miniprogram-automator v4（`.tmp/mp-audit/node_modules`，automator 端口 9420，PID 2568），AppID `wxf73b0025894fedb4`

## 一、结论摘要（本轮证据）

| 路径 | 判定 | 依据（原始记录） |
|---|---|---|
| ① 未登录点「我的」→ 登录页 + 返回来路 | **通过** | `w122-path123.json` → `paths.path1.chosen`：route=`pages/login/index`、stack=[`pages/login/index`]（长度 1）、`options.redirect="/pages/mine/index"`（URL 编码 `%2Fpages%2Fmine%2Findex`）、页面文本含「登录成功后将返回来路：/pages/mine/index」(`decodedShown=true`)、`.login__input` 数量 2 |
| ② 验证码/登录两个 POST 均 200 并落 mine | **通过** | `paths.path2.rounds[0]`：`POST /api/v1/acc/captcha/verify` **200/85ms**、`POST /api/v1/acc/auth/miniprogram/login` **200/93ms**（`code=0`），落 `pages/mine/index`，登录点击→落地 mine 用时 **1077ms**；`postsBoth200=true`（重试未被用来凑数，仅 1 轮即成功） |
| ③ 4 个快捷入口跳转 | **通过** | `w122-path34.json` → `paths.path3.items` 4/4 `pass=true`：shops 1108ms→`pages/shops/index`、rankings 620ms→`pages/rankings/index`、mine 538ms→`pages/mine/index`、assistant 629ms→`pages/assistant/index`；`paths.path3.pass=true` |
| ④ 首次进入即出数据（页面新实例 + 每页有全新接口记录） | **通过** | `w122-path34.json` 原始记录 + `w122-path34-eval.json` 复核：首次（visit1）即 **8 张卡**；`GET /api/v1/cred/merchants?page=1&pageSize=20` **200/108ms**；点 m_2001 → `GET /cred/merchants/m_2001` **200/134ms**、`GET /cred/merchants/m_2001/price` **200/147ms**，价目 ¥28.00/¥18.00/¥12.00 全命中，栈 `[pages/shops/index, pages/shop/detail]`，返回后仍 8 卡 |

独立结论：**在本轮证据范围内，8.1 四条路径全部通过**（口径与 W121 一致，且 ④ 满足「页面新实例 + 每页全新接口记录」）。本文件不签字、不勾 `tasks.md:42`、不改 PRD/tasks；是否放行由总经理/用户决定。

## 二、边界与不可越界声明

1. 本轮是**微信开发者工具 + miniprogram-automator 自动化**，**不是真机**；不得写成「真机通过」。
2. 全部截图（9 张 PNG）**未经目视核对**，仅证明脚本执行到该步骤并成功落盘。
3. 本轮**未验证** `URLSearchParams` 相关行为，不得引用本目录证据声称该问题已修复。
4. gateway 对普通请求**不打请求级日志**（本轮 `gateway.log` 在 12:14:09 后无任何新行）；`TimeoutFilter` 的 504 由 `GatewayErrorWebExceptionHandler` 映射且**不写日志**（`services/gateway/src/main/java/com/msz/gateway/error/GatewayErrorWebExceptionHandler.java:46-70`；仅 `ops/GatewayFallbackController.java:69-73` 的 fallback 路径打 WARN）。因此：**不得以「日志无 WARN」否定 504，也不得用「日志无异常」证明未发生 504**；本轮 504 有无只以客户端探针记录的 status 为准（本轮四条路径涉及接口均为 200，无 504）。
5. 未重启/未改动任何后端服务或容器、未写库、未补种子、未 `-ForceRun`、未缩减规模、未桩数据。

## 三、实例快照（跑前/跑后一致，期间无重启）

来源：`env-snapshot.json`（before = 12:11:09 开工快照；after = 12:19:14 收尾快照）、`env-after.txt`、`routes-after.json`。

| 角色 | PID | startedAt | 端口 | 跑前 | 跑后 |
|---|---|---|---|---|---|
| acc | 8812 | 2026-12-20T11:57:21.704 | 8080 | 同 | 同 |
| gateway | 11220 | 2026-12-20T11:42:01.513 | 8081 | 同 | 同 |
| cred | 6700 | 2026-12-20T11:06:28.775 | 8085 | 同 | 同 |
| h5 serve | 1436 | 2026-12-20T11:56:45.049 | 5173 | 同 | 同 |

- acc 启动独立佐证：`acc.log` 第 **15729** 行 `start acc`（`2026-12-20T03:57:21.699Z`），之后 `com.msz.acc.diag` **0 行**（默认 INFO，未开 diag）；15756 行 11:57:34.630「预热完成 elapsedMs=203」；15760 行 11:57:35.665 `Started AccApplication in 12.242 seconds`。
- `/gateway/routes` 跑后仍 8 条 `ready=true`，timeout：**acc 1000 / assist 5000 / aicore 5000 / cred 1000 / delivery 1000 / prod 1000 / trade 3000 / profile 1000**（`routes-after.json`）。
- H5 产物 `成果/06-启动包/h5/index.html`：577,772B，mtime `2026-12-18T21:19:59.524+08:00`，sha256 `0ee9b5fc88431e0c7092c471d5e9059d068af0660d92e02ed5767fda3c973998`；`GET http://127.0.0.1:5173/` → 200 / 577,772B / **同一 sha256**（`artifact-sha256.txt`）。
- `/health`：8080=500、8081=404、8085=500，属**无映射**的既有行为（8080/8085 的 500 由 `NoResourceFoundException: No static resource health` 引起，见 `acc.log` 15764 行、`cred.log` 1724 行，均是我 12:11 探针触发），不是本轮阻塞项，本轮开工后**未再打** 8080/8085 `/health` 以免继续注入日志噪声。

## 四、时间线（本地时间 +08:00）

| 时刻 | 事件 |
|---|---|
| 12:11:09 | 开工快照：PID/startedAt、routes、H5 sha、5173 响应 sha（同 §三） |
| 12:12:01 | `cli.bat close --project ...mp-weixin` → CLOSE_EXIT=0（`devtools-auto.log`） |
| 12:12:12 | `cli.bat auto` 失败：`initialize error: wait IDE port timeout, undefined`（IDE 未起，非项目问题） |
| 12:12:04–12:12:10 | 手工启动 `微信开发者工具.exe` → 主进程 PID 12780，18888 LISTENING |
| 12:13 | 重跑 `cli.bat auto --auto-port 9420` 成功，AppID `wxf73b0025894fedb4`，`autoPort=9420`，9420 LISTENING PID 2568 |
| 12:14:09 | gateway 3 条 `鉴权失败 /acc/me、/assist/recommend、/cred/redblack 验签失败或已过期` WARN（开发者工具打开工程时的旧 token 请求，**早于**本轮路径②登录；不影响本轮判定） |
| 12:15 | 写入两个脚本 `w122-path123.mjs`、`w122-path34.mjs`（`git status` 218 行为既有改动 + 本目录新增，未改源码） |
| 12:16:07–12:16:32 | 路径①（清 storage → reLaunch home → 点我的）+ 路径②（captcha/verify/login）→ `w122-path123.json`（EXIT=0） |
| 12:16:29.626 | **登录成功时刻**；access token 有效期 900s（`AccProperties.java:196` 900L；gateway `application.yml:312` 15m）→ 到期 **12:31:29.626** |
| 12:17:05–12:17:41 | 路径③ 4 入口（token 剩余 864s，有效） |
| 12:17:47–12:18:00 | 路径④（reLaunch 新 home 实例 → 新 shops 实例 → m_2001 详情 → 返回；token 剩余 829→819s，有效）→ `w122-path34.json`（EXIT=0） |
| 12:19:14 | 收尾快照：PID/startedAt 与开工一致；routes 8 条 ready（`env-after.txt`、`routes-after.json`） |
| 12:19:49 | ④ 复核器 `w122-path34-eval.mjs` 只读原始 JSON → `w122-path34-eval.json`（EXIT=0） |

## 五、路径明细与证据字段

### 路径①（`w122-path123.json` → `paths.path1`）
- `at=2026-12-20T04:16:26.605Z`（12:16:26.605），attempt 1 即命中
- `route.route="pages/login/index"`，`route.stack=["pages/login/index"]`（**栈长度 1**，未残留 home/mine）
- `redirect="%2Fpages%2Fmine%2Findex"`，解码 `/pages/mine/index`
- `decodedShown=true`（页面文本含「登录成功后将返回来路：/pages/mine/index」），`inputCount=2`
- 截图：`w122-path1-login.png`（**未经目视核对**）
- `pass=true`

### 路径②（`w122-path123.json` → `paths.path2`）
- round 1，`inputs=2`，`captcha GET 200/48ms`，`POST /acc/captcha/verify 200/85ms`，`POST /acc/auth/miniprogram/login 200/93ms`（`code=0 message=成功`）
- 落地 `pages/mine/index`，`loginMs=1077`（点击→落地）
- 落地后 mine 首屏并发请求：`GET /cred/score/mine 200/107ms`、`GET /acc/wallet/summary 200/253ms`、`GET /acc/wallet/flows?page=1&pageSize=20&from=2026-12-01&to=2026-12-31`（采集时**仍在途**，记录为 `undefined/undefined`，不据此判失败也不据此判通过）
- `postsBoth200=true`（verify 与 login 均为最后一次真实请求 200；`loginReq` 独立字段可核）
- 截图：`w122-path2-after-login.png`（**未经目视核对**）
- `pass=true`

### 路径③（`w122-path34.json` → `paths.path3`）
| 入口 | route | navMs | 该页新接口记录 |
|---|---|---|---|
| shops | pages/shops/index | 1108 | `GET /cred/merchants?page=1&pageSize=20` 200/146 |
| rankings | pages/rankings/index | 620 | `GET /cred/redblack?page=1&pageSize=20&type=MERCHANT&listType=RED` 200/75 |
| mine | pages/mine/index | 538 | 无（`net=[]`，页面本体点击后未发新请求；判定依据仅为路由跳转，W121 同口径） |
| assistant | pages/assistant/index | 629 | `GET /assist/quick-actions` 200/102 |

- 服务端佐证：`assist.log` 12:17:33.138 `GET /assist/quick-actions 200`（JSON 行，`04:17:33.138Z`）
- 截图：`w122-path3-{shops,rankings,mine,assistant}.png`（**未经目视核对**）
- `pass=true`（4/4）

### 路径④（`w122-path34.json` + `w122-path34-eval.json`）

**页面新实例证据**（每次都由 reLaunch 重建栈，不接受复用旧实例）：

| 阶段 | 动作 | 结果路由/栈 | 该实例自己的接口记录 |
|---|---|---|---|
| home | `mp.reLaunch('/pages/home/index')`，12:17:47.967 | `pages/home/index`，栈 `["pages/home/index"]`（长度 1） | `GET /acc/me` 200/112、`GET /cred/redblack?page=1&pageSize=5&listType=RED&type=MERCHANT` 200/133、`POST /assist/recommend` 200/117 |
| shops | 清空探针后点 `.home-entry[data-entry=shops]` | `pages/shops/index`，栈 `["pages/shops/index"]`（长度 1，home 实例已被替换） | `GET /cred/merchants?page=1&pageSize=20` 200/108 |
| shop/detail | 清空探针后点 `data-merchant-id=m_2001` | `pages/shop/detail`，栈 `["pages/shops/index","pages/shop/detail"]`，options `{merchantId:"m_2001"}` | `GET /cred/merchants/m_2001` 200/134、`GET /cred/merchants/m_2001/price` 200/147 |

- **首次进入即出数据**：visit1（唯一一次，无补充轮）`cardCount=8`，卡片 id `["m_2007","m_2001","m_2004","m_2002","m_2005","m_2006","m_2008","m_2003"]`，页面文本含各店信用分/好评率（非空非错误态）
- **详情数据**：`priceSeen=true`（¥28.00、¥18.00、¥12.00 同时命中），详情文本含「店铺编号 m_2001」「营业执照：DEMO-LIC-2026-****」「好评率 98.00%」「信用分 92.5」等
- **返回**：`navigateBack` → `pages/shops/index`（栈长度 1），`cardsAfterBack=8`
- 复核器按 W121 口径重算：`stackOkByW121=true`、`homeInstanceNew=true`、`shopsIsNewPageNotHomeChild=true`、`path4Pass=true`
- 截图：`w122-path4-visit1-shops.png`、`w122-path4-detail.png`、`w122-path4-back.png`（**均未经目视核对**）

## 六、必须披露的脚本问题（不影响证据，但如实记录）

`w122-path34.mjs` 初版对详情页栈的断言写成「3 段 `[pages/home/index, pages/shops/index, pages/shop/detail]`」，因此原始 JSON 里 `detail.checks.stackOk=false`、`strictPass=false`。原因在**脚本断言写错**，不在应用：从 home 进入 shops 走的是替换式跳转（栈变成 `["pages/shops/index"]`），详情页栈是 `["pages/shops/index","pages/shop/detail"]`，与 W121 v4 口径（2 段，首段 shops）一致。

处理方式（**未重跑、未改原始 JSON**）：新增只读复核器 `w122-path34-eval.mjs`，从原始记录 `detailRoute.stack` 重新按 W121 口径判定，结果 `stackOkByW121=true`、`path4Pass=true`，写入 `w122-path34-eval.json`。原始 JSON 中 `stackOk=false`/`strictPass=false` **保留不改**，以保持证据链可追溯。

## 七、日志与异常披露（如实，不作判定依据）

| 文件 | 观察 | 说明 |
|---|---|---|
| `acc.log` | 12:11:10.038 `ERROR 8812 GlobalExceptionHandler NoResourceFoundException: No static resource health`（15764 行），之后至收尾**无新行** | 我 12:11 探针 `/health` 触发；PID 未变；本轮 12:16–12:19 运行期间 acc **未记录任何 ERROR/WARN** |
| `cred.log` | 12:11:10.306 `ERROR 6700 NoResourceFoundException: No static resource health`（1724 行），之后无新行 | 同上，我 12:11 探针触发；cred 运行期间无 ERROR/WARN（该服务无请求级日志） |
| `gateway.log` | 12:14:09.407 三条 `JwtAuthFilter 鉴权失败 /api/v1/acc/me、/api/v1/assist/recommend、/api/v1/cred/redblack reason=验签失败或已过期`；**12:14:09 之后无新行** | 系开发者工具打开工程时用旧 token 触发的守卫请求，早于本轮 12:16:07 清 storage 与 12:16:29 登录；不作为本轮判定依据 |
| `assist.log` | 12:16:59 `POST /assist/recommend 200`、12:17:33 `GET /assist/quick-actions 200`、12:17:41 `POST /assist/recommend 200`（另有 12:17:41 `assist.recommend.degraded personalization_off` WARNING，属推荐个性化降级，接口仍 200） | 与路径③④的客户端记录一致 |

上述 `gateway.log` 在运行窗口内**无请求级记录**是网关既有行为（见 §二.4），既不能证明「无 504」，也不构成失败证据。

## 八、与 W121 的对照（仅同口径对比，不引用其证据）

| 项 | W121（2026-12-19） | 本轮（2026-12-20） |
|---|---|---|
| ① | 通过 | 通过（栈 1、redirect mine、2 输入框） |
| ② | 不通过：login 504/1311ms、code 5002、页面仍停 login | **通过**：verify 200/85ms、login 200/93ms、落 mine、1077ms |
| ③ | 通过（4/4） | 通过（4/4） |
| ④ | 不通过：0 卡 + 错误态、net 空 | **通过**：首次 8 卡、详情 2 个 200、价目三项、返回正常 |
| cred 路由 timeout | 5000（W132 前） | **1000**（W132 后，`routes-after.json`） |

## 九、文件清单与 sha256

见 `sha256sums.txt`（本目录全部文件，含脚本、JSON、日志、9 张截图与本索引；截图均**未经目视核对**）。

## 十、声明

- 未修改 W121 旧证据目录任何文件；未修改任何源码/测试/配置/PRD/tasks；未 commit；未重启/更换任何服务或容器；未写库；未用 `-ForceRun`；未缩减规模或桩数据。
- 未勾选 `tasks.md:42`，未签字，未提前写「8.1 通过」以外的最终验收结论。
- 本目录 JSON/日志中的 token 字段只含签发时刻、TTL、到期时刻与来源行号，**不含明文 token/密钥**。
