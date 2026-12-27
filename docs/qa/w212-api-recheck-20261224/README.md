# W212 受限项 API 级补证 · 证据归档

## 这是什么

2026-12-24 由「软件公司-后端工程师」执行的 W212 工单原始证据，2026-12-25 由「软件公司-产品经理」从 `.tmp/w190/logs/` 复制归档（**复制，不移动**，`.tmp` 原件保留供当事人自查）。

归档原因：这 8 条是本仓库里唯一能支撑「25 条受限项中有几条拿到接口级证据」的原始响应体。`.tmp/` 被 `.gitignore:73` 忽略且随时会被清理，一旦清掉，`成果/07-成果展示.html` 里「API 级通过 8」就失去可核依据。

配套判定报告：[RECHECK.md](../d5-restricted-recheck-20261225/RECHECK.md)（2026-12-25，24,648 B），逐条重读本目录原始 JSON 后给出 X / Y 计数。

## 目录内容

| 内容 | 数量 | 字节 | 说明 |
|---|---|---|---|
| `raw/w212-*` | 45 | 121,951 | W212 主证据：原始响应体、运行日志、汇总、DB 复核、git status |
| `raw/side-*` | 3 | 2,124 | 旁证，**不计入 X**（判据方向不符、无断言记录），见第五节 |
| `MANIFEST.tsv` | 1 | — | 每文件 `bytes` + `sha256` 前 16 位，共 48 行（含表头） |
| 合计 | 48 | 124,075 | |

主证据里的两份读入口：
- `raw/w212-summary.json`（47,542 B）与 `raw/w212-summary.md`（19,024 B）——8 项逐条断言、trace 号、首轮熔断记录
- `raw/w212-delivery-retry-summary.json`（3,363 B）——13:19–13:20 熔断恢复后补跑的 4 条 GET

## 一、X = 8：拿到 API 级证据的 8 条

判据：**有原始响应体 + 断言记录（HTTP 状态 + code + total/条数），且 2026-12-25 重读复核一致**。不含页面级，不含无报告的零散日志。

| MP 编号 | 端点 | 实测断言 | 证据文件（`raw/` 内） |
|---|---|---|---|
| MP-04 | `GET /api/v1/cred/merchants?page=1&pageSize=20` | 200 / code 0，total=24，首屏 20 条；page=2 → 4 条 | `w212-mp04-merchants-p1.json`、`-p2.json` |
| MP-05 | `GET /api/v1/cred/redblack?type=MERCHANT&listType=RED` | 200 / code 0，total=21，20 + 1 条 | `w212-mp05-redblack-p1.json`、`-p2.json`；对照 `w212-mp05-redblack-nofilter.json`（total=22，仅说明筛选口径） |
| MP-06 | `GET /api/v1/cred/score/mine`（角色 1003） | 404 / code 3006「对象不存在」 | `w212-mp06-score-mine-1003.json` |
| MP-08 | `GET /api/v1/acc/wallet/flows?page=1&pageSize=20` | 200 / code 0，total=21，20 + 1 条 | `w212-mp08-wallet-p1.json`、`-p2.json` |
| MP-23 | `GET`（delivery track） | D301 200 / code 0（**第 3 次尝试**才成功，前两次 504 / 5002）；`O-` 前缀与无参 404 / 3006 | `w212-mp23-track-D301.json` + `.attempt1/.attempt2`、`w212-mp23-track-O301.*`、`w212-mp23-noparam-track.json` |
| MP-24 | `GET`（rider-location） | D301 200 / code 0 但 `data=null`（降级态）；D302 422 / 3007 `LOCATION_NOT_VISIBLE`；`O-` 404 / 3006 | `w212-mp24-riderloc-D301.json`、`-D302.json`、`-O301.json` + 各 `.attempt*` |
| MP-37 | `GET /api/v1/trade/orders?page=1&pageSize=20` | 200 / code 0，total=24，20 + 4 条 | `w212-mp37-orders-p1.json`、`-p2.json` |
| MP-43 | `POST /api/v1/trade/orders/O-190000000000000004/review` | 200 / code 0，`trade_review` 0 → 1 行 | `w212-mp43-review.json`（+ `.attempt1`）、`w212-mp43-review-rows.json`、`w212-mp43-db-before.txt`、`w212-mp43-db-after.txt` |

DB 复核：`w212-final-db-recheck.txt`（`trade_review=1`、`order_event=10`、`order_202612=25`、`escrow_202612=25`、`delivery_order=2`）。

## 二、Y = 17：仍未取得的 17 条

| 分组 | 条数 | 明细 |
|---|---|---|
| G1 剩余 | 2 | MP-40、MP-41 |
| G2 | 6 | MP-11、MP-13、MP-35、MP-36、MP-38、MP-39 |
| G3 | 3 | 未排期 |
| G4 | 6 | 未排期 |

**两套口径**（对外汇报时不要混用）：

- **25 条口径**：X=8 / Y=17（8 + 17 = 25）
- **16 条口径**（G1+G2，正对 `成果/07-成果展示.html` 的第 274 行）：X=8 / Y=8

## 三、页面级 = 0 条

2026-12-24 两轮补证均按红线**禁开微信开发者工具**，25 条里没有一条能写成页面级通过。本目录全部证据是 **HTTP 状态 + 响应体**，不含任何首屏渲染、滚动加载、页文本回读或截图。

因此：**不得据本目录写「页面级通过」**，也不得把 API 级 200 推导为页面可用。

## 四、读之前必须知道的四点

1. **MP-05 的商户名会被脱敏覆写**：抓取时刻 2026-12-24T13:08:02.227+08:00，下一次红黑榜刷新（12-25 02:00 +08）会用脱敏名覆盖 `name`，并可能带来 `reason` / `effective_at` 排序漂移。要核明文，以 `w212-mp05-redblack-p1.json` 里 13:08 的原文为准（21 条：前 5 条历史已脱敏 `演*****鲜` 等，后 16 条为 `W190-演示商户01…16` 明文）。
2. **MP-23 / MP-24 的编号在两份台账里是反的**：`docs/qa/43-mp-walk-20261222/INDEX.md:107-108` 记 MP-23=rider-location、MP-24=track；`docs/qa/…/b/INDEX.md:46-47` 与 W212 相反。**本目录与 RECHECK 采用后者（台账口径）**，对外只写编号可规避歧义。
3. **MP-23 轨迹点为空**：D301 返回 `points: []`，判据只要求 HTTP 200，不影响判定，但不要据此说「轨迹正常显示」。
4. **首轮熔断记录未删**：13:08 首轮 MP-23 / MP-24 多条 504 / 5002，13:19–13:20 恢复后补跑才拿到 200。`.attempt1/.attempt2` 文件全部保留，不构成「一次通过」。

## 五、旁证：不计入 X 的 3 个文件

| 文件 | 内容 | 为什么不算 X |
|---|---|---|
| `raw/side-mp-40-36-retry.json` | MP-36 pay 002 → **200 / code 0，status=PAID，paidAt=2026-12-24T04:15:31.231**；MP-40 cancel 001 → 422 / 3007 | 有原文但**无断言记录、无汇总报告**，且 PLAN 判据方向与此不同 |
| `raw/side-mp-40-36-41.json` | MP-41 accept 003 → **403 / 2003「MFA 未通过」**；MP-40 / MP-36 首轮 504 / 5002 | 同上；且 403/2003 是「被 MFA 拒绝」，属受限而非通过 |
| `raw/side-mp-13-retry.json` | MP-13 attempt 1 → 404 / 3006 | 同上；单条重试无断言 |

这 3 个文件说明 MP-36 与 MP-41 其实**有接口层原文**，但按严格判据（要有断言记录、要成报告）仍记 Y。若要把它们抬成 X，需另立一单补成可核报告。

## 六、校验与边界

- 本目录全部为**只读归档**：复制自 `.tmp/w190/logs/`，未改动任何文件内容；`.tmp` 原件保留。
- 未改业务代码、PRD、specs、tasks、inventory；未起栈、未构建、未压测、未开微信开发者工具、未连库。
- 文档校验：`node scripts/check-doc-consistency.mjs` → `PASS 19 / FAIL 0 / SKIP 3`，exit 0；`openspec validate --all --strict` → `34 passed, 0 failed`，exit 0。
