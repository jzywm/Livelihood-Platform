# testdata/reset —— ACC 压测数据重置（任务 3.4）

本目录只放**一轮压测开跑前**执行的重置 SQL：`reset-testdata.sql`。
口径来自 `openspec/changes/add-load-test-harness/design.md` **D6 / D11**，以及父 agent 对
「手机号只以 HMAC 指纹落库」的裁决。上层数据清单见 `testdata/README.md`（本文件不改它）。

## 1. 为什么不能按明文号段删除

`account.mobile` / `realname_record.name` 等是 AES-GCM 密文；按手机号检索用的是
`account.mobile_hash` / `realname_record.mobile_hash`（HMAC-SHA256 指纹，见
`services/acc/docs/er.md` §6.1 / §6.2）。HMAC 是单向的，**SQL 无法反算**
`13800010000–13800019999` 这 10,000 个号码的指纹集合，因此：

- **禁止** `mobile LIKE '138%'`、`mobile_hash IN (...)` 之类按明文号段/指纹列表过滤；
- 也**禁止** `TRUNCATE`、按 `created_at` 时间范围删除、或整表 `DELETE`——它们都会误伤
  同库的联调数据，且 `wallet_flow` 月表里混着非测试账户的流水。

## 2. 统一识别标记：回调 openId 前缀 `openid-rz_`

压测链路里 `POST /acc/realname/callback` 的 `openId` 由 JMeter 用
**`openid-rz_<mobile>`** 生成（`mobile` 取自 `testdata/accounts/mobiles-10k.csv`，
即 `13800010000–13800019999`），与号段一一对应。`realname_record.open_id` 是
`uk_open_id` 幂等键，明文可查，因此它是唯一可用的 SQL 侧锚点：

```
realname_record.open_id LIKE 'openid-rz!_%' ESCAPE '!'   -- 下划线按字面量匹配
        └──> realname_record.account_id
                ├──> wallet_flow_YYYYMM（18 张月表，按 account_id）
                ├──> wallet_binding（按 account_id）
                └──> account（按 account_id）
```

`realname_record` 本身也必须删除：否则下一轮注册复用同一 openId 会撞 `uk_open_id`。

### 删除顺序（MUST）

**流水 → `wallet_binding` → `account` → `realname_record`**

V1 建表没有真实外键（只有普通索引），顺序由本脚本的显式语句保证，不依赖 `ON DELETE CASCADE`。

## 3. 脚本做什么、不做什么

`reset-testdata.sql` 的执行步骤：

1. 建连接级临时表 `_reset_test_account`（不落盘、不进 Flyway、不影响业务 schema），
   从 `realname_record` 中按 `openid-rz_` 前缀取出 `DISTINCT account_id`；
2. 打印 `test_accounts_selected`（第一次通常 > 0，第二次必为 0）；
3. 在事务里逐张删除 **18 张** `wallet_flow_202507 … wallet_flow_202612` 的命中流水
   （18 条 `DELETE ... JOIN` 显式列出，便于 grep/审计）；
4. 删 `wallet_binding` → `account`；
5. 按同一前缀删 `realname_record`（覆盖「已注册、回调尚未建户、`account_id IS NULL`」的行）；
6. `COMMIT`；打印 `remaining_openid_rz`（正常为 0）；`DROP TEMPORARY TABLE`。

不在清理边界内（刻意保留）：

| 表 / 数据 | 原因 |
|---|---|
| `acc_idempotency_record` | 该表无 `account_id`，与测试账户无法安全关联；本组未在压测链路写入它 |
| `reconcile_task` | 监管对账任务不属于压测数据，D11 清理边界未包含 |
| 脚本默认合成账户池的流水 | 见 §6：这批流水不属于 `openid-rz_` 标记账户 |
| 号段外账户（`openid-prod_*` 等）的全部行 | 见 §4 |

## 4. 「号段外数据不被删除」的保护方式

四层保护，缺一不可：

1. **锚点唯一**：只从 `realname_record` 的 `openid-rz_` 前缀取账户，没有其他识别入口；
2. **等值关联**：18 张月表、`wallet_binding`、`account` 全部走
   `INNER JOIN _reset_test_account ON account_id = ...`（等值命中，不做范围/LIKE 扫描）；
3. **无时间条件**：脚本任何 `DELETE` 都不含 `created_at` 区间，避免把同窗口的联调流水带走；
4. **可复核**：每次执行打印命中账户数与 `remaining_openid_rz`，第二次执行所有 `DELETE`
   影响 0 行——这本身就是「不会误删未命中数据」的反证。

本次验收用三类夹具实测（详见 §7）：标记账户 + 号段外账户 `openid-prod_13800138000`，
两者各带 18 张月表流水与绑定。连续执行两次后，标记账户 2 个、流水 36 行、绑定 2 行、
实名单 3 行（含 1 条 `account_id IS NULL` 的待回调单）全部删除；号段外夹具的
**account / realname / binding 各 1 行、18 张月表各 1 行（共 18 行）全部保留**。

## 5. 执行方式

必须用 **root/DBA**（`acc_app` 对 `wallet_flow_*` 只有 `SELECT/INSERT`，V2 最小权限）：

```bash
mysql --host=127.0.0.1 --port=3307 --user=root --password=*** \
      --default-character-set=utf8mb4 --database=acc --verbose --verbose \
      < testdata/reset/reset-testdata.sql
```

`--verbose --verbose` 会逐条打印 `Query OK, N rows affected`。判读标准：

- 第一次：`test_accounts_selected = 本轮测试账户数`；18 张月表各删除该账户数 × 条数；
- **第二次：`test_accounts_selected = 0`，后续每条 `DELETE` 均 `Query OK, 0 rows affected`**；
- 结束：`remaining_openid_rz = 0`，退出码 0。

可重复执行是硬要求：脚本用「先查标记、再删」的幂等模式，中途失败直接重跑即可，
不需要手工修数据。

## 6. 与 10 万行流水造数的关系（任务 3.5）

`perf/generate-flows.mjs` 默认使用**保留合成账户池** `900000000000000000–…999`
（离线自检/快照用，不与真实雪花 ID 关联）。这批流水**不属于** `openid-rz_` 标记账户，
所以 `reset-testdata.sql` 有意不清理它——否则就得引入第二套识别边界，违背「测试账号
识别标记统一」的裁决。

正式预灌读场景时，请把流水挂到真实测试账户上（这样 reset 能一并清理）：

```bash
# 1) 导出本轮已注册的测试账户（openid-rz_ 标记）
mysql -N -e "SELECT r.account_id FROM acc.realname_record r
             WHERE r.open_id LIKE 'openid-rz!_%' ESCAPE '!' AND r.account_id IS NOT NULL
             ORDER BY r.account_id LIMIT 1000" > /tmp/acc-test-account-ids.txt
# 2) 生成挂到这些账户上的 10 万行
node perf/generate-flows.mjs --accounts /tmp/acc-test-account-ids.txt
```

若已用默认合成池灌过库，按脚本输出的合成账户块手工清理即可（固定 `account_id` 块，
仍不是时间范围/整表删除）：

```sql
-- 仅用于清掉 G4 离线自检数据，正常轮次不要执行
DELETE FROM wallet_flow_202609 WHERE account_id BETWEEN 900000000000000000 AND 900000000000000999;
-- …对 202610 / 202611 / 202612 同理
```

另注：生成器的哈希链按**同账户同月**成链（每月首条以创世哈希起链），而生产
`RecordFlowService` 的链尾由 Redis 按 `accountId` 维持、可跨月连续。压测流水按任务
3.5 的要求按月重置链尾，不冒充生产链尾；算法本身（`HashChainService#compute` +
`RecordFlowService` 的 `rowData` 拼接）与代码完全一致，已用 MySQL 侧窗口函数逐行复算
4 张月表，断链 0 行。

## 7. 验收记录（2026-12-04，MySQL 8.0.35 @ 127.0.0.1:3307）

夹具：标记账户 2 个（`openid-rz_13800010000` / `openid-rz_13800019999`）+ 待回调单 1 条
（`openid-rz_13800015000`，`account_id IS NULL`）+ 号段外账户 1 个
（`openid-prod_13800138000`）；每个账户在 18 张月表各 1 行流水、各 1 条绑定。

| 轮次 | 临时表命中账户 | 18 张月表 | `wallet_binding` | `account` | `realname_record` |
|---|---|---|---|---|---|
| 第 1 次 | 2 | 每张 2 行（共 36） | 2 | 2 | 3 |
| 第 2 次 | 0 | 每张 0 行 | 0 | **0** | 0 |

两次执行退出码均为 0；第二次 `test_accounts_selected=0`、`remaining_openid_rz=0`。
号段外夹具在两轮后仍为：account 1 / realname 1 / binding 1 / 18 张月表各 1 行（共 18 行）。

## 8. 若将来改用明文手机号列

当前脚本刻意不依赖手机号明文。假如以后新增了可直接检索的明文/可逆列（例如
`account.mobile_plain` 或指纹集合被物化），按下面步骤调整，**不要**在第 2 节标记之外
再叠时间范围：

1. 在 `_reset_test_account` 的 `INSERT … SELECT` 里加一个等值/闭区间来源，号段固定为
   `13800010000–13800019999`：
   `WHERE a.mobile_plain BETWEEN '13800010000' AND '13800019999'`
   （或 `LEFT(a.mobile_plain, 7) = '1380001'`，仍禁用 `LIKE '138%'` 宽前缀）；
2. 与现有 `openid-rz_` 来源做 `UNION`（不是替换），保证「已建户 + 已回调」与
   「seed 只建了账户、还没回调」两类都能命中；
3. 保持 §3 的删除顺序与 18 张月表的显式 `DELETE` 不变；
4. 回归方式不变：造一个号段外账户 + 其流水/绑定，连续执行两次，第二次全 0 且号段外行数不变。

在明文列落地前，**seed 兜底账户（只有 `account` 行、没有 `realname_record`）不在本脚本
清理范围内**——它们没有 `openid-rz_` 锚点。这是当前口径的已知边界，不是遗漏。