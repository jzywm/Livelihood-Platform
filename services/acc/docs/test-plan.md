# 账户服务（ACC）· accounts-funds 域测试方案

> 版本：v0.1 · 2026-09-12 · 状态：**设计稿（待评审）**
> 定位：ACC 测试基线的唯一来源，覆盖单元测试、高并发测试、集成/接口/契约/安全/韧性测试，可直接按节执行。
> 依据文档：
> - `services/acc/docs/er.md` v1.1（ER + 分库分表 + 数据字典 + 表设计说明书）
> - `services/acc/docs/openapi.yaml` v1.2.0（21 个前端接口 + 1 个外部回调，唯一可手改源）+ `services/_common/openapi.yaml`（Envelope / 错误码 / 幂等键 / 分页）
> - `services/acc/docs/README.md`（功能与质量基线，L1 ≥99.95%）
> - 《产品需求文档》v2.3 §3.4（红线 R-01~R-16）/ §5.11（I 组）/ §7（非功能需求）
> - 《产品设计文档》v1.0（基线）§5.1 / §5.14.1（I-06）/ §6.4.1 / §8（非功能设计）
> - 《高并发架构演进设计》v1.0（§2 数据层 / §3 幂等 / §4 限流熔断降级 / §5 压测）
> - 《微服务边界与职责基准》v1.6 §2.1（ACC 边界卡）
> - `DEVELOPMENT_CONSTRAINTS.md` §3 与 `docs/agent-sdlc-standard/`（测试覆盖率门禁）
> 口径冲突时依次以：openapi.yaml → er.md → PDD §5.1 → PRD §5.11 为准。

---

## 1. 范围界定与总体策略

### 1.1 域边界（ACC 测什么）

accounts-funds 域（PRD I 组）跨 ACC / SETTLE / EMP 三个服务。**本方案测试主体为 ACC**：

| ACC 承担（本方案全覆盖） | 不在本方案（边界说明） |
|---|---|
| 实名注册/回传回调/状态机（I-01，含 R-02 唯一口径） | I-02 劳务互评（EMP，ACC 不承担） |
| 钱包记账流水与汇总（I-01，纯记账簿 R-01、哈希链 R-04） | I-03 代付执行/欠薪预警/证据出证（SETTLE） |
| 收款账户绑定（I-01） | 平台结算账户对接（SETTLE，M0 对接层） |
| 人机验证 captcha（G-01 页面码，Redis） | 上述 SETTLE 能力仅以「域级集成」（§4 IT-03）覆盖 ACC↔SETTLE 协作 |
| 监管对账/资金流水审计（I-01） | — |
| 账号注销（软关闭留痕） | — |
| 强实名增强 I-06（NFC，M2） | — |

### 1.2 测试分层与环境

```
层 1 本地单测      JUnit5 + Testcontainers(MySQL8/Redis)         每次提交（G0/G1）
层 2 集成环境      SpringBootTest + WireMock(第三方 mock)        每次 MR（G2 门禁）
层 3 预发压测      双实例 + MySQL 主从 + Redis 哨兵 + JMeter      提测/上线前
层 4 生产冒烟      只读探测 + traceId 抽样核对                   每次发布后
```

测试金字塔目标配比：单元 ≈70% / 集成 ≈20% / 接口(E2E) ≈10%。

### 1.3 工具链

| 类别 | 选型 |
|---|---|
| 单元测试 | JUnit 5 + AssertJ + Mockito + jqwik（属性测试：金额/日期边界）；JaCoCo 覆盖率 |
| 数据访问层 | Testcontainers（MySQL 8.0 + Redis 7）+ Flyway（含 `wallet_flow_YYYYMM` 分表 DDL）。不用 H2（枚举/分表/唯一索引语义与 MySQL 有差异） |
| 集成测试 | Spring Boot Test + Testcontainers（MySQL 主从 / Redis / RabbitMQ 3.13）+ WireMock |
| 接口测试 | REST Assured / MockMvc；spectral（openapi 静态校验）；Pact（消费者驱动契约） |
| 压测 | 本轮：JMeter 5.6 单机 CLI（GUI 仅编排），结果用 HTML Dashboard 归档；分布式施压与 Prometheus / Grafana 实时面板留待容量轮；SkyWalking traceId 排障 |
| 安全 | OWASP ZAP + 越权矩阵自动化 + 密文落库/脱敏输出扫描脚本 |

### 1.4 质量门禁总表

| 门禁 | 标准 | 出处 |
|---|---|---|
| G0/G1 提交 | 编译 + 单元测试全绿（快、不联网） | agent-sdlc-standard |
| G2 MR | SAST/SCA/构建/测试/覆盖率 | agent-sdlc-standard |
| 覆盖率 | 新代码行/函数 ≥80%、分支 ≥75%；核心域（实名/记账/绑定）≥90% | DEVELOPMENT_CONSTRAINTS §3 |
| 红线用例 | R-01（纯记账簿无余额）/ R-02（实名不降级）/ R-04（流水只增不改+哈希链）为必测，缺失即阻断合并 | README §2 |
| 上线门禁 | §3 压测报告全部指标达标 + §7 韧性演练记录 + 缺陷 P0/P1 清零 | 高并发 §5 / PDD §8 |

---

## 2. 单元测试方案

### 2.1 测试目标

在最小隔离单元锁定核心业务规则、状态机、分表路由、幂等、加密与哈希链的正确性；三条红线（R-01/R-02/R-04）以测试兜底；达到覆盖率门禁（§1.4）。

### 2.2 测试范围

① 核心业务逻辑（6 组：实名/记账/绑定/对账/人机验证/基础设施）；② 数据访问层（Mapper/DAO、SQL、唯一索引、库层权限）；③ 边界条件与异常路径（横切）。

### 2.3 测试方法

- 业务逻辑：Mockito 纯单测（领域服务/状态机/工具类）；哈希链、金额精度用 jqwik 属性测试批量生成语料验证不变量。
- 数据访问层：Testcontainers 真实 MySQL 8 + Flyway 建表（12+2 张月表），验证 SQL、唯一索引、分表路由、只增不改的库层权限。
- 边界/异常：参数化测试 + 异常断言 + `@Transactional` 回滚断言（失败后无残留行）。

### 2.4 数据准备

构造合规假数据（见 §8 规范）：合法格式但非真实的证件号（自算校验位）、测试号段手机号、金额语料、UTC/Asia-Shanghai 月末边界时间、open_id/bizId 幂等语料、WireMock 通道桩。

### 2.5 用例设计（6 组）

#### A 组 · 实名域（状态机 + 幂等 + 回调）

| ID | 场景 | 预期结果 |
|---|---|---|
| UT-A01 | 状态机合法迁移：UNREALNAMED→REALNAMING→REALNAMED | 迁移成功，`callback_at` 回填，账户落建 |
| UT-A02 | 第三方不可用：REALNAMING→SUSPENDED | 置 SUSPENDED、报 4001、明示「流程暂停」；**无人工核验降级路径**（R-02） |
| UT-A03 | 非法迁移：REALNAMED→REALNAMING；SUSPENDED 不经 REALNAMING 直接 REALNAMED | 抛状态机异常（3007 口径），状态不变 |
| UT-A04 | 注册幂等：同 `open_id` 二次注册/回传 | 返回原 accountId，不新建账户、不重复建 record（`uk_open_id`） |
| UT-A05 | 回调验签失败 / 签名篡改 | 拒收、状态不变、审计留痕 |
| UT-A06 | 回调重放：同 bizId + 同报文重复回调 | 幂等受理，不重复落库、不重复迁移 |
| UT-A07 | 回调 `pass=false` | 进入失败路径，支持重试，不静默置 REALNAMED |
| UT-A08 | 超时重查 JOB：REALNAMING 超时无回调 | 触发通道查询，按查询结果迁移状态 |
| UT-A09 | NFC 增强：BASE→ENHANCED；读卡失败 | 升级留痕；失败降级基础实名并提示（I-06，M2） |

#### B 组 · 钱包记账域（纯记账簿 + 分表 + 哈希链，R-01/R-04）

| ID | 场景 | 预期结果 |
|---|---|---|
| UT-B01 | 生成流水：字段完整（通道交易号/时间戳/hash） | 落库成功，`hash = SHA-256(前链 hash + 行数据 + 时间戳)` |
| UT-B02 | 哈希链校验：篡改任一字段（金额/类型/hash）后验链 | 链断裂被检出（防篡改，R-04） |
| UT-B03 | 只增不改：对 wallet_flow 执行 UPDATE/DELETE | 应用层无写方法；库层回收写权限（直接 SQL 被拒） |
| UT-B04 | 金额精度：`0.01 / 0.10 / 1.00 / 9999999999999999.99`；`123.456 / -1 / 1e10` | 合法边界通过；非法报 1003；API 输出字符串小数 |
| UT-B05 | 分表路由：`2026-01-31T23:59:59.999Z` vs `2026-02-01T00:00:00Z` | 分别落 `wallet_flow_202601` / `_202602`（路由以业务字段 `created_at` 为准，不依赖 ID 时间戳） |
| UT-B06 | 跨月查询：`from=2025-11 to=2026-01` | 命中 3 张表、合并排序正确、分页不重不漏 |
| UT-B07 | 不带日期查询 | 默认近 12 个月热表逐表查询 |
| UT-B08 | `channel_order_no` 重复 + NULL 豁免 | 重复冲突被拒；NULL 多行可共存（唯一索引豁免） |
| UT-B09 | 汇总聚合：totalIn/totalOut/byType | 聚合正确；**API 与 DB 均不存在余额字段**（R-01 断言） |
| UT-B10 | 水平越权：查询他人流水（篡改 account_id 下推） | 报 2002 拦截（IDOR） |

#### C 组 · 绑定域（幂等 + 一致性）

| ID | 场景 | 预期结果 |
|---|---|---|
| UT-C01 | 绑定成功（实名一致） | 创建 binding，状态 BOUND |
| UT-C02 | 同账号同通道重复绑定 | 幂等返回原 bindingId，复用原行（`uk_account_channel`） |
| UT-C03 | 账号与实名不一致 | 3002 拒绝绑定 |
| UT-C04 | 通道校验失败/超时 | 4002、可重试，不落脏绑定 |
| UT-C05 | 解绑 → 再绑定 | 置 UNBOUND 不删行；再绑复用原行置 BOUND |
| UT-C06 | 更换绑定（PUT） | 先校验后替换，沿用幂等键 |
| UT-C07 | Idempotency-Key 重复提交 | 3008 幂等返回首次结果 |
| UT-C08 | 越权操作他人 bindingId | 2002 |

#### D 组 · 对账/审计域

| ID | 场景 | 预期结果 |
|---|---|---|
| UT-D01 | 创建对账任务 | RUNNING + `rec_` 前缀业务号 |
| UT-D02 | 对账 diff=0 | DONE |
| UT-D03 | 对账 diff>0 | DIFF + 报 3009 提示 |
| UT-D04 | 同 Idempotency-Key 重复触发 | 返回原任务，不重复建任务 |
| UT-D05 | 审计视图筛选（日期/reconcileStatus/分页） | 筛选正确、脱敏输出 |
| UT-D06 | 非监管角色访问 audit/reconcile | 403（管理端二次鉴权） |

#### E 组 · 人机验证域（Redis，一次性消费）

| ID | 场景 | 预期结果 |
|---|---|---|
| UT-E01 | 下发挑战（缺省 SLIDER；失败降级 IMAGE） | 返回 captchaId/type/expireAt；**响应不含 answer**（仅存服务端） |
| UT-E02 | 校验正确 | success=true + verifyToken（5 分钟有效） |
| UT-E03 | 校验错误 / 过期（>5min） | success=false，不泄露答案 |
| UT-E04 | 一次性消费：同挑战 verify 两次 | 第二次 success=false（防暴力枚举） |
| UT-E05 | captchaToken 注册回填后再用 | 失效（一次性） |
| UT-E06 | 接口限流 | 429（登录爆破限速） |
| UT-E07 | Redis 不可用 | 进程内缓存短 TTL 兜底可用 |

#### F 组 · 基础设施

| ID | 场景 | 预期结果 |
|---|---|---|
| UT-F01 | AES-256-GCM 加解密 round-trip + 密钥轮换兼容 | 密文可解、密文不含明文、轮换后旧数据可解 |
| UT-F02 | 脱敏格式：`138****8000 / 张*三 / 1301**********1234 / 6222********890` | 全接口脱敏输出 |
| UT-F03 | 雪花 ID：唯一性 + 趋势递增 | 批量并发无重复 |
| UT-F04 | 时钟回拨 L1（≤W=5s）：退避等待 | 发号时延瞬时增加、业务无失败 |
| UT-F05 | 时钟回拨 L2（>W）：自动切号段兜底 | 切号段不断供；ID 继续唯一；分表路由仍按 created_at 业务无感 |
| UT-F06 | 时钟回拨 L3：号段不可用 | 拒绝发号 + fail-fast + P0 告警 |
| UT-F07 | workerId 撞车 | 拒绝发号 + P0 告警 |
| UT-F08 | 注销：软关闭留痕（closed_at/close_reason） | 不物理删除；注销后访问被拒 |
| UT-F09 | 参数/枚举校验 | 1001/1002/1003 |

### 2.6 边界条件与异常路径（横切清单）

- **金额**：0、0.01、最大 decimal(18,2)、负数、超精度、科学计数法字符串。
- **分页**：page=0/负数、pageSize=0/101/超深分页；默认 page=1、pageSize=20、上限 100。
- **日期**：from>to、跨月/跨年、2 月 28/29、UTC 存储 / Asia-Shanghai 输出的时区一致性。
- **字符串**：open_id 64 上限、mobile 格式、bizId/bindingId 不存在 → 3006、业务号前缀校验（rz_/bnd_/rec_/cap_）。
- **异常路径**：第三方实名 4001 / 通道 4002 / DB 5001 / 依赖超时熔断 5002；事务半程失败回滚无残留脏数据。

### 2.7 预期结果

全部用例与上表「预期结果」列一致；错误码口径对齐 `services/_common/openapi.yaml`（0/1xxx/2xxx/3xxx/4xxx/5xxx 分段）。

### 2.8 通过标准

- 全绿无跳过（`@Disabled` 需评审理由并登记）。
- 覆盖率：行/函数 ≥80%、分支 ≥75%；核心域（实名/记账/绑定）≥90%。
- 红线用例（R-01/R-02/R-04）必测齐全，缺失即阻断合并。
- 断言有效性：PR 评审 Checklist「测试是有效断言，不是空跑/只测 happy path」。

---

## 3. 高并发测试方案

### 3.1 测试目标

验证 ACC 在试点峰值（平台口径：读 ≤5 千 QPS、写 ≤1 千 TPS，压测 3x；规划峰值 1.5x）下的并发读写正确性、数据一致性、性能与资源水位，定位分表路由/连接池/锁/GC 热点（对齐《高并发架构演进设计》§5、AC-NFR-6/7）。

### 3.2 测试范围

注册+回调链路、流水并发读写（跨 18 张月表 202507–202612）、绑定/幂等并发、captcha 限流、对账触发、分布式 ID、混合场景、限流熔断、soak 稳定性。

### 3.3 测试方法

JMeter 5.6 **单机 CLI 运行**（GUI 仅用于编排 / 调试，正式运行禁止 GUI；design D2）+ WireMock mock 实名/支付通道（第三方 mock + 真实双轨，对齐高并发 §5.2）；Prometheus + Grafana 实时监控（CPU/内存/GC/HikariCP/Redis 内存/主从延迟；**本机冒烟不启用，留待容量轮**）；SkyWalking traceId 采样排障；压测后运行一致性校验脚本（验链、幂等审计、对账 diff、分表均衡）。本轮为**本机冒烟**（施压与被测同机），**不等于 AC-NFR-7 容量结论**，容量结论待容量环境标定（口径见 §3.4 声明与 §3.7 ★）。

### 3.4 数据准备（本轮实际规模，★ 压测标定）

> **口径声明（MUST 先读）· 本机冒烟 ≠ 容量结论**：本节及 §3.5~§3.9 的规模只服务 `add-load-test-harness` 的**本机冒烟**——施压与被测**同机**（JMeter 与 ACC / MySQL / Redis 跑在同一台开发机）、限流为**进程内实现**（网关三级固定窗口：IP 200/s、账号级读写、路径级写 100/s / 读 1000/s），且**不覆盖**交易 / 配送 / 信用 / 画像 / AI 主链。故本节数字是**可复核的造数与旅程规模**，**不是 AC-NFR-7 容量结论**；容量结论待独立容量环境标定（§3.7 ★）。

- `account` **10,000**（★ 本轮取值）：由旅程自身「`POST /acc/register` → `POST /acc/realname/callback`」逐条建户产生，**不是 seed 直造**；手机号取自 `testdata/accounts/mobiles-10k.csv`（10,000 行，一行一次旅程），故一轮跑完测试账户行数应为 10,000。复核（按回调 `openId` 标记 `openid-rz_` 统计）：
  `mysql -N -e "SELECT COUNT(DISTINCT account_id) FROM acc.realname_record WHERE open_id LIKE 'openid-rz!_%' ESCAPE '!'"` → `10000`。
- `wallet_flow` **18 张月表**（202507–202612）合计 **100,000** 行（★ 本轮取值）：其中 202609 / 202610 / 202611 / 202612 四张各 **25,000** 行（= 1,000 账户 × 25 条/账户/月），由 `perf/generate-flows.mjs`（固定 PRNG 种子，确定性可复算）生成 `testdata/flows/wallet_flow-100k.sql` 后导入；202507–202608 十四张本轮**不预灌**（新增 0 行，只验证路由可达）。复核：`node perf/generate-flows.mjs --check testdata/flows/wallet_flow-100k.sql` 输出 `rows=100000`、`per_month=202609:25000,202610:25000,202611:25000,202612:25000`。
- `wallet_binding` **本轮不预置**：四跳旅程不写绑定（第 4 跳只有流水读 / 写）；容量轮如需并发绑定场景（§3.5 PERF-06），再补预置脚本，本文件不预写其规模。
- captcha 挑战**不预热**（★ 本轮取值）：挑战由旅程第 3~5 跳实时「取挑战 → 读测试答案 → 校验」产生，Redis 只存在途挑战（TTL 到期即消失），因此不预置、也不计入规模项。
- 热点账户二八分布（20% 账户承担 80% 流量）：**本轮不铺设**——每旅程只读写自己账户的流水，无热点构造；该语料留给容量轮（§3.5 PERF-04 已标注热点账户维度留待容量轮）。
- 造数与重置资产：流水生成 `perf/generate-flows.mjs` → `testdata/flows/wallet_flow-100k.sql`（生成物，不入库）；每轮开跑前执行 `testdata/reset/reset-testdata.sql`（按 `openid-rz_` 标记级联删除，**禁止 `TRUNCATE`**，可重复执行），轮后 `mysqldump` 快照落 `testdata/snapshots/`（不入库）；本轮直连本机单库 `acc`（`127.0.0.1:3307`），**不做 schema 前缀隔离**（无多环境并跑需求）。

### 3.5 场景集

| ID | 场景 | 并发模型 | 关键断言 |
|---|---|---|---|
| PERF-01 | 并发注册+回调全链路（mock 通道） | 500 并发注册 → 回调 → 状态轮询 | 无重复账户/record；TPS、P95 达标 |
| PERF-02 | 同 open_id 并发幂等轰炸 | 同一 open_id 50 并发回传 | 仅 1 账户、1 条 REALNAMED；其余全部幂等返回原账户 |
| PERF-03 | 流水并发写（created_at 随机跨 18 月表 202507–202612） | 写 1k TPS 起、3x 加压 | 分表路由零错表；`uk_channel_order_no` 无冲突泄漏；哈希链连续 |
| PERF-04 | 流水查询（冷账户 + 跨月 + 无日期默认 18 表；热点账户维度留给容量轮） | 读 5k QPS 起、3x 加压 | P95 ≤500ms / P99 ≤1s；分页不重不漏 |
| PERF-05 | 汇总接口高频（wallet/summary） | 与 PERF-04 并行 | 聚合走从库/异步，不拖垮 OLTP 主库 |
| PERF-06 | 绑定并发（同 account+channel / 异账号混合；容量轮） | 200 并发 | 同键仅 1 行 BOUND；Idempotency-Key 全部返回首次结果 |
| PERF-07 | captcha 下发 + verify 并发 | 500 并发下发、高频 verify | 一次性消费 100% 生效；爆破触发 429；Redis 内存无异常增长 |
| PERF-08 | 对账并发触发（同/异 Idempotency-Key） | 100 并发 | 同键单任务；对账走异步/从库不压 OLTP |
| PERF-09 | 分布式 ID 双实例并发写 | 双实例 × 1000 线程 × 10 万次 | 0 重复 ID；workerId 无撞车 |
| PERF-10 | 混合场景：读 90% + 写 10% 全链路 | 对齐平台口径 | 全链路达标、无级联劣化 |
| PERF-11 | 限流熔断：读 1000 req/s/账号、写 100 req/s/账号 | 超限流量 | 429 行为正确、不误伤正常流量、不雪崩 |
| PERF-12 | Soak：持续 30min 混合负载 | 峰值 70% 水位 | 无内存/连接泄漏、无死锁、无 GC 风暴 |

### 3.6 数据一致性专项（压测后校验）

| 校验 | 方法 | 通过标准 |
|---|---|---|
| 幂等一致性 | 审计重复请求响应 | 100% 返回首次结果（code/数据一致） |
| 哈希链完整性 | 全量/抽样重算验链 | 100% 链连续、无断链 |
| 写后立即读 | 绑定/注销后立即查询 | 读到新状态（强制主库，无主从延迟脏读） |
| 主从分离 | 模拟从库延迟 | 关键资金读走主库；普通读容忍延迟 |
| 对账一致性 | 平台流水 vs mock 通道账单 | diff=0（3009 不触发） |
| 分表均衡 | 按表统计行数 | 按月分布均匀，无单表热点 |

### 3.7 性能与资源占用基线

| 指标 | 标准 | 出处 |
|---|---|---|
| 读接口时延 | P95 ≤500ms / P99 ≤1s | AC-NFR-6 / PDD §8 |
| 写接口时延 | P95 ≤3s | AC-NFR-6 |
| 吞吐 | 试点峰值 3x 分层验证；ACC 建议初值 读 ≥15k QPS、写 ≥3k TPS（★ **本轮未标定**：本机冒烟不产出容量结论，待容量环境标定后回填） | 高并发 §1.2 |
| 缓存命中率 | ≥95%（如引入缓存） | TBD-2 |
| 应用 CPU/内存 | ≤70% 持续 5min 不触发扩容 | 高并发 §5.3 |
| HikariCP | ≤80%（20~50 连接/实例护栏） | 高并发 §2.5/§4.4 |
| Tomcat 线程 | 无排队堆积 | 高并发 §2.5 |
| Redis 内存 | captcha key TTL 生效无泄漏、内存无异常增长 | er §6.6 |
| GC | 无 full-GC 风暴、P99 无明显毛刺 | — |

**★ 本轮可回填项（口径同 §3.4：本机冒烟，非 AC-NFR-7 容量结论）**

| 项 | 本轮取值 / 位置 | 复核方式 |
|---|---|---|
| 旅程规模 | 10,000 次 = 500 线程 × 20 次；`Precise Throughput Timer` 按 10,000 次 / 600 秒（≈16.7 次/秒）铺满 10 分钟 | `node perf/scripts/verify-plan.mjs`（断言 threads=500、loops=20、PTT throughput=10000 / period=600 / duration=600） |
| 全接口冒烟 | 144 个 operation 各 1 次（严格断言 83 / 需 fixture 61；142→144 的计数差异见 `perf/COVERAGE.md` §1） | `node perf/scripts/generate-smoke.mjs` 重生成覆盖表；`perf/scripts/verify-plan.mjs` 断言冒烟采样器数 = 实时解析 operation 数 |
| 工具链 | JMeter 5.6（正式运行只走 CLI，GUI 仅用于编排 / 调试）+ HTML Dashboard；WireMock 作实名通道替身（固定 1–5ms 延迟）；MySQL 8（`127.0.0.1:3307`）/ Redis 7（`6379`） | `perf/scripts/run-load.ps1` 文件头「前置」清单 |
| 计划与脚本 | `perf/acc-load-test.jmx`、`perf/scripts/run-load.ps1`、`perf/scripts/verify-plan.mjs`、`perf/generate-flows.mjs`、`perf/scripts/summarize-jtl.mjs`、`perf/scripts/rate-curve.mjs` | `Test-Path` 逐个为真 |
| 可复现命令 | `pwsh -File perf/scripts/run-load.ps1`（默认 500×20；运行后由脚本创建 `perf/results/acc-load-<yyyyMMdd-HHmmss>/` 并归档 `acc-load.jtl`、`html/`、`summary.md`、`summary.json`、`rate-curve.*`）；造数 `node perf/generate-flows.mjs`；重置 `testdata/reset/reset-testdata.sql` | 运行手册随本变更交付（前置 → 重置 → 预灌 → CLI 执行 → 归档） |
| 容量类指标 | 读 ≥15k QPS、写 ≥3k TPS、P95 / P99、HikariCP 水位、GC —— **待容量环境标定**，本轮不填数字 | 需施压机与被测机分离、真实网关限流与独立监控后重跑 |

### 3.8 预期结果

场景集全部达到关键断言；一致性专项 100% 通过；指标落在基线内。

### 3.9 通过标准

功能正确性错误率 0%；时延/吞吐/资源全部达标；一致性校验 100% 通过；限流行为正确；soak 无泄漏。任何一项不达标 → 输出瓶颈定位报告（traceId 证据），不得上线。压测报告纳入发布门禁。

---

## 4. 集成测试方案（含域级协作）

### 4.1 测试目标

验证 ACC 与真实基础设施（MySQL 分表/Redis/主从/MQ）及上下游（第三方通道 mock、SETTLE 记账）组装后的正确性。

### 4.2 测试范围

实名全链路、回调异步链路、记账链路（ACC↔SETTLE）、Redis 兜底、主从读写、分表 DDL、归档回捞。

### 4.3 测试方法

Testcontainers（MySQL 8 主从 + Redis 7 + RabbitMQ 3.13）+ Flyway；WireMock 第三方通道（成功/验签失败/pass=false/超时/500/重放）；`@SpringBootTest` + 事务回滚/快照恢复。

### 4.4 数据准备

同 §2.4；另备通道桩语料（签名密钥对、open_id 映射表）与 MQ 消息语料。

### 4.5 用例

| ID | 场景 | 预期结果 |
|---|---|---|
| IT-01 | 实名全链路：register → 授权 → 回调 → 轮询 → me | 状态机全程正确；幂等命中返回原账户 |
| IT-02 | 通道故障演练：超时/错误码/断网 | 4001 暂停并明示、不降级；恢复后可重试 |
| IT-03 | 记账链路：SETTLE 代付完成 → ACC 落流水 → summary 一致 | 流水与代付单一一对应、汇总一致 |
| IT-04 | Redis 宕机 | captcha 内存态兜底可用；恢复后无脏数据 |
| IT-05 | MQ 异步：回调异步入账 + 超时重查 JOB | 消息幂等消费，重复消息不重复入账 |
| IT-06 | 分表 DDL + 路由 | 12+2 张月表就绪；跨月写入/查询真实落对表 |
| IT-07 | 主从读写分离 | 读走从库、写走主库、写后立即读强制主库 |
| IT-08 | 归档回捞：>12 月流水查询 | 走归档快照/回捞，哈希链跨归档连续 |

### 4.6 预期结果与通过标准

全链路场景全绿；无跨域直连读表（`acc_` schema 硬边界抽查）；关键路径必有集成测试（PR 评审 Checklist）；红线场景（IT-02）必测。

---

## 5. 接口（契约）测试方案

### 5.1 测试目标

21 个前端接口 + 1 个外部回调与 `services/acc/docs/openapi.yaml`（唯一可手改源）100% 一致；鉴权/错误码矩阵全覆盖。

### 5.2 测试范围

`/acc/captcha`、`/acc/captcha/verify`、`/acc/register`、`/acc/realname/status`、`/acc/realname/nfc`、`/acc/auth/login`、`/acc/auth/refresh`、`/acc/auth/logout`、`/acc/auth/miniprogram/login`、`/acc/auth/miniprogram/refresh`、`/acc/me`、`/acc/wallet/flows`、`/acc/wallet/summary`、`/acc/wallet/flows/export`、`/acc/wallet/bind`、`/acc/wallet/bindings`、`/acc/wallet/bindings/{bindingId}`（PUT/DELETE）、`/acc/funds/audit`、`/acc/funds/reconcile`、`/acc/account/close`，以及 x-external-interfaces 的 `POST /acc/realname/callback`。

### 5.3 测试方法

REST Assured/MockMvc 逐接口契约测试；spectral 校验 openapi 静态规范；Pact 消费者驱动契约（`packages/api-client` 生成 TS 类型 ↔ 服务端）；Envelope 结构断言（code/message/traceId/timestamp）。

### 5.4 数据准备

每接口正/反用例语料；六方角色 JWT（CONSUMER/MERCHANT/SUPPLIER/WORKER/REGULATOR/OPERATOR）+ 吊销 token + 过期 token + 无 token。

### 5.5 用例矩阵

| 维度 | 用例要点 | 预期结果 |
|---|---|---|
| 契约 | 21+1 接口请求/响应 schema、必填字段、枚举值 | 与 openapi.yaml 一致；spectral 0 error |
| 包络 | 成功 `code=0`；失败 code 分段（1xxx 参数/2xxx 鉴权/3xxx 业务/4xxx 依赖/5xxx 系统）+ traceId | Envelope 结构完整 |
| 错误码矩阵 | 1001/1002/1003 · 2001/2002/2003 · 3001/3002/3006/3008/3009 · 4001/4002 · 5000/5001/5002 | 逐码断言 message 口径（对齐 `_common`） |
| 鉴权 | 无 token→2001；越权→2002；MFA 敏感操作→2003；监管二次鉴权→403 | 全覆盖 |
| 外部回调 | 仅内网 + 验签 + 幂等；网关不暴露 x-external-interfaces | 外部调用被拒 |
| 分页/幂等 | page/pageSize 上限 100；资金类写操作 Idempotency-Key 强制 | 参数校验 + 3008 行为正确 |

### 5.6 预期结果与通过标准

契约一致率 100%；错误码矩阵全通过；无未定义错误码泄露；openapi 修改后自动触发契约回归（以 openapi.yaml 为唯一可手改源）。

---

## 6. 安全测试方案

### 6.1 测试目标

验证 IDOR、加密落库、脱敏输出、防爆破、防篡改、日志脱敏六类安全红线（R-03/R-04、等保三级、OWASP ASVS L2，对齐 `docs/agent-sdlc-standard/` 威胁建模 T1~T5）。

### 6.2 测试范围

全接口越权矩阵、L1 敏感字段存储与输出、captcha 防爆破、哈希链防篡改、JWT、日志。

### 6.3 测试方法

越权矩阵自动化（多账号 JWT × 资源 ID 交叉）；密文落库验证（直查 DB 断言密文）；全接口响应脱敏扫描；OWASP ZAP + 手工注入用例；篡改 DB 后验链脚本。

### 6.4 数据准备

多角色/多账号 JWT 语料、跨账号资源 ID 语料、注入 payload 语料。

### 6.5 用例

| ID | 场景 | 预期结果 |
|---|---|---|
| SEC-01 | IDOR 矩阵：flows 篡改 account_id、bindings/{bindingId} 跨账号、audit 非监管 | 全部 2002/403 拦截 |
| SEC-02 | 密文落库：mobile/real_name/id_no/payee_account/payee_name | DB 中为 AES-256-GCM 密文，无明文 |
| SEC-03 | 脱敏输出：全接口响应扫描 | 无明文证件/卡号/手机号 |
| SEC-04 | SQL 注入/XSS（分页/日期/type 参数） | 全部拦截/无回显 |
| SEC-05 | captcha 防爆破：枚举 verify + 限流 | 一次性消费 + 429 |
| SEC-06 | 哈希链防篡改：DB 层改 hash/金额/流水 | 验链检出（R-04） |
| SEC-07 | JWT：alg 混淆/过期/吊销/轮换 | 全部拒绝 |
| SEC-08 | 日志脱敏：打印 account 对象 | 日志无明文 L1 字段 |
| SEC-09 | 库层权限：应用账号对 wallet_flow | 无 UPDATE/DELETE 权限 |

### 6.6 预期结果与通过标准

越权拦截率 100%；密文落库/脱敏输出 100%；安全评审 Checklist「水平/垂直越权测试用例存在且通过」。

---

## 7. 韧性与数据专项测试

### 7.1 测试目标

验证故障下的红线行为（实名不可降级）、ID 唯一性韧性（时钟回拨三档）、主从切换、发布无状态与分表演进一致性。

### 7.2~7.4 测试范围/方法/数据准备

覆盖 Redis/第三方/MQ/主从/双实例/分表演进；方法：故障注入 + 演练脚本（M1 压测期手工演练时钟回拨一次，P3 常态化混沌演练）；数据准备：演练快照与恢复脚本。

### 7.5 用例

| ID | 场景 | 预期结果 |
|---|---|---|
| RES-01 | Redis 宕机恢复 | captcha 兜底可用；会话降级行为符合 L1 预案 |
| RES-02 | 实名第三方熔断 | 暂停流程 + 明示（R-02 红线，不可降级）；恢复自动重试 |
| RES-03 | 时钟回拨三档实弹演练（L1≤5s 退避/L2 切号段/L3 拒绝发号） | 唯一性不破、业务无感、P0/P1/P2 告警分级触发 |
| RES-04 | 主从切换 failover | 写后读正确性；RPO≤15min/RTO≤30min 口径（L1） |
| RES-05 | 双实例滚动发布（无状态） | 无会话丢失、无重复发号 |
| DATA-01 | 分表演进 expand-migrate-contract 演练 | 双写→回灌→切读→收缩四步一致性校验通过 |
| DATA-02 | 第 13 个月数据归档 + 查询 | 归档后哈希链不断、回捞正确 |

### 7.6 预期结果与通过标准

全部演练记录留痕；红线场景（RES-02）不得出现降级行为；缺陷 P0/P1 清零。

---

## 8. 测试数据与 Mock 规范

- **假数据合规**：全部使用构造的、格式合法但非真实的证件号（自算校验位）/测试号段手机号；禁止真实 PII 进入测试库；生成器统一封装（JavaFaker + 校验位工具）。
- **语料库**：金额边界语料、日期边界语料（月末/跨年/闰年/UTC↔Asia-Shanghai）、幂等键语料、六方角色 JWT 语料、注入 payload 语料。
- **第三方 Mock**：WireMock 场景集 = 实名回调（成功/验签失败/pass=false/超时/500/重放）+ 支付通道（绑定校验成功/不一致/超时）；mock 与真实通道双轨（高并发 §5.2 口径）。
- **环境隔离**：测试库 schema 前缀隔离（`acc_`）；压测快照重置；密钥用测试凭据（禁止生产密钥进入测试环境，对齐 Agent 治理 SOP §6.4）。

---

## 9. 执行计划与门禁汇总

| 阶段 | 测试内容 | 触发时机 | 门禁 |
|---|---|---|---|
| 编码期 | §2 单元 + §4 集成 | 每次提交（G0/G1） | 覆盖率 ≥80%/75%（核心 ≥90%）、全绿 |
| MR 期 | §5 接口/契约 + §6 安全 | 每次 MR（G2） | 契约 100%、越权矩阵通过、SAST/SCA |
| 提测期 | §3 高并发（PERF-01~12） | 功能冻结 | 压测报告全部指标达标（§3.7） |
| 上线前 | §7 韧性 + 容灾演练 | 发布评审 | 演练记录 + 缺陷 P0/P1 清零 |
| 发布后 | 生产冒烟（只读探测 + traceId 抽样） | 每次发布 | 冒烟通过方可开放流量 |

## 10. 与 OpenSpec 任务对齐与待标定项

- 本方案直接支撑 `openspec/changes/add-m1-core-capabilities/tasks.md` 的验证项：
  - 任务 2.1：`services/acc/docs/openapi.yaml` 16 个接口按契约实现、回调验签与幂等测试通过 → 对应 §5 + UT-A04~A06；
  - 任务 2.2：流水只增不改、跨月查询路由正确、他人流水查询返回 2002 → 对应 UT-B03/B06/B10 + PERF-03/04 + SEC-01；
  - 任务 1.5：分表 DDL 与路由单测通过 → 对应 UT-B05/B06 + IT-06 + DATA-01。
- **待标定项（★）**：ACC 吞吐建议初值（§3.7 容量类）、限流阈值（§3.5 PERF-11）、连接池水位（§3.7 容量类）——**§3.4 预热数据规模与 §3.7 ★ 可回填项本轮已回填（规模 / 口径），容量类待容量环境标定**；与《高并发架构演进设计》§9 TBD 清单口径一致。

---

## 11. 实现进度登记（implement-acc-service，2026-09-14）

> 本变更（openspec/changes/implement-acc-service）实现收口登记；仅追加，不改写 §1~§10。

### 11.1 已覆盖用例（全绿，`mvn test` 253 例 0 fail/0 error/0 skipped）

| 用例 ID | 落点（测试类） |
|---|---|
| UT-A01~A03、A09 | `RealnameStatusMachineTest` |
| UT-A04~A07、A02（suspend） | `RealnameCallbackFlowTest` |
| UT-B01/B02 | `HashChainServiceTest`、`RedisHashTailStoreTest`、`RecordFlowServiceTest` |
| UT-B03 | `WalletFlowMapperTest`（反射断言 + acc_app 库层 UPDATE/DELETE 拒绝） |
| UT-B04 | `AmountPolicyTest`（含 jqwik 属性） |
| UT-B05~B07 | `ShardingRouterTest`、`WalletFlowMapperTest`、`WalletFlowQueryServiceTest` |
| UT-B08 | `WalletFlowMapperTest`（uk_channel_order_no 冲突 + NULL 豁免） |
| UT-B09 | `WalletFlowQueryServiceTest`（无 balance 反射断言） |
| UT-C01~C08 | `BindFlowTest`、`BindingLifecycleTest`、`IdempotencyGuardTest` |
| UT-D01~D05 | `ReconcileFlowTest`、`ReconcileDecisionTest`、`IdempotencyGuardTest` |
| UT-E01~E05（部分） | `CaptchaServiceTest`（挑战生命周期/错误答案可重试/IMAGE/过期/未知/一次性 token） |
| UT-F01 | `AesGcmCipherTest`、`EncryptedStringTypeHandlerTest` |
| UT-F02 | `MaskingPolicyTest`、`LogMaskerTest` |
| UT-F03~F07 | `services/_common` `SnowflakeIdGeneratorTest`（批量唯一/三档回拨/workerId 撞车） |
| UT-F08 | `CloseFlowTest`、`AccountMapperTest` |
| UT-F09 | `ReconcileFlowTest`（1002/1003）等参数校验用例 |
| SEC-01/07 | `FundsGuardTest`、`AuthFilterTest`、`JwtCodecTest`、`AuthMatrixTest` |
| SEC-02/03/08 | `AccountMapperTest`（密文落库断言）、`ContractTest`（me/bindings 脱敏）、`LogMaskerTest` |
| SEC-06/09 | `HashChainServiceTest`（验链）、`WalletFlowMapperTest`（库层权限） |
| IT-01/IT-02 | `WireMockChannelTest`（全链路/验签篡改 4001/pass=false/通道 500→4001/支付成功/超时 4002） |
| IT-03 | `InternalApiTest`、`RecordFlowServiceTest` |
| IT-06 | `FlywayMigrationTest`（14 张月表 + 落对表） |
| §5.2/§5.5 契约与矩阵 | `ContractTest`(28)、`ErrorMatrixTest`(13)、`AuthMatrixTest`(4)、`CallbackSecurityTest`(4)、`InternalApiTest`(4)、`GlobalExceptionHandlerTest` |

### 11.2 未覆盖 / 部分覆盖项（登记，不属本变更范围）

- **UT-A08 超时重查 JOB**：S4 仅定义 `ChannelQueryResult` 端口，JOB 实现待伞变更 1.7 可观测/调度底座。
- **UT-E06 限流 429、E07 Redis 宕机兜底全链路**：限流未实现（伞变更 1.6 收口）；兜底以 `InMemoryStringRedisOps` 单元覆盖，真实 Redis 切换演练待集成环境。
- **IT-07 主从读写分离、IT-08 归档回捞**：M1 占位 DataSource，读写分离/归档属 P1 后期与压测阶段。
- **§3 PERF-01~12、§6 安全扫描、§7 RES/DATA 演练**：提测/上线阶段执行（伞变更 11.x），不属本变更。
- **D06/2002 审计角色**：`AuthMatrixTest` 已覆盖 REGULATOR/非 REGULATOR 403；二次鉴权 MFA（2003）仅有 fail-closed 检查点，MFA 产品能力待伞变更 1.6。

### 11.3 最终评审修复登记（2026-09-14，commit 3c5608d）

| 项 | 修复 | 测试落点 |
|---|---|---|
| I-4 注销拒访 | ControllerSupport.requireActiveAccount：closedAt 非空 → 401/2001；me/wallet/bind 7 入口复用 | ContractTest 新增「注销后 /acc/me → 401+2001」 |
| I-5 通道 SUSPENDED | RegisterFlow 捕获 4001 → 对刚建 record 调 suspendOnChannelUnavailable → 上抛 4001 | RegisterFlowTest（SUSPENDED 落库 + 4001 上抛） |
| I-6 对账槽位 | ReconcileFlow：compare 移出 IdempotencyGuard，4002 不占槽位、任务不卡 RUNNING | ReconcileFlowTest（同 key 重试成功） |
| I-7 captcha 原子 | StringRedisOps.getDel（Lettuce GETDEL / InMemory synchronized）；verify/consumeToken「取出即失效」 | CaptchaServiceTest 并发 20 线程恰 1 成功（栅栏式确定性复现） |
| S2-⑤ 卡号边界 | LogMasker 证件号正则 `(?<!\d)\d{18}(?!\d)`（双边界，19 位串偏移 1 不误伤） | LogMaskerTest（19 位卡号整体前4后3、无裸露尾数） |

*§11 结束 · 随 implement-acc-service 实现进度持续更新。*

---

*文档结束 · 与 `services/acc/docs/er.md`、`services/acc/docs/openapi.yaml`（唯一可手改源）、《高并发架构演进设计》v1.0 同步维护；口径冲突以 §1 声明顺序为准。*
