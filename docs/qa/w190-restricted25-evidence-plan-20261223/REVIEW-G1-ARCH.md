# W190 灌库方案架构复核（REVIEW-G1-ARCH）

- 复核人：软件公司-架构师
- 复核日期：2026-12-24（Asia/Shanghai）
- 被审草案：`.tmp/w190/DESIGN.md`（289 行）、`.tmp/w190/seed-w190.mjs`（585 行）、`.tmp/w190/probe-401.mjs`（453 行）
- 参考基线：`docs/qa/w190-restricted25-evidence-plan-20261223/PLAN.md`、`DECISIONS.md`；各服务 migration DDL、controller/service/mapper/scheduler 源码；`scripts/seed-demo-data.mjs`；`.tmp/w185/sessions/consumer.json`
- 复核边界：**只读复核 + 只写本文件**。未执行两个脚本（含 dry-run）、未连接数据库、未起栈、未构建、未打开微信开发者工具、未修改脚本/DESIGN/PLAN/DECISIONS/台账、未 commit。
- 复核时资源实测：`Win32_OperatingSystem.FreePhysicalMemory / 1MB` = **5.95 GiB**（2026-12-24 00:42 +08 采样）。仍按任务边界只做只读复核。

## 1. 一句话结论

**不能按现方案原样灌库。** 至少必须先补写 `trade.escrow_202612`（否则 MP-40 取消订单必然失败，详情接口虽返回 200 但 `escrow=null`），并处理 TRADE 每 60 秒自动关单对种子订单 001/002 的抢占；此外 MP-13 的 fresh 404 用例参数非法（实际会是 400+1002）、CRED 密钥回退和 `INSERT IGNORE` 静默失败必须先修。补齐 §3 的十项前置条件后，才可按修正后的方案执行。

## 2. 逐项复核结论

### 2.1 §3 表结构、seed 字段与 TRADE/ACC 语义

| # | 复核项 | 是否成立 | 依据（文件:行号） | 处置建议 |
|---|---|---|---|---|
| 1 | `cred.merchant` 字段、枚举、唯一键与 seed 列清单 | 成立 | `services/cred/src/main/resources/db/migration/V1__cred_schema.sql:23-43`（`merchant_id` 主键；`uk_account`、`uk_license_no`；`audit_status` PENDING/APPROVED/REJECTED）；`seed-w190.mjs:281` 起的 INSERT 列清单 | 保留。`account_id` 仅唯一索引、无跨库 FK，W190 用 92101..92116 不会因 ACC 无对应账户而失败。 |
| 2 | 先写 `merchant` 再写 `merchant_archive`，外键顺序正确 | 成立 | `V1__cred_schema.sql:51-68`（`merchant_archive.merchant_id` 复用主键，物理外键 `fk_merchant_archive_merchant→merchant`）；`seed-w190.mjs:281` 在 `:303` 之前 | 保留。若 `INSERT IGNORE` 把 merchant 插入静默跳过而 archive 仍插入，才会触发外键异常；这是 #14 的问题，不是顺序问题。 |
| 3 | `cred.credit_score` 结构、唯一键与 seed 16 条 | 成立 | `V1__cred_schema.sql:155-169`；`seed-w190.mjs:325` | 保留。它是 02:00 红黑榜刷新的来源，不写会在刷新后掉榜，DESIGN `:197` 的最小性判断成立。 |
| 4 | `cred.redblack` 没有月份列、无当月过滤 | 成立 | `V1__cred_schema.sql:174-190`（无月份列；`uk_subject`；排序按 `effective_at DESC, redblack_id DESC`） | 保留。不要试图用月份列隔离 W190 与 W185。 |
| 5 | `cred.redblack` 每日刷新是“整表 delete+insert，W185 5 条也会重建” | **不成立** | `services/cred/src/main/java/com/msz/cred/config/CredScheduleConfiguration.java:40,43,90`（`0 0 2 * * *`，Asia/Shanghai，每日 02:00）；`services/cred/src/main/java/com/msz/cred/application/score/RedBlackRefreshService.java:77,79,85,93-102,133,136,138-139,158`；`services/cred/src/main/java/com/msz/cred/repository/RedBlackMapper.java:29-32`（upsert，`ON DUPLICATE KEY UPDATE` 不换 `redblack_id`）、`:38`（只删除未上榜主体）、`:54`（分页查询） | 更正 DESIGN `:15`、`:109`、`:210`。实际为“上榜 upsert + 落榜删除”。W185 5 条只要仍在合格分数段就不会被删；W190 16 条 ID（95201..95216）稳定，但 02:00 后 `name` 会被改为脱敏值、`reason`/`effective_at`/`updated_at` 被覆写，排序可能变化。若要走查明文 name，须在 02:00 前完成，或接受并在报告注明字段漂移。 |
| 6 | `acc.wallet_flow_202612` 结构与 seed 21 条流水合法 | 成立 | 结构：`services/acc/src/main/resources/db/migration/V1__acc_schema.sql:94-120`，月份表：`V3__acc_wallet_flow_months.sql`；seed：`seed-w190.mjs:155-176,369`（`flow_id` 961201..961221、21 条、`account_id=1001`、`biz_type='W190_DEMO'`、枚举值在合法集合内、hash 为 64 位 sha256 hex） | 保留。`biz_type` 为 `VARCHAR(32)`，`W190_DEMO` 合法；`direction/type/status` 均为合法枚举值。 |
| 7 | `hash NOT NULL` 会让自造 sha256 通不过校验 | **不成立** | `V1__acc_schema.sql:94-120`（`hash VARCHAR(128) NOT NULL`，无 CHECK、无格式约束）；`services/acc/src/main/java/com/msz/acc/application/RecordFlowService.java`（正常写入由服务计算 hash）；`services/acc/src/main/java/com/msz/acc/infrastructure/redis/HashTailVerifier.java:9`、`RedisHashTailVerifier.java:26`、`RedisHashTailStoreTest.java:123,139`（仅有接口/实现/单测，生产代码无调用方）；`services/acc/src/main/java/com/msz/acc/controller/WalletController.java:41,53,81`（列表响应含 `"hash"`，导出接口也会输出 hash） | 自造 64 位 hex 可以通过 DB `NOT NULL`，当前读写接口也不做链尾校验；但这只是演示 hash，**不是真实链**。不得把 `/acc/wallet/flows/export` 作为 P1 证据，也不得在汇报中声称链校验通过。DESIGN `:125` 已承认，应保持。 |
| 8 | `trade.order_202612` 字段与 seed 列清单；DESIGN 称“没有 `delivery_order_id` 列” | **部分不成立（需现场核对）** | 订单基础 DDL：`services/trade/src/main/resources/db/migration/V1__trade_schema.sql:32-54`；`V2__trade_order_receiver.sql:42-44`、`V4__trade_order_receiver_all_months.sql:2-20,35,45-80`（遍历所有 `order_YYYYMM` 补收货三列）；`V5__trade_order_delivery_order_id.sql:2-20,24-64`（明确为所有已存在的 `order_[0-9]{6}` 月表补 `delivery_order_id VARCHAR(64) NULL DEFAULT NULL`，并说明后续月份按 `CREATE TABLE order_YYYYMM LIKE order_202611` 由运维建表）；seed 列清单：`seed-w190.mjs:391` | DESIGN `:64`、`:153` 的“没有 `delivery_order_id` 列”不成立或至少过时。若 `order_202612` 在 V5 执行时已存在，它应已有该列；若之后按 `LIKE order_202611` 建表也会继承。只有“迁移之后又按旧版 V1 DDL 手工建表”才可能缺列。**现状未连库，不能确认**，必须在执行前查 `information_schema.columns`。seed 不写该列（可空），缺列不会阻塞 seed，但设计描述要更正。 |
| 9 | `trade.escrow_202612` 未纳入 seed | **重大缺陷，当前方案必失败于 MP-40** | `V1__trade_schema.sql:67-80`（escrow 结构）；`seed-w190.mjs:194-203`（`targetTables` 共 9 项，无 escrow）、`:205-208`（仅可选 track/anchor）、`:281-449`（`buildSql` 全程不写 escrow）；`OrderCommandService.java:382-401`（下单在同一事务写入 FROZEN 托管 + CREATED 事件）；`OrderDao.java:181-202`（取消走 `updateStatusWithEscrowAndEvent`，`:196` 当 escrow 未命中直接抛 `IllegalStateException`）；`OrderCommandService.java:623-641`（取消捕获运行时异常后返回 INTERNAL_ERROR）；`OrderAutoFlowService.java` closeExpired/confirmExpired 同样依赖 escrow；`OrderQueryService.java:189-190`（查询不到 escrow 只记 WARN）、`:262-263`（`toEscrowView(null)` 返回 null） | **必须补写 escrow**。至少补齐 001 的 FROZEN 行；建议为 22 条订单各补 1 行：001/002/003/005–022 为 FROZEN，004（COMPLETED）为 RELEASED。字段：`escrow_id` 唯一（如 962001..962022）、`order_id` 唯一、`buyer_id=1001`、`amount` 等于订单总额、`hash` 为 64 位十六进制、`channel_order_no` 为 NULL、`created_at` 与订单一致（`${month}-20 00:00:00.000`）。并把 escrow 加入 `targetTables`、备份清单、冲突预检、表存在性检查和 apply 后回读断言。 |
| 10 | `trade.order_event` / `trade.trade_review` 结构，以及 seed 不写它们 | 成立 | `V1__trade_schema.sql:127-138`、`:96-111`；`seed-w190.mjs:391` 起只写订单，不写事件/评价 | 保留。seed 后 005 的 `events` 为空数组，MP-39 可成立；MP-43 由真实 POST 生成 REVIEWED。 |
| 11 | `delivery.delivery_order` 结构、2 条 seed 与枚举/JSON | 成立 | `services/delivery/src/main/resources/db/migration/V1__delivery_schema.sql:47-80`（单表；`order_id` D-；`trade_order_id` 可空 uk；`receiver_phone` 可空；`items` JSON NOT NULL；9 态；`cargo_type`/`vehicle_required` 枚举）；`seed-w190.mjs:423-449`（D- 两条；DELIVERING with rider `r_w190_01`/`rider_account_id=1099`；CANCELLED rider NULL；23 列与 DDL 对齐；receiver_phone 省略即 NULL；items 为 JSON 文本） | 保留。注意 `delivery_order.order_id` 固定为 `...2026122301/02`，不随 `--month` 变化；本轮固定 12 月，可接受，建议在脚本说明中注明。 |
| 12 | TRADE 自动关单调度不会干扰种子订单 | **不成立（DESIGN 遗漏）** | `services/trade/src/main/java/com/msz/trade/infrastructure/schedule/OrderAutoFlowScheduler.java:70`（`@Scheduled(fixedDelayString="${trade.schedule.scan-interval-ms:60000}", initialDelayString="${trade.schedule.initial-delay-ms:60000}")`，默认开启）；`services/trade/src/main/java/com/msz/trade/config/TradeScheduleProperties.java:30-35,53`（pay-timeout 默认 15m、acceptance-timeout 48h、scan-interval 60000、initial-delay 60000、batch-size 100、lease-ttl 5m）；`services/trade/src/main/resources/application.yml:87-89`；`OrderMonthCatalog.java:68-100`（从 `information_schema` 发现全部 `order_YYYYMM` 月表并缓存）；`OrderAutoFlowService.java:126-210`（遍历全部月份；PENDING_PAYMENT 超 15 分钟关单并释放/退款 escrow，PENDING_ACCEPTANCE 超 48 小时确认收货） | DESIGN `:153` 只泛称“表被定时任务/其他测试写入”，必须量化并写入执行步骤。`trade.order_202612` 一旦存在即被扫描；001/002 `created_at` 为 12-20，早已超过 15 分钟。当前缺 escrow 时，每 60 秒会因抛错而整笔回滚并刷 ERROR 日志，订单保持 PENDING_PAYMENT，MP-36 还能支付、MP-40 仍失败；一旦补齐 escrow 而不管调度器，001/002 会在约 1 分钟内被自动关闭，MP-40 与 MP-36 的 PENDING_PAYMENT 样本立刻消失。执行前必须确认 TRADE 是否运行，并采取受控措施（临时放大 `TRADE_PAY_TIMEOUT` 或 `TRADE_SCAN_INTERVAL_MS`、或暂停/隔离调度，或改在无调度的环境），并在报告中记录恢复动作。 |
| 13 | 月表缺失时 seed 中止、不自行建表 | 成立（但不查 escrow） | `seed-w190.mjs:194-203`（targetTables）、`:271` 的 `tableExists`、`:460-473`（缺失即 throw；receiver 三列缺失即 throw）；没有任何 `CREATE TABLE` | 逻辑正确。把 escrow 加入 targetTables 后同样会缺失即中止；这正是需要的 fail-closed 行为。 |
| 14 | `INSERT IGNORE` 的幂等前提 | **部分成立，可靠性不足** | `seed-w190.mjs:278`（`START TRANSACTION;`）、`:281,303,325,348,369,391,423`（全部 `INSERT IGNORE`）、`:453` 前 `COMMIT`；`INSERT IGNORE` 把重复键、截断/越界等降级为 warning，MySQL 退出码仍可能为 0 | 幂等依赖固定 PK/UK，重跑确实不会重复插入；但它会吞掉真实冲突与数据类型错误，不能作为“已校验通过”的依据。建议先按主键/唯一键显式判重：W190 行存在则校验关键字段或报告冲突，不存在才普通 INSERT；至少在 apply 后逐表回读并断言：merchant=16、archive=16、credit_score=16、redblack=16、flow=21、order=22、delivery=2、escrow=22（如果按 #9 补齐）。 |
| 15 | CRED 密钥与密文/哈希口径 | **存在回退风险，不能默认成立** | `seed-w190.mjs:23,41,43,66,69-70,86-89`（`CRED_CONTAINER` 不存在时 `initCredKeys()` 在 `:66` 直接 return，`CRED_AES_KEY` 保持 `TEST_KEY`=0x01..0x20，`CRED_HMAC_KEY` 保持 null，`licenseNoHashFor` 退化为 `w190-hash-merchant-<id>`）；`:459-460` 只有 `--apply` 才调用 `initCredKeys()`；`scripts/seed-demo-data.mjs:101-104`（真实链路按 `CRED_HMAC_KEY` 做 HMAC-SHA256）；`V1__cred_schema.sql` 的 `license_no_hash` 唯一约束 | `--apply` 时必须强制提供 `CRED_CONTAINER`，并校验容器内的 `CRED_CRYPTO_KEY` / `CRED_HMAC_KEY` 正是运行中 CRED 服务所用的 key（例如用该 key 解密一条已知真实商户、再与库内对照；或与 CRED 服务实际配置核对）。否则 W190 商家名称不可解密，MP-04 列表可能返回 500，`license_no_hash` 也查不到真实冲突；dry-run 不读 key 的逻辑本身正确。 |
| 16 | seed 默认月份取 UTC 的稳健性 | **有边界缺陷** | `seed-w190.mjs:111-113`（`getUTCFullYear()/getUTCMonth()`）；`:99,114`（支持 `--month=YYYYMM` 覆盖） | 东八区月初、月末或凌晨执行时可能取错月份。当前 12-23/24 UTC 仍为 12 月，实际问题未发生；仍建议执行命令显式带 `--month=202612`，或把默认值改为 Asia/Shanghai 口径。 |
| 17 | 冲突预检覆盖号段与唯一键 | **基本成立，若干检查偏宽** | `seed-w190.mjs:476-512` 附近（检查 account_id、license_no_hash、weirdMerchant、redblack 号段、order 号段、flow 号段、delivery 号段、trade_order_id 占用；发现非 W190 占用即 throw） | 预检方向和 fail-closed 正确，但 `badLicense` 使用脚本算出的 `licenseHashList`，在 #15 的测试 key 下查不到真实占用；`badOrders` 只核对 `remark` 不核对 `buyer_id`/内容；`badRedblack` 只核对 subject 不是 W190。建议改为对每个目标主键/唯一键核对完整归属（含 `buyer_id`/`subject_type`/`list_type` 等），或至少以 apply 后回读断言兜底。 |
| 18 | backup 命令、容器与失败中止 | **基本成立，证据不足** | `seed-w190.mjs:515-553`：backupDir `.tmp/w190/backup/<stamp>`（0o700）；`mysqldump` 在 `docker exec` 内执行，参数 `-u MYSQL_USER --default-character-set=utf8mb4 --single-transaction --no-create-info --skip-triggers --skip-comments --compact <db> <table>`；`MYSQL_PWD` 仅在宿主环境已定义时透传；`:552` 备份失败即 throw，`:554-555` 之后才写入 | 命令参数成立：`--single-transaction` 对 InnoDB 有效；`--no-create-info` 只导数据；`--skip-triggers`/`--compact` 正确；备份先于写入且失败中止。不足：未校验 mysqldump 标准输出非空、未核对行数与 `countOf` 的 before 值、未加 `--set-gtid-purged=OFF`/`--no-tablespaces`（GTID 开启或权限受限时可能多出 SET/报错）、失败后可能留下空目录、stamp 精确到秒存在同秒重跑覆盖备份目录的可能、备份清单没有 escrow（补齐后）、没有 restoration/manifest 校验。建议补 `--set-gtid-purged=OFF --no-tablespaces`、导出后检查文件非空且含 INSERT、生成包含库表名/行数/SHA256 的 manifest；恢复前在临时库或只读核对。 |
| 19 | 写后校验 | **不足** | `seed-w190.mjs:560-563` 仅打印每表 `before -> after (+N)` 计数，不校验条数/内容 | 增加逐表回读断言，明确期望值（见 #14），并断言种子行关键字段（状态、escrow 状态、005 events=0、002/001 的 PENDING_PAYMENT 等）在走查前未漂移。 |

### 2.2 §8 `probe-401.mjs` 的请求构造

| # | 复核项 | 是否成立 | 依据（文件:行号） | 处置建议 |
|---|---|---|---|---|
| 20 | DESIGN 称“所有场景只在内存/请求头中构造 token” | **不成立** | `probe-401.mjs:36-56`（参数含 `expiredTokenFile`、`freshTokenFile`、`captchaTokenFile`，默认 expired 文件为 `.tmp/w185/sessions/consumer.json`）；`:89-126` 的 `readTokenFile`（读文件取 token，base64url 解码 JWT 的 exp 判断是否过期，**不签名、不伪造**） | 更正 DESIGN `:232` 为“读取既有 token 文件，不构造/签名 token”。这实际上是更安全的行为，不能按原描述评审。 |
| 21 | 过期 token 能触发 401+2001，且不触达业务、无写副作用 | 成立 | `.tmp/w185/sessions/consumer.json` 的 claims：`sub=1001, role=CONSUMER, iat=1797943194, exp=1797944094`（2026-12-22T12:54:54Z），采样时 now=2026-12-23T16:42:56Z，已过期；`services/gateway/src/main/resources/application.yml:298-305` 白名单不含 `/api/v1/cred/**`、`/api/v1/trade/**`；`JwtAuthFilter.java:22-23,58,113-116`（白名单外失败统一 401+2001） | 保留。建议 probe 在发请求前断言 expired 文件的 `exp` 确已过期，否则把“过期样本被换成有效 token”误报为通过。 |
| 22 | MP-11 同一 `captchaToken` 首次 200、重放 401+2001 | 条件成立 | `probe-401.mjs:295-332`（需要 `--captcha-token-file` 且文件存在非空，否则 blocked；首次 `POST /acc/auth/login`，body `{mobile:'13800001111', captchaToken}`；二次同票据）；`services/acc/src/main/java/com/msz/acc/application/auth/SessionFlow.java:79-92`（校验手机号后消费 captcha，票据无效抛 AuthException）；`.tmp/w190/captcha-token.txt` 当前不存在 | 该分支可执行但**当前前置缺失**。需要 P1/外部提供一枚**未消费且未过期**的验证码票据；首次消费会真实产生会话。不能为了测试自行绕过验证码，也不能伪造票据。票据缺失时计划只能如实写 blocked，不能算通过。 |
| 23 | MP-13 fresh 分支 `m_w190_missing` 触发 404+3006 | **不成立（参数非法）** | `probe-401.mjs:372-412` 中 MP-13 fresh 路径；`services/cred/src/main/java/com/msz/cred/controller/MerchantController.java:177-182`；`services/cred/src/main/java/com/msz/cred/controller/support/CredRequests.java:91-92`；`services/cred/src/main/java/com/msz/cred/domain/support/BusinessNo.java:82-96`（`m_` 后仅接受纯十进制数字）；`services/cred/src/main/java/com/msz/cred/controller/GlobalExceptionHandler.java:150-176`（code<2000 → 400；3006 → 404） | `m_w190_missing` 在业务号解析阶段抛 1002，实际是 **400+1002**（参数格式错），不会到 404。改为格式合法且不存在的纯数字业务号，例如 `m_999999`；并且执行前确认 999999 在真实库中不存在（否则可能命中真实商户）。DESIGN `:238` 的 404 预期也要随之更正。 |
| 24 | fresh 组依赖 1001/CONSUMER 的新鲜 token | 条件成立，但 probe 未校验身份 | `probe-401.mjs:36-56,372-444`（fresh 文件可选；`:437-444` 在过期时逐项标 blocked）；W188/W185 的 token 语义为 `sub=1001/role=CONSUMER`；`.tmp/w190/fresh-consumer-token.json` 当前不存在 | 必须由 P1 提供 fresh 1001 CONSUMER token。建议 probe 发请求前校验 claims 的 `sub=1001`、`role=CONSUMER`、未过期；不满足时直接 blocked/失败，避免用错误身份得到误导性 401/403/2002。 |
| 25 | MP-35/38 订单详情、MP-36 pay、MP-39 events 的路径与期望 | 路径/期望基本成立，但依赖前提多 | `probe-401.mjs:334-370,372-412`（005 详情/事件、002 pay）；`OrderQueryService.java:175-194`（详情聚合，escrow 缺失记 WARN）；`OrderCommandService.java:515-537`（pay 仅条件更新订单并写事件，**不碰 escrow**）；seed 不写 events | 005 详情可 200，但 escrow=null；events 可为 200 空集；002 pay 可 200 且把 002 永久改为 PAID，但不会修复缺失的 escrow。使用 fresh 1001 token 前，须确认 002 尚未被自动关单、005 仍为 PAID 且 events 未被其他走查污染。 |
| 26 | probe 的写副作用、输出脱敏与退出码 | 成立（需按 blocked 解读） | `probe-401.mjs:189-203`（默认 dry-run，`--apply` 才发 HTTP）；`:437-444`（fresh 过期则 blocked）；`:449-453`（`failures>0` 退出 1，否则 `blocked>0` 退出 2，否则 0）；输出仅 status/code/message/traceId/dataKeys/dataStatus/orderStatus/eventsCount，`safeText` 脱敏 | 保留。注意退出码 2 表示有 blocked、不是通过；不能把“expired 组全过、fresh 组 blocked”写成 G2 完成。唯一真实写动作是 MP-36 的 pay（以及 MP-11 首次登录产生会话）；MP-36 不可逆。 |

### 2.3 G1/G2 条目可达性（本轮种子口径）

| 条目 | 现方案可达性 | 依据/说明 | 处置建议 |
|---|---|---|---|
| MP-04 商户列表 | 可行，前提是 CRED 密钥正确 | `seed-w190.mjs:281` 写 16 家；`V1__cred_schema.sql:23-43`；但 #15 的测试 key 会导致解密失败 | 强制 CRED key 并验证；不把 seed 后默认测试 key 的结果当证据。 |
| MP-05 红黑榜分页 | 可行，但 02:00 后字段漂移 | `seed-w190.mjs:348` 写 16 条 + 既有 W185 5 条；`RedBlackMapper.java:29-32,38,54` | 在窗口中执行；记录刷新时间；按 #5 更正 DESIGN。 |
| MP-06 无档案 404+3006 | 种子不可达（设计已承认） | 1003 为 REGULATOR/OPERATOR 类身份；无种子可改变；DESIGN `:3` 的“不能承诺”成立 | 保持“不能承诺”，不要用 W190 种子伪造 MP-06。 |
| MP-08 钱包流水 | 可行，但 hash 非真链 | `seed-w190.mjs:369` 写 21 条；`WalletController.java:41,53`；`HashTailVerifier` 无生产调用方 | 走查列表/分页可；不要调用导出接口作 P1 证据，不要声称链校验通过。 |
| MP-23/24 配送单 | 可行 | `seed-w190.mjs:423-449` 写 2 条；`delivery` 路由与状态语义（无参路由不存在；`O-` 走不存在；非 DELIVERING 的 rider-location 为 422+3007） | 按设计记录可达分支；无参和 `O-` 只能记接口不存在/404，不能造 200。 |
| MP-37 订单列表 | 可行，前提是月表存在且列齐全 | `V1__trade_schema.sql:32-54`、`V4`、`V5`；`seed-w190.mjs:391` 写 22 条 | 核对 `order_202612` 存在及收货列；修正 `delivery_order_id` 描述；确认 buyer 1001 的 token。 |
| MP-40 取消订单 001 | **当前方案必然失败** | `seed` 不写 escrow；`OrderDao.java:181-202` 要求 escrow 条件更新命中；`OrderCommandService.java:623-641` 捕获后返回 500/5000；`OrderQueryService.java:189-190` escrow 查询为空 | 按 #9 补 escrow，并处理 #12 的自动关单；否则须在执行记录中明确写“未通过”，不能写成已达成。 |
| MP-41 确认收货 003 | 当前只能 403+2003（MFA 缺口），且 escrow 也缺 | `OrderCommandService.java` 的 accept 路径要求 MFA；seed 只有 003 SHIPPED；设计已注明无 MFA 设置接口 | 继续按“记录 403+2003”处理；若未来补 MFA 绑定，还要按 #9 补 003 的 escrow，否则 accept 会因释放托管未命中回滚。 |
| MP-43 评价 004 | 可行（不读 escrow） | 004 为 COMPLETED；`trade_review` 由真实 POST 生成；seed 不预插评价；订单评价路径不要求 escrow | 需要 1001 的 fresh token；评价会产生评论文本/证据文件，走查后按计划留存。 |

## 3. 必须补的前提条件（执行前逐项打勾）

1. **补 `trade.escrow_202612`**：按 §2.1 #9 给 22 条订单各补 1 行（至少 001；001/002/003/005–022 FROZEN，004 RELEASED），金额、buyer、创建时间与订单一致，hash 为 64 位 hex，`channel_order_no` NULL；加入 `targetTables`、存在性检查、备份、冲突预检、写后回读断言和历史清理/恢复说明。
2. **控制 TRADE 自动关单**：确认 TRADE 当前是否运行、是否连同一库。若运行，必须在灌库或走查前暂停自动流，或临时放大 `TRADE_PAY_TIMEOUT`（至少覆盖走查窗口）或 `TRADE_SCAN_INTERVAL_MS`；无论采用哪种方式，都要由 PM 批准、在报告中记录，并在结束后恢复。否则补完 escrow 后 001/002 会被 60 秒调度关单，MP-40/MP-36 样本丢失。
3. **强制并校验 CRED 密钥**：`--apply` 时必须提供 `CRED_CONTAINER`（或真实 CRED 的 key 注入方式），校验 AES key 能解密已知真实商户、HMAC key 能算出已知 `license_no_hash`；不满足直接中止。禁止使用 `TEST_KEY` 和 `w190-hash-merchant-*` 写入真实库；不得在日志中打印 key。
4. **消除 `INSERT IGNORE` 静默失败**：先按主键/唯一键判重，再普通 INSERT（或显式 `ON DUPLICATE KEY UPDATE` 且校验行内容）；事务内任何真实错误中止。apply 后逐表回读并断言准确行数与关键字段（含 escrow），不要只打印 `before -> after`。
5. **核对真实库结构**：只读查看 `trade.order_202612`、`trade.escrow_202612`、`acc.wallet_flow_202612` 是否存在；核对 `order_202612` 是否含 `receiver_name/receiver_phone/receiver_address`（V4）以及是否有 `delivery_order_id`（V5）；核对 escrow 是否有 `uk_order`/字段类型。缺表/缺列必须中止，不建表、不 ALTER。
6. **锁定红黑榜刷新窗口**：决定在 02:00（Asia/Shanghai）前完成 MP-05 走查，或接受 02:00 后 `name` 脱敏、`reason/effective_at/updated_at` 漂移（ID 不变）。在报告中写明执行时刻与下一次刷新时刻；不要声称 W185 行被删或 ID 被重排。
7. **修正 probe 的 MP-13 无效商户参数**：把 `m_w190_missing` 改为合法且确认不存在的纯数字业务号（如 `m_999999`），并把预期改为 404+3006；若真实库已有该号，必须换号并重新核对。DESIGN `:238` 同步改正。
8. **准备 G2 输入与断言**：提供 fresh `sub=1001/role=CONSUMER` token；提供一枚未消费、未过期的验证码票据供 MP-11 首次登录；probe 增加“expired 文件确已过期”“fresh 文件 sub/role 正确”的前置断言。确认服务栈正在 `http://127.0.0.1:8081/api/v1`，确认 002 仍为 PENDING_PAYMENT、005 仍为 PAID 且 events 为空。MP-36 会不可逆地把 002 改为 PAID，且不会补 escrow，需提前记录接受该状态变化。
9. **增强备份与回滚证据**：备份包含 escrow 与所有实际写入表；`mysqldump` 增加 `--set-gtid-purged=OFF`、`--no-tablespaces`（按实际 MySQL 版本/权限确认），检查 stdout 非空且包含 INSERT，记录每表行数、文件 SHA256；失败时清理空目录。恢复步骤先在临时库演练或在报告中明确未演练。
10. **更正 DESIGN 表述并同步 PLAN/DECISIONS（由文档负责人修改，本复核不代改）**：
    - `:15`、`:109`、`:210` 的 “整表 delete+insert / W185 5 条重建” → upsert + 落榜删除、ID 稳定、字段漂移；
    - `:64`、`:153` 的 “没有 `delivery_order_id` / 列不兼容” → 以 V5 遍历补列的事实为准，执行前核对真实列；
    - `:232` 的 “在内存/请求头构造 token” → 读取既有 token 文件，不签名不伪造；
    - `:238` 的 MP-13 路径与 404 预期 → 合法纯数字不存在商户；
    - `:220-226` 备份清单补 escrow、非空/行数/SHA256 校验；
    - `:149` 的订单条数说明可保留（005 单独 PAID + 006–022 17 条 = 18 条 PAID）。

## 4. 未核实项（未连库、未起栈，不得写成已验证）

- `trade.order_202612`、`trade.escrow_202612`、`acc.wallet_flow_202612` 是否真实存在；`order_202612` 是否含 V4 收货三列和 V5 `delivery_order_id`；`escrow_202612` 是否存在且结构一致。
- CRED 实际使用的 key、容器名/key 名与本方案的关系；真实库中 W190 号段与既有数据是否冲突。
- 服务栈是否运行在 8081、TRADE 调度器是否正在运行及本轮扫描时刻、是否有其他 Bot/任务同时写入这些表。
- 1003 页面入口与 MFA 能力；`cred.credit_score`/红黑榜刷新在 02:00 是否实际触发。
- MySQL 版本、GTID/表空间权限、备份文件能否成功恢复到临时库。
- MP-11 的可消费验证码票据来源；MP-06 的页面可达性仅按 DESIGN 记录，不因本轮灌库改变。
- seed 的 `MYSQL_PWD` 透传是否依赖宿主环境；当前未执行，无法验证连接参数。

## 5. 复核方法与只读证据

- 只读阅读三份草案、`openspec` 相关规格、CRED/ACC/TRADE/DELIVERY 的 migration DDL、`OrderCommandService`/`OrderDao`/`OrderQueryService`/`OrderAutoFlowScheduler`/`OrderAutoFlowService`/`OrderMonthCatalog`、`RedBlackRefreshService`/`RedBlackMapper`/`CredScheduleConfiguration`、`JwtAuthFilter`/网关白名单、`probe-401.mjs` 与 `seed-w190.mjs` 相关行。
- 只读检查 `.tmp/w185/sessions/consumer.json` 的 JWT claims（未打印 token）；检查 `.tmp/w190/fresh-consumer-token.json`、`.tmp/w190/captcha-token.txt` 不存在。
- 未执行 `node .tmp/w190/seed-w190.mjs`（包括 dry-run）、未执行 `node .tmp/w190/probe-401.mjs`（包括 dry-run）、未执行任何 SQL、未构建、未启动容器/服务、未修改 `.tmp/w190/` 三份草案、未修改 PLAN/DECISIONS/台账。
- 本文件写入后，仍只做只读校验与 `git status` 核对；实测结果见交付回执。
