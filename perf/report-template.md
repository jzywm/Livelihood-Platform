# 压测报告模板 —— ACC 四跳本机冒烟（任务 5.3）

> 用法：把本文件**复制**到结果目录 `perf/results/acc-load-<yyyyMMdd-HHmmss>/report.md`，逐项回填，**不要直接改本模板**。
> 口径来源：design **D9**（报告口径）/ **D8**（429 单列）/ **D4**（线程模型）/ **D10**（冒烟组）；运行方法见 `perf/README.md`；覆盖表见 `perf/COVERAGE.md`。
> 数据源：`summary.json` / `summary.md` / `coverage-runtime.md` / `coverage-runtime.csv` / `rate-curve.md` / `jmeter.log` / `acc-load.jtl`（同一轮次目录，文件名见 `perf/README.md` §5.1）。`coverage-runtime.md` 是 §4 的「本轮已覆盖 / 未覆盖 / 未执行」唯一取数源。

## 填表规则（MUST）

1. 所有 `<待填>` 必须替换。**留一个都不许归档。**
2. 确实取不到的数字，写 `未取数：<具体原因>`（例：`未取数：ACC 无 actuator，HikariCP pending 无端点`），并同时在 §6 登记。**不得留空、不得写「N/A」当结论、不得估算**。
3. 每个数字都要能指回取数位置（文件名 + 字段/命令）。指不回去的数字删掉，不要补。
4. 本模板的「参考基线」列只作对照，**不是达标判定**：本轮是本机冒烟，不产出容量结论（D9）。只有「判定」列写 `PASS` / `FAIL` 的项才是真正的验收项。
5. 一轮一报告。两轮（6.2 的复跑）各自出一份，不要合并。

## 验证状态（本模板自身）

| 项 | 状态 |
|---|---|
| 结构齐备（首页口径声明 / 指标表 / 一致性校验表 / 未覆盖项） | ✅ 已就绪 |
| 表头无空列、单元格无空缺 | ✅ 已核对（脚本：空单元格 0、表列数一致 0 偏差） |
| 未覆盖项清单与覆盖表一致 | ✅ 61 条 operationId 与 `perf/COVERAGE.md` §4 逐条相同（差异 0） |
| **用一轮真实结果填满模板且无空项** | ⛔ **未执行**——本机无 JMeter、服务未起，没有可回填的真实结果 |

**当前状态：模板已就绪，待一轮真实结果回填。** 在此之前不得声称「报告模板已验证」。
回填完成后自查（输出无命中才算填满）：

```powershell
Select-String -Path perf/results/<轮次目录>/report.md -Pattern '<待填'    # 期望：无输出
```

---

# 一、封面与口径声明

## 1.1 报告标识

| 项 | 值 |
|---|---|
| 报告标题 | ACC 四跳本机冒烟 · 第 `<待填>` 轮 |
| 轮次目录 | `perf/results/acc-load-<待填>` |
| 执行日期（本地时区） | `<待填>` |
| 执行人 | `<待填>` |
| 计划版本 | `perf/acc-load-test.jmx` @ git `<待填>`（`git rev-parse --short HEAD`；工作区有未提交改动时在 §6 记明） |
| 报告模板版本 | `perf/report-template.md`（2026-12-05 首版） |
| 本轮规模 | `<待填>` 线程 × `<待填>` 循环 = `<待填>` 次旅程，目标墙钟 `<待填>` 秒 |
| 是否满量 | `<待填：是 / 否（未满量则墙钟判定跳过）>` |

## 1.2 口径声明（MUST，逐条照抄，不得删改措辞）

1. **本报告是本机冒烟，不是 AC-NFR-7 容量结论。** 施压与被测在同一台开发机上，压测进程与被测进程争抢同一份 CPU / 内存 / 磁盘 / 网络回环，测出的时延与吞吐**不得**外推为生产容量。
2. **施压与被测同机**：JMeter、ACC、网关、MySQL、Redis、WireMock 全部跑在同一台机器上（`perf/README.md` §3）。因此 P95 里含有压测机自身的排队成本。
3. **限流为进程内实现**（D9 措辞）：限流的计数与判定均在本机单进程网关内完成，不经过独立限流服务或网关集群；实现细节为网关自研的 Redis + Lua 三级固定窗口（IP 200/s、账号级读写、路径级写 100/s / 读 1000/s），**本轮未调整任何阈值**（D8）。
4. **不覆盖**交易（trade）/ 配送（delivery）/ 信用（cred）/ 画像（profile）/ AI（aicore、assist）主链：这些域只出现在全接口冒烟组（各 1 次，断言非 5xx 非 404），不在四跳旅程内，不进 P95。
5. 本报告只回填**可回填**的 ★ 项（`services/acc/docs/test-plan.md` §3.4 / §3.7）；不可回填的容量类 ★ 项显式标「待独立容量环境标定」。

## 1.3 执行环境

| 项 | 实测值 |
|---|---|
| OS | `<待填>`（例：Windows 10.0.26300 / 10.0.26300.9974） |
| JDK | `<待填>`（`java -version` 首行） |
| Maven | `<待填>`（`mvn -v` 的 version 行） |
| Node.js | `<待填>`（`node -v`） |
| JMeter | `<待填>`（`jmeter -v` 首行）+ PTT 插件 `<待填：存在/缺失，版本>` |
| MySQL | `<待填>`（`SELECT VERSION()`）+ 库 `acc` @ `127.0.0.1:3307` |
| Redis | `<待填>`（`redis-cli INFO server` 的 `redis_version`）@ `6379` |
| WireMock | `<待填>`（`3.9.1` standalone，端口 9999） |
| ACC | `8080`，`ACC_CAPTCHA_TEST_MODE=<待填>`、`ACC_SESSION_STORE=<待填>`、Flyway 至 `<待填：V4>` |
| 网关 | `8081`，`GATEWAY_STORE=<待填>` |
| 数据库迁移 | V1 `<待填>` / V2 `<待填>` / V3 `<待填>` / V4 `<待填>`（`flyway_schema_history` 的最高 version） |
| mobile_hash 回填（D12，**已修复**） | `<待填：已生效 / 未生效>`；确认① `SELECT version FROM acc.flyway_schema_history ORDER BY installed_rank DESC LIMIT 1` = `4`；② `SELECT a.mobile_hash IS NOT NULL FROM acc.account a JOIN acc.realname_record r ON r.account_id=a.account_id WHERE r.open_id='openid-rz_<本轮首个手机号>'` = `1` |

---

# 二、指标表

> 取数主源：`summary.json`。分跳成功率用 `perf/README.md` §9.4 的命令从 `acc-load.jtl` 算。

## 2.1 四跳链路成功率

| # | 跳 | 采样器标签 | 采样数 | HTTP 200 数 | 成功率 | 429 数 | 判定 |
|---|---|---|---:|---:|---:|---:|---|
| 1 | 注册 | `JOURNEY-01-注册 POST /acc/register` | `<待填>` | `<待填>` | `<待填>%` | `<待填>` | `<待填>` |
| 2 | 实名回调 | `JOURNEY-02-实名回调 POST /acc/realname/callback` | `<待填>` | `<待填>` | `<待填>%` | `<待填>` | `<待填>` |
| 3 | 登录 | `JOURNEY-06-登录 POST /acc/auth/login` | `<待填>` | `<待填>` | `<待填>%` | `<待填>` | `<待填>` |
| 4 | 业务读 | `JOURNEY-07-业务读 GET /acc/wallet/flows` | `<待填>` | `<待填>` | `<待填>%` | `<待填>` | `<待填>` |
| — | 链路内其余采样器（取挑战 / 读答案 / 校验 / 业务写） | `JOURNEY-03/04/05/08-*` | `<待填>` | `<待填>` | `<待填>%` | `<待填>` | `<待填>` |

判定口径：`PASS` = 该跳 200 数 = 采样数（且 429 已单列）。`mobile_hash` 回填已修复（D12，见 `perf/README.md` §7.1）：若仍出现 `401 + 2001`，说明 V4 迁移未应用或回填未生效，按 §7.1 两条确认后如实写「登录未通过（V4/mobile_hash 未生效）」，**不得**把「登录 0%」写成「链路跑通」。

## 2.2 核心指标

| 指标 | 取数位置 / 命令 | 参考基线（仅对照） | 实测 | 判定 |
|---|---|---|---|---|
| 账户行数增量 | `summary.json` → `accountDelta` / `expectedAccountDelta`；等价 `jmeter.log` 的 `PERF-ACCOUNT-DELTA` | 增量 = 线程 × 循环（本轮 `<待填>`） | `<待填>` | `<待填>` |
| 业务读 P95 | `summary.json` → `hopLatency` 中 `JOURNEY-07-*` 的 `p95` | ≤ 500 ms（`test-plan.md` §3.7，**非本轮标准**） | `<待填>` ms | `记录` |
| 业务写 P95 | `summary.json` → `hopLatency` 中 `JOURNEY-08-*` 的 `p95` | ≤ 3 s（同上） | `<待填>` ms | `记录` |
| 连接池 pending | **无指标端点**（ACC 未引 actuator/Micrometer）。替代观测：`mysql -h127.0.0.1 -P3307 -uroot -p*** -e "SHOW GLOBAL STATUS WHERE Variable_name IN ('Threads_connected','Threads_running','Max_used_connections')"`，压测中另开一窗每 10s 采一次取峰值 | HikariCP ≤80%（`test-plan.md` §3.7，**非本轮标准**） | `<待填：峰值 Threads_running / Max_used_connections；并注明「替代口径」>` | `记录` |
| 429 计数 | `summary.json` → `throttled429`（**单列，不进失败率**，D8） | 预期 0（网关侧约 83 请求/s ≈ IP 桶 200/s 的 42%；回调与业务写直连 ACC，不经网关限流） | `<待填>` | `<待填：0 → 未触限；>0 → 写明触发桶与计数>` |
| 失败率（不含 429） | `summary.json` → `failureRateExcluding429`（分母 = 旅程采样数 − 429） | ≤ 1%（`summarize-jtl.mjs` 默认上限） | `<待填>%` | `<待填>` |
| 压测机 CPU 峰值 | `Get-Counter '\Processor(_Total)\% Processor Time' -SampleInterval 5 -MaxSamples 120` 取 `CookedValue` 峰值（另开窗口，与压测同时间段） | ≤70% 持续 5min 不扩容（同上，**非本轮标准**） | `<待填>%` | `<待填：>90% 时本轮结果标注不可用>` |
| 墙钟 | `summary.json` → `wallSeconds`、`checks.wallClockOk` | 目标 `<待填>` 秒 ±5% | `<待填>` 秒 | `<待填>` |
| 实际速率曲线结论 | `rate-curve.md` §3：首分钟 / 完整分钟中位数 / 最后完整分钟 / 前密后疏判定 | 无前密后疏 | `<待填：首分钟 X、中位数 Y、最后完整分钟 Z、判定 …>` | `<待填>` |

## 2.3 JDBC 断言汇总

| 项 | 取数位置 | 实测 | 判定 |
|---|---|---|---|
| JDBC 采样数 | `summary.json` → `jdbc.total` | `<待填>` | — |
| JDBC 失败数 | `summary.json` → `jdbc.errors` | `<待填>` | `<待填>` |
| 基线账户数 | `jmeter.log` 的 `PERF-BASELINE accountCount=` | `<待填>` | — |
| 终值账户数 | `jmeter.log` 的 `PERF-ACCOUNT-DELTA ... final=` | `<待填>` | — |

## 2.4 冒烟组（单独成表，不进 P95）

| 项 | 取数位置 | 实测 | 判定 |
|---|---|---|---|
| 冒烟采样数 | `summary.json` → `smoke.total` | `<待填>`（静态应为 144） | — |
| 冒烟失败数 | `summary.json` → `smoke.errors` | `<待填>` | `<待填>` |
| 冒烟 429 | `summary.json` → `smoke.throttled` | `<待填>` | `<待填>` |
| 已起服务数 | `Get-NetTCPConnection -State Listen -LocalPort 8080,8081,8082,8083,8084,8085,8086,8087,8088` | `<待填>` / 9 | — |

---

# 三、一致性校验表

> 只列 **JMX 里真实存在**的断言，加上压测后的库侧复核。**没有实现的校验项如实标「本轮未覆盖」，不得留空、不得假装通过。**

## 3.1 JMX 内断言（逐条）

| # | 断言 | 采样器 / 位置 | 断言内容 | 实测 | 判定 |
|---|---|---|---|---|---|
| 1 | 基线账户数 | `JDBC-基线-账户总数` + `POST-基线-写props` | `SELECT COUNT(*) FROM account`，无结果即失败；基线写入 `perf.baselineAccountCount` | `<待填：baseline>` | `<待填>` |
| 2 | 回调建户 | `JDBC-账户存在-by-accountId` + `ASSERT-JDBC-账户行存在` | 按回调返回的 `accountId`（去掉 `acc_` 前缀）查 `account`，`cnt ≥ 1` | `<待填：失败数>` | `<待填>` |
| 3 | 账户增量 | `JDBC-终值-账户总数` + `ASSERT-JDBC-账户增量等于旅程数` | `终值 − 基线 == accThreads × accLoops` | `<待填：delta / expected>` | `<待填>` |
| 4 | 登录未被 2001 拒绝 | `ASSERT-登录不得返回2001` | 响应体不含 `"code":2001` | `<待填：命中数>` | `<待填>` |
| 5 | 业务码 0 / 429 单列 | `ASSERT-业务码0-429单列` | 非 429 且非 200 → 失败；业务码 ≠ 0 → 失败；429 放行并计入 `throttled` | `<待填：失败数>` | `<待填>` |
| 6 | 三块口径汇总 | `TEARDOWN-账户增量断言(1x1)` 的 `STATS-三块口径-失败率-429-JDBC` | 输出 `PERF-SUMMARY …` 一行 | `<待填：该行原文>` | `<待填>` |

## 3.2 库侧复核（压测后另跑）

| 校验 | 命令 | 期望 | 实测 | 判定 |
|---|---|---|---|---|
| 测试账户数（按回调标记） | `mysql -N -e "SELECT COUNT(DISTINCT account_id) FROM acc.realname_record WHERE open_id LIKE 'openid-rz!_%' ESCAPE '!'"` | 本轮旅程数 `<待填>` | `<待填>` | `<待填>` |
| 账户行数（按标记 join） | `mysql -N -e "SELECT COUNT(*) FROM acc.account a JOIN acc.realname_record r ON r.account_id=a.account_id WHERE r.open_id LIKE 'openid-rz!_%' ESCAPE '!'"` | 同上 | `<待填>` | `<待填>` |
| 流水数（本轮写路径） | `mysql -N -e "SELECT COUNT(*) FROM acc.wallet_flow_202612 WHERE channel_order_no LIKE 'perf-%'"` | 本轮旅程数 `<待填>`（每旅程写 1 条，`channelOrderNo=perf-<bizId>`） | `<待填>` | `<待填>` |
| 流水总数（含预灌） | `mysql -N -e "SELECT COUNT(*) FROM acc.wallet_flow_202612"` | 预灌行数 + 本轮旅程数。预灌口径：`未预灌=0` 或 `25000`（`generate-flows.mjs` 四张月表各 25,000） | `<待填>`（并写明用的哪种预灌） | `<待填>` |
| 余额 | **本轮 JMX 无余额断言，也无余额复核脚本** | — | `本轮未覆盖` | `未覆盖` |
| 哈希链完整性 | **本轮 JMX 无验链断言**（`perf/generate-flows.mjs` 内置的按账户+月成链校验只覆盖**生成物自身**，不覆盖本轮 API 写入的行） | — | `本轮未覆盖` | `未覆盖` |
| 幂等键冲突 | `mysql -N -e "SELECT COUNT(*) FROM acc.wallet_flow_202612 WHERE channel_order_no LIKE 'perf-%' GROUP BY channel_order_no HAVING COUNT(*)>1"` | 空结果（0 行） | `<待填>` | `<待填>` |

> 余额与哈希链是 `test-plan.md` §3.6 的专项，但本轮 JMX **没有**实现它们；本报告只能记「未覆盖」并写进 §6。**不要**用 `generate-flows.mjs --check` 的 `hash_chain=ok` 冒充本轮写入链的校验——它验的是离线生成的 SQL 文件，不是压测写进去的流水。

## 3.3 重置脚本两轮结果（`testdata/reset/reset-testdata.sql`）

| 轮次 | `test_accounts_selected` | `remaining_openid_rz` | 18 张月表删除行数 | `wallet_binding` | `account` | `realname_record` | 退出码 |
|---|---:|---:|---|---:|---:|---:|---:|
| 第 1 次（开跑前） | `<待填>` | `<待填>` | `<待填>` | `<待填>` | `<待填>` | `<待填>` | `<待填>` |
| 第 2 次（紧接着再跑） | `<待填>`（必须 0） | `<待填>`（必须 0） | `<待填>`（必须全 0） | `<待填>` | `<待填>` | `<待填>` | `<待填>` |

判定：第 2 次 `test_accounts_selected = 0` 且每条 `DELETE` 都是 `Query OK, 0 rows affected`、`remaining_openid_rz = 0`。号段外数据（`openid-prod_*` 等）两轮后行数不变。
执行命令见 `testdata/reset/README.md` §5（必须 root/DBA，`--verbose --verbose` 才看得到逐条行数）。

## 3.4 快照恢复行数

| 项 | 命令 | 期望 | 实测 | 判定 |
|---|---|---|---|---|
| 生成快照 | `mysqldump --host=127.0.0.1 --port=3307 --user=root --password=*** --databases acc --tables <表...> > testdata/snapshots/acc-<轮次>-<yyyyMMddHHmm>.sql` | 文件存在、无报错 | `<待填：文件名>` | `<待填>` |
| 恢复 | 建临时库 `acc_restore` → `mysql --database=acc_restore < testdata/snapshots/<文件>` | 导入退出码 0 | `<待填>` | `<待填>` |
| 行数比对 | `mysql -N -e "SELECT COUNT(*) FROM acc.<表>"` 与 `SELECT COUNT(*) FROM acc_restore.<表>` | 两侧相等 | `<待填：源 / 恢复>` | `<待填>` |

> 快照是**数据快照**（`mysqldump` 产物），恢复前目标库的表结构须已由 Flyway 建好。仓内已有一份样例：`testdata/snapshots/wallet_flow-100k.sql`（MySQL 8.0.35 dump，100,000 行流水）。

---

# 四、未覆盖项

## 4.1 142 → 144 的差异说明（照抄，不得简化）

- 任务原文「9 个服务共 142 个 operation」中的 **142** 实际是 **8 个业务服务**的 operation 之和（acc 21 + aicore 13 + assist 8 + cred 14 + delivery 38 + prod 18 + profile 11 + trade 19 = 142）。
- 实测总数 **144** = 142 + **gateway 的 2 个运维 operation**（`GET /gateway/health` → `gatewayHealth`、`GET /gateway/routes` → `gatewayRoutes`）。
- 二者不冲突：差异原因就是「9 个服务」把 gateway 计入了服务数，而 142 只算了业务契约。覆盖表不硬编码 142，以 `generate-smoke.mjs` 实时解析 `services/<svc>/docs/openapi.yaml` 为准。
- 当前分类：**144 总数 / 83 严格已覆盖 / 61 需 fixture 未覆盖**（`perf/COVERAGE.md` §1–§2）。
  生成时间**以 `perf/COVERAGE.md` 头部「生成时间」为准**（该文件由 `node perf/scripts/generate-smoke.mjs` 重生成，时间戳随之变；本表抄写自该文件，重生成后须同步）。

## 4.2 按服务统计（静态基线 + 本轮实测）

> **本轮三列的取数源：`coverage-runtime.md`（或 `coverage-runtime.csv`）逐 label 明细按服务聚合。**
> 口径：`status=未覆盖` 且 `staticKind=fixture` → 记「本轮未覆盖」；`staticKind=strict` 且 `status=未覆盖` → 记「本轮严格项失败」；该服务的 label 整批 `responseCode=000`/传输失败（服务未起）→ 记「本轮未执行」。`summary.json` → `runtimeCoverage` 是同一批数字的机器可读版本，可用于交叉核对。

| 服务 | operation 数 | 静态已覆盖（严格） | 静态未覆盖（需 fixture） | 本轮严格项失败数 | 本轮未覆盖数 | 本轮未执行（服务未起） |
|---|---:|---:|---:|---:|---:|---|
| acc | 21 | 18 | 3 | `<待填>` | `<待填>` | `<待填>` |
| aicore | 13 | 8 | 5 | `<待填>` | `<待填>` | `<待填>` |
| assist | 8 | 8 | 0 | `<待填>` | `<待填>` | `<待填>` |
| cred | 14 | 6 | 8 | `<待填>` | `<待填>` | `<待填>` |
| delivery | 38 | 16 | 22 | `<待填>` | `<待填>` | `<待填>` |
| gateway | 2 | 2 | 0 | `<待填>` | `<待填>` | `<待填>` |
| prod | 18 | 10 | 8 | `<待填>` | `<待填>` | `<待填>` |
| profile | 11 | 10 | 1 | `<待填>` | `<待填>` | `<待填>` |
| trade | 19 | 5 | 14 | `<待填>` | `<待填>` | `<待填>` |
| **合计** | **144** | **83** | **61** | `<待填>` | `<待填>` | `<待填>` |

口径：严格项断言**非 5xx 且非 404**；需 fixture 项仍各发 1 次，`404` 记「未覆盖」**不记通过**（`404` 无法区分「资源不存在」与「路由未装配」）。服务未起时整块失败，记「未执行」，同样不算通过。

## 4.3 静态未覆盖清单（61 条，摘自 `perf/COVERAGE.md` §4）

> 这一列是**计划属性**，不随轮次变化：`openapi.yaml` 变更后重跑 `node perf/scripts/generate-smoke.mjs`，再同步本表。
> 若本轮通过新增 fixture 让某项真正命中（非 404），在 §4.4 登记，不要直接改本表。

| operationId | 方法 | 路径 | 缺什么 |
|---|---|---|---|
| `get__acc_realname_status` | GET | `/acc/realname/status` | 必填查询参数 bizId |
| `put__acc_wallet_bindings_bindingId_` | PUT | `/acc/wallet/bindings/{bindingId}` | 路径参数 {bindingId} |
| `delete__acc_wallet_bindings_bindingId_` | DELETE | `/acc/wallet/bindings/{bindingId}` | 路径参数 {bindingId} |
| `post__aicore_ocr_tasks_taskId_corrections` | POST | `/aicore/ocr/tasks/{taskId}/corrections` | 路径参数 {taskId} |
| `post__aicore_ocr_tasks_taskId_adopt` | POST | `/aicore/ocr/tasks/{taskId}/adopt` | 路径参数 {taskId} |
| `get__aicore_tasks_taskId_` | GET | `/aicore/tasks/{taskId}` | 路径参数 {taskId} |
| `get__aicore_vision_reviews_reviewId_` | GET | `/aicore/vision/reviews/{reviewId}` | 路径参数 {reviewId} |
| `post__aicore_vision_reviews_reviewId_verdict` | POST | `/aicore/vision/reviews/{reviewId}/verdict` | 路径参数 {reviewId} |
| `get__cred_merchants_merchantId_` | GET | `/cred/merchants/{merchantId}` | 路径参数 {merchantId} |
| `put__cred_merchants_merchantId_` | PUT | `/cred/merchants/{merchantId}` | 路径参数 {merchantId} |
| `get__cred_merchants_merchantId_price` | GET | `/cred/merchants/{merchantId}/price` | 路径参数 {merchantId} |
| `put__cred_merchants_merchantId_price` | PUT | `/cred/merchants/{merchantId}/price` | 路径参数 {merchantId} |
| `put__cred_merchants_merchantId_commitment` | PUT | `/cred/merchants/{merchantId}/commitment` | 路径参数 {merchantId} |
| `put__cred_merchants_merchantId_age_gate` | PUT | `/cred/merchants/{merchantId}/age-gate` | 路径参数 {merchantId} |
| `get__cred_persons_personId_` | GET | `/cred/persons/{personId}` | 路径参数 {personId} |
| `get__cred_scores_subjectId_` | GET | `/cred/scores/{subjectId}` | 路径参数 {subjectId} |
| `get__delivery_orders_orderId_` | GET | `/delivery/orders/{orderId}` | 路径参数 {orderId} |
| `get__delivery_orders_orderId_track` | GET | `/delivery/orders/{orderId}/track` | 路径参数 {orderId} |
| `get__delivery_orders_orderId_rider_location` | GET | `/delivery/orders/{orderId}/rider-location` | 路径参数 {orderId} |
| `post__delivery_orders_orderId_urge` | POST | `/delivery/orders/{orderId}/urge` | 路径参数 {orderId} |
| `post__delivery_orders_orderId_confirm` | POST | `/delivery/orders/{orderId}/confirm` | 路径参数 {orderId} |
| `get__delivery_orders_orderId_refund` | GET | `/delivery/orders/{orderId}/refund` | 路径参数 {orderId} |
| `post__delivery_orders_orderId_accept` | POST | `/delivery/orders/{orderId}/accept` | 路径参数 {orderId} |
| `post__delivery_orders_orderId_reject` | POST | `/delivery/orders/{orderId}/reject` | 路径参数 {orderId} |
| `post__delivery_orders_orderId_progress` | POST | `/delivery/orders/{orderId}/progress` | 路径参数 {orderId} |
| `post__delivery_orders_orderId_transfer` | POST | `/delivery/orders/{orderId}/transfer` | 路径参数 {orderId} |
| `post__delivery_rider_tasks_orderId_accept` | POST | `/delivery/rider/tasks/{orderId}/accept` | 路径参数 {orderId} |
| `get__delivery_rider_orders_orderId_` | GET | `/delivery/rider/orders/{orderId}` | 路径参数 {orderId} |
| `post__delivery_rider_orders_orderId_status` | POST | `/delivery/rider/orders/{orderId}/status` | 路径参数 {orderId} |
| `post__delivery_ops_orders_orderId_assign` | POST | `/delivery/ops/orders/{orderId}/assign` | 路径参数 {orderId} |
| `post__delivery_ops_orders_orderId_reassign` | POST | `/delivery/ops/orders/{orderId}/reassign` | 路径参数 {orderId} |
| `post__delivery_ops_orders_orderId_cancel` | POST | `/delivery/ops/orders/{orderId}/cancel` | 路径参数 {orderId} |
| `post__delivery_ops_orders_orderId_restore` | POST | `/delivery/ops/orders/{orderId}/restore` | 路径参数 {orderId} |
| `post__delivery_ops_alerts_alertId_resolve` | POST | `/delivery/ops/alerts/{alertId}/resolve` | 路径参数 {alertId} |
| `get__delivery_ops_riders_candidates` | GET | `/delivery/ops/riders/candidates` | 必填查询参数 orderId |
| `get__delivery_ops_riders_riderId_` | GET | `/delivery/ops/riders/{riderId}` | 路径参数 {riderId} |
| `post__delivery_ops_riders_riderId_status` | POST | `/delivery/ops/riders/{riderId}/status` | 路径参数 {riderId} |
| `post__delivery_ops_riders_riderId_verify` | POST | `/delivery/ops/riders/{riderId}/verify` | 路径参数 {riderId} |
| `get__prod_items_itemId_` | GET | `/prod/items/{itemId}` | 路径参数 {itemId} |
| `get__prod_items_itemId_skus` | GET | `/prod/items/{itemId}/skus` | 路径参数 {itemId} |
| `get__prod_items_itemId_reviews` | GET | `/prod/items/{itemId}/reviews` | 路径参数 {itemId} |
| `post__prod_items_itemId_delist` | POST | `/prod/items/{itemId}/delist` | 路径参数 {itemId} |
| `post__prod_items_itemId_review` | POST | `/prod/items/{itemId}/review` | 路径参数 {itemId} |
| `get__prod_suppliers_supplierId_` | GET | `/prod/suppliers/{supplierId}` | 路径参数 {supplierId} |
| `get__prod_seckill_activities_actId_` | GET | `/prod/seckill/activities/{actId}` | 路径参数 {actId} |
| `post__prod_seckill_activities_actId_order` | POST | `/prod/seckill/activities/{actId}/order` | 路径参数 {actId} |
| `get__profile_merchants_merchantId_` | GET | `/profile/merchants/{merchantId}` | 路径参数 {merchantId} |
| `get__trade_orders_orderId_` | GET | `/trade/orders/{orderId}` | 路径参数 {orderId} |
| `post__trade_orders_orderId_pay` | POST | `/trade/orders/{orderId}/pay` | 路径参数 {orderId} |
| `post__trade_orders_orderId_cancel` | POST | `/trade/orders/{orderId}/cancel` | 路径参数 {orderId} |
| `get__trade_orders_orderId_events` | GET | `/trade/orders/{orderId}/events` | 路径参数 {orderId} |
| `post__trade_orders_orderId_ship` | POST | `/trade/orders/{orderId}/ship` | 路径参数 {orderId} |
| `post__trade_orders_orderId_accept` | POST | `/trade/orders/{orderId}/accept` | 路径参数 {orderId} |
| `post__trade_orders_orderId_refund` | POST | `/trade/orders/{orderId}/refund` | 路径参数 {orderId} |
| `post__trade_orders_orderId_dispute` | POST | `/trade/orders/{orderId}/dispute` | 路径参数 {orderId} |
| `get__trade_disputes_disputeId_` | GET | `/trade/disputes/{disputeId}` | 路径参数 {disputeId} |
| `post__trade_orders_orderId_return` | POST | `/trade/orders/{orderId}/return` | 路径参数 {orderId} |
| `post__trade_returns_returnId_review` | POST | `/trade/returns/{returnId}/review` | 路径参数 {returnId} |
| `post__trade_returns_returnId_ship_back` | POST | `/trade/returns/{returnId}/ship-back` | 路径参数 {returnId} |
| `post__trade_orders_orderId_review` | POST | `/trade/orders/{orderId}/review` | 路径参数 {orderId} |
| `post__trade_home_services_orderId_accept` | POST | `/trade/home-services/{orderId}/accept` | 路径参数 {orderId} |

## 4.4 本轮转为已覆盖 / 本轮新增未覆盖

| operationId | 变化 | 依据（响应码 / 原因） |
|---|---|---|
| `<待填>`（无则写「无」） | `<待填：转已覆盖 / 新增未覆盖 / 未执行>` | `<待填>` |

## 4.5 本轮未纳入的域

- 交易主链（trade）、配送主链（delivery）、信用主链（cred）、画像（profile）、AI（aicore / assist）：**不在四跳旅程内**，只参与冒烟组（各 1 次）。
- 生产级第三方通道（真实微信/支付宝实名、支付通道、短信）：用 WireMock 替身（`testdata/fixtures/wiremock/`，固定 3ms 延迟），**替身延迟单独说明**：它计入注册 P95，本轮注册 P95 `<待填>` 中替身贡献约 3ms × `<待填：1 次/旅程>`。
- 真实容量场景（soak、双实例、主从分离、热点账户二八分布、跨库分表压测）：**本轮不覆盖**，见 `test-plan.md` §3.5 的 PERF-01…PERF-12。

---

# 五、失败与处置记录

| # | 症状（采样器 / 消息） | 数量 | 判读 | 处置 / 结论 |
|---|---|---:|---|---|
| 1 | `<待填>`（无则写「无」） | `<待填>` | `<待填>` | `<待填>` |

> 429 必须单列在此（并已计入 §2.2 的「429 计数」），**不得**被并进失败率、**不得**通过调阈值消掉（D8）。

---

# 六、结论与限制

## 6.1 结论（只写本轮能证明的事）

- 四跳链路：`<待填：注册/回调/登录/业务读各自的成功率与结论>`。登录为 0% 且响应为 `401 + 2001` 时，写「登录未通过：V4 迁移未应用 / `mobile_hash` 回填未生效」，并按 §1.3 的「mobile_hash 回填」行给出确认结果。
- 数据一致性：`<待填：增量断言 / 重置两轮 / 快照恢复 的结论>`。
- 速率分布：`<待填：是否均匀铺满目标墙钟，依据 rate-curve.md>`。
- **不能证明的事**：容量、SLO、多机扩展性、跨域主链——本机单机冒烟不具备这些条件（D9）。

## 6.2 限制与未覆盖（逐条登记，不得省略）

| # | 限制 / 未覆盖 | 影响 | 后续 |
|---|---|---|---|
| 1 | 余额校验未实现（JMX 无断言、无复核脚本） | 无法证明记账金额正确 | 待补（登记到 tasks / 下一轮） |
| 2 | 哈希链完整性未在本轮写入数据上验证 | 无法证明 API 写入的链连续 | 待补 |
| 3 | 连接池 pending 无指标端点，用 MySQL 会话数替代 | 无法直接读 HikariCP 队列 | 待引 actuator 或另采 |
| 4 | 61 个需 fixture 的 operation 未覆盖 | 覆盖声明不完整 | 见 §4.3 |
| 5 | 交易/配送/信用/画像/AI 主链未压测 | 覆盖范围仅 ACC 四跳 | 下一轮 |
| 6 | 施压与被测同机 | 时延/吞吐不可外推 | 独立容量环境 |
| 7 | `<待填：本轮其它限制>` | `<待填>` | `<待填>` |

---

# 七、归档清单（缺一项都不算归档完成）

| # | 文件 / 动作 | 状态 |
|---|---|---|
| 1 | `acc-load.jtl` | `<待填：有/无>` |
| 2 | `jmeter.log`（含 `PERF-BASELINE` / `PERF-ACCOUNT-DELTA` / `PERF-SUMMARY` 三行） | `<待填>` |
| 3 | `html/index.html`（Dashboard，已注入 `perf-summary` 区块） | `<待填>` |
| 4 | `summary.json` / `summary.md` / `summary.html` | `<待填>` |
| 5 | `coverage-runtime.md` / `coverage-runtime.csv`（§4 的取数源） | `<待填>` |
| 6 | `rate-curve.md` / `rate-curve.csv` / `rate-curve.json` | `<待填>` |
| 7 | `verify-plan.txt`（`node perf/scripts/verify-plan.mjs` 输出） | `<待填>` |
| 8 | 本报告 `report.md` | `<待填>` |
| 9 | 重置脚本两轮输出（§3.3 的截图或文本） | `<待填>` |
| 10 | 快照文件（`testdata/snapshots/`，不入库） | `<待填>` |

> 属性临时文件 `%TEMP%\acc-load-<guid>.properties` **不在归档清单内**：`run-load.ps1` 用完即删，且拒绝写入仓库路径。若你看到某个目录里有这份文件，说明是手工 CLI 留下的，按 `perf/README.md` §7.5 删掉。

---

# 八、签署

| 角色 | 姓名 | 日期 | 结论 |
|---|---|---|---|
| 执行 | `<待填>` | `<待填>` | `<待填>` |
| 复核 | `<待填>` | `<待填>` | `<待填>` |

---

**归档判据：本文件内 `<待填>` 数量必须为 0，且 §7 清单全部为「有」，才可归档为正式报告。**
**任何一项取不到时，写 `未取数：<具体原因>` 并在 §6.2 登记——留空或估算都不允许。**
**凭据红线：`perf/results/` 不入库、不外发；属性临时文件由 `run-load` 写到 `%TEMP%` 并在运完即删，不落仓库，归档清单里也不列它。外发只给聚合产物（`summary.*` / `rate-curve.md` / `coverage-runtime.md`）并先扫一遍明文（细则见 `perf/README.md` §5.1 / §7.5）。**