# W152 · MP 端 07 AI 助手线复走（微信开发者工具）

- 任务：`#W152`（来自软件公司-总经理；本单只复走 MP 端 07 线，H5 不重测）
- 执行：软件公司-测试工程师
- 日期：2026-12-20（Asia/Shanghai）
- 证据目录：`docs/qa/w152-07-mp-assistant-walk-20261220/`
- 口径：微信开发者工具 + miniprogram-automator；**非真机**。
- 定性边界：本文件只记录本单观察到的事实；**不判定 4.2 或 07 线最终通过**，不勾选 tasks.md 4.2。4.2 保持 `[ ]`。

## 1. 任务与边界

本单目标：

1. 核对 W151 重建后的运行包 `apps/miniprogram/dist/build/mp-weixin`（`pages/assistant/index.js`、`index.wxml`）。
2. 只启动本单控制的微信开发者工具（autoPort 9420），用 automator 复走 MP 端 07 线：登录页验证码 → 登录 → 首页 → `pages/assistant/index` → 发送「推荐大米，预算50元以内」→ 回读 `/assist/chat` 响应、推荐卡、理由、`data-source` 和请求数。
3. 保存环境 before/after、请求/响应（脱敏）、DOM、截图、失败记录，收工 `close`+`quit`。

边界执行情况：

- 只新增本证据目录；未修改 `docs/qa/w142-07-assistant-walk-20261220/`（W146）、W138/W140/W141/W148 等旧目录。
- 未改 `apps/**`、`services/**`、`成果/**`、`docs/联调口径/**`、`openspec/.../tasks.md`、`pending.md`、`start-demo.mjs`；未改源码/测试/夹具/业务；未 commit。
- 未重启/停止/修改任何后端、网关、数据库、H5；未移动 5173（PID 1436）；5415（PID 10444）未动。
- 未调用 `/acc/captcha/test-answer`（01/02 记录均为 0）；未读取测试代码或服务端日志取答案。
- 本单仅操作自启的微信开发者工具，启动前/后均记录 9420、18888 与进程状态；收工已关闭并释放。
- **工作区不干净**：开工前 `git status --porcelain` 已有 233 行、`git diff --name-only` 已有 148 个文件（其中 `apps`/`services`/`成果`/`docs/联调口径` 下 142 个，属本单开始前既有改动）。本单未新增这些受保护路径的改动，HEAD 未变。

## 2. 本单观察到的结论事实（不是最终定性）

1. 新运行包与任务给定值一致：`pages/assistant/index.js` 3917B / sha256 `c383983eca2aba04d15456a3a8f1334d9bb16d9a5045e5885e16071bce115948`；`index.wxml` 3655B / sha256 `4e05dae6f7261dfc064faee6761f112deab7c568797541db5719e60b811098cb`；与 W146 旧包记录不同（旧 `index.js` 3342B / `0fc9ded…`，旧 `index.wxml` 3630B / `46a8c6b…`）。
2. MP 登录通过验证码 verify（HTTP 200、code 0、`dataSuccess=true`），随后 login HTTP 200、code 0，落在 `pages/mine/index`。
3. `/assist/chat` 实际 POST：HTTP 200、code 0、155ms；请求 `{"message":"推荐大米，预算50元以内","stream":false}`；响应 `recommendations` 5 条，首条 `item_food_soy_010` / 酿造生抽 1.8L / 26.9；每条 `reasons=5`、`reasonTraceIds=5`；顶层 `actions=[{"type":"RECOMMEND","title":"为您找到符合条件的推荐，可在页面查看详情"}]`。
4. 页面 DOM 回读：推荐区 1 个，`data-state="ready"`、`data-source="chat-reply"`；`.assistant__recommend-card` 5 张；每卡理由数 `[5,5,5,5,5]`，合计 25 条；页面无 console error。
5. 聊天阶段 `/assist/recommend` POST **0** 次；02 全量 15 条请求中 OPTIONS 0 条。
6. 首页加载阶段 recommend：登录前 `prelogin-home` 401 一次；登录后 `home-after-login-switchtab` 200 一次（125ms）；02 证据中有 2 条 recommend。另 01 独立抓取登录前首页 recommend 401 一次。**来源均为页面加载，不是聊天触发**。
7. 全轮 `/acc/captcha/test-answer` 调用 **0** 次（01、02 的元数据均为 0）。
8. 收工 DevTools 已关闭，9420/18888 无监听，DevTools 进程 count=0；9 个后端服务 PID/启动时间未变，H5 5173 PID 与文件未变。

上述观察的逐项出处见第 5–10 节和 `SELF-CHECK.md`；**本单未做最终定性**。

## 3. 关键产物入口

| 内容 | 路径 |
| --- | --- |
| 本次自查（命令、真实输出、限制） | `SELF-CHECK.md` |
| 截图清单与核对状态 | `SCREENSHOTS.md` |
| 文件哈希清单 | `SHA256SUMS.txt` |
| SHA 自校验结果 | `SHA256SUMS.verify.log` |
| 最终环境/仓库/任务自查输出 | `env/final-check.txt` |
| 新/旧运行包核对 | `env/dist-check.json` |
| 环境 before/after | `env/env-before.json`、`env/env-after-devtools.json`、`env/env-compare.txt` |
| 9 服务 + H5 可读对比 | `env/services-before-after.txt` |
| DevTools 启动/关闭 | `env/devtools-autostart.log`、`env/devtools-started.txt`、`env/devtools-close.log` |
| 01 登录页抓取 | `mp/01-capture.json`、`mp/01-capture.txt`、`mp/01-capture.log` |
| 02 最终走查 | `mp/02-walk.json`、`mp/02-walk.txt`、`mp/02-walk.log` |
| 02 原始请求（脱敏） | `mp/02-all-requests.redacted.json` |
| `/assist/chat`（脱敏） | `mp/02-chat.redacted.json` |
| DOM 回读 | `mp/02-dom.json` |
| 登录页验证码读数记录 | `mp/mp-captcha-read.json` |
| 02 进程异常记录 | `mp/02-run-process-note.txt` |
| 脱敏后处理说明 | `mp/redaction-note.txt` |
| 失败尝试 1（读错字符） | `mp/attempt1-wrong-read/` |
| 失败尝试 2（首页选择器） | `mp/attempt2-home-selector/` |
| 最终截图 7 张 | `shots/` |
| 旧证据 mtime 核对 | `env/old-evidence-mtime.txt` |

## 4. 环境基线

快照：`env/env-before.json`（`2026-12-20T11:19:07.723Z`）与 `env/env-after-devtools.json`（`2026-12-20T11:50:42.189Z`）。

### 4.1 后端 9 个服务

| 服务 | PID | 业务端口 | 启动时间（本机，无时区后缀） | before/after |
| --- | ---: | ---: | --- | --- |
| acc | 13332 | 8080 | 2026-12-20 15:40:17.743 | PID/启动时间/监听均相同 |
| gateway | 11220 | 8081 | 2026-12-20 11:42:01.513 | 同上 |
| cred | 6700 | 8085 | 2026-12-20 11:06:28.775 | 同上 |
| prod | 14120 | 8086 | 2026-12-20 09:56:53.852 | 同上 |
| profile | 8520 | 8088 | 2026-12-20 09:57:58.037 | 同上 |
| aicore | 4072 | 8083 | 2026-12-20 09:59:17.248 | 同上 |
| assist | 8760 | 8082 | 2026-12-20 09:59:30.822 | 同上 |
| trade | 11608 | 8087 | 2026-12-20 09:59:41.142 | 同上 |
| delivery | 11852 | 8084 | 2026-12-20 10:00:46.648 | 同上 |

- 网关 routes：`count=8`、`allReady=true`，before/after 相同。
- 5415：before/after 均 `{"addr":"127.0.0.1","port":5415,"pid":10444}`。
- 服务 startTime 为快照脚本读取的 `Get-Process.StartTime` 本机时间（Asia/Shanghai），无时区后缀；快照 `at` 为 UTC。两者不要混读。

### 4.2 H5（本单只核对未变，未重测）

- 文件：`成果/06-启动包/h5/index.html`，578,426B，sha256 `ab0372b853b94286d60579469aba3113649d1f9b4f5b0ee637e91bc9bcf06247`，mtime `2026-12-20T09:29:48.022Z`。
- 进程：PID 1436，`node`，启动时间（本机）`2026-12-20T11:56:45.049`。
- before/after：文件 sha/大小相同，PID/启动时间相同；`GET http://127.0.0.1:5173/` 均 HTTP 200、578,426B、同 sha。
- 本单未访问 H5 页面；H5 07 的结论沿用 W146，不属本单复跑。

### 4.3 DevTools 与端口

- 启动前：DevTools 进程 0；9420/18888 无监听。
- 启动日志：`env/devtools-autostart.log`，started `19:20:32+0800`，`AUTO_EXIT=0`，ended `19:20:55+0800`，autoPort 9420。日志先出现 `IDE may already started at port 18888, trying to connect`，随后 `IDE server started successfully, listening on http://127.0.0.1:18888`；启动前快照中 18888 无监听。
- 启动后：`env/devtools-started.txt`（`19:21:08+08:00`）显示 9420 LISTENING PID 12720、18888 LISTENING PID 916、5415 PID 10444。
- 关闭：`env/devtools-close.log`，`close` started `19:50:19+08:00`、`CLOSE_EXIT=0`；`quit` started `19:50:23+08:00`、`QUIT_EXIT=0`；`done 19:50:29+08:00`。
- 关闭后：9420/18888 无监听，DevTools 进程 count=0（见 `env/env-after-devtools.json` 与 `env/env-compare.txt`）。
- 项目：`apps/miniprogram/dist/build/mp-weixin`；automator 端点仅本机 9420，未占用 18888。

## 5. 新旧运行包核对

- 新包（`apps/miniprogram/dist/build/mp-weixin`，核对时间 `2026-12-20T11:19:35.399Z`）：
  - `pages/assistant/index.js`：3917B，sha256 `c383983eca2aba04d15456a3a8f1334d9bb16d9a5045e5885e16071bce115948`，mtime `2026-12-20T11:16:16.562Z`；`recommendations` 3 处、`chat-reply` 1 处。
  - `pages/assistant/index.wxml`：3655B，sha256 `4e05dae6f7261dfc064faee6761f112deab7c568797541db5719e60b811098cb`，mtime `2026-12-20T11:16:16.575Z`；含 `assistant__recommend`。
  - `app.js`：583B，sha256 `0a04826c2f98f84a60ed9102bf36748fd48c29852011965324e31556e74e58e3`，mtime `2026-12-20T11:16:16.334Z`。
- W146 旧包（来源 `env/dist-check.json.oldFromW146`；原记录在 `docs/qa/w142-07-assistant-walk-20261220/mp/03-build-evidence.txt`）：
  - `pages/assistant/index.js`：3342B，sha256 `0fc9ded0115d2d10137e57b493810b6048c88083f40eabe717dabd1f4e075be1`。
  - `pages/assistant/index.wxml`：3630B，sha256 `46a8c6b01d8527f14238399b476abbc3220af27f93652c78ed20c708d611fe7f`。
  - `app.js`：583B，sha256 同新包。
- `env/dist-check.json` 的 `matchExpected=true`。本轮未手工改 dist；DevTools 启动后直接加载上述工程目录。运行期页面的 `chat-reply` / 5 卡 / `assistant__recommend-card` 是新包结构，旧包不具备。

## 6. 登录页（01）

- 脚本：`mp/01-capture-login.mjs`；输出 `mp/01-capture.json` / `.txt` / `.log`。
- 入口：清 storage → `reLaunch /pages/home/index` → `switchTab /pages/mine/index` → 登录页。
- 时间：`2026-12-20T11:37:43.181Z` → `11:37:56.006Z`。
- 环境：platform=devtools；model=iPhone 12/13 (Pro)；SDKVersion=3.18.2；window 390x753；pixelRatio=3；当前路由 `pages/login/index`。
- 验证码：`captchaId=cap_128098538008612864`，`expireAt=2026-12-20T11:42:51.434927Z`；图 3,568B、120×44、sha256 `893238a466cbc0eb54b9c3269fd982968764ffa959f2a549994b3d1c64f978fc`；`imageFromResponseMatchesRendered=true`；`captchaGet200Count=2`。
- 请求 5 条：prelogin 的 `GET /acc/me` 401、`GET /cred/redblack?...` 401、`POST /assist/recommend` 401，以及两次 `GET /acc/captcha?type=IMAGE` 200。
- `mp/01-capture.log` 摘要：`testAnswerCalls=0`、`consoleErrorsCaptured=0`、截图 `W152-07-MP-01-login-captcha.png` 32,591B。
- 读图：`mp/mp-captcha-read.json`，`modelVisionInput=false`、`isHumanVisualInspection=false`、`isOcr=false`；用 Pillow 主色分离 ASCII 位图 + 本地字体模板交叉核对；读数 `Y66M`，经 `--answer` 手工传入；未调用 test-answer、未读测试代码/服务端日志。**不是真人目视，也不是 OCR 服务。**

## 7. 02 最终走查（登录 → 首页 → 助手）

### 7.1 运行与异常

命令：

```text
node docs/qa/w152-07-mp-assistant-walk-20261220/mp/02-login-and-walk.mjs --answer=Y66M > docs/qa/w152-07-mp-assistant-walk-20261220/mp/02-walk.log 2>&1
```

- 输出时间窗：`2026-12-20T11:39:31.791Z` → `11:39:54.882Z`。
- **shell 在 180000ms 超时，返回 `[exit code: 124]`，未取得 `WALK_EXIT`**。`02-walk.json`、`02-walk.txt`、`02-walk.log` 已完整写出；运行后 Node 子进程 PID 10596 仍挂住，确认输出完整后手动终止。
- 运行后才在脚本成功路径末尾补 `mp.disconnect()` + `process.exit(0)`（当前 `mp/02-login-and-walk.mjs:401-403`）；**未重跑最终证据**。详见 `mp/02-run-process-note.txt`。
- `02-walk.json` 的 `failure=null`；`mp/02-walk.txt:22` 为 `result: completed`（02 自身文本记录；不能把 shell 的 124 说成 0）。

### 7.2 登录、首页

- 登录前路由 `pages/login/index`；验证码 `captchaCheck` 与最终读图同 sha，`matchesRenderedReadImage=true`，`get200Count=2`，`answerFromTestAnswer=false`。
- verify：`POST /api/v1/acc/captcha/verify` 200、code 0、`dataSuccess=true`、107ms、verifyToken 长度 21（脱敏）。
- login：`POST /api/v1/acc/auth/miniprogram/login` 200、code 0、90ms；accessToken 长度 324、refreshToken 长度 325（脱敏）；storage 写入 access/refresh 等键（键名见 `mp/02-walk.txt:10`）。
- 落地：`pages/mine/index`。
- 首页：`switchTab` 后 `POST /api/v1/assist/recommend` 200、code 0、125ms（`phase=home-after-login-switchtab`，`11:39:40.686Z`）；DOM `data-recommend-state=ready`、`itemCount=20`；来源是首页加载，不是聊天。
- 02 recommend POST 共 2 次：`prelogin-home` 401 一次、`home-after-login-switchtab` 200 一次；另 01 独立抓取登录前 401 一次。全轮登录前 2 次（均 401）、登录后 1 次（200）。

### 7.3 助手与 `/assist/chat`

- 欢迎：quickActions 4 个；`GET /assist/quick-actions` 200、62ms；标签「帮我找附近的店」「我要投诉」「看看我的信用分」「扫码验真」。
- 请求：`POST /api/v1/assist/chat` 200、code 0、155ms；请求体 `{"message":"推荐大米，预算50元以内","stream":false}`；02 全部 15 条请求中 OPTIONS 0 条。
- 响应：`intent=recommend`、`intentType=RECOMMEND`、`recommendationsCount=5`；顶层 `actions=[{"type":"RECOMMEND","title":"为您找到符合条件的推荐，可在页面查看详情"}]`；首条 `actions=null`。
- 首条：`item_food_soy_010` / 酿造生抽 1.8L / 26.9；`reasons` 5 条、`reasonTraceIds` 5 条。
- 5 条：`item_food_soy_010` 酿造生抽 1.8L/26.9；`item_food_noodle_009` 原味挂面 5kg/32；`item_food_egg_008` 恒温鲜鸡蛋 30 枚/35.8；`item_food_beans_014` 干黄豆 2.5kg/38；`item_food_mushroom_011` 干香菇 500g/42.5；每条 reasons=5、reasonTraceIds=5。
- 响应时间 `2026-12-20T11:39:49.906Z`；`messageId=msg_37eaefad59984cd8a5d2077bb4884dcd`；`sessionId=sess_c2ddabc894c34fce8dec1d527cd91204`。
- 聊天阶段 `/assist/recommend` POST **0**、OPTIONS **0**。

### 7.4 页面回读（DOM，非截图判读）

- 推荐区 1 个：`data-state="ready"`、`data-source="chat-reply"`。
- 推荐卡 5 张；每卡理由数 `[5,5,5,5,5]`；合计 25 条。
- 动作标签：`为您找到符合条件的推荐，可在页面查看详情`。
- `consoleErrorsCount=0`、`testAnswerCalls=0`、`logRecordCount=15`、`failure=null`。
- 关键行：`mp/02-walk.txt:6`（`answerFromTestAnswer=false`）、`:7`（verify）、`:8`（login）、`:11`（首页 recommend）、`:14`（`assistant.chat`）、`:15`（chatPhaseRecommendPost 0）、`:16`（chatPhaseRecommendOptions 0）、`:17`（allRecommendPosts）、`:18`（DOM 卡/理由）、`:19`（console 0）、`:20`（test-answer 0）、`:21`（15 条记录）、`:22`（result completed）。
- `mp/02-dom.json:7-10`（recommendRegions）、`:13`（cardCount）、`:71`（reasonCounts）、`:78`（allReasonsCount）、`:79`（actionLabels）；`mp/02-chat.redacted.json:27`（顶层 actions）、`:34`（recommendations）、`:50`（reasonTraceIds）。
- 请求行：`mp/02-all-requests.redacted.json`：prelogin recommend 53；captcha 图 79/108；verify 137；login 166；登录后首页 recommend 419；quick-actions 685；assist/chat 737。

## 8. 失败尝试与调整（如实保留）

### 8.1 第一次读图误判（归档 `mp/attempt1-wrong-read/`）

- 当时读数为 `SJVT`；`mp-captcha-read.json` 记录首字符读了 `S`。
- 模板回查/形状核对显示该字符 `G=0.868` 最高分（`mp-captcha-template-check.txt`），即首字符是 `G`，被误读为 `S`。
- 提交后：`POST /acc/captcha/verify` HTTP 200、code 0、`dataSuccess=false`、verifyToken 不存在（`02-login-verify.redacted.json`）；页面提示「验证码不正确或已过期，请重新获取」；未登录。失败截图与 JSON 归档在该目录。

### 8.2 第二次登录成功但旧首页选择器超时（归档 `mp/attempt2-home-selector/`）

- 第二次登录成功，账号登录请求 200；首页 recommend 已返回 200（ms 321）。
- 旧首页选择器等待超时：`timeout: home recommend section`（`02-walk.json` / `02-walk.log`）；归档 12 个文件。
- 随后脚本改用 XPath：`mp/02-login-and-walk.mjs:247` 的 `//*[contains(@class,"home-section--recommend")]`，以及 `:266` 的 `//button[contains(@class,"home-entry")][@data-entry="assistant"]`；之后最终 02 跑通。

### 8.3 运行后脚本补丁

- 成功路径补 `mp.disconnect()` / `process.exit(0)` 是为了避免 Node 子进程挂住；补丁在最终 02 已落盘后，未再重跑；不影响已保存请求/响应/DOM。

## 9. 截图与核对状态

- 最终截图 7 张，均在 `shots/`；**全部标注「未经人工目视核对」**；时间、字节、sha256 见 `SCREENSHOTS.md`。
- 01 验证码页 1 张；02 填写、我的页、首页、助手欢迎、输入后、回复后 6 张。
- 登录验证码原图 `mp/mp-captcha.original.png`：120×44、3,568B、sha256 `893238…f978fc`；仅作为读图记录，也标注「未经人工目视核对」。
- 失败目录截图：attempt1 4 张（含 captcha 原图 1 张）、attempt2 3 张；明细见 `SCREENSHOTS.md`。
- 页面关键数据（卡数、理由数、data-source 等）来自 automator DOM 回读，不靠截图判读；**不能表述为人工目视通过**。

## 10. 环境与仓库收工核对

- `env/env-compare.txt` 真实输出：`backend_same_pids_and_start true`、`h5_file_same true`、`h5_pid_same true`、`routes_same true`、`devtools_before/after count=0`、9420/18888 before/after 均无监听、5415 before/after 均 PID 10444、`repo_same true`。
- `env/final-check.txt` 重跑结果：`tasks 4.2` 行仍为 `- [ ]`；HEAD `97898e3847866a02b0d3211f9ff63089e9fba41f`；`git status --porcelain` 233 行；工作区受保护路径既有 diff 仍在，本单未新增。
- `git status --porcelain -- docs/qa/w152-07-mp-assistant-walk-20261220` 显示 `?? docs/qa/w152-07-mp-assistant-walk-20261220/`；未 commit、未 `git add`。
- 未改 tasks、pending、README、changelog、PRD、start-demo；4.2 保持 `[ ]`。

## 11. 未做项、限制与未确认项

1. **H5 未重测**：本单只核对 H5 文件/5173 PID/HTTP 未变；H5 07 的既有结论来自 W146，不是本轮复跑。
2. **只 DevTools/automator，非真机**：不得表述为真机通过、稳定通过、性能已修复、NFR/容量达标、OCR 通过。
3. **截图未经人工目视核对**：Bot 无图像输入；验证码采用 ASCII 位图 + 模板交叉核对后经命令行参数手工输入，不是真人手工读图，也不是 OCR 服务。
4. **02 shell 退出码 124**：未取得 `WALK_EXIT`；证据文件完整，PID 10596 已手动终止；运行后补了断开/退出代码但未重跑最终证据。
5. **DevTools 缓存/重新导入未单独取证**：本轮未记录清缓存/重新导入操作；以运行期新包 DOM 结构（chat-reply、5 卡）作为使用新构建的运行期证据。
6. **旧证据未改的旁证有限**：`env/old-evidence-mtime.txt` 只做 mtime 核对，全部早于本目录创建时间；未对旧目录重新做内容哈希比对。本机不存在 `docs/qa/w141-captcha-login-20261220/`。
7. **工作区不干净**：开工前已有 233 行 status、148 个 diff 文件；本单未清理/覆盖这些既有改动，不能把工作区描述为干净。
8. **验证码错误响应口径**：错误验证码返回 HTTP 200、业务 code 0、`dataSuccess=false`，不等于 HTTP 错误；已按实际记录，不修饰。
9. **本单不做最终定性**：是否将 4.2 勾选、是否判定 07 通过，不由本单决定；**4.2 未自勾**。

## 12. 文件清单与 SHA256

- 本目录全部常规证据文件见 `SHA256SUMS.txt`；SHA 校验采用 Node `crypto`，每文件独立比对。
- SHA 清单排除 `SHA256SUMS.txt` 自身与 `SHA256SUMS.verify.log`；校验结果（0 不匹配、0 缺失、文件总数）见 `SHA256SUMS.verify.log`。
- 顶层常规文件包括：本文件、`SELF-CHECK.md`、`SCREENSHOTS.md`、`snapshot.mjs`、`env/`、`mp/`、`shots/` 下的原始记录/脚本/截图；`mp/attempt1-wrong-read/`、`mp/attempt2-home-selector/` 的失败证据也在清单内。
- 关键文件数/最终哈希/校验时间以 `SHA256SUMS.verify.log` 与 `env/final-check.txt` 为准。
