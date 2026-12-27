# W146 · 07 AI 助手线两端复走 · INDEX

- 任务：Work #W146（总经理派单，2026-12-20）。仅复走 PRD34 4.2 第 07 线，不重开 01–06。
- 时间：2026-12-20（Asia/Shanghai）。页面操作时间以证据内 UTC 时间戳为准。
- 执行口径：真实页面操作（H5 Chromium 页面；小程序用微信开发者工具 automator），未使用夹具/桩响应/curl 伪造页面请求。
- 本文件只陈述本单观察到的事实；**最终定性由总经理做**。本单**未勾选** `openspec/changes/add-handover-package-and-perf-dashboard/tasks.md` 第 41 行的 4.2（检查时仍为 `[ ]`），未 commit，未改源码/契约/PRD/tasks/README/changelog。
- 边界：未重启/停止任何后端或 H5，未重建 H5，未动 W138/W140/W141 证据目录；仅使用 `cli.bat auto/close/quit` 操作了自己启动的微信开发者工具，收工已关闭。

## 一、事实摘要

| 观察项 | H5（http://127.0.0.1:5173/） | 微信开发者工具（`apps/miniprogram/dist/build/mp-weixin`） |
|---|---|---|
| 入口/登录 | 登录页图形验证码；Bot 从页面渲染 PNG 主色 ASCII 位图辅助转写并手工输入；verify 200、login 200；落地 `#/` 首页 | W138 原入口：清 storage → `reLaunch /pages/home/index` → `switchTab /pages/mine/index` → 登录页；登录后落地 `pages/mine/index`，再 `switchTab` 回首页；verify 200、login 200 |
| 首页加载 `POST /assist/recommend` | 1 次（页面加载阶段，非聊天触发；`h5/requests.json` seq6，200） | 2 次，均为页面加载、非聊天触发：登录前首页 1 次（`mp/01-capture.txt` 第 15 行，200/219ms）、登录后回首页 1 次（`mp/02-walk.txt`，200/140ms） |
| 用户消息 | 「推荐大米，预算50元以内」 | 「推荐大米，预算50元以内」 |
| `POST /assist/chat` | 1 次，200；`intent=recommend`、`intentType=RECOMMEND`、`recommendations=5`；首条 `item_food_soy_010` / `酿造生抽 1.8L` / 26.9 / reasons 5 / reasonTraceIds 5；顶层 actions 1 | 1 次，200（316ms）；`intent=recommend`、`intentType=RECOMMEND`、`recommendations=5`；首条同为 `item_food_soy_010` / `酿造生抽 1.8L` / 26.9 / reasons 5 / reasonTraceIds 5 / 候选内 actions=null；顶层 actions 1 |
| 聊天阶段 `POST /assist/recommend` | 0 次（聊天阶段 OPTIONS 0 次；首页阶段 OPTIONS `/assist/recommend` 1 次，不计入 POST） | 0 次（聊天阶段 `chatPhaseRecommendPost=0`、`chatPhaseRecommendOptions=0`） |
| 页面对话内推荐卡 | **5 张**（`.assistant__recommend-card`=5）；每条 5 条理由，共 **25** 条；推荐区 `data-state="ready"`、`data-source="chat-reply"`；5 个理由文本与响应 reasons 对应 | **0 张**；推荐区 0、`.assistant__recommend-card`=0；页面只出现 reply 文本、1 个动作标题「为您找到符合条件的推荐，可在页面查看详情」、免责声明和输入区 |
| 失败/阻断 | 无页面失败；无 console error / exception | 03 脚本等待 `.assistant__recommend-card` 20s 超时（`failure.at=2026-12-20T10:45:21.539Z`）；失败截图 `shots/W146-07-MP-90-resume-failed.png` |
| 本单事实 | 对话内推荐卡与每条理由在 H5 页面 DOM 中真实渲染；聊天阶段未请求 `/assist/recommend` | `/assist/chat` 200 且返回 5 条候选，但当前小程序构建产物页面**未渲染**推荐卡；根因是 dist 产物滞后，未包含 W143 源码修复（详见第四节） |

两端服务端响应一致点：`recommendations` 均为 5 条，首条 `itemId/name/price`、reasons 5 条、reasonTraceIds 5 条、顶层 actions 1 个且标题一致。差异为页面渲染事实（H5 5 卡 vs MP 0 卡）。

## 二、H5 证据与事实

### 2.1 登录与首页

- 页面入口：`#/pages/login/index` → 登录后 `#/`（`h5/walk.json` 中 `home.hash=#/`）。
- 验证码：Bot 将页面渲染 PNG 主色分离为 ASCII 位图后转写（非 OCR，执行模型不支持图像输入，未调用 `/acc/captcha/test-answer`，未读服务端日志/测试代码）。`h5/captcha-01.original.png` 为 120×44、3094B，sha256 `df63f1441a72904b730696f4075317c8ac71cb6a691389996eb582059ea5b649`；captchaId `cap_128077186979598336`；`h5/captcha-phase.json` 记录 `GET /api/v1/acc/captcha?type=IMAGE` 1 条、200；`h5/requests.json` 的 13 条从 verify 开始，不含该 GET。
- verify：`POST /api/v1/acc/captcha/verify` seq1，200、code=0、success=true；verifyToken 存在（长度 21，未写入明文）。
- login：`POST /api/v1/acc/auth/miniprogram/login` seq2，200、code=0；accessToken 长度 324、refreshToken 长度 325、expiresIn=900、accountId `acc_1001`、role `CONSUMER`（`h5/walk.json` 的 `login.login.body`）。
- 首页：`.home-entry` 6 项 `shops/rankings/mine/assistant/itemDetail/seckill`；推荐节点 10；截图 `shots/W146-07-H5-04-home.png`。

### 2.2 助手页与聊天

- 助手页快捷项 4 个：`nearby_store/complaint_quick/credit_quick/trace_scan`。
- 输入消息后回读一致：「推荐大米，预算50元以内」。
- 请求：
  - 首页阶段：`POST /assist/recommend` seq6，200，请求体 `{"trustedOnly":false}`；`OPTIONS /assist/recommend` seq9，200。
  - 聊天阶段：`OPTIONS /assist/chat` seq12，200；`POST /assist/chat` seq13，200，请求体 `{"message":"推荐大米，预算50元以内","stream":false}`；`POST /assist/recommend` **0** 次、`OPTIONS /assist/recommend` **0** 次。
  - `GET /assist/quick-actions` seq10，200；`OPTIONS` seq11，200。
- `/assist/chat` 响应（脱敏后，`h5/requests.json` seq13 与 `h5/walk.json` 的 `assistant.chat`）：`recommendations` 5；首条 `item_food_soy_010` / `酿造生抽 1.8L` / `price=26.9` / `category=食材` / `creditScore=84` / `traceComplete=true` / `reviewRate=0.91` / 5 reasons / 5 reasonTraceIds；首条 `actions=null`；顶层 actions 1 个：`{"type":"RECOMMEND","title":"为您找到符合条件的推荐，可在页面查看详情"}`。
- 页面 DOM（`h5/walk.json`）：`.assistant__recommend-card`=5；每卡理由数 `[5,5,5,5,5]`，合计 25；推荐区 `data-state="ready"`、`data-source="chat-reply"`；页面出现 5 个理由文本（与响应 reasons 对齐）；`consoleErrors=[]`、`exceptions=0`。
- 截图：`shots/W146-07-H5-05-assistant-welcome.png`、`06-assistant-input.png`、`07-assistant-reply.png`（均未经人工目视核对）。

### 2.3 请求/记录校正

- `h5/05-summary.mjs` 运行退出 0（`h5/summary-post-run.log`），生成 `h5/summary-post.json`、`h5/summary-post.txt`。它记录了 `walk.json` 原始方法未过滤的计数：`home.recommendCount=2`、`assistant.chat.requestCountInAssistantStage=2`、`network.homeRecommendCount=2`、`network.assistantChatCount=2`（含 OPTIONS）；按方法过滤后 POST 数为：首页 recommend=1、聊天阶段 recommend=0、chat=1、quick-actions=1。以 `h5/requests.json` 与 `h5/summary-post.*` 为准。
- 脱敏：`h5/redaction-report.json` 记录 Authorization 头/值 5 处、令牌字段 7 处、JWT 0；`h5/scan-secrets.txt` 记录 `hitFiles=[]`、`totalHits=0`。
- 轮次：H5 共 3 轮，前两轮保留在 `h5/attempt-1/`、`h5/attempt-2/`；最终轮证据见 `h5/`。

## 三、微信开发者工具证据与事实

### 3.1 入口与登录

- 实际入口（沿用 W138）：清 storage → `reLaunch /pages/home/index` → `switchTab /pages/mine/index` → 登录页；登录成功落地 `pages/mine/index`（`mp/02-walk.txt`）；再 `switchTab` 回首页。
- 登录前首页已加载并发出 `POST /assist/recommend`：`mp/01-capture.txt` 第 15 行 `[prelogin-home] POST /api/v1/assist/recommend 200 219ms`。
- 验证码：`mp/mp-captcha.original.png` 3584B，sha256 `571d7d5a444d8bbc75375c7463fbbf66f690e8211632bf84cc03b23b9e2cf56d`，captchaId `cap_128083073693650944`；`mp/mp-captcha-read.json` 写明 `isOcr=false`、`answerFromTestAnswer=false`；Bot 以主色 ASCII 位图辅助转写后手工输入，非真人目视、非 OCR。
- verify：`mp/02-login-verify.redacted.json`，200、code=0、`dataSuccess=true`、verifyToken 长度 21；login：`mp/02-login-login.redacted.json`，200、code=0、accessToken 长度 324、refreshToken 长度 325。
- 登录后首页加载 `POST /assist/recommend`：`mp/02-walk.txt` / `mp/02-walk.json`，phase `home-after-login-switchtab`，200、140ms；`mp/02-home-recommend.redacted.json` 中 `data.candidates` 长度 10，首条 `item_food_egg_008` / `恒温鲜鸡蛋 30 枚` / reasons=5；`03-walk.json.assistant.allRecommendPosts` 汇总为上述 2 条（prelogin-home、home-after-login-switchtab），03 自身未新增 recommend 请求。

### 3.2 助手页与聊天

- 进入 `pages/assistant/index`；`GET /assist/quick-actions` 200，actions 4，页面快捷项 4 个，labels：帮我找附近的店、我要投诉、看看我的信用分、扫码验真。
- 输入消息后回读一致；`POST /assist/chat` 200（316ms、code=0），`intent=recommend`、`intentType=RECOMMEND`、`recommendations=5`；首条 `item_food_soy_010` / `酿造生抽 1.8L` / 26.9 / 5 reasons / 5 reasonTraceIds / 候选内 `actions=null`；顶层 actions 1 个：`{"type":"RECOMMEND","title":"为您找到符合条件的推荐，可在页面查看详情"}`。
- 聊天阶段计数：`chatPhaseChatPost=1`、`chatPhaseChatOptions=0`、`chatPhaseRecommendPost=0`、`chatPhaseRecommendOptions=0`。
- 推荐卡等待失败：等待 `.assistant__recommend-card` 20s 超时，`failure.at=2026-12-20T10:45:21.539Z`，`message="timeout: assistant recommend cards"`；失败截图 `shots/W146-07-MP-90-resume-failed.png`。
- 失败后只读 DOM 观察（`mp/03-dom-observation.json`，`2026-12-20T10:46:50.730Z`，route `pages/assistant/index`）：`quickActions=4`、`recommendRegions=0`、`recommendCards=0`、`actionLabels=1`；动作标题为「为您找到符合条件的推荐，可在页面查看详情」；页面文本只有用户消息、reply、action-label、免责声明和输入区；`consoleErrors=[]`。截图 `shots/W146-07-MP-07-assistant-reply.png`（53440B）。
- 脚本现象（非页面业务失败）：02 在等待 `.home-section--recommend` 时超时（`shots/W146-07-MP-90-walk-failed.png`），后续 03 经 `*[u-i]` host 查询到该区域且 `data-recommend-state=ready`（见 `mp/03-walk.txt`），说明 02 失败是该脚本查询自定义组件节点的限制。03 在推荐卡超时后写 TXT 时因 `result.assistant.dom` 未定义抛出 `TypeError`（`mp/03-walk.log` 末尾），但 `03-walk.json` 已先写出；事后仅给 TXT 段加保护，未重跑、未制造新请求。

### 3.3 MP 03 首页记录标注不一致（已登记）

- `mp/03-walk.json.home` 的 `at=1797762976671`（`2026-12-20T10:36:16.671Z`）、`ms=219`、`phase=prelogin-home`、candidatesCount=10 与 `mp/01-capture.json` 中登录前首页的 recommend 请求一致（01 的采集窗口为 `10:36:15.618Z`–`10:36:28.946Z`）；但该记录 `note` 写成了「登录后进入首页触发（home-after-login-switchtab）」，且 `reusedFrom02=true` 字段与这份请求的 `at/phase` 不一致。以原始请求时间与 `phase` 为准，该条是**登录前首页**请求。
- 以 `mp/01-capture.txt`、`mp/02-walk.txt` 及 `03-walk.json.assistant.allRecommendPosts` 为准：首页 recommend 共 2 次，1 次登录前（01，219ms）、1 次登录后（02，140ms）；03 只是汇总，不新增请求。
- `mp/03-walk.json.home` 中 `.home-entry` 查到 6 项，`data-entry` 为 `shops/rankings/mine/assistant/null/null`；`.home-section--recommend` 区域存在且 `data-recommend-state=ready`；`itemCount=0` 因自定义组件内节点不可见，页面文本与 02 响应均显示 10 个候选。

## 四、MP 未渲染推荐卡的根因证据（dist 滞后）

- 源码 `apps/miniprogram/src/pages/assistant/index.vue`：mtime `2026-12-20T09:21:43.702Z`（本地 17:21:43），size 18037，sha256 `bb313e68f977fcfa0fd513888964194032a3f15dd477b7b01f1ded1f1418ec06`；`grep -c recommendations`=**8**；含 `data-source="view.direct ? 'chat-reply' : 'recommend-api'"`（第 76 行）与直接渲染 `message.recommendations` 的路径（第 202/204/233/261–263 行），`assistant__recommend-card` 出现 2 次。
- 源码 `apps/miniprogram/src/pages/assistant/assistant-chat.ts`：mtime `2026-12-20T09:19:43.530Z`，size 7240，sha256 `00856f6e8452903ef1807bc1a23231e77823468c5ade10351a5c7db62b7dc822`。
- 运行包 `apps/miniprogram/dist/build/mp-weixin/pages/assistant/index.js`：mtime `2026-12-18T20:33:35.933Z`（本地 12-19 04:33:35），size 3342，sha256 `0fc9ded0115d2d10137e57b493810b6048c88083f40eabe717dabd1f4e075be1`；`grep -c recommendations`=**0**；`data-source`=0、`chat-reply`=0；只含 `onReply:e=>{f(e)}` 与 `p.value.map(e=>({message:e,region:v.value[e.id]??null}))` 的回退路径。
- 运行包 `index.wxml`：mtime `2026-12-18T20:33:36.023Z`，size 3630，sha256 `46a8c6b01d8527f14238399b476abbc3220af27f93652c78ed20c708d611fe7f`；虽仍有旧 `assistant__recommend*` class，但 JS 无直接路径。
- 运行包 `app.js`：mtime `2026-12-18T20:33:34.416Z`，size 583，sha256 `0a04826c2f98f84a60ed9102bf36748fd48c29852011965324e31556e74e58e3`。
- 证据汇总见 `mp/03-build-evidence.txt`。结论仅限事实：当前运行包构建产物早于并缺少 W143 源码修复中的对话内推荐渲染逻辑；本单未重建、未改源码，无法在本单验证重建后的页面效果。

## 五、与 W138 基线对比

- 基线证据（未修改）：`docs/qa/prd34-4.2-eight-mainlines-20261220/INDEX.md`。
  - 第 24 行：07 两端「对话内推荐卡 0」；`/assist/chat` 200，服务端 5 候选 + 1 动作。
  - 第 97 行：差异 D-1 记两端 UI 均未渲染推荐卡；H5 `recommendCards=0`；MP `recommendCardCount=0`、`actionLabelCount=1`；首页推荐卡两端各 10 张正常展示。
  - 第 119 行：07 chat 响应 5 recommendations + 1 actions；H5 UI 0 卡；MP actionLabelCount=1。
  - 第 147 行：差异 D-1 建议产品/研发明确 ChatAction 上下文载体后再复走展示点。
  - H5 基线 `docs/qa/prd34-4.2-eight-mainlines-20261220/h5-walk.json` 第 223 行：`recommendCards=0`。
- W146 对比：
  - H5：基线 0 卡 → 本次 5 卡、25 条理由，推荐区 `ready/chat-reply`；本次首页加载 `POST /assist/recommend` 1 次，聊天阶段 0 次。
  - MP：基线 0 卡 → 本次仍 0 卡；服务端 5 candidates 仍返回，页面仅有 1 个 action-label；本次首页加载 `POST /assist/recommend` 2 次（登录前/后各 1 次），聊天阶段 0 次。
  - 两端对话内推荐卡的一致性仍未达成：H5 5 卡 vs MP 0 卡；原因是运行包滞后（见第四节），不是接口未返回候选。

## 六、环境、进程与配置

### 6.1 后端/H5 前后快照

快照文件：
- `env/env-before.json` / `.txt`：`2026-12-20T09:59:11.199Z`
- `env/env-before-devtools.json` / `.txt`：`2026-12-20T10:18:13.606Z`
- `env/env-after-devtools.json` / `.txt`：`2026-12-20T10:55:46.629Z`
- `env/env-after.json` / `.txt`：`2026-12-20T10:55:58.203Z`

九个后端服务 before/after 记录完全一致（PID、启动时间、对应端口均 listening；启动时间为快照中本地时间）：

| 服务 | PID | 健康端口 | 启动时间（快照记录） | before/after |
|---|---:|---:|---|---|
| acc | 13332 | 8080 | 2026-12-20T15:40:17.743 | 一致/listening |
| gateway | 11220 | 8081 | 2026-12-20T11:42:01.513 | 一致/listening |
| cred | 6700 | 8085 | 2026-12-20T11:06:28.775 | 一致/listening |
| prod | 14120 | 8086 | 2026-12-20T09:56:53.852 | 一致/listening |
| profile | 8520 | 8088 | 2026-12-20T09:57:58.037 | 一致/listening |
| aicore | 4072 | 8083 | 2026-12-20T09:59:17.248 | 一致/listening |
| assist | 8760 | 8082 | 2026-12-20T09:59:30.822 | 一致/listening |
| trade | 11608 | 8087 | 2026-12-20T09:59:41.142 | 一致/listening |
| delivery | 11852 | 8084 | 2026-12-20T10:00:46.648 | 一致/listening |

- gateway `/gateway/routes` 8 条 `allReady=true`：见 `env/env-*.json` 的 `routes` 字段（before/after 一致）。
- H5 监听 5173，PID 1436；`http://127.0.0.1:5173/` 返回 200、578426B、sha256 `ab0372b853b94286d60579469aba3113649d1f9b4f5b0ee637e91bc9bcf06247`，与 `成果/06-启动包/h5/index.html` 一致（`env/env-*.json`）。本单未重启、未重建、未覆盖 5173。
- before/after 均：9420、18888 无监听；`devtoolsProcesses.count=0`；H5 仍为上表状态。

### 6.2 微信开发者工具启动/关闭

- 首次 `cli.bat auto` 启动失败（exit code 10），保留 `env/devtools-autostart-failed.log`；重试 `"/c/soft/微信web开发者工具/cli.bat" auto --project "C:/soft/progrom/Livelihood-Platform/apps/miniprogram/dist/build/mp-weixin" --auto-port 9420`，`env/devtools-autostart.log` 记录自 `2026-12-20T18:22:33+08:00` 起、AppID `wxf73b0025894fedb4`、`autoPort=9420`、`AUTO_EXIT=0`，至 `18:23:00` 结束。
- 运行期间 IDE 监听 18888，工具自动端口 9420（未另存运行中快照；`env/devtools-autostart.log` 的 autoPort 记录及启动前/后快照可证）。
- 收工：`cli.bat close` 18:54:47 `CLOSE_EXIT=0`、`cli.bat quit` 18:54:53 `QUIT_EXIT=0`（`env/devtools-close.log`）。18:54:57 复查 18888 仍短暂 LISTENING（PID 7072，记录于该日志第 20 行）；18:55:16 复查 9420/18888 已无监听；随后 18:55:46 / 18:55:58 快照为 `devtoolsProcesses.count=0`、`port9420=[]`、`port18888=[]`。
- 收工后未再启动 DevTools；未占用 9420/18888。

### 6.3 仓库状态

- `git HEAD`：`97898e3847866a02b0d3211f9ff63089e9fba41f`（未变）。
- `git status --porcelain` 行数 231 → 232，新增项为本证据目录 `docs/qa/w142-07-assistant-walk-20261220/`；未 commit。
- `openspec/changes/add-handover-package-and-perf-dashboard/tasks.md` 第 41 行 4.2 检查时仍为 `[ ]`。本单未改 tasks.md。

## 七、请求计数对照

| 阶段/接口 | H5 | MP |
|---|---|---|
| `GET /acc/captcha?type=IMAGE` | 1 次 200（`h5/captcha-phase.json`；不在 `h5/requests.json` 的 13 条内） | 页面登录前加载，未单独列为本单计数（`mp/02-walk.txt` 记 `get200Count=2`） |
| `POST /acc/captcha/verify` | 1 次 200 | 1 次 200 |
| `POST /acc/auth/miniprogram/login` | 1 次 200 | 1 次 200 |
| 首页阶段 `POST /assist/recommend` | 1 次 200（seq6） | 2 次 200（01 prelogin-home 219ms；02 home-after-login-switchtab 140ms） |
| 首页阶段 `OPTIONS /assist/recommend` | 1 次 200（seq9） | 未单列（`03-walk.json` 未记 OPTIONS） |
| 聊天阶段 `POST /assist/recommend` | **0** | **0** |
| 聊天阶段 `OPTIONS /assist/recommend` | 0 | 0（`chatPhaseRecommendOptions=0`） |
| `POST /assist/chat` | 1 次 200（seq13） | 1 次 200（316ms） |
| `OPTIONS /assist/chat` | 1 次 200（seq12） | 0（`chatPhaseChatOptions=0`） |
| `GET /assist/quick-actions` | 1 次 200（seq10） | 1 次 200 |
| `/acc/captcha/test-answer` | **0** | **0** |

## 八、失败、阻断与未确认项

1. **MP 07 阻断（页面事实）**：请求 200、recommendations=5，但页面推荐卡 0、推荐区域 0，只显示 reply 和 1 个 action-label；根因见第四节（dist 运行包滞后，缺少 W143 修复）。本单未重建、未改代码；重建后的实际页面未在本单验证。
2. **MP 首页 2 次 recommend 的来源**：2 次均为首页加载触发，分别发生在登录前/后；不是聊天动作触发，聊天阶段 POST 为 0。
3. **MP 03 `home.note` 与 `phase` 不一致**（见 3.3）；`03-walk.json` 记录复用，须结合 01/02 原始请求日志理解。
4. **MP home 的可见性限制**：03 用 host 查询 `.home-section--recommend` 为 `ready`，但自定义组件内部节点计数为 0（`itemCount=0`），首页 10 个候选由页面文本与 02 响应支持；`.home-entry` 后两项 `data-entry=null`。
5. **MP 02 超时与 03 TypeError 属脚本行为**：02 等 `.home-section--recommend` 超时是查询限制；03 等在推荐卡处超时是页面 0 卡的预期暴露，随后 TXT 段 TypeError 已记录，`03-walk.json` 已先写出。未重跑 03（避免新请求），只做了只读观察。
6. **H5 请求日志范围**：`h5/requests.json` 13 条从 verify 开始，GET captcha 在 `h5/captcha-phase.json`；原始 `walk.json` 的方法未过滤计数已在 `h5/summary-post.*` 中校正为 POST 口径。
7. **截图**：本单 28 张 PNG 全部**未经人工目视核对**；执行模型不支持图像输入，验证码读取为主色分离 ASCII 位图辅助转写，非 OCR、非真人目视。页面渲染事实来自 DOM/页面文本回读与请求响应，不来自图片目视。
8. **范围限制**：只复走 07，01–06 未重走；8.1/L1/L2/L3、性能/NFR/容量等不在本单范围；未对 07 做最终验收定性，4.2 未勾选。

## 九、证据清单与文件哈希

- 证据目录：`docs/qa/w142-07-assistant-walk-20261220/`。
- 文件清单/哈希：`docs/qa/w142-07-assistant-walk-20261220/SHA256SUMS.txt`（`<sha256>  <相对路径>`，覆盖全部 120 个常规证据文件，不含自身；自校验 0 处不匹配）。
- 自检：`docs/qa/w142-07-assistant-walk-20261220/SELF-CHECK.md`。
- 截图索引：`docs/qa/w142-07-assistant-walk-20261220/SCREENSHOTS.md`（28 张 PNG，全部标注未经人工目视核对）。
- H5 主要证据：`h5/walk.json`、`h5/requests.json`、`h5/assistant-reply-dom.txt`、`h5/assistant-reply-dom.html`、`h5/05-summary.mjs`、`h5/summary-post.json`、`h5/redaction-report.json`、`h5/scan-secrets.txt`。
- MP 主要证据：`mp/01-capture.txt`、`mp/02-walk.json`、`mp/02-walk.txt`、`mp/02-home-recommend.redacted.json`、`mp/03-walk.json`、`mp/03-walk.txt`、`mp/03-build-evidence.txt`、`mp/03-dom-observation.json`、`mp/mp-captcha-read.json`、`mp/02-login-*.redacted.json`。
- 环境：`env/env-before*`、`env/env-before-devtools*`、`env/env-after-devtools*`、`env/env-after*`、`env/devtools-autostart*.log`、`env/devtools-close*.log`、`env/secret-scan.txt`。

## 十、4.2 状态声明

本单只提交 07 的取证事实，未改变 `tasks.md` 第 41 行 4.2 的 `[ ]` 状态。是否基于本证据勾选 4.2、如何定性 07（以及 MP 阻断的后续处理），由总经理/产品经理决定；本单不代替验收官作出判定。
