# W146 · 07 AI 助手线 · SELF-CHECK

- 日期：2026-12-20（Asia/Shanghai）
- 范围：只复核本证据目录 `docs/qa/w142-07-assistant-walk-20261220/`。
- 口径：本文件是执行 Bot 的自查记录；不代替验收官/产品经理/总经理的最终定性，不代表 07 已通过或 4.2 已勾选。

## 一、逐项核对

| # | 核对项 | 结果 | 依据 |
|---|---|---|---|
| 1 | H5 `/assist/chat` 响应 `recommendations` 条数 | 5 | `h5/walk.json.assistant.chat.responseRecommendationsCount=5`；`h5/requests.json` seq13；`h5/summary-post.json` |
| 2 | H5 页面推荐卡数量 / 理由数量 | 5 张 / 25 条（每卡 5 条） | `h5/walk.json.assistant.dom`：`cardCount=5`、`reasonCounts=[5,5,5,5,5]`、`allReasonsCount=25`；`h5/assistant-reply-dom.txt` |
| 3 | H5 推荐区状态 | `data-state="ready"`、`data-source="chat-reply"` | `h5/summary-post.json` 的 `assistant.dom.regions`；`h5/assistant-reply-dom.html` |
| 4 | H5 聊天阶段 `POST /assist/recommend` | 0 次 | `h5/summary-post.json`：`assistantStagePost=0`；`h5/requests.json` 仅首页 seq6 有 POST recommend |
| 5 | H5 首页加载 `POST /assist/recommend` | 1 次（seq6，200），非聊天触发 | `h5/requests.json`；`h5/summary-post.txt` |
| 6 | H5 `/assist/chat` 实际请求 | POST 1 次（seq13，200）、OPTIONS 1 次（seq12，200） | `h5/requests.json`；`h5/summary-post.txt` |
| 7 | MP `/assist/chat` 响应 `recommendations` 条数 | 5 | `mp/03-walk.json.assistant.chat.recommendationsCount=5` |
| 8 | MP 页面推荐卡数量 / 推荐区域数量 | 0 / 0 | `mp/03-dom-observation.json.counts.recommendCards=0`、`recommendRegions=0`；`mp/03-walk.json` failure `timeout: assistant recommend cards` |
| 9 | MP 聊天阶段 `POST /assist/recommend` | 0 次 | `mp/03-walk.json.assistant.chatPhaseRecommendPost=0` |
| 10 | MP 首页加载 `POST /assist/recommend` | 2 次：登录前（01，200/219ms）、登录后（02，200/140ms） | `mp/01-capture.txt` 第 15 行；`mp/02-walk.txt`；`mp/03-walk.json.assistant.allRecommendPosts` |
| 11 | MP 03 `home` 记录问题 | 已登记：`phase=prelogin-home`/`at=10:36:16.671Z` 与 01 一致，但 `note` 写作 home-after-login、`reusedFrom02=true`；以 01/02 原始请求为准 | INDEX 3.3；`mp/03-walk.json.home`；`mp/01-capture.json` |
| 12 | `/acc/captcha/test-answer` 调用次数 | H5 0、MP 0（合计 0） | `h5/walk.json.login.testAnswerCalls=0`、`h5/summary-post.txt`；`mp/01-capture.json.testAnswerCalls=0`、`mp/02-walk.json.answerFromTestAnswer=false`、`mp/03-walk.json.answerFromTestAnswer=false` |
| 13 | 截图标目 | 28 张 PNG，全部标注「未经人工目视核对」 | `SCREENSHOTS.md`；`shots/` 18 张 + 验证码/历史尝试 10 张 |
| 14 | 禁改文件 | 未修改 `tasks.md`、`pending.md`、README/changelog、源码、契约、PRD；未 commit | `git status --porcelain`：本单只新增 `docs/qa/w142-07-assistant-walk-20261220/`；其它既有工作树改动未触碰 |
| 15 | 4.2 状态 | 检查时第 41 行仍为 `[ ]` | `openspec/changes/add-handover-package-and-perf-dashboard/tasks.md` 第 41 行；本单未改 |
| 16 | 后端/H5 未重启 | before/after 9 个服务 PID/启动时间一致；H5 PID 1436、200/578426B、sha256 与交付文件一致 | `env/env-before*.json`、`env/env-after*.json` |
| 17 | 微信开发者工具 | 已 close+quit；18888 短暂残留后消失；最终 9420/18888 无监听、devtoolsProcesses.count=0 | `env/devtools-close.log`；`env/env-after-devtools.json`；`env/env-after.json` |
| 18 | 令牌/密钥泄漏 | 最终文档与证据扫描命中 0 | `env/secret-scan.txt`（最终扫描见第七节）；`h5/redaction-report.json` |
| 19 | 请求日志脱敏 | H5 Authorization 头/值 5 处、令牌字段 7 处已改为 `[REDACTED]`，JWT 0 | `h5/redaction-report.json`、`h5/scan-secrets.txt`、`h5/requests.json` |
| 20 | 07 定性 | 未作最终定性，只记事实；4.2 未自勾 | 本文件与 INDEX 第十节 |

## 二、关键数值复核

- H5：`recommendations=5`；`cardCount=5`；`reasonCounts=[5,5,5,5,5]`；`allReasonsCount=25`；首页 recommend POST=1、OPTIONS=1；聊天阶段 recommend POST=0、OPTIONS=0；chat POST=1、OPTIONS=1。
- MP：`recommendations=5`；页面 `recommendCards=0`、`recommendRegions=0`、`actionLabels=1`；首页 recommend POST=2（01/02 各 1）；聊天阶段 recommend POST=0；chat POST=1；chat OPTIONS 记录为 0。
- 两端首条候选：`item_food_soy_010` / `酿造生抽 1.8L` / 26.9，reasons 5 条、reasonTraceIds 5 条；顶层 actions 1 条、title 相同。
- 两端 `consoleErrors` 均为 `[]`。H5 `exceptions=0`。

## 三、命令与真实输出

1. H5 请求方法校正：
   - 命令：`node docs/qa/w142-07-assistant-walk-20261220/h5/05-summary.mjs`（在仓库根执行）
   - 退出码：0；日志 `h5/summary-post-run.log`；输出 `h5/summary-post.json` / `h5/summary-post.txt`。
   - 关键输出：`requests.total: 13`；`homeRecommend.post=1`、`homeRecommend.options=1`、`assistantStagePost=0`；`assistantChat.post=1`、`assistantChat.options=1`；`testAnswer.totalMatchingRequests=0`。
2. H5 脱敏：
   - `node docs/qa/w142-07-assistant-walk-20261220/h5/04-redact.mjs`；日志 `env/redact-run.log`；结果 `h5/redaction-report.json`（Authorization 头/值 5、令牌字段 7、JWT 0）、`h5/scan-secrets.txt`（hitFiles=[]，totalHits=0）。
3. 最终秘密扫描：
   - `node .tmp/w146-scan.mjs`；输出已写入 `env/secret-scan.txt`，格式为 `scanned <N>` + 命中 JSON 数组；最终结果应为 `[]`。
4. 文件哈希与自校验：
   - 生成：`node .tmp/w146-sha.mjs`（Node `crypto.createHash('sha256')` 枚举证据目录全部普通文件，排除 `SHA256SUMS.txt` 自身）；自校验日志写 `.tmp/w146-sha-verify.log`，不写入证据目录，避免清单自引用。
   - 结果：`SHA256SUMS.txt` 覆盖目录内全部 120 个常规证据文件（生成清单时目录内普通文件数为 120，清单自身随后新增为第 121 个文件）；重新计算后 0 个不匹配、0 个缺失。原始输出在 `.tmp/w146-sha-verify.log`。
5. 环境/进程：
   - before/after 快照由 `docs/qa/w142-07-assistant-walk-20261220/snapshot.mjs` 生成；9 个后端 PID/启动时间一致；gateway routes 8 条 `allReady=true`（见 `env/env-*.json` 的 routes 字段）。
   - H5 校验：HTTP 200、`Content-Length` 578426、响应 sha256 与 `成果/06-启动包/h5/index.html` 一致（`env/env-*.json`）。
6. 仓库/门禁：
   - `git rev-parse HEAD` = `97898e3847866a02b0d3211f9ff63089e9fba41f`，未变；
   - `git status --porcelain` 231 → 232，新增本证据目录；未 commit；
   - `openspec/changes/add-handover-package-and-perf-dashboard/tasks.md` 第 41 行仍为 `[ ]`。

## 四、未确认项与限制

1. 全部 28 张 PNG 均**未经人工目视核对**；执行模型不支持图像输入；H5/MP 验证码由 Bot 从页面 PNG 主色分离 ASCII 位图辅助转写后手工输入，不是 OCR、不是真人目视。页面卡/理由数量结论来自 DOM 与页面文本回读，不来自看图。
2. MP 当前运行包 `apps/miniprogram/dist/build/mp-weixin` 未重建，无法在本单验证 W143 修复在该运行包中的实际页面效果；本单未获授权改代码/重建/重启。
3. MP 03 首页记录的 `note`/`reusedFrom02` 与请求 `at/phase` 不一致（见 INDEX 3.3），已用 01/02 原始日志校正，但原 JSON 未修改（保留原始取证状态，避免覆盖）。
4. MP 首页自定义组件内部节点（`.home-entry` 后两项、推荐候选计数）在 automator 主页面查询下不可见，`itemCount=0`、`data-entry=null`；首页 10 个候选由页面文本与 02 响应支持，截图未目视。
5. H5 `requests.json` 从 verify 开始（13 条），GET captcha 单独在 `h5/captcha-phase.json`；`walk.json` 原始方法未过滤计数（含 OPTIONS）已在 `h5/summary-post.*` 校正，未回改原始 `walk.json`。
6. H5 前两轮尝试失败证据保留在 `h5/attempt-1/`、`h5/attempt-2/`；最终轮为 `h5/`。失败轮未调用 test-answer。
7. 03 脚本在等待推荐卡超时后写 TXT 段出现 `TypeError`（`mp/03-walk.log`），`03-walk.json` 已先写出；事后仅给 TXT 段加 `if (result.assistant.dom)` 保护，未重跑 03、未新增请求。03 `home` 复用旧请求、未重新触发 recommend。
8. 本单只做 07：01–06 未复走；未验证 W138 其它线、未触碰 8.1/W140/W141 证据；不涉及性能/NFR/容量/OCR 真实通道等其它口径。
9. 本单未给出 07 最终定性，不代替验收官；`tasks.md` 4.2 仍 `[ ]`；是否勾选、MP 阻断如何处置由总经理/产品经理决定。

## 五、证据完整性

- 目录内文件与 sha256 见 `SHA256SUMS.txt`；截图清单见 `SCREENSHOTS.md`；总说明见 `INDEX.md`。
- 原始截图、请求、响应、DOM 文本、日志、环境快照均保留；脱敏字段为 `[REDACTED]` 或 `[REDACTED:length=N]`。
- 本单未调用 `/acc/captcha/test-answer`（H5 0、MP 0）；未重启/停止/重建服务；未改 tasks 4.2；未 commit。
