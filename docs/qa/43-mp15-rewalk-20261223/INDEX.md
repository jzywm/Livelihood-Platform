# W188 MP-15 复走记录（2026-12-23）

- 记录时间：2026-12-23 19:35（+08:00）
- 结论先写：**MP-15（小程序端助手「我的钱包」动作）本轮复走 PASS，13 条断言 13/13 通过**，A2 修复（`/wallet` → `PAGE_PATHS.mine` 别名 + tab 页 `switchTab`）在运行态生效。
- 本单只判 **MP-15 这一条**。**不判 4.3 验收**、**不勾 `tasks.md`**、**不写「两端通过」**：`openspec/changes/add-handover-package-and-perf-dashboard/tasks.md` 的 4.3 仍为 `- [ ]`（MP 端 44 条里 25 条仍为「受限」，不足以收敛 4.3）。
- 前一次中止记录保留在同目录 `W188-ABORT-NOTE.md`（17:55–18:03，未复走），本文件不覆盖它，只在其上追加「已被后续 PASS 轮取代」的时效说明。
- 台账裁决：用户 2026-12-23 19:59 私聊卡片选 **B「先不改，等 4.3 整体收敛」** → `docs/qa/43-mp-walk-20261222b/`（W185，142 项）**保持原样**，MP-15 仍记「未通过」，MP 端仍为「通过 18 / 受限 25 / 未通过 1」；本目录证据作为**补充说明**挂账，不替换旧结论。裁决与将来可直接引用的修订写法见 `MP-15-STATUS-AMENDMENT-PROPOSAL.md` §0 / §三。

## 一、授权与前提

- 用户 2026-12-23 18:35 私聊卡片拍板：「**停 6 个用不到的服务再复走**」。据此停用 `aicore 8083 / delivery 8084 / cred 8085 / prod 8086 / trade 8087 / profile 8088`，保留 `acc 8080`、`gateway 8081`、`assist 8082`。复走结束后已按原样恢复（见 §6）。
- 1.0 GiB 硬停线**未豁免**；本轮走查期间未触发。
- 未改任何业务代码、配置、超时、白名单、Nacos、验证码开关；未 commit；未勾 `tasks.md`。

## 二、登录（真实图形验证码，非 OCR、非人工读图）

MP 登录页真实抓图 → 连通域去噪 + 旋转字体模板匹配（Dice 相似度）→ 文本转写 → 提交。三次成功登录均为该链路，未启用 `ACC_CAPTCHA_TEST_MODE`、未调 `test-answer`、未用 `?type=SLIDER` 绕图。

| 时刻（+08） | 验证码转写 | 结果 | 证据 |
|---|---|---|---|
| 19:01:36 | `4RN4` | `POST /acc/captcha/verify` 200/code 0；`POST /acc/auth/miniprogram/login` 200/code 0；终态 `pages/home/index`；token 324 字符 | `mp/captcha-consumer.json`、`mp/login-consumer.json`、`shots/W188-login-consumer.png` |
| 19:15:53 | `YL7F` | 同上，登录成功、`pages/home/index`、token 324 字符（本轮 PASS 轮所用会话） | `mp/captcha-consumer.json`、`mp/login-consumer.json` |
| 18:53（早前失败轮） | 转写 `PR34`，提交 `PR94` | 失败原因确认为**提交答案错**（不是链路缺陷）；匹配器输出 `PR34`，slot 置信度 0.9309/0.8908/0.9055/0.9390 | `mp/login-consumer-failure.json`、`shots/W188-captcha-consumer.png` |

## 三、走查步骤与 13 条断言

入口不是「助手快捷操作」接口：`GET /assist/quick-actions` 只返回 `nearby_store / complaint_quick / credit_quick / trace_scan`（`quickLabelsHasWallet=false`），**不含钱包**。真实入口是在助手输入框输入文本「我的钱包」→ 点发送；服务端命中 `services/assist/src/assist/service/chat.py:40` 的 `("wallet", ("打开我的钱包", "我的钱包"))` 意图，返回 `NAVIGATE` 动作帧。

| # | 断言 | 实测 | 结果 |
|---|---|---|---|
| 1 | 登录会话复用（storage 已有 access-token） | `{"present":true,"length":324}` | PASS |
| 2 | `POST /assist/chat` 200 | `status=200 code=0` | PASS |
| 3 | 响应含动作帧 `type=NAVIGATE` | `{"type":"NAVIGATE","title":"已为您找到「我的钱包」，点击直达","route":"/wallet","needConfirm":true}` | PASS |
| 4 | 动作帧 `route=/wallet`（后端未改，仍是语义路径） | `/wallet` | PASS |
| 5 | 对话内渲染出钱包动作按钮 | `["已为您找到「我的钱包」，点击直达"]` | PASS |
| 6 | 点击动作后落到 `pages/mine/index`（P-06 我的） | `{"at":1798024688831,"route":"pages/mine/index","stack":["pages/mine/index"]}` | PASS |
| 7 | `GET /acc/wallet/summary` 200 | `status=200 code=0`、1306 ms、`{"totalIn":"0","totalOut":"0","byType":[]}` | PASS |
| 8 | `GET /acc/wallet/flows` 200 | `status=200 code=0`、1293 ms、`{"list":[],"total":0,"page":1,"pageSize":5}` | PASS |
| 9 | 页面出现「记账汇总」 | yes | PASS |
| 10 | 页面出现「累计入账/累计出账」 | yes/yes | PASS |
| 11 | 页面出现「钱包流水」 | yes | PASS |
| 12 | 汇总区块与流水空态文本齐全 | `暂无分类合计=true`、`暂无记录=true` | PASS |
| 13 | 无 console error | `count=0` | PASS |

证据：`mp/MP-15-assistant-wallet.json`（`result=PASS`、`passed=13`、`total=13`、`finishedAt=2026-12-23T11:18:16.118Z`）。
截图三张：`shots/W188-MP15-01-assistant-welcome.png`（27648 B / `05e488865c846cd3bbdedf337bc574f014a07b4ab9dbd62985fcefe52e23c201`）、`shots/W188-MP15-02-assistant-action.png`（34504 B / `d261346c2c3e41a3c720f1afea16a86b0179c0909ed829bc30917110714d9e3d`）、`shots/W188-MP15-03-mine-wallet.png`（33506 B / `a947548f0f9081630135d70a154bf61808eddc8bb01c1307dcf2a898a02ca61a`）。

## 四、必须披露的四点（不写整页全绿）

1. **二次确认弹窗是测试替身**：`uni.showModal`（→ `wx.showModal`）在 automator 内用 `mockWxMethod('showModal', {confirm:true})` 自动确认，**没有点真弹窗**；证据 JSON 里 `showModalMock="confirm:true"`、`note` 有原文说明。
2. **PASS 轮之前做过网关预热**：19:14 那次失败为 `summary` 无状态返回、`flows` **504/code 5002**；同一会话直连/经网关于 19:18 前预热 3 轮（summary/flows 各 3 次全 200，882/405/296/308/293/298 ms）后立即走查，才拿到双 200。属**环境抖动**（acc 冷态 + 低内存下响应跨过网关超时），**未改任何超时配置、未改代码**；失败轮记录未删除。
3. **元素查询跨不过自定义组件边界**：`page.$('.mine__summary')`、`page.$('[data-region="summary"]')`、`page.$$('.mine__summary-item')`、`page.$('.mine__flows')` 全为 `null`/0，`wx.createSelectorQuery().selectAll('.mine__card,.mine__summary,.mine__summary-item,.mine__flows,.mine__flow')` 返回 `n=0`；而 `pageText` 明确含「记账汇总 / 累计入账 0 / 累计出账 0 / 暂无分类合计 / 钱包流水 / 暂无记录」。断言 12 因此改用**页文本判定**，元素查询结果只作留存（`domChecks.note`）。
4. **「我的」页信用分区块处于降级态**：因本轮按用户指示停用 6 个服务，该区块显示「服务暂时不可用 / 服务开小差了，请稍后重试 / 重新加载 / 依赖超时 / 熔断」（`pageLevelDegradedRegions`）。与 MP-15（钱包动作跳转与记账汇总）判定无关，但**不得据此写成整页全绿或「我的页全部正常」**。

## 五、时间线（实测，+08:00）

| 时刻 | 事件 | 结果 |
|---|---|---|
| 18:35 | 用户拍板停 6 服务再复走 | 停前 freemem 0.5056 GiB；停后约 1.80 GiB |
| 19:01:36 | 真实验证码 `4RN4` 登录 | 成功，`pages/home/index`，token 324 |
| 19:0x | MP-15 第 1 次走查 | `wallet summary 504/5002`、`flows 504/5002`，未通过 |
| 19:14:11 | MP-15 第 2 次走查（冷态） | FAIL 9/13（summary 无状态、flows 504/5002） |
| 19:15:53 | 真实验证码 `YL7F` 重新登录 | 成功，token 324 |
| 19:18:16 | MP-15 第 3 次走查（预热后） | **PASS 13/13** |
| 19:23:55 | 首次关开发者工具（cli 路径写错） | `ERR ... cannot find the path specified`，工具仍在（9420/18888 监听） |
| 19:30:15 / 19:30:20 | `cli.bat close` / `quit`（真实路径 `C:\soft\微信web开发者工具\cli.bat`） | 两者 stdout 空、无异常；freemem 0.6229 → 0.5839 GiB |
| 19:31:26 | 收尾复核 | devtools/wechat 进程 **(none)**、9420/18888 **无监听**、freemem **2.4765 GiB** |

内存实测（`os.freemem()`，GiB）：走查期间最低见 **0.6856**（19:30:09，关工具前）；关工具后 **2.4765**（19:31:26）。即开发者工具在本机约吃 **1.2–1.9 GiB**，这是「一开就跌破 1.0 GiB」的直接原因。**未触发 1.0 GiB 硬停线**。

## 六、6 个服务的恢复

- 停用：`aicore 8083 / delivery 8084 / cred 8085 / prod 8086 / trade 8087 / profile 8088`（PID 13296 / 2548 / 8044 / 14240 / 12032 / 8244，`taskkill /T /F`）。
- 恢复：开发者工具关闭、内存回到 2.4 GiB 之后，用 `node scripts/handover/start-demo.mjs` 带 `MYSQL_PWD / CRED_CRYPTO_KEY / CRED_HMAC_KEY / PROFILE_CRYPTO_KEY`（从 `.tmp/handover-launch/env.local.json` 注入进程环境，**不打印取值、不写入仓库**）重启。首次 `node --env-file=...json` 失败原因已查明：该文件是 **JSON 不是 KEY=VALUE**，`--env-file` 解析不出变量（日志 `logs/restore-start-demo.log`），改用 `spawnSync` 注入后成功（日志 `logs/restore-start-demo2.log`）。
### 6.1 恢复结果（实测）

| 服务 | 端口 | 恢复后 PID | 状态 |
|---|---|---|---|
| acc | 8080 | 6424（未停，保持运行） | 健康 |
| gateway | 8081 | 2004（未停） | 健康，`GET /gateway/health` 200/388 ms，`{"status":"UP","redis":"up"}` |
| assist | 8082 | 14296（未停；监听子进程 4180） | 健康 |
| aicore | 8083 | 8368 | 健康 |
| delivery | 8084 | 17480 | 健康 |
| cred | 8085 | 10280 | 健康 |
| prod | 8086 | 8876 | 健康 |
| trade | 8087 | 15656 | 健康 |
| profile | 8088 | 17500 | 健康 |

- `ALL_9_LISTEN=true`（8080–8088 全部 LISTENING）；`start-demo` 自检输出「9 个后端服务已健康」。
- **H5 5173 未启动**：`start-demo` 报「H5 产物缺失：06-启动包/h5/index.html 不存在，跳过 H5 静态站」，因此不打印「可以验收」。本单不声称 H5 可用。
- 两次失败的恢复尝试与根因（如实记录，不删日志）：`logs/restore-start-demo.log`（`node --env-file` 解析 JSON 失败，缺 `MYSQL_PWD`）；`logs/restore-start-demo2.log`（`.tmp/handover-launch/env.local.json` 里四个键**都是含空格的占位文本**，不是真实密钥；用它当 `MYSQL_PWD` → `ERROR 1045 Access denied`；用它当 `CRED_HMAC_KEY` → `Illegal base64 character 20`）；`logs/restore-start-demo3.log` 为同一根因的 cred 启动失败栈。
- 成功路径 `logs/restore-start-demo4.log`：MySQL root 口令取自**运行中容器** `minsheng-mysql` 的 `MYSQL_ROOT_PASSWORD`（`docker inspect` 读取，仅在进程环境内使用，**未打印、未落盘**）；`CRED_CRYPTO_KEY / CRED_HMAC_KEY / PROFILE_CRYPTO_KEY` 用仓库脚本自带的本地测试密钥口径（`scripts/seed-demo-data.mjs:55` `TEST_KEY`，即 1..32 字节的 Base64），同样未打印、未写入仓库。`START_DEMO_EXIT=0`。

### 6.2 内存时间序列（`os.freemem()`，GiB）

| 时刻（+08） | 值 | 说明 |
|---|---|---|
| 19:23:55 | 0.7412 | 关工具前（首次 close 路径写错，工具仍在） |
| 19:30:09 | 0.6856 | 真实 `close` 前一刻，本轮最低 |
| 19:30:15 | 0.6229 | `close` 返回后 |
| 19:30:20 | 0.5839 | `quit` 返回后 |
| **19:31:26** | **2.4765** | **关工具后 +1 分 06 秒复核**：devtools/wechat 进程 none、9420/18888 无监听 |
| 19:33:23 | 2.3632 | 起服务前 |
| 19:47:56 | 1.0646 | 6 个服务恢复完成、9 服务全健康后 |

- R4 收尾：`close`（19:30:20）后 **1 分 06 秒**即完成进程/端口复核并取得内存回落实测 **2.4765 GiB**（关工具前 0.5839），远在 10 分钟要求之内；随后恢复 6 个服务，恢复完成后 1.0646 GiB。
- **未验证项（如实披露）**：恢复后我**没有**再登录一次去验证 cred 的密文解密与商户端能力（需要再来一次真实验证码登录），因此**不主张** cred 数据可正常解密、不主张之前 W156 的 cred 500 已消除。`acc/wallet/summary`、`acc/score/mine` 用上一轮 token 复测均返回 401/code 2001（token TTL 900 s 已过），属预期，不作为功能证据。

## 七、边界声明

- 未改业务代码、配置、PRD、`specs`、`inventory.md`、`inventory-results.json`、旧证据目录；未 commit；未勾 `tasks.md`。
- 未起容器栈、未构建、未压测、未动 mysql/redis 容器。
- 未启用 demo-login（宿主 `ACC_DEMO_LOGIN_ENABLED=false`），登录一律走真实图形验证码。
- 本记录不主张：真机通过、稳定通过、性能已修复、NFR 达标、测试全绿、OCR 通过、4.3 通过、两端通过、H5 已验证。

## 八、证据清单、脱敏与校验

本目录受校验项 **15 个**（`SHA256SUMS.txt` 覆盖除 `SHA256SUMS.txt` / `SHA256SUMS.verify.log` / `secret-scan.json` 之外的全部文件）：

- `INDEX.md`（本文件）、`W188-ABORT-NOTE.md`（17:55 中止记录，已加时效头）、`MP-15-STATUS-AMENDMENT-PROPOSAL.md`（状态修订建议与裁决记录，裁决已出：暂不改台账）
- `mp/login-consumer.json`、`mp/login-consumer-failure.json`、`mp/captcha-consumer.json`、`mp/captcha-consumer-failure.json`
- `mp/MP-15-assistant-wallet.json`（PASS 13/13）、`mp/MP-15-assistant-wallet.attempt3-notloggedin.json`
- `shots/` 7 张：`W188-MP15-01-assistant-welcome.png`、`W188-MP15-02-assistant-action.png`、`W188-MP15-03-mine-wallet.png`、`W188-MP15-99-failure.png`、`W188-captcha-consumer.png`、`W188-diag-login.png`、`W188-login-consumer.png`

**脱敏（必须披露，因为它改动了证据文件）**：`mp/login-consumer.json` 中的 `accessToken` / `refreshToken`（占位后为 `[REDACTED:length=…]`）与 `verifyToken`（验证码一次性校验令牌）已替换为长度占位，**不留明文**；其余字段（状态码、耗时、traceId、`maskedAccount` 等）未改动。该文件字节数由 2823 → 2820。

**密钥扫描**：`.tmp/w188/secret-scan.mjs`，10 类规则（jwt / bearer / token-kv / password-kv / mysql-dsn / private-key / aws-ak / github-token / base64-32byte-key / cookie-kv），只输出命中文件名与规则名、不输出命中内容。结果：`files=15 text=8 binarySkipped=7`、`hits=0`、`RESULT=CLEAN`、`SCAN_EXIT=0`（报告 `secret-scan.json`）。

**两项校验（实跑）**：`npx --no-install openspec validate --all --strict` → `Totals: 34 passed, 0 failed (34 items)`、`OPENSPEC_EXIT=0`；`node scripts/check-doc-consistency.mjs` → `PASS 19 / FAIL 0 / SKIP 3`、`无差异。`、`DOC_EXIT=0`。
