# 商品服务（PROD）· 商品域测试方案

> 版本：v0.1 · 2026-11-17 · 状态：**设计稿（随 `prepare-prod-implementation` 定稿）**
> 定位：PROD 测试基线的唯一来源，覆盖单元测试、集成测试、接口/契约测试与安全测试；`UT-*` / `IT-*` / `SEC-*` 三段标识与 `services/acc/docs/test-plan.md` 同形（acc 为 `UT-A01` / `IT-01` / `SEC-01`，本文为 `UT-A01` / `IT-01` / `SEC-01`，同号不同域）。
> 口径冲突时依次以：`services/prod/docs/openapi.yaml`（v1.2.0，唯一可手改源） → `services/prod/docs/er.md` → PDD v1.0 → PRD v2.3 为准。
> 依据文档：
> - `services/prod/docs/design.md`（同批产出：分层 / 四处横切 / 分表路由落点 / 发号 / 契约对应 / 配置 / 边界 / 待确认）
> - `services/prod/docs/openapi.yaml` v1.2.0（**16 个 operation / 13 条 path**，`paths` 段 `:41-722`）
> - `services/prod/docs/er.md`（6 张表：`item` `:255-276`、`favorite` `:277-289`、`inquiry` `:290-304`、`seckill_activity` `:318-333`、`seckill_sku` `:334-348`、`supplier_binding` `:349-362`；分表方案 §5 `:172-250`；表设计说明书 §7 `:363-433`）
> - `services/_common/openapi.yaml`（Envelope / 错误码 / 分页 / 幂等键）与 `services/_common/src/main/java/com/msz/common/`（`sharding` / `idempotency` / `idgen` / `web` / `evidence`）
> - `openspec/changes/prepare-prod-implementation/decisions.md`（D1~D10；除 D7 已定档外均为「未定档（推荐值，待决策人确认）」）
> - `openspec/changes/prepare-prod-implementation/spike-d5.md`（月表复用 spike，结论「可复用」）
> - `DEVELOPMENT_CONSTRAINTS.md:31`（覆盖率门禁）、`docs/agent-sdlc-standard/docs/07-微服务工程目录分层规范.md`（分层校验 G-01…G-18）

---

## 1. 范围界定与总体策略

### 1.1 域边界（PROD 测什么）

商品域（PRD T 组，T1 选品广场）**只测 PROD 自己**：商品上架受理与状态机、选品广场检索、商品详情与供应商主页聚合、采购决策辅助、收藏与询价。

| PROD 承担（本文全覆盖） | 不在本文（边界说明） |
|---|---|
| 商品上架审核受理、状态机与下架留痕（T-02） | 供应商入驻/资质核定（TRACE，只读引用） |
| 选品广场检索（T-03，**MySQL 近似检索**，不引 ES） | 信用分/红黑榜计算（CRED，只读引用） |
| 商品透明详情页 + 供应商主页聚合（T-04） | 图片审核/OCR 实现（AICORE，出向依赖） |
| 采购决策辅助候选收敛与横向对比（T-21） | 担保下单/交易（TRADE） |
| 收藏（按月分表）与询价（T-21） | 投诉受理（TICKET，D-02 关联溯源码） |
| 强制下架事件消费（无前端接口，D3） | 强制下架事件的生产（DASH / TICKET，D3） |

### 1.2 测试分层与环境

```
层 1 本地单测      JUnit 5（纯单测，不连外部依赖）        每次提交（G0/G1）
层 2 集成环境      SpringBootTest + stub profile（D9）/ WireMock         每次 MR（G2 门禁）
层 3 预发验收      真实 TRACE / CRED / AICORE / MQ（四项依赖就绪后）     提测/上线前
层 4 生产冒烟      只读探测 + traceId 抽样核对                           每次发布后
```

- 测试金字塔配比：单元 ≈70% / 集成 ≈20% / 接口（E2E）≈10%。
- **层 2 与层 3 的边界**：层 2 用 `@Profile("stub")` 的内存桩（D9），层 3 才连真实依赖；**CI 禁止以 stub profile 跑验收用例**（`decisions.md:105`）。

### 1.3 工具链

| 类别 | 选型 |
|---|---|
| 单元测试 | JUnit 5 + AssertJ + Mockito；JaCoCo 覆盖率 |
| 数据访问层 | 真实 MySQL 8.0（`PROD_IT_MYSQL=true` 才执行，缺省跳过）+ Flyway（含 `favorite_YYYYMM` 月表 DDL）；不用 H2（分表/唯一索引语义与 MySQL 有差异）；本机无 Docker，故不引容器化测试框架 |
| 集成测试 | Spring Boot Test + 真实 MySQL（`PROD_IT_MYSQL` 开关，缺省跳过）+ `@Profile("stub")` 桩；不引 RabbitMQ（C-12 已废弃） |
| 接口/契约 | MockMvc / REST Assured；spectral 校验 `openapi.yaml`；`scripts/check-contract-drift.mjs` 校验 `prod.d.ts` 漂移 |
| 架构约束 | `scripts/check-java-layering.mjs`（G-01…G-18）；月表声明结构测试（照 `services/civic/src/test/java/com/msz/civic/repository/MapperShardingDeclarationTest.java`） |
| 安全 | 越权矩阵自动化（多账号 JWT × 资源 ID 交叉）+ 注入 payload 语料 |

### 1.4 质量门禁总表

| 门禁 | 标准 | 出处 |
|---|---|---|
| G0/G1 提交 | 编译 + 单元测试全绿（快、不联网） | `agent-sdlc-standard` |
| G2 MR | 构建 / 测试 / 覆盖率 / 契约漂移 | `agent-sdlc-standard` |
| 覆盖率 | 新代码行 / 函数 / 分支 ≥80%（核心域 ≥90%，见 §7） | `DEVELOPMENT_CONSTRAINTS.md:31` |
| 契约 | spectral 0 error；`check-contract-drift.mjs` 退出码 0 | `decisions.md:22` |
| 桩边界 | 生产构建物中检索不到 stub 标识 | `decisions.md:104` |
| 红线 | 状态机 3007、越权 2002、月表路由零错表、幂等 24h 内不重单 | `er.md:86-88` |

---

## 2. 用例标识体系

- **`UT-<组><两位序号>`**：单元/单进程内用例，组为 A~E（A=item 域、B=favorite 月表域、C=inquiry/assist 域、D=检索域、E=横切与发号）。
- **`IT-<两位序号>`**：集成用例（真实 MySQL/Redis、月表真实落表、MQ 消费、stub profile 装配）。
- **`SEC-<两位序号>`**：安全用例（越权、脱敏、注入、幂等串号、桩不替代契约）。
- 编号一经引用即不复用；作废用例保留编号并在 §9 登记原因。acc 的 `UT-A01`（实名域）与本文的 `UT-A01`（item 域）**分域同号，互不指代**。

| 前缀 | 数量（本文） | 覆盖对象 |
|---|---|---|
| `UT-` | 47（A14 + B12 + C8 + D5 + E8，见 §3） | 状态机、幂等、月表路由、收敛规则、横切与发号 |
| `IT-` | 12 | 全链路、月表真实落表、MQ、stub 装配与产物边界 |
| `SEC-` | 10 | 越权矩阵、脱敏、注入、幂等串号、桩边界 |

## 3. 单元测试用例（UT）

### 3.1 A 组 · item 域（状态机 / 上架 / 详情 / 下架）

| ID | 场景 | 预期结果 |
|---|---|---|
| UT-A01 | 状态机合法迁移：`DRAFT → REVIEWING → LISTED`，`LISTED ⇄ DELISTED`，审核驳回 `REVIEWING → DRAFT`（D1） | 迁移成功，`updated_at` 刷新；驳回后 `status=DRAFT` 且驳回理由落 `delist_reason`（`er.md:86`、`:195`、`:199`） |
| UT-A02 | 非法迁移：`LISTED → REVIEWING`、`FORCE_DELISTED` 直接回 `LISTED` | 抛 `ProdBusinessException`（3007），状态不变 |
| UT-A03 | 上架受理成功 | 返回 `itemId`（`item_` 前缀）+ `status=REVIEWING`（`openapi.yaml:546-558`） |
| UT-A04 | 批号格式非法 | 1002 拦截，不落库（`openapi.yaml:45`） |
| UT-A05 | 检测报告过期 | 3003 拒绝上架，不落库（`openapi.yaml:73`、`er.md:194`） |
| UT-A06 | 供应商未入驻（TRACE 桩返回未入驻） | 3005（`er.md:186`） |
| UT-A07 | 批次不存在 | 3006（`er.md:188`） |
| UT-A08 | 上架幂等：同 `Idempotency-Key` 二次提交 | 返回**原** `itemId`，不新建行（键 `prod:item:create:{key}`，TTL 24h） |
| UT-A09 | 幂等键缺失 → 1001；同一键被其它 scene 占用 → 3008 | 异常翻译为 `ProdBusinessException`，包络仍统一（`IdempotencyExecutor.java:99-109`） |
| UT-A10 | 幂等 24h TTL 过期后重放同键 | 视为新请求，返回**新**商品号（D8 口径，`decisions.md:96`） |
| UT-A11 | 我的商品列表：只返回本人供应商商品 | 强制 `supplier_id` 下推；篡改他人 `supplier_id` → 2002（`er.md:88`） |
| UT-A12 | 商品详情：不存在 → 3006；资质临期 → `riskNotice` 有值 | 契约字段齐全（`openapi.yaml:647-705`） |
| UT-A13 | 主动下架 → `DELISTED` + `delistedAt`；重复下架 | 首次留痕成功；重复 → 3007（**不加幂等键**，`openapi.yaml:291`） |
| UT-A14 | 强制下架消费：置 `FORCE_DELISTED` + `delist_reason`；同 `eventId` 重复消费 | 不物理删除；重复消息不重复留痕（`er.md:235`、D3 `decisions.md:42`） |

### 3.2 B 组 · favorite 域（月表路由 / 跨月 / 幂等）

| ID | 场景 | 预期结果 |
|---|---|---|
| UT-B01 | 写入路由：`created_at = 2026-01-31T23:59:59.999Z` vs `2026-02-01T00:00:00Z` | 分别落 `favorite_202601` / `favorite_202602`（**UTC 归月**，`MonthlyShardingInterceptor.java:173-185`） |
| UT-B02 | 已带月份后缀的表名（`favorite_202601`）再进拦截器 | 不重复改写（`MonthlyShardingInterceptor.java:114-125`） |
| UT-B03 | 月表查询缺 `createdAt` 参数（绕过前置校验直击 Mapper） | 拦截器抛 `IllegalStateException`（`MonthlyShardingInterceptor.java:120-121`，**无 ISE→1003 映射**），由 `GlobalExceptionHandler` 显式翻译为 **1003（`PARAM_RANGE`）/400**（design §3 方案甲，对齐 acc `GlobalExceptionHandler.java:79-82`），**不得**落到 500/5000 |
| UT-B04 | `@ShardingKey(accountIdField="accountId", createdAtField="createdAt")` 与实际 `@Param` 名一致 | 结构测试通过（`spike-d5.md:68` R2-2） |
| UT-B05 | 同月重复收藏（同 `account_id`+`target_type`+`target_id`） | 3007（`uk_account_target`，`er.md:214`） |
| UT-B06 | 跨月重复收藏 | 查「当月 + 上月」两张热表各一次单表查询命中 → 3007；**不生成 UNION**（D8，`decisions.md:94`） |
| UT-B07 | 收藏对象不存在（`target_id` 查无） | 3006（`er.md:256`） |
| UT-B08 | 收藏号生成：`fav_` 前缀 + 全局唯一 long；跨月批量并发 | 前缀正确、无重复（`_common.idgen` 只产 long，前缀应用侧拼接） |
| UT-B09 | 我的收藏列表跨月：应用层按月窗口循环 | 每轮单表查询、分页与 `total` 应用层归并；**反向断言**：SQL 中无 `UNION`、无跨月游标（`package-info.java:24-33` SC-4） |
| UT-B10 | 收藏列表 `account_id` 下推；把 `account_id` 篡改为他人 | 剪枝命中 `idx_account_created`；响应**只含本人行**（他人收藏零返回）。**列表按数据隔离判定、不断言越权业务码**——契约 `GET /prod/favorites` 只声明 200/401，`403` 仅出现在 `mine`/`delist`（`openapi.yaml:402-429`、`:217-218`、`:280-281`） |
| UT-B11 | 物理表名形态 | 只含月份（`^favorite_\d{6}$`），**无 account 段**（`spike-d5.md:67` R2-1） |
| UT-B12 | 收藏后立即查列表 | 读走主库（写后立即读，`er.md:152`） |

### 3.3 C 组 · inquiry / assist 域

| ID | 场景 | 预期结果 |
|---|---|---|
| UT-C01 | 候选收敛：信用分 ≥80 入选、<80 剔除 | 阈值取已定档 80（`er.md:171`、D7） |
| UT-C02 | 候选不足 | `insufficient=true` + `notice` 有值，不硬凑（`openapi.yaml:943-950`） |
| UT-C03 | 排序非竞价（P-01） | 同参数下价格不参与加权排序（`openapi.yaml:12`） |
| UT-C04 | `trustOnly=true` | 只保留放心供应商（`openapi.yaml:844-847`） |
| UT-C05 | 供应商主页聚合：CRED 超时/熔断（依赖不可用） | **504 + 5002**（`services/_common/openapi.yaml:143-157` 的 `DependencyTimeout` 组件：`code=5002`「依赖超时 / 熔断」），`data` 为空、不返回半成品页 |
| UT-C08 | 供应商主页聚合：主体存在但信用维度缺项（`creditDims` 无数据 / 红黑榜无记录） | **200** + `creditDims` 省略、`redblackStatus=NONE`、`itemCount` 照实；`creditScore` 属 `SupplierProfile` 必填（`openapi.yaml:706-745`），缺值即归入 UT-C05 的 504，**不以 `null` 充数** |
| UT-C06 | 询价成功 | `inq_` 前缀单号 + 落 `inquiry` 单表（`er.md:220`） |
| UT-C07 | 询价 `supplier_id`/`item_id` 都不存在 → 3006；`content` >1000 → 1003 | 契约 `maxLength: 1000`（`openapi.yaml:1015-1019`） |

### 3.4 D 组 · 检索域（MySQL 近似检索，M2 不引 ES）

| ID | 场景 | 预期结果 |
|---|---|---|
| UT-D01 | 分类筛选 | 命中 `idx_category_status`（`er.md:245`） |
| UT-D02 | 我的商品列表（本人 + 状态筛选） | 命中 `idx_supplier_status`（`er.md:245`） |
| UT-D03 | `priceMin`/`priceMax` 与排序 | 按 `decimal(18,2)` 比较，**不按字符串字典序**；输出仍为 string 小数 |
| UT-D04 | `pageSize` 给 0/101/超深页 | 夹紧到 `ApiConventions.MAX_PAGE_SIZE = 100`，`page` 缺省 1（`ApiConventions.java:14-21`） |
| UT-D05 | 检索实现不依赖 ES 客户端（架构断言） | M2 检索路径无 ES 依赖；ES 仅在量级阈值触发后另立变更（D4，`er.md:129`） |

### 3.5 E 组 · 横切与发号

| ID | 场景 | 预期结果 |
|---|---|---|
| UT-E01 | traceId：请求头 `X-Request-Id` 合法 / 缺失 / 非法 | 合法原样沿用；缺失或非法留空串，**不生成、不拒绝**（`TraceId.java:35-40`） |
| UT-E02 | 错误信封结构 | `code/message/data/traceId/timestamp` 键序一致（`ErrorResponse.java:50-62`） |
| UT-E03 | 错误码不自造 | 仅使用 `ErrorCode` 常量；新增码值须同时改 `_common/openapi.yaml` + `ErrorCode.java` |
| UT-E04 | 雪花 ID 唯一 + 趋势递增；回拨 L1（≤5s） | 批量无重复；退避后继续发号（`SnowflakeIdGenerator.java:85-105`） |
| UT-E05 | 回拨 L2（>W）切号段、L3 号段不可用 | L2 ID 仍唯一、`mode()=segment`；L3 拒绝发号 + P0 告警（`:130-168`） |
| UT-E06 | workerId 撞车 | 拒绝发号 + P0（`WorkerIdRegistry.java:36-41`） |
| UT-E07 | 存证链：`genesisHash()` 起链、`compute` 重算、`verify` 校验；篡改任一字段 | 断链被检出（`ChainVerificationException`，index 0 起，`HashChainService.java:21-51`） |
| UT-E08 | PROD-11 快照：缓存键含快照版本号 | 跨日切换不混批（D6，`decisions.md:74`） |

## 4. 集成测试用例（IT）

| ID | 场景 | 预期结果 |
|---|---|---|
| IT-01 | 上架全链路（stub/真实 TRACE）：校验 → 受理 → 返回 `REVIEWING` → 同键重放 | 只落 1 行；重放返回原 `itemId` |
| IT-02 | 选品广场检索（真实 MySQL）：分类/信用/溯源/价格/距地 + 分页 | 结果正确、分页不重不漏、走 MySQL 近似检索 |
| IT-03 | 商品详情聚合（item + supplierProfile） | 聚合字段齐全；CRED/TRACE 超时可降级 |
| IT-04 | 主动下架链路 | `DELISTED` + 留痕行；重复下架 3007 |
| IT-05 | assist + 供应商主页聚合 | 候选按 ≥80 收敛；`insufficient` 正确 |
| IT-06 | 收藏真实落月表：两个跨月时点各写一次 | 分别落 `favorite_202601` / `favorite_202602`，零错表 |
| IT-07 | **缺 `created_at` 的按主键查询**：`SELECT ... FROM favorite WHERE favorite_id = ?` | 命中设计所选错误码路径：**1003（`PARAM_RANGE`）/400**；同时断言**不出现 500/5000**（design §3 方案甲、`spike-d5.md:44` R1-1） |
| IT-08 | 询价落 `inquiry` 单表 + 对象不存在 3006 | 单表落库、错误码正确 |
| IT-09 | 跨月收藏列表：≥2 张月表数据 | 应用层分月归并、`total` 与排序正确；抓取的 SQL 落在单表（无 UNION） |
| IT-10 | MQ `prod.force_delist` 消费 + 重复消息 | 置 `FORCE_DELISTED` + 留痕；同 `eventId` 重复消息幂等 |
| IT-11 | stub 装配（D9）：以 `PROD_DEP_STUB=true`（等价 `spring.profiles.active=stub`，口径 `E-18`）启服务 | 聚合接口返回契约结构合法数据；把 `PROD_DEP_STUB` 置空/`false` 后请求回到真实依赖（`decisions.md:104`） |
| IT-12 | 生产构建物关键词检索（`no-mock-in-build` 口径） | 构建产物与生产配置中 stub 标识命中数为 0 |

## 5. 安全测试用例（SEC）

| ID | 场景 | 预期结果 |
|---|---|---|
| SEC-01 | 水平越权：他人 `itemId` 下架 / 我的商品列表伪造 `supplier_id` | 全部 2002 |
| SEC-02 | 收藏/询价列表越权：篡改 `account_id` 下推 | **数据隔离断言**：响应中不含他人数据；列表**不做越权业务码断言**（该接口契约未声明 `403`），越权业务码用例统一归 SEC-01（`mine`/`delist` 按 ID 访问） |
| SEC-03 | 审核人 `reviewed_by` 输出 | 脱敏（`er.md:90`、`:197`） |
| SEC-04 | 详情/供应商主页响应扫描 | 无 L1 高敏字段；权威数据只读引用、不落副本（`er.md:89-90`） |
| SEC-05 | 收藏列表 IDOR：跨账号查询 | 只返回本人行（列表强制 `account_id` 下推） |
| SEC-06 | SQL 注入：`category` / `keyword` / 排序参数 | 排序维度走枚举白名单；注入 payload 全部拦截、无回显 |
| SEC-07 | 询价内容 XSS / 超长 | 转义 + 1003 拒绝 |
| SEC-08 | 幂等键串号：不同账号复用同一 `Idempotency-Key` | 3008，不串他人商品号（键含 `prod:` 前缀仍按账号隔离校验） |
| SEC-09 | 桩不替代契约：stub 返回与 `openapi.yaml` schema 比对 | 字段名与嵌套一致；无契约外字段；必填性不变（spec「桩不替代契约」） |
| SEC-10 | 日志脱敏：打印供应商名/审核人 | 日志无明文（`er.md:90`） |

## 6. 覆盖映射表

### 6.1 operation → 用例（16 个 operation，未映射数 0）

| 用例标识 | operation（openapi.yaml 行号） | 表 | 覆盖要点 |
|---|---|---|---|
| UT-A03~A10、IT-01、SEC-08 | /prod/items（POST，`:42-87`） | item | 上架受理、状态机、3003/3005/1002、幂等 24h（`Idempotency-Key`） |
| UT-D01、UT-D03、UT-D04、IT-02、SEC-06 | /prod/items（GET，`:88-190`） | item | 广场检索（MySQL 近似）、筛选排序、分页夹紧、注入 |
| UT-A11、IT-02、SEC-01 | /prod/items/mine（`:192-222`） | item | 本人商品、2002、`idx_supplier_status` |
| UT-A12、IT-03、SEC-04 | /prod/items/{itemId}（`:224-253`） | item | 详情聚合、3006、riskNotice、无高敏字段 |
| UT-A13、IT-04、SEC-01 | /prod/items/{itemId}/delist（`:255-299`） | item | 下架留痕、重复 3007、越权 2002 |
| UT-A01、UT-A02、SEC-03 | /prod/items/{itemId}/review（`:301-358`） | item | 审核通过 → LISTED（回填 `reviewed_at`/`reviewed_by`、留痕 1 条）；驳回 → DRAFT + 理由写入 `delist_reason`、可按号追溯；非 REVIEWING → 3007；越权 2002；审核人脱敏 |
| UT-C05、UT-C08、IT-05、SEC-04 | /prod/suppliers/{supplierId}（`:360-389`） | item（+CRED 只读引用） | 主页聚合、CRED 504+5002、信用缺项 200 降级、3006 |
| UT-C01~C04、IT-05 | /prod/assist（`:391-421`） | item | 候选收敛（≥80）、insufficient、非竞价、trustOnly |
| UT-B01~B08、IT-06、SEC-02 | /prod/favorites（POST，`:423-464`） | favorite | 落月表、3007 同月/跨月、3006、`fav_` 发号 |
| UT-B09~B12、IT-09、SEC-05 | /prod/favorites（GET，`:465-492`） | favorite | 跨月应用层归并、分页 total、主库读、IDOR |
| UT-C06、UT-C07、IT-08、SEC-07 | /prod/inquiries（POST，`:494-523`） | inquiry | `inq_` 发号、单表落库、3006、内容校验 |
| UT-C06、IT-08、SEC-02 | /prod/inquiries（GET，`:524-556`） | inquiry | 供应商收件箱只读、按鉴权 `supplier_id` 隔离（响应不含他人数据）、`RESPONDED` 状态位、分页 |
| UT-E08、IT-11、SEC-09 | /prod/items/recommended（`:558-592`） | item | M1 契约（服务随 M2）、快照版本、stub 结构一致 |
| `SeckillActivityQueryTest`、`SeckillDeriveTest` | /prod/seckill/activities（GET，`:594-626`） | seckill_activity / seckill_sku | 列表（`status` 缺省进行中 + 预告、进行中在前、同状态按 `startAt` 升序）、活动状态由时间派生、库存三值由 `seckill_sku` 求和、元素为 `SeckillActivity` 形状（内嵌 `MarketItem`，任务 11.2） |
| `SeckillActivityQueryTest`、`SeckillDeriveTest` | /prod/seckill/activities/{actId}（GET，`:628-659`） | seckill_activity / seckill_sku | 详情 `serverTime` / `soldRatio` / `purchaseLimit` / `myPurchasedQuantity`；`ENDED` 可查不可下单；活动不存在 `404` + `3006`（任务 11.2） |
| `SeckillRedisGateTest`、`SeckillDeductTest`、`SeckillOrderTest` | /prod/seckill/activities/{actId}/order（POST，`:661-722`） | seckill_activity / seckill_sku + Redis | Redis 闸门 + 一人一单、DB `sold`/`version` 乐观锁对账与回补、`skv_` 凭证；非 `ONGOING` / 售罄 / 超限购 `3007`、`quantity` 非法 `1002`、活动不存在 `3006`；商品库存不变（任务 11.3~11.5） |

### 6.2 表 → 用例（6 张表，未映射数 0）

| 表 | 用例标识 | 表依据 |
|---|---|---|
| `item` | UT-A01、UT-A02、UT-A13、UT-A14、IT-01、IT-03、IT-04、IT-10、SEC-04 | `er.md:255-276`、§7.1 `:365-375` |
| `favorite` | UT-B01、UT-B05、UT-B06、UT-B09、IT-06、**IT-07**、IT-09、SEC-05 | `er.md:277-289`、§5.2 `:184-196`、§5.3 `:197-203`、§7.2 `:376-385` |
| `inquiry` | UT-C06、UT-C07、IT-08、SEC-07 | `er.md:290-304`、§7.3 `:386-395` |
| `seckill_activity` | `SeckillActivityQueryTest`、`SeckillDeriveTest` | `er.md:318-333`、§7.5 `:405-414` |
| `seckill_sku` | `SeckillDeriveTest`、`SeckillRedisGateTest`、`SeckillDeductTest`、`SeckillOrderTest` | `er.md:334-348`、§7.6 `:415-424` |
| `supplier_binding` | UT-A06、UT-A11、SEC-01 | `er.md:349-362`、§7.7 `:425-433` |

- 核对口径：§6.1 的 16 行 = `openapi.yaml` 的 16 个 operation / 13 条 path（`paths` 段 `:41-722` 逐条枚举，无剩余）；§6.2 的 6 行 = `er.md` 的 6 张表（`item` / `favorite` / `inquiry` / `seckill_activity` / `seckill_sku` / `supplier_binding`，ES 索引与 Redis 非业务表不计，`er.md:115-131`）。
- 引用完整性：表中出现的每条 `UT-*` / `IT-*` / `SEC-*` 编号均在 §3/§4/§5 有定义行；秒杀三 operation 的用例以任务 11.x 的测试类标识登记（未新造 UT/IT 编号，见 §9 第 9 条）。

## 7. 通过标准（覆盖率门禁口径）

- **全绿无跳过**：`@Disabled` 须评审理由并登记（§9）。
- **覆盖率（平台口径）**：新代码 **行 ≥80% / 函数 ≥80% / 分支 ≥80%**——依据 `DEVELOPMENT_CONSTRAINTS.md:31`「新代码单元测试覆盖率 ≥80%（行 / 函数 / 分支）」；与前端同源门禁 `packages/api-client/docs/api-layer-baseline.md` §8.1（`vitest.config.ts` 的 `lines/functions/branches = 80`）同值。三项任一低于阈值即门禁失败，不另加判定脚本。
- **核心域加严 ≥90%**：`item` 状态机与下架留痕、`favorite` 月表路由与跨月去重、幂等（上架 24h 键）三块≥90%（沿用 acc 对核心域加严的既有口径 `services/acc/docs/test-plan.md:62`、`:184`）。
- **与 acc 的口径差异（登记，不自行抹平）**：acc 现行 `test-plan.md` 写「行/函数 ≥80%、**分支 ≥75%**」（`:62`、`:184`），分支阈值低于平台 `:31` 的 80%。本文取平台线 **80%**；是否与 acc 拉齐见 §9 第 1 条。
- **契约一致**：spectral 0 error；`scripts/check-contract-drift.mjs` 退出码 0；§6.1/§6.2 未映射项数 **0**。
- **桩边界**：CI 不得以 stub profile 跑验收用例（D9）；IT-12 的产物关键词检索命中数 0。
- **安全**：越权矩阵拦截率 100%；SEC-09 桩返回与契约 schema 一致。
- **执行环境事实**：本仓当前 shell **无工作区写权限**，`mvn` 无法落 `target/`，故本文件**不声明任何「已跑通」结论**；§3~§5 的执行由**可写会话**按 §8 触发，结论回填本文件末节。

## 8. 数据准备与执行计划

- **数据准备**：构造合规假数据（不落真实 PII）；`item` 需覆盖 5 个状态、跨月 `created_at` 语料（月末 `23:59:59.999Z` 与次月 `00:00:00Z`）、`favorite` 需 ≥2 张月表语料、`inquiry` 需 supplier/item 二选一与同时三类；stub profile 语料按 `openapi.yaml` schema 生成（D9：契约是唯一形状来源）。
- **执行计划**：

| 阶段 | 内容 | 触发时机 | 门禁 |
|---|---|---|---|
| 编码期 | §3 单元 + §4 集成（真实 MySQL，缺省跳过） | 每次提交（G0/G1） | 覆盖率 ≥80%（核心域 ≥90%）、全绿 |
| MR 期 | §6 映射核对 + §5 安全 | 每次 MR（G2） | 未映射数 0、越权拦截 100%、漂移门禁 0 |
| 提测期 | §4 IT-01~IT-12（层 3 真实依赖） | 四项依赖就绪后 | 全链路全绿 |
| 上线前 | stub 关闭演练 + 产物检索（IT-12） | 发布评审 | 生产构建物 0 命中 |
| 发布后 | 生产冒烟 + traceId 抽样 | 每次发布 | 冒烟通过 |

## 9. 待确认与未覆盖登记

1. **分支覆盖率阈值与 acc 不齐**：平台线 80%（`DEVELOPMENT_CONSTRAINTS.md:31`）vs acc 现行 75%（`services/acc/docs/test-plan.md:62`、`:184`）。本文取 80%；若要求全仓统一，需先改 acc 或改平台基线（`(待补充：由谁裁定统一到哪一档)`）。
2. **跨月收藏列表的性能预算**：D8 明确「收藏列表跨月查询多一次上月热表读（P95 预算需在 test-plan 给出）」（`decisions.md:96`），但跨月回看月数上限未定，P95 只能引用平台读口径（API P95 ≤500ms / P99 ≤1s，`services/prod/docs/README.md:51`）作**上限**（`(待补充：跨月回看月数上限与该接口 P95 专值，评审后回填 §4 IT-09)`）。
3. **D1/D2 用例已随契约落地（2026-11-19 补链）**：审核动作接口（D1，`decisions.md:19-24`）与询价收件箱（D2，`:30-35`）已进契约（契约 v1.2.0，16 个 operation），映射见 §6.1 的 `/prod/items/{itemId}/review` 与 `GET /prod/inquiries` 两行；用例编号沿用既有编号、不另占续号——审核动作：`UT-A01`（含驳回 `REVIEWING → DRAFT` 迁移）、`UT-A02`（非 REVIEWING → 3007）、`SEC-03`（审核人脱敏）；询价收件箱：`UT-C06`、`IT-08`、`SEC-02`（收件箱数据隔离）。
4. **PROD-11 服务端用例深度（D10 = A1）**：本批只有契约 + 前端 mock，服务端随 M2；IT-11/SEC-09 只验证「stub 结构合法」与契约一致，不验证真实推荐排序（`(待补充：M2 交付时补推荐排序与快照生成用例)`）。
5. **四项出向依赖未就绪**：TRACE / CRED / AICORE / MQ 的地址与凭据缺（`design.md` §6），IT-05/IT-10 在层 2 只能以 stub 跑，真实链路验证需依赖就绪后补跑（`(待补充：依赖 endpoint 与内部 Token，由部署方提供)`）。
6. **stub 开关与产物排除命令的落地位置**：开关名已定 **`PROD_DEP_STUB`**（口径 `E-18`，缺省 `false`；未设置/空串 = 关闭，仅字面量 `true` 启用）；`.env.example` 模板行随 `implement-prod-service` 建出代码模块后回填（口径 `P-06`；本轮不建空模板），产物检索命令入 `entry-checklist.md`；本文 IT-11/IT-12 引用其命令，不复制字面量。
7. **未覆盖登记（本批不做）**：ES 检索相关用例（D4：M2 不引 ES，量级阈值触发后另立变更再补）；审核动作与询价收件箱用例（见第 3 条）；压测/韧性用例（`PERF-*`/`RES-*` 口径，非本组范围，由提测阶段另立）。
8. **月表路由缺参的错误码口径（本次修正，V2 复核实测）**：`MonthlyShardingInterceptor.java:120-121` 只抛 `IllegalStateException`，全仓**无** ISE→1003 映射，照现状上抛会被 `Exception.class` 兜底成 **500/5000**（civic `GlobalExceptionHandler.java:86-88` 即此形态）。`spike-d5.md:44` R1-1 里的「1003 口径」是源码注释措辞，不是已实现行为。PROD 选 **方案甲**（`design.md` §3）：API 层强制校验 `created_at`，路由层异常显式翻 **1003/400**——依据是 acc `GlobalExceptionHandler.java:79-82`（`IllegalArgumentException` → `PARAM_RANGE`/400）的仓内先例。UT-B03 / IT-07 按 1003/400 断言并显式排除 500/5000。当前 16 个 operation 无「按收藏号单键查」的调用面，故本批不改契约；将来新增同类操作须在同批契约里声明 `created_at` 必填。
9. **作废用例登记（保留编号、不删号）**：C-12 废弃（`prod.force_delist` 消费不实现、无写入 `FORCE_DELISTED` 的路径）——作废用例 `UT-A14`、`IT-10`，§3.1 / §4 的场景与编号保留，执行时按跳过登记；C-09 废弃（TRACE 供应商入驻/批次/溯源码依赖已裁剪）——作废 `UT-A06` 的「TRACE 桩返回未入驻」分支（改为 `supplier_binding` 查无该 `supplierId` → `422` + `3005`，编号 `UT-A06` 仍有效），作废 `UT-A07`（批次 `3006`）与 `UT-B07` 的 SUPPLIER 分支（两者保留编号不删号，执行时按跳过登记）。秒杀三 operation 的用例以任务 11.x 的测试类标识登记（见 §6.1 末三行），未新造 UT/IT 编号。