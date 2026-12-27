# INDEX — W156 8.3b 容器内八主线两端走查证据（W160）

- 证据根目录：`docs/qa/w156-8.3b-container-walk-20261221/walk/container-20261221/`（下称 `C/`）
- 索引生成时间：2026-12-21T11:13:03Z（UTC）
- 文件总数：491（含本 `INDEX.md` 与 `SHA256SUMS.txt`、`SHA256SUMS.verify.json`）；PNG 共 158 张；SHA 清单覆盖 489 个文件（不含两份 SHA 文件）。
- 主报告：`C/README.md`（结论、逐组请求计数/行号、08 四条边界、失败轮、缺陷、约束偏差）
- 本目录所有 PNG 截图**未经人工目视核对**，仅为 Bot 走查时的页面快照留证。

## 1. 快速读法

| 要看的结论 | 先打开 |
|---|---|
| 总结论、逐组通过/阻断、08 边界 | `README.md` §2、§7、§10 |
| 每条判据是否有证据、未覆盖项 | `SELF-CHECK.md` |
| 机器可读计数与分组摘要 | `SUMMARY.json` |
| 失败/阻断轮清单 | `FAILED-ATTEMPTS.md`（同 `README.md` §9） |
| token/签名/明文凭据扫描 | `SECRET-SCAN.txt` |
| 全目录完整性校验 | `SHA256SUMS.txt` + `SHA256SUMS.verify.json` |
| H5/MP 各组请求数、host:port 分布 | `request-hostport-stats.json`、`README.md` §5/§12 |
| 07 推荐卡 5 卡 25 理由 | `h5/attempt9/07-assistant/chat-response.redacted.json`、`h5/attempt9/h5-walk.json`（`groups.07-assistant`）、`mp-walk.json`（`assistant07`）、`07-assistant/dom-recommend.json` |
| 08 H5 页面链路 | `08/h5/requests.json`、`08/h5/submit-round/requests.json`、`08/h5/ocr-task-9846.json`、`08/h5/ocr-result-9846.html/.json/.png` |
| 08 专项（判别证据、迁移、缺陷、四条边界） | `08/README.md` |
| 08 容器/宿主判别 | `08/aicore-container-requests-08.txt`、`08/aicore-container.log`、`08/host-aicore-window-20261221.json`、`08/host-aicore-final-check-20261221.json` |
| 环境前后快照 | `env/env-before.txt/.json`、`env/env-after.txt/.json`、`env/compose-ps-before.txt`、`env/compose-ps-after.txt` |
| 演示登录 3 账号 | `env/demo-login/run2.txt`、`env/demo-login/demo-login.json`、`env/demo-login/requests-redacted.json`、`env/demo-login/frontend-entry-scan.json` |
| 缺陷日志 | `defects/` |
| 脚本归档 | `scripts-archive/`（11 个文件）、`README.md` §13 |

## 2. 目录结构

```
C/
├── README.md                    主报告（14 章）
├── INDEX.md                     本索引
├── SELF-CHECK.md                派单逐条自检
├── SUMMARY.json                 机器可读摘要
├── FAILED-ATTEMPTS.md           失败/阻断轮清单
├── SECRET-SCAN.txt              密钥/明文扫描命令与真实输出
├── SHA256SUMS.txt               全目录 SHA-256 清单
├── SHA256SUMS.verify.json       清单自校验结果
├── REDACTIONS.md                脱敏记录
├── request-hostport-stats.json  593 条捕获 URL 的 host:port 统计
├── cdp-lib.mjs                  CDP 连接/抓取小库
├── mp-walk.json                 MP 01–07 走查结构化结果
├── 01-login/ … 07-assistant/    MP 逐组请求/DOM 回读（18081）
├── 08/                          08 证照上传/OCR：h5/、mp/、容器与宿主日志
│   ├── h5/                      H5 08 页面链路（login-ok、submit-round、ocr-result-9846.*、失败 attempt）
│   └── mp/                      MP 08 尝试与失败（无成功轮）
├── defects/                     缺陷日志（cred AES、trade 表缺失、gateway 504）
├── env/                         环境前后快照、Chrome/DevTools 关闭、demo 登录
├── h5/                          H5 走查脚本、attempt1–9、capture-failures、验证码读取工具
├── mp/                          MP 走查脚本、attempt0–3、验证码图/ASCII
├── resume-r1/ r2/ r3/           H5 续轮（复用登录态）
├── resume-mp-04/ 04b/           MP 04 续轮（chat 200、submit 500）
├── scripts-archive/             08 临时脚本与读图工具归档（11 文件）
├── shots/                       走查截图 31 张（MP 15 + 08-H5 11 + W160-MP 5）；全目录 PNG 158 张
└── test-input/                  08 带 aicore_redactions 声明的测试图（1 张）
```

说明：`walk/` 根目录另有已取消的 W158 准备文件（`PAUSED-W158-NOTE.md`、`cdp-lib.mjs`），不在本目录 `C/` 内，未与本次证据混放。

## 3. 逐目录说明

- **`README.md`**：主报告。§2 逐组结论表，§3 时间线，§4 环境前后，§5 H5 逐组请求计数/关键行号，§6 07 推荐卡，§7 08 链路/容器命中/宿主 0 新增/选项 A 偏差/四条边界/MP 08 阻断，§8 demo 登录，§9 失败轮，§10 缺陷 D1–D4，§11 约束与未覆盖，§12 host:port 统计，§13 脱敏/扫描/清单，§14 索引。
- **`SELF-CHECK.md`**：W160 派单（含 08 PM 6 条）逐条自检与 §七 最终校验实测。
- **`REDACTIONS.md`**：脱敏口径与位置（`[REDACTED:length=N]`、`[REDACTED:signature]`、`Authorization`/token/签名/密码字段），脱敏在清单生成之前完成。
- **`request-hostport-stats.json`**：从页面/automator 捕获的 593 个 URL 字段统计 host:port：`127.0.0.1:18081`×530、`127.0.0.1:15173`×61、`127.0.0.1:5173`×2（两条为 env 的 5173 前端入口扫描，非走查请求）、`8081`/`8083`/`18083`=0；分组 env-demo-login 24、h5-01-07 341、h5-08 126、mp-01-07 86、mp-08 16；剔除 env 入口扫描后走查请求 569。
- **`cdp-lib.mjs`**：CDP 连接、请求/DOM/截图采集小库（仅归档，不参与业务）。
- **`mp-walk.json`**：MP 01–07 结构化结果；`lines` 记录步骤名 `01-login`…`07-assistant`，`errors[0].line=04-order`，`orderDetailSkipped=true`，`assistant07.recommendationsCount=5`、`totalReasons=25`、`cardCount=5`、`firstItem.itemId=item_food_soy_010`，`testAnswerCalls=0`，`consoleErrors` 见文件。
- **`01-login/`**：MP 01 登录。`requests-MP.json` 5 条（200×4、500×1）、`requests-MP-capture.json` 6 条（200×3、401×3，取图阶段未登录）、`dom-MP-login-success.txt`。
- **`02-home/`**：MP 02 首页 3 条 200、DOM 回读 `dom-MP-home.txt`。
- **`03-shop-profile/`**：MP 03 一店一档请求 2 条（200/500）、`dom-MP-03` 页面回读（详情 500 阻断）。
- **`04-order/`**：MP 04 下单 7 条（200×6、504×1）；`dom-MP-04-order-error.txt` 记录「未解析到订单号」，`orderDetailSkipped=true`（无订单号可进详情）。
- **`05-orders-rankings/`**：MP 05 红黑榜/订单 2 条 200、`flow-meta-MP.json`、DOM 回读。
- **`06-mine/`**：MP 06 我的 3 条（500×1、200×2）、`dom-MP-mine.txt`。
- **`07-assistant/`**：MP 07 AI 助手 6 条均 200；`chat-response.redacted.json`、`dom-MP-assistant-welcome.txt`、`dom-MP-assistant-reply.txt`、`dom-recommend.json`（5 卡 25 理由回读）。
- **`08/`**：08 证照上传/OCR。详细结论、判别证据、迁移与缺陷见 `08/README.md`，文件说明见下节。
- **`defects/`**：`cred-aes-20261221T0654-0657.log`、`...T0658-0700.log`（各 25,799B，cred/merchants/m_2001 500 AES 解密失败）；`trade-order-table-missing-...T0831.log`（12,361B）、`...T0841.log`（12,190B，trade 订单表缺失）；`gateway-504-...T0831.log`（174B，1 行 08:31:45.110Z 路由超时）；`gateway-504-...T0841.log`（0B 空文件，如实保留）。
- **`env/`**：`env-before.txt/.json`（12 容器 healthy、15173/18081 可达、5173 交付 sha、宿主 9 服务与 H5 PID）、`env-after.txt/.json`（compose 0、15173/18081 fetch failed、5173 同 sha PID 1436、宿主 9 服务 PID 不变、HEAD、porcelain 计数）、`compose-ps-before.txt/after.txt`、`chrome-cdp-started.txt`、`devtools-closed.txt`、`snapshot.mjs`、`demo-login.mjs`（经网关 demo-login 脚本）、`demo-login/`（`demo-login.json`、`demo-login.txt`、`run2.txt`、`requests-redacted.json`、`frontend-entry-scan.json`、`attempt1-script-mkdir-error.txt`）。
- **`h5/`**：走查脚本 `01-capture.mjs`、`02-walk.mjs`、`03-resume.mjs`、`08-capture.mjs`、`08-walk.mjs`、`captcha-ascii.py`；`attempt1`–`attempt9` 各轮原始产物（登录失败轮、验证码图/ASCII、`h5-walk.json`、`h5-requests-all.json`、网关日志、截图）；`capture-failures/`（5 次取图超时/成功日志）。
- **`mp/`**：脚本 `01-capture-login.mjs`、`02-walk.mjs`、`03-resume-04.mjs`、`04-resume.mjs`；`attempt0-fail`–`attempt3-fail` 失败轮；`01-capture.json/txt`、验证码图/ASCII、`mp-login-page.txt`。
- **`resume-r1/`**：H5 续轮 r1（13 条请求，写盘 ENOENT 导致 02/03/05/06/07 未留盘，如实保留）。
- **`resume-r2/`、`resume-r3/`**：H5 续轮（各 16 条）；02、03、05-rankings、06、07 产物与截图；07 带 `chat-response.redacted.json`。
- **`resume-mp-04/`**：MP 04 续轮 `meta.json`、`requests-MP-submit.json`（1 条 POST /assist/chat 200）、`dom-MP-04-order-submit-result.txt`。
- **`resume-mp-04b/`**：MP 04 再续轮 `requests-04-submit.json`（POST /trade/orders 500）、`dom-04-submit.txt`（页面显示「模拟支付内部错误 / 结果未知…重新提交」）。
- **`scripts-archive/`**：08 临时脚本与读图工具归档，`README.md` 说明来源与用途。
- **`shots/`**：走查截图 31 张，全部未经人工目视核对；其余组/轮次截图分布在 `h5/`、`mp/`、`resume-*/`、`08/` 与 `test-input/`，全目录 PNG 共 158 张（分布见 §5）。
- **`test-input/`**：`aicore-declared-20x20.png`（143B，带 `aicore_redactions` 声明的测试 PNG）。

### 3.1 `08/` 子目录

- `08/aicore-container.log`：容器 aicore 日志（962,371B，down 前从容器导出）；`aicore-container-requests-08.txt`：抽出的相关请求行（含行号）。
- `08/container-inspect.json`：aicore 容器 inspect（镜像/启动时间/环境变量，token 已脱敏）。
- `08/window-start.txt`：走查窗口起点（09:03:07Z）；`host-aicore-window-20261221.json`：宿主 aicore 窗口前后计数（lines 1560、mock-oss 3、ocr 2、uploads 7）；`host-aicore-final-check-20261221.json`：10:23:30Z 终扫（windowNewLines=0、windowNewPostMockOss=0、windowNewPostOcrExact=0）。
- `08/h5/`：H5 08 页面链路 — `a-real-login/`（页面真实登录尝试，最终 `login-result.json`）、`login-ok/`（08 上传轮会话：`result.json`、`summary.json`、`requests.json`、页面 DOM）、`submit-round/`（选证照类型 + 提交 OCR + 轮询）、`attempt1-token-inject-role-missing/`（注入 token 但缺 role 的失败轮）、`attempt2-wrong-captcha/`（验证码错误轮）、`requests.json`（13 条捕获，含 uploads/mock-oss/OCR 202）、`result.json`、`summary.json`、`ocr-task-9846.json`、`ocr-result-9846.json/.html/.png`、`me.json`、`my-page.json/png`、各 `*-dom.html/.txt`、`console.json`、`run*.log`。
- `08/mp/`：MP 08 尝试 — `01-capture-failure.json/.txt`、`attempt1-fail/`、`attempt2-fail/`（两次页面验证码获取/登录失败，含截图、取图与请求转储），无成功轮；失败截图在 `shots/W160-MP-08-*`、`W160-MP-90-*`。

## 4. 关键结论与证据对照

| 组 | H5 结论 | H5 证据 | MP 结论 | MP 证据 |
|---|---|---|---|---|
| 01 登录 | 通过 | `h5/attempt9/h5-walk.json` `groups.01-login`；`h5/attempt9/01-login/`；`env/demo-login/`（3 账号 API） | 通过（页面验证码） | `mp/01-capture.json`、`mp/attempt1/`、`01-login/requests-MP.json` |
| 02 首页 | 通过 | `h5/attempt9/02-home/`、`groups.02-home`（3 条 200） | 通过 | `02-home/requests-MP.json`（3×200） |
| 03 一店一档 | 阻断（500/504/AES） | `h5/attempt9/03-shop-profile/shops-list-dom.txt`、`defects/cred-aes-*` | 阻断（列表 200、详情 m_2001 500） | `03-shop-profile/requests-MP.json` |
| 04 下单 | 阻断（提交按钮未出现/504） | `h5/attempt9/shots/W156-H5-90-blocked-04-order-order.png`、`h5-walk.json` | 阻断（未解析到订单号，无订单） | `mp-walk.json.errors[0]`、`04-order/`、`resume-mp-04/`、`resume-mp-04b/` |
| 05 红黑榜/订单 | 红黑榜通过；订单阻断 | `groups.05-rankings`（共 2 条）、`05-orders-rankings` | 页面可走；订单空态（受 04 未下单影响） | `05-orders-rankings/` |
| 06 我的 | 阻断/受限（cred 500、wallet 504） | `h5/attempt9/06-mine/`、`resume-r2/06-mine/`、`defects/cred-aes-*` | 页面可走但受限（score/mine 500、wallet 200） | `06-mine/requests-MP.json`、`dom-MP-mine.txt` |
| 07 AI 助手 | 通过 | `h5/attempt9/07-assistant/`、`groups.07-assistant`（5 卡 25 理由） | 通过 | `mp-walk.json.assistant07`、`07-assistant/` |
| 08 证照/OCR | mock 链路闭环可走通（M1 口径）+ 四条边界 | `08/README.md`、`08/h5/`、`08/aicore-container-requests-08.txt` | **阻断**（页面验证码获取/登录未成功，无成功轮） | `08/mp/`、`mp-walk.json`（无 08 行）、`shots/W160-MP-90-capture-failed.png` |

## 5. 截图清单（`shots/` 31 张，均未经人工目视核对）

`shots/` 内 31 张截图如下；全部截图（含各组/轮次目录）**未经人工目视核对**。全目录 PNG 共 158 张，分布：`08/` 31、`h5/` 47、`mp/` 14、`resume-r1/` 12、`resume-r2/` 11、`resume-r3/` 11、`shots/` 31、`test-input/` 1。

| 文件 |
|---|
| `shots/W156-MP-01-login-captcha.png` |
| `shots/W156-MP-02-login-filled.png` |
| `shots/W156-MP-03-login-success.png` |
| `shots/W156-MP-04-home.png` |
| `shots/W156-MP-05-shops-list.png` |
| `shots/W156-MP-06-shop-profile.png` |
| `shots/W156-MP-07-item-detail.png` |
| `shots/W156-MP-08-order-confirm-empty.png` |
| `shots/W156-MP-09-order-confirm-filled.png` |
| `shots/W156-MP-10-order-submit-result.png` |
| `shots/W156-MP-12-orders-list.png` |
| `shots/W156-MP-15-rankings.png` |
| `shots/W156-MP-16-mine.png` |
| `shots/W156-MP-17-assistant-welcome.png` |
| `shots/W156-MP-18-assistant-reply.png` |
| `shots/W160-08-H5-01-before-inject.png` |
| `shots/W160-08-H5-01-login-filled.png` |
| `shots/W160-08-H5-02-home.png` |
| `shots/W160-08-H5-02-login-landed.png` |
| `shots/W160-08-H5-03-home.png` |
| `shots/W160-08-H5-03-mine.png` |
| `shots/W160-08-H5-04-mine.png` |
| `shots/W160-08-H5-05-ocr-before-upload.png` |
| `shots/W160-08-H5-06-ocr-after-upload-attempt.png` |
| `shots/W160-08-H5-07-ocr-before-submit.png` |
| `shots/W160-08-H5-08-ocr-result.png` |
| `shots/W160-MP-04b-submit-result.png` |
| `shots/W160-MP-08-01-login-captcha.png` |
| `shots/W160-MP-08-02-login-filled.png` |
| `shots/W160-MP-90-capture-failed.png` |
| `shots/W160-MP-90-walk-failed.png` |

另各 `h5/attempt*/shots/`、`mp/attempt*/shots/`、`resume-*/shots/`、`08/**/shots/` 下的轮次截图见第 7 节全量清单。

## 6. 脚本归档（`scripts-archive/`，11 个文件）

| 文件 |
|---|
| `scripts-archive/08-captcha-ascii.mjs` |
| `scripts-archive/08-h5-submit.mjs` |
| `scripts-archive/08-login-capture.mjs` |
| `scripts-archive/08-merchant-login.mjs` |
| `scripts-archive/08-result-capture.mjs` |
| `scripts-archive/08-submit.mjs` |
| `scripts-archive/GlyphMatch.java` |
| `scripts-archive/README.md` |
| `scripts-archive/captcha-match.py` |
| `scripts-archive/mp-08-capture.mjs` |
| `scripts-archive/mp-08-walk.mjs` |

## 7. 全量文件清单（INDEX 生成时快照）

C/ 共 **491** 个文件（含本 `INDEX.md` 与 `SHA256SUMS.txt`、`SHA256SUMS.verify.json`）。下表列出 **488** 个文件、合计 **22,925,471** 字节（不含本 INDEX 与两份 SHA 文件；`SHA256SUMS.txt` 覆盖 489 个，含 INDEX，不含两份 SHA 文件）。路径相对于 `C/`，按路径排序；字节为文件原始大小。

| 字节 | 路径 |
|---:|---|
| 417 | `01-login/dom-MP-login-success.txt` |
| 16,285 | `01-login/requests-MP-capture.json` |
| 7,782 | `01-login/requests-MP.json` |
| 2,985 | `02-home/dom-MP-home.txt` |
| 17,111 | `02-home/requests-MP.json` |
| 85 | `03-shop-profile/dom-MP-shop-profile.txt` |
| 477 | `03-shop-profile/dom-MP-shops-list.txt` |
| 5,907 | `03-shop-profile/requests-MP.json` |
| 478 | `04-order/dom-MP-04-order-error.txt` |
| 319 | `04-order/dom-MP-item-detail.txt` |
| 382 | `04-order/dom-MP-order-confirm-empty.txt` |
| 382 | `04-order/dom-MP-order-confirm-filled.txt` |
| 12,808 | `04-order/requests-MP.json` |
| 241 | `05-orders-rankings/dom-MP-orders-list.txt` |
| 351 | `05-orders-rankings/dom-MP-rankings.txt` |
| 128 | `05-orders-rankings/flow-meta-MP.json` |
| 4,453 | `05-orders-rankings/requests-MP.json` |
| 417 | `06-mine/dom-MP-mine.txt` |
| 3,778 | `06-mine/requests-MP.json` |
| 4,329 | `07-assistant/chat-response.redacted.json` |
| 1,437 | `07-assistant/dom-MP-assistant-reply.txt` |
| 224 | `07-assistant/dom-MP-assistant-welcome.txt` |
| 2,065 | `07-assistant/dom-recommend.json` |
| 30,814 | `07-assistant/requests-MP.json` |
| 10,833 | `08/README.md` |
| 2,523 | `08/aicore-container-requests-08.txt` |
| 962,371 | `08/aicore-container.log` |
| 1,947 | `08/container-inspect.json` |
| 22,192 | `08/h5/a-real-login/after-login.png` |
| 2,062 | `08/h5/a-real-login/captcha-ascii.txt` |
| 1,478 | `08/h5/a-real-login/captcha-zoom.png` |
| 3,396 | `08/h5/a-real-login/captcha.original.png` |
| 1,999 | `08/h5/a-real-login/captcha2-ascii.txt` |
| 32,873 | `08/h5/a-real-login/captcha2-zoom.png` |
| 3,550 | `08/h5/a-real-login/captcha2.original.png` |
| 1,478 | `08/h5/a-real-login/captcha3-zoom.png` |
| 3,255 | `08/h5/a-real-login/captcha3.original.png` |
| 7,781 | `08/h5/a-real-login/capture-phase.json` |
| 32,418 | `08/h5/a-real-login/login-filled.png` |
| 43,664 | `08/h5/a-real-login/login-page-2.png` |
| 14,002 | `08/h5/a-real-login/login-page-3.png` |
| 25,206 | `08/h5/a-real-login/login-page.png` |
| 1,929 | `08/h5/a-real-login/login-result.json` |
| 995 | `08/h5/a-real-login/refresh-capture.json` |
| 630 | `08/h5/a-real-login/refresh3.json` |
| 3,669 | `08/h5/a-real-login/submit-result.json` |
| 19,506 | `08/h5/attempt1-token-inject-role-missing/W160-08-H5-01-before-inject.png` |
| 22,039 | `08/h5/attempt1-token-inject-role-missing/W160-08-H5-02-home.png` |
| 31,131 | `08/h5/attempt1-token-inject-role-missing/W160-08-H5-03-mine.png` |
| 697 | `08/h5/attempt1-token-inject-role-missing/console.json` |
| 597,901 | `08/h5/attempt1-token-inject-role-missing/home-dom.html` |
| 3,126 | `08/h5/attempt1-token-inject-role-missing/home-dom.txt` |
| 486 | `08/h5/attempt1-token-inject-role-missing/mine-dom.txt` |
| 48,543 | `08/h5/attempt1-token-inject-role-missing/requests.json` |
| 7,032 | `08/h5/attempt1-token-inject-role-missing/result.json` |
| 1,097 | `08/h5/attempt1-token-inject-role-missing/run.log` |
| 2,391 | `08/h5/attempt2-wrong-captcha/captcha-ascii.txt` |
| 155 | `08/h5/attempt2-wrong-captcha/captcha-page.txt` |
| 3,491 | `08/h5/attempt2-wrong-captcha/captcha.png` |
| 914 | `08/h5/attempt2-wrong-captcha/capture-meta.json` |
| 408 | `08/h5/attempt2-wrong-captcha/capture-run.log` |
| 44 | `08/h5/attempt2-wrong-captcha/console.json` |
| 1,750 | `08/h5/attempt2-wrong-captcha/requests.json` |
| 3,082 | `08/h5/attempt2-wrong-captcha/result.json` |
| 255 | `08/h5/attempt2-wrong-captcha/run2.log` |
| 36,502 | `08/h5/attempt2-wrong-captcha/shots/W160-08-H5-01-login-filled.png` |
| 2,394 | `08/h5/captcha-ascii.txt` |
| 2,403 | `08/h5/captcha-derot.txt` |
| 155 | `08/h5/captcha-page.txt` |
| 3,701 | `08/h5/captcha.png` |
| 914 | `08/h5/capture-meta.json` |
| 408 | `08/h5/capture-run.log` |
| 279 | `08/h5/console.json` |
| 600,193 | `08/h5/home-dom.html` |
| 3,126 | `08/h5/home-dom.txt` |
| 2,394 | `08/h5/login-ok/captcha-ascii.txt` |
| 2,403 | `08/h5/login-ok/captcha-derot.txt` |
| 155 | `08/h5/login-ok/captcha-page.txt` |
| 3,701 | `08/h5/login-ok/captcha.png` |
| 914 | `08/h5/login-ok/capture-meta.json` |
| 408 | `08/h5/login-ok/capture-run.log` |
| 279 | `08/h5/login-ok/console.json` |
| 600,193 | `08/h5/login-ok/home-dom.html` |
| 3,126 | `08/h5/login-ok/home-dom.txt` |
| 558 | `08/h5/login-ok/mine-dom.txt` |
| 585,107 | `08/h5/login-ok/ocr-after-upload-dom.html` |
| 304 | `08/h5/login-ok/ocr-after-upload-dom.txt` |
| 584,971 | `08/h5/login-ok/ocr-before-dom.html` |
| 297 | `08/h5/login-ok/ocr-before-dom.txt` |
| 26,998 | `08/h5/login-ok/requests.json` |
| 16,327 | `08/h5/login-ok/result.json` |
| 2,842 | `08/h5/login-ok/run3.log` |
| 19,506 | `08/h5/login-ok/shots/W160-08-H5-01-before-inject.png` |
| 34,336 | `08/h5/login-ok/shots/W160-08-H5-01-login-filled.png` |
| 22,039 | `08/h5/login-ok/shots/W160-08-H5-02-home.png` |
| 22,039 | `08/h5/login-ok/shots/W160-08-H5-02-login-landed.png` |
| 22,039 | `08/h5/login-ok/shots/W160-08-H5-03-home.png` |
| 31,131 | `08/h5/login-ok/shots/W160-08-H5-03-mine.png` |
| 37,219 | `08/h5/login-ok/shots/W160-08-H5-04-mine.png` |
| 36,973 | `08/h5/login-ok/shots/W160-08-H5-05-ocr-before-upload.png` |
| 39,966 | `08/h5/login-ok/shots/W160-08-H5-06-ocr-after-upload-attempt.png` |
| 2,842 | `08/h5/login-ok/summary.json` |
| 596 | `08/h5/me.json` |
| 558 | `08/h5/mine-dom.txt` |
| 2,782 | `08/h5/my-page.json` |
| 22,117 | `08/h5/my-page.png` |
| 447 | `08/h5/nav-my-candidates.json` |
| 585,107 | `08/h5/ocr-after-upload-dom.html` |
| 304 | `08/h5/ocr-after-upload-dom.txt` |
| 584,971 | `08/h5/ocr-before-dom.html` |
| 297 | `08/h5/ocr-before-dom.txt` |
| 588,063 | `08/h5/ocr-result-9846.html` |
| 2,563 | `08/h5/ocr-result-9846.json` |
| 38,042 | `08/h5/ocr-result-9846.png` |
| 1,835 | `08/h5/ocr-task-9846.json` |
| 26,998 | `08/h5/requests.json` |
| 16,327 | `08/h5/result.json` |
| 1,097 | `08/h5/run.log` |
| 255 | `08/h5/run2.log` |
| 2,842 | `08/h5/run3.log` |
| 588,063 | `08/h5/submit-round/after-submit-dom.html` |
| 685 | `08/h5/submit-round/after-submit-dom.txt` |
| 585,107 | `08/h5/submit-round/before-dom.html` |
| 304 | `08/h5/submit-round/before-dom.txt` |
| 44 | `08/h5/submit-round/console.json` |
| 7,382 | `08/h5/submit-round/requests.json` |
| 4,557 | `08/h5/submit-round/summary.json` |
| 2,842 | `08/h5/summary.json` |
| 884 | `08/host-aicore-final-check-20261221.json` |
| 2,431 | `08/host-aicore-window-20261221.json` |
| 1,370 | `08/mp/01-capture-failure.json` |
| 154 | `08/mp/01-capture-failure.txt` |
| 16,241 | `08/mp/attempt1-fail/01-capture.json` |
| 992 | `08/mp/attempt1-fail/01-capture.txt` |
| 2,430 | `08/mp/attempt1-fail/mp-captcha-ascii.txt` |
| 3,486 | `08/mp/attempt1-fail/mp-captcha.original.png` |
| 92 | `08/mp/attempt1-fail/mp-login-page.txt` |
| 2,872 | `08/mp/attempt1-fail/walk-failure.json` |
| 155 | `08/mp/attempt1-fail/walk-failure.txt` |
| 17,081 | `08/mp/attempt2-fail/01-capture.json` |
| 992 | `08/mp/attempt2-fail/01-capture.txt` |
| 5,509 | `08/mp/attempt2-fail/login-request-dump.txt` |
| 2,261 | `08/mp/attempt2-fail/mp-captcha-ascii.txt` |
| 3,393 | `08/mp/attempt2-fail/mp-captcha.original.png` |
| 92 | `08/mp/attempt2-fail/mp-login-page.txt` |
| 222 | `08/mp/attempt2-fail/walk-attempt.log` |
| 2,872 | `08/mp/attempt2-fail/walk-failure.json` |
| 155 | `08/mp/attempt2-fail/walk-failure.txt` |
| 238 | `08/window-start.txt` |
| 5,971 | `FAILED-ATTEMPTS.md` |
| 42,318 | `README.md` |
| 1,478 | `REDACTIONS.md` |
| 3,268 | `SECRET-SCAN.txt` |
| 18,795 | `SELF-CHECK.md` |
| 8,320 | `SUMMARY.json` |
| 4,776 | `cdp-lib.mjs` |
| 25,799 | `defects/cred-aes-20261221T0654-0657.log` |
| 25,799 | `defects/cred-aes-20261221T0658-0700.log` |
| 174 | `defects/gateway-504-20261221T0831.log` |
| 0 | `defects/gateway-504-20261221T0841.log` |
| 12,361 | `defects/trade-order-table-missing-20261221T0831.log` |
| 12,190 | `defects/trade-order-table-missing-20261221T0841.log` |
| 1,134 | `env/chrome-cdp-started.txt` |
| 66 | `env/compose-ps-after.txt` |
| 2,054 | `env/compose-ps-before.txt` |
| 11,249 | `env/demo-login.mjs` |
| 699 | `env/demo-login/attempt1-script-mkdir-error.txt` |
| 9,077 | `env/demo-login/demo-login.json` |
| 3,044 | `env/demo-login/demo-login.txt` |
| 421 | `env/demo-login/frontend-entry-scan.json` |
| 2,687 | `env/demo-login/requests-redacted.json` |
| 3,044 | `env/demo-login/run2.txt` |
| 557 | `env/devtools-closed.txt` |
| 11,359 | `env/env-after.json` |
| 3,691 | `env/env-after.txt` |
| 12,878 | `env/env-before.json` |
| 4,386 | `env/env-before.txt` |
| 10,333 | `env/snapshot.mjs` |
| 7,721 | `h5/01-capture.mjs` |
| 29,944 | `h5/02-walk.mjs` |
| 28,479 | `h5/03-resume.mjs` |
| 4,211 | `h5/08-capture.mjs` |
| 25,964 | `h5/08-walk.mjs` |
| 626 | `h5/attempt1/01-capture.log` |
| 1,052 | `h5/attempt1/README.txt` |
| 4,637 | `h5/attempt1/captcha-probe-504-1.json` |
| 919 | `h5/attempt2/02-walk.log` |
| 1,384 | `h5/attempt2/README.txt` |
| 64,335 | `h5/attempt2/W156-H5-03-login-filled.png` |
| 78,624 | `h5/attempt2/W156-H5-90-login-not-landed.png` |
| 2,511 | `h5/attempt2/captcha-01-ascii.txt` |
| 3,384 | `h5/attempt2/captcha-01.original.png` |
| 8,924 | `h5/attempt2/captcha-phase.json` |
| 747 | `h5/attempt3/gateway.log` |
| 747 | `h5/attempt4/gateway.log` |
| 73,235 | `h5/attempt5/W156-H5-90-login-not-landed.png` |
| 229 | `h5/attempt5/gateway.log` |
| 7,403 | `h5/attempt6/01-login/requests-H5-captcha.json` |
| 9,759 | `h5/attempt6/01-login/requests-H5.json` |
| 69,102 | `h5/attempt6/W156-H5-01-login-captcha.png` |
| 86,351 | `h5/attempt6/W156-H5-02-captcha-zoom.png` |
| 62,918 | `h5/attempt6/W156-H5-03-login-filled.png` |
| 52,287 | `h5/attempt6/W156-H5-04-home.png` |
| 44,653 | `h5/attempt6/W156-H5-15-mine.png` |
| 45,101 | `h5/attempt6/W156-H5-16-assistant-welcome.png` |
| 48,435 | `h5/attempt6/W156-H5-17-assistant-input.png` |
| 65,206 | `h5/attempt6/W156-H5-18-assistant-reply.png` |
| 49,453 | `h5/attempt6/W156-H5-90-blocked-03-shop-profile-shop-profile.png` |
| 39,306 | `h5/attempt6/W156-H5-90-blocked-04-order-order.png` |
| 68,515 | `h5/attempt6/W156-H5-90-blocked-05-orders-rankings-orders.png` |
| 64,361 | `h5/attempt6/W156-H5-90-blocked-05-orders-rankings-rankings.png` |
| 2,393 | `h5/attempt6/captcha-01-ascii.txt` |
| 3,366 | `h5/attempt6/captcha-01.original.png` |
| 153 | `h5/attempt6/captcha-page.txt` |
| 9,768 | `h5/attempt6/captcha-phase.json` |
| 3,191 | `h5/attempt6/gateway.log` |
| 56,502 | `h5/attempt6/h5-requests-all.json` |
| 14,497 | `h5/attempt6/h5-walk.json` |
| 2,795 | `h5/attempt6/summary.json` |
| 1,057 | `h5/attempt6/walk-stdout.log` |
| 2,393 | `h5/attempt7/captcha-01-ascii-STALE-attempt6.txt` |
| 3,418 | `h5/attempt7/captcha-01.original.png` |
| 12,722 | `h5/attempt7/captcha-phase.json` |
| 1,119 | `h5/attempt7/capture-stdout.log` |
| 573 | `h5/attempt7/gateway.log` |
| 11,921 | `h5/attempt7/h5-requests-all.json` |
| 2,668 | `h5/attempt7/h5-walk.json` |
| 690 | `h5/attempt7/walk-stdout.log` |
| 6,511 | `h5/attempt8/01-login/requests-H5-captcha.json` |
| 6,758 | `h5/attempt8/01-login/requests-H5.json` |
| 597,904 | `h5/attempt8/02-home/dom.html` |
| 3,129 | `h5/attempt8/02-home/dom.txt` |
| 10,605 | `h5/attempt8/02-home/requests-H5.json` |
| 439 | `h5/attempt8/05-orders-rankings/rankings-dom.txt` |
| 1,980 | `h5/attempt8/05-orders-rankings/requests-H5.json` |
| 587,672 | `h5/attempt8/06-mine/mine-dom.html` |
| 571 | `h5/attempt8/06-mine/mine-dom.txt` |
| 4,295 | `h5/attempt8/06-mine/requests-H5.json` |
| 591,233 | `h5/attempt8/07-assistant/assistant-reply-dom.html` |
| 1,508 | `h5/attempt8/07-assistant/assistant-reply-dom.txt` |
| 255 | `h5/attempt8/07-assistant/assistant-welcome-dom.txt` |
| 4,329 | `h5/attempt8/07-assistant/chat-response.redacted.json` |
| 17,385 | `h5/attempt8/07-assistant/requests-H5.json` |
| 3,729 | `h5/attempt8/captcha-01.original.png` |
| 153 | `h5/attempt8/captcha-page.txt` |
| 9,130 | `h5/attempt8/captcha-phase.json` |
| 1,119 | `h5/attempt8/capture-stdout.log` |
| 1,965 | `h5/attempt8/gateway.log` |
| 56,210 | `h5/attempt8/h5-requests-all.json` |
| 17,529 | `h5/attempt8/h5-walk.json` |
| 71,541 | `h5/attempt8/shots/W156-H5-01-login-captcha.png` |
| 97,476 | `h5/attempt8/shots/W156-H5-02-captcha-zoom.png` |
| 65,135 | `h5/attempt8/shots/W156-H5-03-login-filled.png` |
| 69,622 | `h5/attempt8/shots/W156-H5-04-home.png` |
| 77,090 | `h5/attempt8/shots/W156-H5-07-rankings.png` |
| 54,273 | `h5/attempt8/shots/W156-H5-15-mine.png` |
| 60,504 | `h5/attempt8/shots/W156-H5-16-assistant-welcome.png` |
| 64,074 | `h5/attempt8/shots/W156-H5-17-assistant-input.png` |
| 129,541 | `h5/attempt8/shots/W156-H5-18-assistant-reply.png` |
| 49,453 | `h5/attempt8/shots/W156-H5-90-blocked-03-shop-profile-shop-profile.png` |
| 39,306 | `h5/attempt8/shots/W156-H5-90-blocked-04-order-order.png` |
| 67,504 | `h5/attempt8/shots/W156-H5-90-blocked-05-orders-rankings-orders.png` |
| 873 | `h5/attempt8/walk-stdout.log` |
| 7,326 | `h5/attempt9/01-login/requests-H5-captcha.json` |
| 15,365 | `h5/attempt9/01-login/requests-H5.json` |
| 597,904 | `h5/attempt9/02-home/dom.html` |
| 3,129 | `h5/attempt9/02-home/dom.txt` |
| 10,605 | `h5/attempt9/02-home/requests-H5.json` |
| 635 | `h5/attempt9/03-shop-profile/shops-list-dom.txt` |
| 439 | `h5/attempt9/05-orders-rankings/rankings-dom.txt` |
| 1,980 | `h5/attempt9/05-orders-rankings/requests-H5.json` |
| 587,666 | `h5/attempt9/06-mine/mine-dom.html` |
| 565 | `h5/attempt9/06-mine/mine-dom.txt` |
| 4,343 | `h5/attempt9/06-mine/requests-H5.json` |
| 591,233 | `h5/attempt9/07-assistant/assistant-reply-dom.html` |
| 1,508 | `h5/attempt9/07-assistant/assistant-reply-dom.txt` |
| 255 | `h5/attempt9/07-assistant/assistant-welcome-dom.txt` |
| 4,329 | `h5/attempt9/07-assistant/chat-response.redacted.json` |
| 17,385 | `h5/attempt9/07-assistant/requests-H5.json` |
| 3,825 | `h5/attempt9/captcha-01.original.png` |
| 153 | `h5/attempt9/captcha-page.txt` |
| 9,979 | `h5/attempt9/captcha-phase.json` |
| 1,119 | `h5/attempt9/capture-stdout.log` |
| 3,894 | `h5/attempt9/gateway.log` |
| 69,282 | `h5/attempt9/h5-requests-all.json` |
| 17,524 | `h5/attempt9/h5-walk.json` |
| 71,581 | `h5/attempt9/shots/W156-H5-01-login-captcha.png` |
| 100,285 | `h5/attempt9/shots/W156-H5-02-captcha-zoom.png` |
| 65,123 | `h5/attempt9/shots/W156-H5-03-login-filled.png` |
| 69,622 | `h5/attempt9/shots/W156-H5-04-home.png` |
| 64,994 | `h5/attempt9/shots/W156-H5-05-shops-list.png` |
| 77,090 | `h5/attempt9/shots/W156-H5-07-rankings.png` |
| 54,273 | `h5/attempt9/shots/W156-H5-15-mine.png` |
| 60,504 | `h5/attempt9/shots/W156-H5-16-assistant-welcome.png` |
| 64,074 | `h5/attempt9/shots/W156-H5-17-assistant-input.png` |
| 129,541 | `h5/attempt9/shots/W156-H5-18-assistant-reply.png` |
| 32,587 | `h5/attempt9/shots/W156-H5-90-blocked-03-shop-profile-shop-profile.png` |
| 39,306 | `h5/attempt9/shots/W156-H5-90-blocked-04-order-order.png` |
| 67,504 | `h5/attempt9/shots/W156-H5-90-blocked-05-orders-rankings-orders.png` |
| 64,361 | `h5/attempt9/shots/W156-H5-90-blocked-05-orders-rankings-rankings.png` |
| 78,948 | `h5/attempt9/shots/W156-H5-90-login-not-landed.png` |
| 450 | `h5/attempt9/walk-stdout.log` |
| 1,641 | `h5/captcha-ascii.py` |
| 626 | `h5/capture-failures/05-40-loadtimeout.log` |
| 1,119 | `h5/capture-failures/05-43-success.log` |
| 1,119 | `h5/capture-failures/05-50-success.log` |
| 1,119 | `h5/capture-failures/05-54-success.log` |
| 1,119 | `h5/capture-failures/06-04-success.log` |
| 5,147 | `mp-walk.json` |
| 18,023 | `mp/01-capture-login.mjs` |
| 17,576 | `mp/01-capture.json` |
| 1,112 | `mp/01-capture.txt` |
| 34,834 | `mp/02-walk.mjs` |
| 5,303 | `mp/03-resume-04.mjs` |
| 14,600 | `mp/04-resume.mjs` |
| 3,306 | `mp/attempt0-fail/01-capture-failure.json` |
| 92 | `mp/attempt0-fail/01-capture-failure.txt` |
| 2,402 | `mp/attempt0-fail/mp-01-capture.log` |
| 3,261 | `mp/attempt0-fail/mp-captcha.original.png` |
| 92 | `mp/attempt0-fail/mp-login-page.txt` |
| 16,949 | `mp/attempt1/01-capture.json` |
| 1,113 | `mp/attempt1/01-capture.txt` |
| 625 | `mp/attempt1/capture.log` |
| 3,884 | `mp/attempt1/mp-captcha.original.png` |
| 92 | `mp/attempt1/mp-login-page.txt` |
| 16,431 | `mp/attempt2/01-capture.json` |
| 1,111 | `mp/attempt2/01-capture.txt` |
| 32,600 | `mp/attempt2/W156-MP-01-login-captcha.png` |
| 625 | `mp/attempt2/capture.log` |
| 2,620 | `mp/attempt2/mp-captcha-ascii.txt` |
| 3,429 | `mp/attempt2/mp-captcha.original.png` |
| 92 | `mp/attempt2/mp-login-page.txt` |
| 155 | `mp/attempt3-fail/01-login/dom-MP-01-login-error.txt` |
| 155 | `mp/attempt3-fail/01-login/dom-MP-login-failed.txt` |
| 92 | `mp/attempt3-fail/02-home/dom-MP-home.txt` |
| 4,358 | `mp/attempt3-fail/02-home/requests-MP.json` |
| 92 | `mp/attempt3-fail/03-shop-profile/dom-MP-03-shop-profile-error.txt` |
| 110 | `mp/attempt3-fail/04-order/dom-MP-04-order-error.txt` |
| 110 | `mp/attempt3-fail/04-order/dom-MP-item-detail.txt` |
| 4,167 | `mp/attempt3-fail/04-order/requests-MP.json` |
| 92 | `mp/attempt3-fail/05-orders-rankings/dom-MP-orders-list.txt` |
| 96 | `mp/attempt3-fail/05-orders-rankings/dom-MP-rankings.txt` |
| 128 | `mp/attempt3-fail/05-orders-rankings/flow-meta-MP.json` |
| 4,945 | `mp/attempt3-fail/05-orders-rankings/requests-MP.json` |
| 92 | `mp/attempt3-fail/06-mine/dom-MP-mine.txt` |
| 1,883 | `mp/attempt3-fail/06-mine/requests-MP.json` |
| 92 | `mp/attempt3-fail/07-assistant/dom-MP-07-assistant-error.txt` |
| 17,496 | `mp/attempt3-fail/mp-capture/01-capture.json` |
| 1,112 | `mp/attempt3-fail/mp-capture/01-capture.txt` |
| 625 | `mp/attempt3-fail/mp-capture/mp-01-capture.log` |
| 3,586 | `mp/attempt3-fail/mp-capture/mp-captcha.original.png` |
| 92 | `mp/attempt3-fail/mp-capture/mp-login-page.txt` |
| 7,904 | `mp/attempt3-fail/mp-walk.json` |
| 9,717 | `mp/attempt3-fail/mp-walk.log` |
| 9,717 | `mp/attempt3-fail/mp-walk.stdout.log` |
| 33,079 | `mp/attempt3-fail/shots/W156-MP-01-login-captcha.png` |
| 29,600 | `mp/attempt3-fail/shots/W156-MP-02-login-filled.png` |
| 32,946 | `mp/attempt3-fail/shots/W156-MP-04-home.png` |
| 34,007 | `mp/attempt3-fail/shots/W156-MP-07-item-detail.png` |
| 32,720 | `mp/attempt3-fail/shots/W156-MP-12-orders-list.png` |
| 33,769 | `mp/attempt3-fail/shots/W156-MP-15-rankings.png` |
| 33,202 | `mp/attempt3-fail/shots/W156-MP-16-mine.png` |
| 35,497 | `mp/attempt3-fail/shots/W156-MP-90-login-not-landed.png` |
| 2,620 | `mp/mp-captcha-ascii.txt` |
| 3,707 | `mp/mp-captcha.original.png` |
| 92 | `mp/mp-login-page.txt` |
| 4,561 | `request-hostport-stats.json` |
| 1,437 | `resume-mp-04/dom-MP-04-order-submit-result.txt` |
| 543 | `resume-mp-04/meta.json` |
| 8,054 | `resume-mp-04/requests-MP-submit.json` |
| 469 | `resume-mp-04b/dom-04-submit.txt` |
| 1,858 | `resume-mp-04b/requests-04-submit.json` |
| 27,897 | `resume-r1/h5-requests-all-resume-r1.json` |
| 6,839 | `resume-r1/h5-walk-resume-r1.json` |
| 1,847 | `resume-r1/resume-stdout.log` |
| 69,622 | `resume-r1/shots/W156-H5-04-home.png` |
| 64,994 | `resume-r1/shots/W156-H5-05-shops-list.png` |
| 77,090 | `resume-r1/shots/W156-H5-07-rankings.png` |
| 54,282 | `resume-r1/shots/W156-H5-15-mine.png` |
| 60,504 | `resume-r1/shots/W156-H5-16-assistant-welcome.png` |
| 69,622 | `resume-r1/shots/W156-H5-90-blocked-02-home-home.png` |
| 64,994 | `resume-r1/shots/W156-H5-90-blocked-03-shop-profile-shop-profile.png` |
| 39,306 | `resume-r1/shots/W156-H5-90-blocked-04-order-order.png` |
| 67,504 | `resume-r1/shots/W156-H5-90-blocked-05-orders-rankings-orders.png` |
| 77,090 | `resume-r1/shots/W156-H5-90-blocked-05-orders-rankings-rankings.png` |
| 54,282 | `resume-r1/shots/W156-H5-90-blocked-06-mine-mine.png` |
| 60,504 | `resume-r1/shots/W156-H5-90-blocked-07-assistant-assistant.png` |
| 597,904 | `resume-r2/02-home/dom.html` |
| 3,129 | `resume-r2/02-home/dom.txt` |
| 10,602 | `resume-r2/02-home/requests-H5.json` |
| 635 | `resume-r2/03-shop-profile/shops-list-dom.txt` |
| 343 | `resume-r2/04-order/item-detail-dom.txt` |
| 439 | `resume-r2/05-orders-rankings/rankings-dom.txt` |
| 1,979 | `resume-r2/05-orders-rankings/requests-H5.json` |
| 587,958 | `resume-r2/06-mine/mine-dom.html` |
| 486 | `resume-r2/06-mine/mine-dom.txt` |
| 4,511 | `resume-r2/06-mine/requests-H5.json` |
| 591,233 | `resume-r2/07-assistant/assistant-reply-dom.html` |
| 1,508 | `resume-r2/07-assistant/assistant-reply-dom.txt` |
| 255 | `resume-r2/07-assistant/assistant-welcome-dom.txt` |
| 4,329 | `resume-r2/07-assistant/chat-response.redacted.json` |
| 6,765 | `resume-r2/07-assistant/requests-H5.json` |
| 36,848 | `resume-r2/h5-requests-all-resume-r2.json` |
| 14,272 | `resume-r2/h5-walk-resume-r2.json` |
| 449 | `resume-r2/resume-stdout.log` |
| 69,622 | `resume-r2/shots/W156-H5-04-home.png` |
| 64,994 | `resume-r2/shots/W156-H5-05-shops-list.png` |
| 77,090 | `resume-r2/shots/W156-H5-07-rankings.png` |
| 64,741 | `resume-r2/shots/W156-H5-08-item-detail.png` |
| 54,289 | `resume-r2/shots/W156-H5-15-mine.png` |
| 60,504 | `resume-r2/shots/W156-H5-16-assistant-welcome.png` |
| 64,074 | `resume-r2/shots/W156-H5-17-assistant-input.png` |
| 129,541 | `resume-r2/shots/W156-H5-18-assistant-reply.png` |
| 31,378 | `resume-r2/shots/W156-H5-90-blocked-03-shop-profile-shop-profile.png` |
| 37,813 | `resume-r2/shots/W156-H5-90-blocked-04-order-order.png` |
| 67,504 | `resume-r2/shots/W156-H5-90-blocked-05-orders-rankings-orders.png` |
| 597,904 | `resume-r3/02-home/dom.html` |
| 3,129 | `resume-r3/02-home/dom.txt` |
| 10,602 | `resume-r3/02-home/requests-H5.json` |
| 635 | `resume-r3/03-shop-profile/shops-list-dom.txt` |
| 350 | `resume-r3/04-order/item-detail-dom.txt` |
| 439 | `resume-r3/05-orders-rankings/rankings-dom.txt` |
| 1,979 | `resume-r3/05-orders-rankings/requests-H5.json` |
| 587,666 | `resume-r3/06-mine/mine-dom.html` |
| 565 | `resume-r3/06-mine/mine-dom.txt` |
| 4,343 | `resume-r3/06-mine/requests-H5.json` |
| 591,233 | `resume-r3/07-assistant/assistant-reply-dom.html` |
| 1,508 | `resume-r3/07-assistant/assistant-reply-dom.txt` |
| 255 | `resume-r3/07-assistant/assistant-welcome-dom.txt` |
| 4,329 | `resume-r3/07-assistant/chat-response.redacted.json` |
| 6,765 | `resume-r3/07-assistant/requests-H5.json` |
| 36,476 | `resume-r3/h5-requests-all-resume-r3.json` |
| 15,141 | `resume-r3/h5-walk-resume-r3.json` |
| 449 | `resume-r3/resume-stdout.log` |
| 69,622 | `resume-r3/shots/W156-H5-04-home.png` |
| 64,994 | `resume-r3/shots/W156-H5-05-shops-list.png` |
| 77,090 | `resume-r3/shots/W156-H5-07-rankings.png` |
| 64,735 | `resume-r3/shots/W156-H5-08-item-detail.png` |
| 54,273 | `resume-r3/shots/W156-H5-15-mine.png` |
| 60,504 | `resume-r3/shots/W156-H5-16-assistant-welcome.png` |
| 64,074 | `resume-r3/shots/W156-H5-17-assistant-input.png` |
| 129,541 | `resume-r3/shots/W156-H5-18-assistant-reply.png` |
| 32,587 | `resume-r3/shots/W156-H5-90-blocked-03-shop-profile-shop-profile.png` |
| 37,813 | `resume-r3/shots/W156-H5-90-blocked-04-order-order.png` |
| 67,504 | `resume-r3/shots/W156-H5-90-blocked-05-orders-rankings-orders.png` |
| 2,052 | `scripts-archive/08-captcha-ascii.mjs` |
| 12,303 | `scripts-archive/08-h5-submit.mjs` |
| 5,504 | `scripts-archive/08-login-capture.mjs` |
| 5,577 | `scripts-archive/08-merchant-login.mjs` |
| 1,494 | `scripts-archive/08-result-capture.mjs` |
| 2,518 | `scripts-archive/08-submit.mjs` |
| 4,347 | `scripts-archive/GlyphMatch.java` |
| 1,012 | `scripts-archive/README.md` |
| 3,055 | `scripts-archive/captcha-match.py` |
| 14,853 | `scripts-archive/mp-08-capture.mjs` |
| 25,673 | `scripts-archive/mp-08-walk.mjs` |
| 33,368 | `shots/W156-MP-01-login-captcha.png` |
| 30,031 | `shots/W156-MP-02-login-filled.png` |
| 38,340 | `shots/W156-MP-03-login-success.png` |
| 65,688 | `shots/W156-MP-04-home.png` |
| 56,944 | `shots/W156-MP-05-shops-list.png` |
| 18,895 | `shots/W156-MP-06-shop-profile.png` |
| 44,433 | `shots/W156-MP-07-item-detail.png` |
| 51,940 | `shots/W156-MP-08-order-confirm-empty.png` |
| 52,522 | `shots/W156-MP-09-order-confirm-filled.png` |
| 85,805 | `shots/W156-MP-10-order-submit-result.png` |
| 34,582 | `shots/W156-MP-12-orders-list.png` |
| 48,160 | `shots/W156-MP-15-rankings.png` |
| 38,355 | `shots/W156-MP-16-mine.png` |
| 31,893 | `shots/W156-MP-17-assistant-welcome.png` |
| 85,712 | `shots/W156-MP-18-assistant-reply.png` |
| 19,506 | `shots/W160-08-H5-01-before-inject.png` |
| 34,336 | `shots/W160-08-H5-01-login-filled.png` |
| 22,039 | `shots/W160-08-H5-02-home.png` |
| 22,039 | `shots/W160-08-H5-02-login-landed.png` |
| 22,039 | `shots/W160-08-H5-03-home.png` |
| 31,131 | `shots/W160-08-H5-03-mine.png` |
| 37,219 | `shots/W160-08-H5-04-mine.png` |
| 36,973 | `shots/W160-08-H5-05-ocr-before-upload.png` |
| 39,966 | `shots/W160-08-H5-06-ocr-after-upload-attempt.png` |
| 39,966 | `shots/W160-08-H5-07-ocr-before-submit.png` |
| 38,042 | `shots/W160-08-H5-08-ocr-result.png` |
| 52,495 | `shots/W160-MP-04b-submit-result.png` |
| 32,812 | `shots/W160-MP-08-01-login-captcha.png` |
| 29,609 | `shots/W160-MP-08-02-login-filled.png` |
| 27,121 | `shots/W160-MP-90-capture-failed.png` |
| 35,496 | `shots/W160-MP-90-walk-failed.png` |
| 143 | `test-input/aicore-declared-20x20.png` |

## 8. 说明

- 本目录只新增 W160 证据文件，不改动旧证据、源码、compose、tasks.md、联调口径；未 commit、未勾 8.3/4.3。
- 失败轮（登录失败、验证码错、504/500、ENOENT、MP 08 取图失败）全部原样保留于各 `attempt*`/`*-fail` 目录，没有覆盖或删除。
- 所有 token 以 `[REDACTED:length=N]` 表示；签名参数以 `[REDACTED:signature]` 表示；演示码不在证据中重复明文，只引用 `成果/06-启动包/docker-compose.demo.yml` 行号（`env/demo-login/`）。
- 08 结论仅为「mock 链路闭环可走通（mock 通道 + 本地替身对象存储 + 带声明测试图，M1 口径）」，并挂四条边界：真实 OSS 未接入（F4/G-1 仍开）、真实视觉检测未接入、识别为 mock 哈希模拟值、仅容器内 mock 口径非真机；不写「OCR 通过」「容器通过」。
