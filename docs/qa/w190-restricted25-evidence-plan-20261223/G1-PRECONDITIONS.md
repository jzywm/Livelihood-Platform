# G1 灌库执行前置条件（PM 裁决 · 12-24 00:5x）

> 依据：架构师 W196 复核（`REVIEW-G1-ARCH.md`）+ PM 逐条回原始代码与真实库核实。
> 本文件对 `.tmp/w190/seed-w190.mjs`、`.tmp/w190/probe-401.mjs` 与 `PLAN.md` §二 G1 表**构成硬约束**；
> 与 PLAN 正文冲突时以本文件为准，直到 PLAN 正文被同步修订。

---

## 一、核实结论（谁说的、我验了什么、结果）

| # | 复核指认 | PM 核实动作 | 结论 |
|---|---|---|---|
| 1 | `seed-w190.mjs` 不写托管表，MP-40 取消必失败 | `grep escrow .tmp/w190/seed-w190.mjs` → **0 命中**；`OrderDao.java:192-198` 托管 0 行即抛 `IllegalStateException` 并回滚订单 | **成立**。必须补 22 条 escrow，且不补就是 MP-40 必失败 |
| 2 | TRADE 每 60 秒扫全部月表，001/002 会被自动关单 | `OrderAutoFlowScheduler.java:73` `fixedDelay=60000`、`initialDelay=60000`；`OrderAutoFlowService.java:28` 规则为 `PENDING_PAYMENT 且 created_at <= now-15m → CLOSED` | **成立**。时间戳策略见 §二.2 |
| 3 | probe MP-13 用 `m_w190_missing` 实际得 400+1002 不是 404+3006 | `BusinessNo.java:87-96` `parseAs`：前缀命中后对剩余串 `parseDigits`，`w190_missing` 非数字 → 抛 1002 | **成立**。改用纯数字号 |
| 4 | 红黑榜是 upsert + 落榜删除，不是整表 delete+insert | `RedBlackMapper.java:31-38` 为 `INSERT ... ON DUPLICATE KEY UPDATE`；`:41-42` 落榜走 `deleteBySubject` | **成立**。`DESIGN.md:15/:109/:210` 表述要改 |
| 5 | `order_202612` 无 `delivery_order_id` 一说不可靠 | `information_schema.columns` 实查：**该列存在**，V5 过程脚本会给所有 `order_[0-9]{6}` 补列 | **成立**。`DESIGN.md:64/:153` 要改 |
| 6 | probe 不构造 token，读既有 token 文件 | 架构师 `:89-126` 定位；`.tmp/w185/sessions/consumer.json` 已过期 | **成立**。需现场取 fresh token 或分支记 blocked |
| 7 | seed 有 CRED 密钥回退与 `INSERT IGNORE` 静默吞冲突 | `seed-w190.mjs:66` 无容器时 `CRED_AES_KEY=TEST_KEY`；`:84-89` 无 HMAC 时回退 `w190-hash-merchant-N` 假哈希；全表 7 处 `INSERT IGNORE` | **成立**。见 §二.4、§二.5 |

### PM 追加发现（复核未覆盖，但同样阻断）

| # | 发现 | 证据 | 影响 |
|---|---|---|---|
| 8 | `trade.escrow_202612` **表已存在**（非空，3 行） | 实查 `information_schema`：`escrow_202611`/`escrow_202612` 均在，`escrow_202612` 现 3 行 | 好消息：**不需要建表**，只写数据。PLAN 的「月表不存在即中止」约束继续有效且当前不触发 |
| 9 | `003` 若 `shipped_at` 超 48 小时会被自动确认成 `COMPLETED` | `OrderAutoFlowService.java:28`：待验收超 48 小时 → 自动确认；`:51-56` 取 `COALESCE(shipped_at, created_at)` | MP-41 依赖 `SHIPPED` 态，时间戳必须刷新，否则判据失效 |
| 10 | 现有 `order_202612` 是雪花 ID，不撞 W190 号段 | 实查 3 行：`128002603958145024`/`...8064`/`...6704`，买家 1001/1002，状态 PAID/PAID/CLOSED | 无需避让；但**现有 escrow 3 行状态为 FROZEN/FROZEN/REFUNDED，不得改动** |

### 现场基数（12-24 00:5x 实查，供灌库前后对比）

| 表 | 当前行数 |
|---|---|
| `trade.order_202612` | 3 |
| `trade.escrow_202612` | 3 |
| `acc.wallet_flow_202612` | 0 |
| `cred.merchant` | 8 |
| `cred.credit_score` | 9 |
| `cred.redblack` | RED/MERCHANT 5、RED/PERSON 1（BLACK 0） |

---

## 二、硬约束（改脚本必须全部满足，少一条即不许 `--apply`）

### 1. 托管表必须写入，且纳入备份与预检

- 新增 `trade.escrow_${month}` 到 `targetTables`（备份 + 预检 + 前后行数对比）。
- 22 条订单各写 1 条 escrow，**1:1**（`uk_order` 唯一键）：
  - `escrow_id`：与订单同序号的固定值（由脚本定义，避开现存 `128002603958145025` 等雪花 ID）；
  - `order_id`、`buyer_id`：**必须与订单行完全一致**（`buyer_id` 是分片键，不一致会落到别的月表）；
  - `status`：按订单状态给——`PENDING_PAYMENT`→`FROZEN`、`PAID`/`SHIPPED`/`COMPLETED`→`FROZEN`（已付款未放款）、已 `CLOSED` 的 001 若被取消则脚本重灌时同步 `REFUNDED`；
  - `amount`：等于订单 `total_amount`；
  - `hash`：与订单的 hash 生成口径一致，不得留空（列 `NOT NULL`）。
- 现存 3 条 escrow 行**只读**，脚本不得 UPDATE/DELETE。

### 2. 时间戳策略（解决自动关单与超期确认）

灌库时刻记为 `T0`（脚本执行时取库 `NOW()`，避免宿主时钟偏差）：

| 订单 | 状态 | 时间戳要求 |
|---|---|---|
| `...001` | PENDING_PAYMENT（MP-40 取消） | `created_at = T0` |
| `...002` | PENDING_PAYMENT（MP-36 支付） | `created_at = T0` |
| `...003` | SHIPPED（MP-41） | `shipped_at = T0`，`created_at` 可早于 T0 但须在同月 |
| `...004` | COMPLETED（MP-43） | 无特殊要求 |
| `...005` | PAID（MP-38/39） | 无特殊要求 |
| `...006..022` | PAID（分页） | 无特殊要求 |

**执行顺序为硬要求**（写在执行单上，不是建议）：

1. `--apply` 灌库；
2. **15 分钟内**依次跑完 MP-40（取消 001）、MP-36（支付 002）、MP-41（403+2003，用 003）；
3. 再跑其余项。

超 15 分钟未跑到的，001/002 会被系统自动关单、003 在 48 小时后会被自动确认，**必须用刷新模式重置后重跑**，不得拿已流转状态冒充通过。

### 3. 允许一个受限的刷新模式（对 PLAN「不 UPDATE」的唯一例外）

- 新增 `--refresh-pending`：仅对 `order_id IN ('190000000000000001','190000000000000002','190000000000000003')` 这三条 W190 自有记录执行 `UPDATE`：
  - 001/002：`status='PENDING_PAYMENT'`、`created_at=T0`，并同步 escrow 状态回 `FROZEN`；
  - 003：`status='SHIPPED'`、`shipped_at=T0`。
- 其他任何行、任何表一律禁止 UPDATE/DELETE；脚本须把这条限制写进 `--help` 与执行日志首行。

### 4. CRED 密钥必须与运行时同源，禁止占位值与编造值（12-24 10:5x 修订）

- **修订原因（现场事实，不是放宽标准）**：本机不存在与运行时不同的「真实」CRED 密钥——
  - `.tmp/handover-launch/env.local.json` 四个键全是**含空格的占位文本**，不可用；
  - `.tmp/handover-launch/secrets.json` 只有 `jwtSecret` / `internalToken` / `profileCryptoKey` / `callbackSecret`，**没有** CRED 两把；
  - 服务栈启动时 `start-demo.mjs:209-211` 强制要求 `CRED_HMAC_KEY`、`CRED_CRYPTO_KEY` 从环境注入（不写脚本、不落成果包），仓库唯一成功过的联调路径（`docs/qa/43-mp15-rewalk-20261223/INDEX.md:92`）与本轮起栈用的都是同一把本地联调密钥：`scripts/seed-demo-data.mjs:55` 的 32 字节 0x01..0x20。
  - **灌库密钥一旦与运行时不同源，`license_no_hash` 去重与既有加密列的解密全部失效**，`cred.merchant` 现有 8 行会变成脏数据。这是本条被修订的唯一理由。
- 改判后的硬要求：`--apply` 使用的 `CRED_CRYPTO_KEY` / `CRED_HMAC_KEY` **必须由环境显式注入，且与该次运行时进程所用的值逐字节相同**；脚本**不得内置任何默认值、不得静默回退**。
- 仍然禁止（任一命中即立即中止、退出码非 0）：①含空格的占位文本；②随手编造的值，含 `w190-hash-merchant-*` 这类字面量假哈希（哈希必须由真实 HMAC 密钥算出，不许写字面量）；③读不到时静默继续。
- 中止原因要打印明确文案（缺哪个变量、试过哪些来源），但**不得打印密钥本身**；日志与 `--summary` 只允许记录来源（env / 容器名）与长度，不记录值。
- `--dry-run` 允许用占位密钥，但输出第一行必须标注「DRY-RUN 密钥为占位，产物不可用于灌库」。

### 5. 消除 `INSERT IGNORE` 静默失败

- 每张目标表写入后立即 `SELECT COUNT(*)` 与预期条数比对，逐表打印 `表名 预期/实际/差值`；
- 任一张表实际 < 预期，脚本以非 0 退出并列出该表的冲突主键；
- 不允许「跑完显示成功、实际一行没写」。`INSERT IGNORE` 可以保留（幂等需要），但**必须有写入后的断言兜底**。

### 6. probe 的 MP-13 参数与分支标注

- `m_w190_missing` 改为纯数字且确认库中不存在（建议 `m_999999`；先 `SELECT` 断言 `cred.merchant` 无此 ID，断言失败则换号）；
- 预期结果改为 **404 + 3006**，若实际得 400+1002 说明参数仍不合法，不是通过；
- 依赖 fresh token 的分支（MP-13/MP-41 等）：现场取不到 token 就**记 blocked 并写明缺什么**，不得用过期 token 的失败当通过或当受限。

### 7. 文档口径同步

`DESIGN.md` 三处必须改：
- `:15`/`:109`/`:210`：红黑榜刷新是 **upsert + 落榜删除**，不是整表 delete+insert；并补「`redblack_id` 稳定，但 `name`/`reason`/`effective_at`/`updated_at` 会被覆写」；
- `:64`/`:153`：`order_YYYYMM` **有** `delivery_order_id` 列（V5 已补），删除「无此列」的表述；
- 补一条风险：`cred.redblack` 每日 02:00 是「上榜 upsert + 落榜删除」，与 `REVIEW-G1-ARCH.md:24` 口径一致。W190 造的 16 条 `credit_score` 为 86–95（≥85 合格段），刷新后仍上榜、`redblack_id` 不变，**不会被删、无需重新灌库**；但 `name` 会被覆写为脱敏值、`reason` 改为系统文案「信用分≥85 入红榜」、`effective_at`/`updated_at` 更新导致排序漂移。明文 `name` 须在 02:00 前抓取（W212 已于 2026-12-24 13:08:02 +08 抓取存证）。

---

## 三、执行前必须回读的现场项

脚本 `--apply` 的第一步（在任何写之前）必须实查并打印：

1. `trade.order_202612`、`trade.escrow_202612`、`acc.wallet_flow_202612` 三张表是否都存在且列齐全（`delivery_order_id`、`receiver_*`、`hash` 等）；缺表或缺列立即中止，**不建表、不补列**；
2. `cred.merchant` 现有 8 行、`cred.redblack` RED/MERCHANT 5 行的主键清单，确认与 W190 号段（`92101..92116`、`95201..95216`）无冲突；
3. 备份目录可写、`mysqldump` 可用；备份完成后校验每个 dump 文件非空且行数与源表一致，任一不符即中止。

---

## 四、与 PLAN / DECISIONS 的关系

- `PLAN.md` §二 G1 表的**条目口径**已按 `.tmp/w190/DESIGN.md` 修正（12-23 23:5x），继续有效；
- 本文件补充的是**执行前置条件与时间戳策略**，不改变各条 MP 的判定口径；
- `DECISIONS.md` Q2 的「不删数据、不动 W157/W185 样本」继续有效；§二.3 的刷新模式是对「不 UPDATE」的**唯一**例外，且已限定 3 条 W190 自有记录；
- 灌库仍是 12-24 11:00–12:30，但**执行顺序按 §二.2**，不是按 PLAN 表格行序。

---

## 五、边界

- 本文件只写执行条件，不含任何可执行脚本改动；
- 未连库写入、未执行 seed/probe、未改 `.tmp/w190/` 三份草案；
- 实查动作均为只读 `information_schema` 与 `SELECT`，未产生副作用。
