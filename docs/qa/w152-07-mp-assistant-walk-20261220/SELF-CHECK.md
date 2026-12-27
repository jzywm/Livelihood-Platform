# W152 SELF-CHECK

- 执行：软件公司-测试工程师
- 任务：#W152 · MP 端 07 AI 助手线复走（仅微信开发者工具）
- 核对时间：2026-12-20（Asia/Shanghai）
- 证据目录：`docs/qa/w152-07-mp-assistant-walk-20261220/`
- 本文件只做自查记录，不是 4.2 最终定性；**4.2 未自勾，仍为 `[ ]`**。

## 1. 写入边界与范围

- 本单只复走 MP 端 07 线；**未重测 H5**，未做 H5 页面操作。
- 本单的写操作仅位于本证据目录（新目录，未被 Git 跟踪），以及一个 `.tmp` 探针文件（`/.tmp/` 在 `.gitignore:73` 中被忽略）；该探针 `.tmp/w152-probe-assistant.mjs` 已删除，不属于证据。
- 未执行重启/停止/修改任何后端、网关、数据库、H5 的操作；未调用 `/acc/captcha/test-answer`；未改源码、测试、夹具、PRD、openspec/tasks、pending.md、start-demo.mjs；未 commit。
- 不修改旧证据：`docs/qa/w142-07-assistant-walk-20261220/`、`docs/qa/prd34-4.2-eight-mainlines-20261220/`、`docs/qa/8.1-devtools-smoke-20261220-final/`、`docs/qa/w140-captcha-login-20261220/`、`docs/qa/w148-8.3a-container-20261220/`。本机不存在 `docs/qa/w141-captcha-login-20261220/`；W141 时期目录以现存 `w140-captcha-login-20261220/` 为准，本单也未写它。
- 工作区**不干净**：开工时 `git status --porcelain` 已有 233 行，`git diff --name-only` 已有 148 个文件（其中 `apps`/`services`/`成果`/`docs/联调口径` 下 142 个）。这些是本单开始前已有的改动/未跟踪文件；本单只新增本证据目录，HEAD 与工作区行数未变。

## 2. 新运行包核对（W151 重建包）

`env/dist-check.json` 的记录时间：`2026-12-20T11:19:35.399Z`。

| 文件 | 新包（本轮） | 旧包（W146 证据记录） | 核对 |
| --- | --- | --- | --- |
| `pages/assistant/index.js` | 3917B；sha256 `c383983eca2aba04d15456a3a8f1334d9bb16d9a5045e5885e16071bce115948`；mtime `2026-12-20T11:16:16.562Z` | 3342B；sha256 `0fc9ded0115d2d10137e57b493810b6048c88083f40eabe717dabd1f4e075be1` | 新包 match=true；`recommendations` 3 处、`chat-reply` 1 处、`assistant__recommend`（WXML）存在 |
| `pages/assistant/index.wxml` | 3655B；sha256 `4e05dae6f7261dfc064faee6761f112deab7c568797541db5719e60b811098cb`；mtime `2026-12-20T11:16:16.575Z` | 3630B；sha256 `46a8c6b01d8527f14238399b476abbc3220af27f93652c78ed20c708d611fe7f` | 新包 match=true；含 `assistant__recommend` |
| `app.js` | 583B；sha256 `0a04826c2f98f84a60ed9102bf36748fd48c29852011965324e31556e74e58e3`；mtime `2026-12-20T11:16:16.334Z` | 583B；同 sha256 | 未变化 |

- 旧包数值来源：`env/dist-check.json` 的 `oldFromW146`，其记录来源为 `docs/qa/w142-07-assistant-walk-20261220/INDEX.md` 与 `mp/03-build-evidence.txt`；本单未改 W142 目录。
- 本单未手工改 dist。本轮 DevTools 启动后加载工程 `apps/miniprogram/dist/build/mp-weixin`，运行期 DOM 出现新包结构（`data-source="chat-reply"`、5 张 `assistant__recommend-card`），与旧包缺少 `recommendations`/`chat-reply` 的构建产物形成区分。**未单独记录 DevTools 是否清缓存/重新导入**，见第 6 节。

真实命令与输出（`env/final-check.cjs` 的 dist 部分）：

```text
dist pages/assistant/index.js size=3917 sha=c383983eca2aba04d15456a3a8f1334d9bb16d9a5045e5885e16071bce115948 mtime=2026-12-20T11:16:16.562Z match=true
dist pages/assistant/index.wxml size=3655 sha=4e05dae6f7261dfc064faee6761f112deab7c568797541db5719e60b811098cb mtime=2026-12-20T11:16:16.575Z match=true
dist app.js size=583 sha=0a04826c2f98f84a60ed9102bf36748fd48c29852011965324e31556e74e58e3 mtime=2026-12-20T11:16:16.334Z match=true
```

## 3. H5 未变核对（不重测）

`成果/06-启动包/h5/index.html`：

- 578,426B；sha256 `ab0372b853b94286d60579469aba3113649d1f9b4f5b0ee637e91bc9bcf06247`；mtime `2026-12-20T09:29:48.022Z`。
- `GET http://127.0.0.1:5173/` 在 before/after 均为 HTTP 200，大小 578,426B，sha256 相同。
- H5 Node 进程 PID 1436，进程名 `node`，启动时间（本机时间）`2026-12-20T11:56:45.049`；before/after 相同。
- 本单未访问/点击 H5 页面，只做文件/PID/HTTP 只读核对。

真实输出（`env/services-before-after.txt` 末尾）：

```text
h5_pid_before { pid: 1436, name: 'node', start: '2026-12-20T11:56:45.049' } h5_pid_after { pid: 1436, name: 'node', start: '2026-12-20T11:56:45.049' }
h5_file_before ab0372b853b94286d60579469aba3113649d1f9b4f5b0ee637e91bc9bcf06247 578426 h5_file_after ab0372b853b94286d60579469aba3113649d1f9b4f5b0ee637e91bc9bcf06247 578426
h5_http_before {"url":"http://127.0.0.1:5173/","status":200,"size":578426,"sha256":"ab0372b853b94286d60579469aba3113649d1f9b4f5b0ee637e91bc9bcf06247"} h5_http_after {"url":"http://127.0.0.1:5173/","status":200,"size":578426,"sha256":"ab0372b853b94286d60579469aba3113649d1f9b4f5b0ee637e91bc9bcf06247"}
```

## 4. 后端 9 个服务与端口 before/after

快照文件：`env/env-before.json`（`2026-12-20T11:19:07.723Z`，本地 `19:19:18+08:00`）与 `env/env-after-devtools.json`（`2026-12-20T11:50:42.189Z`，本地 `19:50:52+08:00`）。  
服务 `startTime` 为本机时间（Asia/Shanghai，脚本读取自 `Get-Process.StartTime`，无时区后缀）；`at` 为 UTC。

| 服务 | PID | 业务端口 | 启动时间（本机） | before/after |
| --- | ---: | ---: | --- | --- |
| acc | 13332 | 8080 | 2026-12-20 15:40:17.743 | 相同 |
| gateway | 11220 | 8081 | 2026-12-20 11:42:01.513 | 相同 |
| cred | 6700 | 8085 | 2026-12-20 11:06:28.775 | 相同 |
| prod | 14120 | 8086 | 2026-12-20 09:56:53.852 | 相同 |
| profile | 8520 | 8088 | 2026-12-20 09:57:58.037 | 相同 |
| aicore | 4072 | 8083 | 2026-12-20 09:59:17.248 | 相同 |
| assist | 8760 | 8082 | 2026-12-20 09:59:30.822 | 相同 |
| trade | 11608 | 8087 | 2026-12-20 09:59:41.142 | 相同 |
| delivery | 11852 | 8084 | 2026-12-20 10:00:46.648 | 相同 |

- 9 个服务 before/after 的 PID、端口、启动时间、`listening=true` 均相同。
- 网关路由 `count=8`、`allReady=true`，before/after 相同。
- `5415` 端口 before/after 均为 `{"addr":"127.0.0.1","port":5415,"pid":10444}`，未动。
- `env/services-before-after.txt` 是随后从上述两个 JSON 派生的可读文本，包含完整 9 行、H5 和 routes 对比。

真实输出（`env/env-compare.txt`）：

```text
before.at 2026-12-20T11:19:07.723Z after.at 2026-12-20T11:50:42.189Z
backend_same_pids_and_start true
h5_file_same true sha_before ab0372b853b94286d60579469aba3113649d1f9b4f5b0ee637e91bc9bcf06247 sha_after ab0372b853b94286d60579469aba3113649d1f9b4f5b0ee637e91bc9bcf06247
h5_pid_same true
port5415_before [{"addr":"127.0.0.1","port":5415,"pid":10444}] after [{"addr":"127.0.0.1","port":5415,"pid":10444}]
port9420_before [] after []
port18888_before [] after []
devtools_before {"count":0,"pids":[],"names":[]} after {"count":0,"pids":[],"names":[]}
routes_same true count 8 allReady true
repo_same true head 97898e3847866a02b0d3211f9ff63089e9fba41f porcelainLines 233
```

## 5. 微信开发者工具启动/关闭

- 启动前（`env/env-before.json`）：DevTools 进程 `count=0`；9420/18888 无监听；5415 为 PID 10444。
- 启动：`env/devtools-autostart.log` 记录 started `2026-12-20T19:20:32+0800`、`AUTO_EXIT=0`、ended `19:20:55+0800`；`autoPort=9420`。
- 启动后（`env/devtools-started.txt`，`2026-12-20T19:21:08+08:00`）：9420 LISTENING PID 12720；18888 LISTENING PID 916；5415 LISTENING PID 10444。
- 关闭：`env/devtools-close.log`：`close` started `19:50:19+08:00`，`CLOSE_EXIT=0`；`quit` started `19:50:23+08:00`，`QUIT_EXIT=0`；`done 2026-12-20T19:50:29+08:00`。
- 关闭后（`env/env-after-devtools.json`，`11:50:42.189Z`）：DevTools 进程 `count=0`；9420/18888 无监听；5415 仍为 PID 10444。
- 说明：`cli.bat close`/`quit` 自身初始化时会短暂监听 18888（见关闭日志）；关闭完成后最终快照中 18888 无监听，不作为残留。

## 6. 仓库与 4.2 状态

真实命令与输出（2026-12-20 20:00 +08:00 复核）：

```text
HEAD=97898e3847866a02b0d3211f9ff63089e9fba41f
porcelain_lines=233
diff_name_only=148
diff_protected=142
---tasks line---
41:- [ ] 4.2 八条主线逐条走查（登录、首页、一店一档、下单、订单与红黑榜、我的、AI 助手对话+推荐卡、商户 OCR 上传+识别结果），每条留截图与接口日志。...（后续原文省略）
---untracked in W152?---
?? docs/qa/w152-07-mp-assistant-walk-20261220/
```

- `git rev-parse HEAD` 未变；`git status --porcelain` 仍 233 行；`git diff --name-only` 的 148 个文件是开工前已有的修改；本单未新增受保护路径改动，也未 commit。
- `openspec/changes/add-handover-package-and-perf-dashboard/tasks.md` 第 41 行仍为 `- [ ] 4.2 ...`；本单**未勾选**。
- 本单证据目录在 Git 中表现为 `?? docs/qa/w152-07-mp-assistant-walk-20261220/`，未 `git add`。

## 7. 01 登录页验证码抓取

- 脚本：`mp/01-capture-login.mjs`；输出 `mp/01-capture.json` / `.txt` / `.log`。
- 入口：清 storage → `reLaunch /pages/home/index` → `switchTab /pages/mine/index` → 登录页；`route pages/login/index`。
- 客户端环境：platform=devtools，model=iPhone 12/13 (Pro)，SDKVersion=3.18.2，window=390x753，pixelRatio=3。
- 时间：`2026-12-20T11:37:43.181Z` → `11:37:56.006Z`。
- 最终验证码：`captchaId=cap_128098538008612864`，`expireAt=2026-12-20T11:42:51.434927Z`；页面图 sha256 `893238a466cbc0eb54b9c3269fd982968764ffa959f2a549994b3d1c64f978fc`，3,568B，120×44；`imageFromResponseMatchesRendered=true`；`captchaGet200Count=2`。
- `mp/01-capture.log` 的真实输出摘要：`testAnswerCalls=0`、`consoleErrorsCaptured=0`、`screenshot ... 32591`。
- 请求 5 条：prelogin 的 `GET /acc/me` 401、`GET /cred/redblack?...` 401、`POST /assist/recommend` 401，以及两次 `GET /acc/captcha?type=IMAGE` 200。
- 01 目录内 `mp-captcha-read.json` 记录：`modelVisionInput=false`、`isHumanVisualInspection=false`、`isOcr=false`；执行 Bot 用 Pillow 主色分离 ASCII 位图辅助转写（并与字体模板交叉核对），`answer=Y66M`，经命令行 `--answer` 手工传入；未调用 test-answer、未读测试代码/服务端日志。**不是真人目视，不是 OCR 服务。**

真实输出摘录：

```text
mp/01-capture.txt:10:testAnswerCalls=0
mp/01-capture.txt:15:  #3 [prelogin-home] POST http://127.0.0.1:8081/api/v1/assist/recommend 401 43ms
```

## 8. 02 最终走查：登录、首页、助手

命令：

```text
node docs/qa/w152-07-mp-assistant-walk-20261220/mp/02-login-and-walk.mjs --answer=Y66M > docs/qa/w152-07-mp-assistant-walk-20261220/mp/02-walk.log 2>&1
```

运行窗口：`2026-12-20T11:39:31.791Z` → `11:39:54.882Z`。  
**过程异常**：shell 在 180000ms 后超时返回 `[exit code: 124]`，未取得 `WALK_EXIT`；脚本已写出完整 `02-walk.json`、`02-walk.txt`、`02-walk.log`，Node 子进程 PID 10596 在运行后挂住，确认输出完整后手动终止。运行后才在脚本末尾补 `mp.disconnect()` + `process.exit(0)`（当前 `mp/02-login-and-walk.mjs:401-403`），**未重跑最终证据**。详见 `mp/02-run-process-note.txt`。

### 8.1 登录与首页

- 登录页：`routeBefore pages/login/index`；`captchaCheck` 与读图文件同 sha，`matchesRenderedReadImage=true`，`get200Count=2`，`captchaId=cap_128098538008612864`，`answerFromTestAnswer=false`。
- verify：`POST /api/v1/acc/captcha/verify` HTTP 200、code 0、`dataSuccess=true`、107ms；verifyToken 存在、长度 21（脱敏）。
- login：`POST /api/v1/acc/auth/miniprogram/login` HTTP 200、code 0、90ms；accessToken 长度 324、refreshToken 长度 325（脱敏）；storage 已写入 access/refresh。
- 落地：`routeAfterLogin pages/mine/index`。
- 首页：`switchTab` 后 `POST /api/v1/assist/recommend` HTTP 200、code 0、125ms（`phase=home-after-login-switchtab`，`11:39:40.686Z`），`data-recommend-state=ready`、`itemCount=20`。该 recommend 来源是**首页加载**，不是聊天触发。
- **02 最终走查**共 2 次 recommend POST：登录前 `prelogin-home` 401（43ms）1 次；登录后 `home-after-login-switchtab` 200（125ms）1 次。**01 独立登录页抓取**另有 1 次登录前 401；两段合计登录前 2 次（均 401）、登录后 1 次（200）。

`mp/02-walk.txt` 真实行：

```text
6: answerFromTestAnswer: false
7: verify: {... "status":200,"ms":107,"code":0,"dataSuccess":true,"tokenMeta":[{"path":"data.verifyToken","type":"string","present":true,"length":21}]}
8: login: {... "status":200,"ms":90,"code":0,"tokenMeta":[{"path":"data.accessToken",...,"length":324},{"path":"data.refreshToken",...,"length":325}]}
9: routeAfterLogin: {... "route":"pages/mine/index",...}
11: home: {... "status":200,"ms":125,"code":0,... "phase":"home-after-login-switchtab"},"dom":{"recommendState":"ready","itemCount":20}}
17: assistant.allRecommendPosts: [{"phase":"prelogin-home","status":401,"ms":43},{"phase":"home-after-login-switchtab","status":200,"ms":125}]
```

（上面为便于阅读省略了部分字段；完整行见 `mp/02-walk.txt`。）

### 8.2 助手欢迎与 `/assist/chat`

- 进入 `pages/assistant/index` 后：欢迎 `quickActions=4`，`GET /assist/quick-actions` 200（ms 62）；标签为「帮我找附近的店」「我要投诉」「看看我的信用分」「扫码验真」。
- 发送消息：「推荐大米，预算50元以内」。
- 请求：`POST /api/v1/assist/chat` HTTP 200、code 0、155ms；请求体 `{"message":"推荐大米，预算50元以内","stream":false}`。02 全量 15 条请求中 **OPTIONS=0**。
- 响应：`intent=recommend`、`intentType=RECOMMEND`；`recommendationsCount=5`；顶层 `actions=[{"type":"RECOMMEND","title":"为您找到符合条件的推荐，可在页面查看详情"}]`。
- 首条：`itemId=item_food_soy_010`、`name=酿造生抽 1.8L`、`price=26.9`；`reasons` 5 条、`reasonTraceIds` 5 条；首条 `actions=null`（顶层 actions 见上）。
- 5 条：`item_food_soy_010` 酿造生抽 1.8L/26.9；`item_food_noodle_009` 原味挂面 5kg/32；`item_food_egg_008` 恒温鲜鸡蛋 30 枚/35.8；`item_food_beans_014` 干黄豆 2.5kg/38；`item_food_mushroom_011` 干香菇 500g/42.5；每条 `reasons=5`、`reasonTraceIds=5`。
- 响应时间：`2026-12-20T11:39:49.906Z`；`messageId=msg_37eaefad59984cd8a5d2077bb4884dcd`；`sessionId=sess_c2ddabc894c34fce8dec1d527cd91204`。
- **聊天阶段**（进入助手到回复完成）`/assist/recommend` POST **0**、OPTIONS **0**；`allRecommendPosts` 只有首页登录前 401 与登录后 200 两条。

真实行：

```text
14: assistant.chat: {..."method":"POST","url":".../api/v1/assist/chat","status":200,"ms":155,"code":0,"intent":"recommend","intentType":"RECOMMEND",...,"recommendationsCount":5,"first":{"itemId":"item_food_soy_010","name":"酿造生抽 1.8L","price":26.9,...,"reasons":[5 items],"reasonTraceIds":[5 items],"actions":null},"actions":[{"type":"RECOMMEND","title":"为您找到符合条件的推荐，可在页面查看详情"}]}
15: assistant.chatPhaseRecommendPost: 0
16: assistant.chatPhaseRecommendOptions: 0
```

### 8.3 页面回读（DOM，不靠截图判读）

- 推荐区 1 个：`data-state="ready"`、`data-source="chat-reply"`。
- 推荐卡：`cardCount=5`；每卡理由数 `[5,5,5,5,5]`，合计 **25** 条。
- 页面卡片名称/价格：酿造生抽 1.8L ¥26.9；原味挂面 5kg ¥32；恒温鲜鸡蛋 30 枚 ¥35.8；干黄豆 2.5kg ¥38；干香菇 500g ¥42.5。
- 动作标签：`为您找到符合条件的推荐，可在页面查看详情`。
- `consoleErrorsCount=0`、`testAnswerCalls=0`、`logRecordCount=15`、`answerFromTestAnswer=false`、`failure=null`（`result: completed` 在 `mp/02-walk.txt:22`；`02-walk.json` 没有顶层 `result` 字段）。
- 关键行：`mp/02-dom.json:7-10`（recommendRegions）、`:13`（cardCount 5）、`:71`（reasonCounts）、`:78`（allReasonsCount 25）、`:79`（actionLabels）；`mp/02-chat.redacted.json:27`（顶层 actions）、`:34`（recommendations）、`:50`（reasonTraceIds）。

DOM 真实摘录：

```text
["recommendRegions"] {"state":"ready","source":"chat-reply"}  cardCount=5  reasonCounts=[5,5,5,5,5]  allReasonsCount=25
```

### 8.4 请求计数与敏感值

- `02-all-requests.redacted.json` 共 15 条：`test-answer=0`、`OPTIONS=0`；聊天阶段 recommend POST=0。
- 关键请求行：`mp/02-all-requests.redacted.json`：prelogin recommend 第 53 行；captcha 图 79/108 行；verify 137 行；login 166 行；登录后首页 recommend 419 行；quick-actions 685 行；assist/chat 737 行。
- Authorization、verifyToken、accessToken、refreshToken 均已脱敏；验证码 `captchaToken`（原 `ct_` 前缀一次性值）在运行后已做后处理替换为 `[REDACTED:captchaToken]`，详见 `mp/redaction-note.txt`。
- 说明：`02-all-requests.redacted.json` 是落盘后的脱敏版本；本单未保存原始未脱敏请求，避免令牌落盘。

## 9. 截图与失败尝试

- 最终截图 7 张，均在 `shots/`；全部标注「未经人工目视核对」。文件、字节、sha 与时间见 `SCREENSHOTS.md`。
- 01 网页截图 1 张 + 02 截图 6 张；02 元数据中的 6 张均有 `inspectedByHuman=false` 与 note「未经人工目视核对」。
- 失败尝试 1：首次读图把验证码首字符 G 误读为 S（记录读数 SJVT）；模板回查显示 `G=0.868` 最高分；提交后 verify 为 HTTP 200、code 0、`dataSuccess=false`、verifyToken 不存在，未登录。证据在 `mp/attempt1-wrong-read/`（含失败截图、`02-login-failure.txt`、`mp-captcha-read.json`、模板核对）。
- 失败尝试 2：第二次登录成功，但旧首页选择器等待超时（`timeout: home recommend section`）；归档在 `mp/attempt2-home-selector/`。随后改为 XPath 首页推荐区与助手入口，最终 02 成功。当前脚本相关行：`mp/02-login-and-walk.mjs:247`（首页 XPath）、`:266`（助手入口 XPath）。
- 失败尝试截图均保留在归档目录；最终 `shots/` 只有 7 张。全部截图均未经人工目视核对。

## 10. 旧证据目录未被本单修改的核对

本单没有对 W138/W140/W141/W142/W148 等旧证据目录执行写命令。用文件 mtime 做旁证（`env/old-evidence-mtime.txt`，生成时间 `2026-12-20T20:00:56.181+08:00`）：

```text
docs/qa/w142-07-assistant-walk-20261220 latest 2026-12-20T19:11:58.456+08:00 ...\SHA256SUMS.txt
docs/qa/prd34-4.2-eight-mainlines-20261220 latest 2026-12-20T14:42:56.581+08:00 ...\SHA256SUMS-evidence.txt
docs/qa/8.1-devtools-smoke-20261220-final latest 2026-12-20T12:21:58.064+08:00 ...\sha256sums.txt
docs/qa/w140-captcha-login-20261220 latest 2026-12-20T16:54:54.533+08:00 ...\SHA256SUMS.txt
docs/qa/w148-8.3a-container-20261220 latest 2026-12-20T19:05:42.886+08:00 ...\evidence-manifest.txt
```

这些目录的最新 mtime 均早于本证据目录创建时间（约 `19:18+08:00`），且本单未运行会写它们的命令。`docs/qa/w141-captcha-login-20261220/` 在本机不存在（见 `env/old-evidence-mtime.txt` 的 note）。  
**限制**：mtime 只是旁证，不能完全替代对旧目录内容的哈希比对；本单未对旧目录重新生成/比对 SHA。

## 11. 最终自查输出与 SHA 校验

最终自查命令（在证据目录执行）：

```text
node env/final-check.cjs > env/final-check.txt
cat env/final-check.txt
```

完整真实输出见 `env/final-check.txt`（本次重跑时间 `2026-12-20T12:07:05.598Z`）。稳定关键行如下：

```text
env backend_same=true h5_same=true h5Pid_same=true
env devtools_before=0 after=0 port9420_before=0 port18888_before=0 port9420_after=0 port18888_after=0 port5415_before=[{"addr":"127.0.0.1","port":5415,"pid":10444}] port5415_after=[{"addr":"127.0.0.1","port":5415,"pid":10444}]
repo head=97898e3847866a02b0d3211f9ff63089e9fba41f porcelainLines=233 before=233
git now head=97898e3847866a02b0d3211f9ff63089e9fba41f porcelainLines=233
tasks 4.2=- [ ] 4.2 八条主线逐条走查（登录、首页、一店一档、下单、订单与红黑榜、我的、AI 助手对话+推荐卡、商户 OCR 上传+识别结果）...
02 result: completed failure=null testAnswerCalls=0 chatPhaseRecommendPost=0 chatPhaseRecommendOptions=0 consoleErrors=0 logRecords=15 screenshots=6
02 screenshots allHumanFlagFalse=true
dom regions=[{"state":"ready","source":"chat-reply"}] cards=5 reasonCounts=[5,5,5,5,5] allReasons=25
02 all records=15 OPTIONS=0 test-answer=0
scanned text/log/json/md files=61 tokenPatternHits=0
```

- `SHA256SUMS.txt` 由 Node crypto 生成，覆盖本目录全部常规证据文件，排除 `SHA256SUMS.txt` 自身和 `SHA256SUMS.verify.log`。
- 校验：逐文件比对，0 不匹配、0 缺失；完整结果与文件总数见 `SHA256SUMS.verify.log`。
- 最后一次 `env/final-check.txt` 与 `SHA256SUMS.verify.log` 均在全部文档生成后重跑/生成；只读校验不改证据内容。

## 12. 未确认项、限制与未做项

1. **仅 DevTools/automator 口径，非真机**；不能外推真机/联网/性能/容量/NFR。
2. **H5 未重测**：H5 沿用 W146 的观察；本单只核对 H5 文件与 5173 未变，未走 H5 页面。
3. **截图未经人工目视核对**：执行 Bot 无图像输入，页面关键计数用 automator DOM 回读，不靠截图判读；不能表述为「人工目视通过」。
4. **验证码读图方式**：执行 Bot 通过 ASCII 位图/模板交叉核对读出，经命令行参数手工输入；不是真人手工读图，不是 OCR 服务；未调用 test-answer（01/02 均为 0）。
5. **02 脚本超时**：shell 返回 124、未取得 WALK_EXIT；证据文件完整，PID 10596 手动终止；运行后补 `mp.disconnect()`/`process.exit(0)`，未重跑最终证据。证据的 `result: completed` 来自 02 自身文本输出，不代表 shell 退出码 0。
6. **DevTools 缓存/重新导入**：未单独记录清缓存或重新导入；运行期新包 DOM 结构（`chat-reply`/5 卡/`assistant__recommend-card`）是使用新构建产物的运行期证据。
7. **旧证据未被改**：以 mtime 旁证 + 未执行写命令说明；未重新做旧目录内容哈希比对。
8. **工作区既有改动**：开工前已有 233 行 status、148 个 diff 文件；本单不能把工作区描述为干净，也没有修改这些既有受保护路径改动。
9. **本单不做最终定性**：只陈述「/assist/chat 返回 5 条 recommendations、页面渲染 5 卡 25 理由、data-source=chat-reply、聊天阶段 recommend 0 次、登录前首页 recommend 401、登录后首页 recommend 200、test-answer 0、无 console error」等观察事实。是否勾选 4.2、是否判定 07 通过，不由本单决定；4.2 保持 `[ ]`。
