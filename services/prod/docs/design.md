# 商品服务（PROD）服务级设计文档

> 版本：v0.1 · 2026-11-17 · 状态：**设计稿（随 `prepare-prod-implementation` 定稿）**
> 本文只写设计，不含实现代码。`services/prod` 当前**只有 `docs/`**，尚无 Java 模块；本文回答「代码写在哪、横切走哪个公共类、月表怎么路由、号怎么发、契约怎么对、配置从哪来、边界在哪」。
> 口径优先级（冲突时）：`services/prod/docs/openapi.yaml`（v1.1.0，唯一可手改源） > `services/prod/docs/er.md`（3 表 / §5 分表方案 / §5.7） > PDD v1.0 > PRD v2.3。
> 决策依据：`openspec/changes/prepare-prod-implementation/decisions.md`（D1~D10，其中仅 D7 已定档，其余为「未定档（推荐值，待决策人确认）」）；本文按推荐值撰写，改判须先改 `decisions.md` 同号节（`decisions.md:126`）。
> 分表 spike：`openspec/changes/prepare-prod-implementation/spike-d5.md`（结论「可复用」见 `:99` 与 `:112`；R1-1/R1-2 见 `:44-45`、R3-1 见 `:91`）。
> 公共能力依据：`services/_common/src/main/java/com/msz/common/`（`api` / `idempotency` / `idgen` / `sharding` / `web` / `evidence` / `redis` 七个包）；分层依据：`docs/agent-sdlc-standard/docs/07-微服务工程目录分层规范.md`（下称「07 规范」）。行号均为本次实测。

## 1. 分层与包结构

- **顶层包 `com.msz.prod`**，入口 `ProdApplication`（`scanBasePackages = "com.msz.prod"`）。七包骨架 + `pojo/` 四子包，照 07 规范 §1.1/§1.2（`07-微服务工程目录分层规范.md:19-57`）与 §7.1 新服务清单（`:349`）：

| 层（物理包） | 放什么 | 不放什么 |
|---|---|---|
| `controller/`（含 `support/`） | `@RestController` 端点（6 个 tag 各一）、`GlobalExceptionHandler`（`@RestControllerAdvice`）、`support/` 的 `*ViewMapper` | SQL、事务边界、`domain/model` 类型出现在 public 返回值、`repository`/`infrastructure` 的 import（G-03/G-04） |
| `application/`（含 `port/`、`support/`） | 一次业务动作的编排类 `*Flow` / `*Service`（上架受理 `ItemSubmitFlow`、下架 `ItemDelistFlow`、收藏 `FavoriteFlow`、询价 `InquiryFlow`、详情聚合 `ItemDetailQuery` 等）、`port/` 的 `*Port`（TRACE/CRED/AICORE 取数与发号端口） | Web 类型、具体 `*Mapper` 的 import（目标态经端口）、`new` 端口实现（由 `config/` 注入，G-05） |
| `domain/`（含 `model/`、`service/`、`support/`） | 商品状态机 `ItemStatusMachine`、可收藏/可询价判定 `FavoriteRules` / `InquiryRules`、候选收敛 `AssistCandidatePolicy`、`ProdBusinessException` | 任何 Spring/MyBatis/Servlet 注解、IO 与事务、与契约 schema 同名的类型（G-06） |
| `pojo/`（`bo/` `dto/` `entity/` `vo/`） | 纯数据载体：`entity/` 行载体（`ItemEntity`/`FavoriteEntity`/`InquiryEntity`）、`dto/` 入参 `*Body`/`*Request`、`bo/` 应用结果 `*Result`/`*Outcome`/`*Item`、`vo/` 响应 `*View`（`Envelope<T>` 的 `T` 只能是 `*View`，不得是 `entity`） | 业务方法、反向 import、Spring/MyBatis 注解、跨边界复用 `entity` 当响应 |
| `infrastructure/` | 技术细节：`web/`（traceId 读取薄适配）、`redis/`（缓存与幂等 Store 装配用）、`gateway/`（TRACE/CRED/AICORE 客户端）、`logging/`、`evidence/`（存证链尾） | 业务判断、`Envelope`/错误码出口（归 `controller/`）、硬编码地址与密钥（归 `config/`） |
| `repository/` | MyBatis `*Mapper`（`ItemMapper`/`FavoriteMapper`/`InquiryMapper`）、`DaoSupport`（MyBatis 插件装配点） | 业务规则、跨表事务编排、返回 `*View`（G-18） |
| `config/` | `ProdConfiguration`（`@Configuration`：`ShardingKey` 插件实例、`IdempotencyExecutor`、`HashChainService` 的唯一注入点）、`ProdProperties`（`@ConfigurationProperties(prefix = "prod")`） | 业务规则、静态工具 |

- **命名口径**（07 规范 §2）：流程类 `*Flow`、用例服务 `*Service`、领域策略 `*Policy`/`*Machine`/`*Rules`、端口 `*Port`、持久化 `*Mapper`、视图转换 `*ViewMapper`（不得单以 `Mapper` 结尾）。
- **跨边界强制**：`controller/` public 返回值不得出现 `com.msz.prod.domain.` 类型；ID 一律转字符串（契约三处主键均 `type: string`：`openapi.yaml:550-553` `itemId`、`:966-973` `favoriteId`、`:1030-1037` `inquiryId`）；入参/出参用 `record`，不引 Lombok/MapStruct。
- **校验方式**：本变更不建模块；实现变更建 `services/prod` 模块时，按 `scripts/check-java-layering.mjs` 跑通 G-01…G-18（07 规范 §6 `:309-332`）。

## 2. 四处横切

> 四处均**只调用 `com.msz.common`**，不自建平行实现（spec「章节齐全」Scenario 的第二半句）。

### 2.1 traceId：只读取、不生成

- **落点**：`infrastructure/web/TraceIdSupport`（servlet 薄适配，仅把头值取出转交）+ `controller/GlobalExceptionHandler` 把读到的值写进响应信封。
- **调用方式**：`com.msz.common.web.TraceId.read(headerValue)`（`TraceId.java:35-40`）——合法则原样沿用（1~64 位 `[A-Za-z0-9._-]`，`:24`），缺失/空白/不合法返回 `TraceId.ABSENT = ""`（`:21`）；**不生成、不拒绝请求、不抛异常**。头名统一取 `TraceId.HEADER_NAME = "X-Request-Id"`（`:18`）。向下游透传用 `TraceId.propagate(traceId)`（`:53-55`），返回 `ABSENT` 即不写该头。
- **生成职责唯一归网关**：本服务不得出现自造 traceId 的代码，也不得覆盖下游已有头。

### 2.2 错误响应：统一经 `ErrorResponse` 构造

- **落点**：`controller/GlobalExceptionHandler`（servlet 侧 `@RestControllerAdvice`，返回 `ResponseEntity<Envelope<...>>`）。
- **调用方式**：`com.msz.common.web.ErrorResponse.of(int code, String traceId[, Map<String,String> details])`（`ErrorResponse.java:26-42`）构造，`toJson(...)`（`:50-62`）得到与 `Envelope` 同键序（`code/message/data/traceId/timestamp`）的响应体；`message` 取 `ErrorCode.message(int)`（`ErrorCode.java:52-83`）。
- **业务码只用 `com.msz.common.api.ErrorCode` 常量**（`ErrorCode.java:16-49`），**不自造码值**。PROD 复用的既有语义：

| 码 | 常量 | PROD 语义 | 依据 |
|---|---|---|---|
| 1001 | `PARAM_MISSING` | 缺 `Idempotency-Key`（公共层 `IdempotencyExecutor` 直接抛，不改造） | §2.3 |
| 1002 | `PARAM_FORMAT` | 批号格式非法 | `openapi.yaml:45` |
| 1003 | `PARAM_RANGE` | 月表路由缺 `created_at`（`IllegalArgumentException`/`IllegalStateException` → 400，对齐 acc 先例） | §3 |
| 3003 | `LICENSE_FAILED` | 检测报告过期拒绝上架 | `openapi.yaml:73`、`er.md:194` |
| 3005 | `MERCHANT_NOT_ONBOARDED` | 供应商未入驻 | `er.md:186` |
| 3006 | `OBJECT_NOT_FOUND` | 批次/收藏对象/商品不存在 | `er.md:188`、`:256`、`:266` |
| 3007 | `STATUS_NOT_ALLOWED` | 重复收藏、重复下架 | `openapi.yaml:291`、`:391`、`er.md:87` |
| 3008 | `IDEMPOTENCY_CONFLICT` | `Idempotency-Key` 同键跨场景/首执未完成 | §2.3 |
| 2002 | `FORBIDDEN` | 非本人商品/收藏/询价 | `er.md:88` |
| 4003 / 5002 | `AI_API_FAILED` / `DEPENDENCY_TIMEOUT` | AICORE 审核失败 / CRED 超时熔断 | `er.md:274` |

- 分页统一走 `PageResult`，`pageSize` 由公共层夹紧到 `ApiConventions.MAX_PAGE_SIZE = 100`（`ApiConventions.java:21`），服务内不重写夹紧。

### 2.3 幂等：`IdempotencyExecutor` + `RedisIdempotencyStore`（D8）

- **落点**：`application/` 的写用例内调用（**不在 controller**）；`IdempotencyExecutor` 与 `RedisIdempotencyStore` 由 `config/ProdConfiguration` 注入。
- **调用方式**：`com.msz.common.idempotency.IdempotencyExecutor.execute(String scene, String key, Supplier<String> action)`（`IdempotencyExecutor.java:48-57`）；首次执行并回填结果，同键重放原样返回首次结果；TTL 取 `IdempotencyExecutor.DEFAULT_TTL_SECONDS = 86_400`（`:20`，即 D8 的 24h）。
- **键口径（D8 + 本组 Ruling）**：`RedisIdempotencyStore` 的槽位键是 `msz:idempotency:<key>`，**不含 scene**（`RedisIdempotencyStore.java:21`、`:83-89`），多服务共用同一 Redis 实例时同值键会互相抢占；故客户端 `Idempotency-Key` 入库前统一加 **`prod:` 前缀**，上架固定为 `prod:item:create:{客户端键}`，scene 取本服务自有场景名（公共层不解析其取值）。头名取 `ApiConventions.IDEMPOTENCY_KEY_HEADER`（`ApiConventions.java:12`），不写字面量。
- **范围**：仅 `POST /prod/items`（上架）加幂等键——重复提交返回原商品号（`er.md:87`）。**下架不加幂等键**：重复下架由状态机保证 → 3007（`openapi.yaml:291`）。收藏不加幂等键：同月由 `uk_account_target` 唯一索引 → 3007（`er.md:214`）。
- **异常翻译**：`IdempotencyException` 的 1001（缺键，`IdempotencyExecutor.java:99-104`）与 3008（`:106-109`）在本服务翻译为 `ProdBusinessException`，仍由 `GlobalExceptionHandler` 走统一包络；不改执行器行为。
- **D8 跨月重复检测**：`uk_account_target` 只在**同月表内**生效（`er.md:214`、`:255`），故收藏前按「**查当月 + 上月两张热表**」各一次单表查询做应用层去重（`decisions.md:94`）；`Redis Set` 仅在压测证明必要后启用（12 个月 TTL 的 Set 基数不可控），本设计不将其列为默认路径。

### 2.4 存证：`HashChainService` 用于审核/下架留痕

- **落点**：`application/` 的审核/下架/强制下架留痕用例调用；链尾存储适配在 `infrastructure/evidence/`。**不新增业务表**——本服务仅 3 张表（`er.md:6`），审计目标为「审计日志 ≥6 个月（WORM/哈希链）」（`er.md:91`、`:248`）。
- **调用方式**：`com.msz.common.evidence.HashChainService.compute(String prevHash, String rowData, Instant occurredAt)`（`HashChainService.java:21-30`）；首行 `prevHash` 传 `genesisHash()`（`:33-35`），不得传 `null`/空串；巡检重算用 `verify(List<HashChainEntry>)`（`:41-51`），断链抛 `ChainVerificationException`，其 `index()` 为 **0 起**（将来出证须 +1）。
- **`rowData` 拼接**：本服务自拼，字段取 `item_id|status|reviewed_at|reviewed_by|delisted_at|delist_reason`（`er.md:196-199`）；**顺序与分隔符上线后冻结**，可空字段先归一成 `""`；链尾与本行写入同一临界区。
- **触发点**：审核通过（`REVIEWING → LISTED`）、审核驳回（`REVIEWING → DRAFT`）、主动下架；强制下架消费随 `C-12` 废弃，本服务不实现（§7）。
- **驳回路径（D1 已定档）**：`item.status` 仍为五值、**不新增第六个终态**；`POST /prod/items/{itemId}/review` 的 `REJECT` 把商品退回 `DRAFT`（供应商修改后可重新提交审核、重新进入 `REVIEWING`），驳回理由**复用 `delist_reason` 列**（不新增列），以 `status=DRAFT` 与「下架原因」区分、可按商品号追溯；审核时间与审核人回填 `reviewed_at` / `reviewed_by`。`rowData` 字段表不变——驳回与下架共用同一留痕列，故「独立终态」与「理由新增列」两项不再是待答问题。

## 3. 分表路由落点（`favorite` 月表，D5 = A1 复用）

- **结论**：复用 `com.msz.common.sharding`，**prod 内不自建分表实现**（D5 选定 A1，`decisions.md:63`；spike 判「可复用」，`spike-d5.md:99`）。
- **物理表与路由依据**：`favorite` 按月分表，表名 **`favorite_YYYYMM`**（`er.md:126`、`:203`），分片键 `account_id` + `created_at`（`er.md:126`、`:208`、`:212`）；路由只由 `createdAtField` 的 **UTC 月份**决定（`MonthlyShardingInterceptor.java:173-185`、`package-info.java:5-7`），与主键类型/是否内嵌时间戳无关。
- **声明落点**：`repository/FavoriteMapper` 的月表方法上标注 `@com.msz.common.sharding.ShardingKey(accountIdField = "accountId", createdAtField = "createdAt")`（`ShardingKey.java:19-33`；`businessKeyField` 保持缺省空串，与 acc `WalletFlowMapper` 逐字同形，`spike-d5.md:57`）。方法参数名须与声明一致，并由结构测试断言（`spike-d5.md:68` R2-2）。
- **装配落点**：`config/ProdConfiguration` 注册**一个** `com.msz.common.sharding.MonthlyShardingInterceptor` 实例，`setProperties` 给 `tableName=favorite` / `tablePrefix=favorite_` / `createdAtField=createdAt`（`MonthlyShardingInterceptor.java:52-62`、`:102-111`）；一个实例只认一张裸表名（`:38-39`）。裸表名 + 数据源定 `prod_` schema（`er.md:117`），**不**写成 `prod.favorite` 再配前缀（`spike-d5.md:69` R2-3）。
- **跨月查询**：拦截器一次只改写出一张月表（`MonthlyShardingInterceptor.java:114-125`），**跨月查询不生成 UNION，跨月聚合走应用层**（`package-info.java:24-33` SC-1~SC-4）。`GET /prod/favorites` 契约只有 `page`/`pageSize`/`targetType`（`openapi.yaml:402-429`），**本变更保持契约零改动**，故实现取「应用层按月窗口循环 + 从库查询」：每轮把该月 1 日 `00:00:00Z` 作为 `createdAt` 传给同一个单表查询，分页与 `total` 在应用层跨月归并（`spike-d5.md:91` R3-1）。未采纳备选：给列表加 `month` 参数（会改契约，`spike-d5.md:92` R3-2）。
- **按收藏号单键定位不可路由（错误码二选一，本服务定方案甲）**：`favorite_id` 单键查询不带 `createdAt` 时，`MonthlyShardingInterceptor.rewrite` 抛 `IllegalStateException`（`MonthlyShardingInterceptor.java:120-121`）——源码注释里「1003 口径由上层处理」**只是注释**，全仓**没有** ISE → 1003 的映射。
  - **方案甲（选定）**：PROD 的 API 层强制校验 `created_at` 存在（`pojo/dto` 必填声明 + `controller` 前置校验），并把路由层异常在 `GlobalExceptionHandler` 显式翻译为 **1003（`PARAM_RANGE`）/400**，**不得**回落到 500。依据：① 仓内已有成形先例——acc 的 `GlobalExceptionHandler.java:79-82` 把 `IllegalArgumentException` → `ErrorCode.PARAM_RANGE`/400，本服务只是把同一翻译扩展到 `IllegalStateException`，不新造码值、不新增 handler 形态；② 选品/收藏是对外读写路径，参数缺失/非法属客户端错误，500 会污染 SLO 与告警口径（对比 civic 的 `GlobalExceptionHandler.java:86-88`：`Exception.class` 兜底 → 500/5000，未做这层翻译）；③ 缺 `created_at` 与「必须带月份才能选表」是同一类调用形态非法，一次翻译同时覆盖「缺失」与「类型非法」。
  - **方案乙（未选）**：沿用 civic 的兜底 → 500/5000，仅在文档注明。不选的理由即上述②——把调用方错误报成系统故障。
  - **不改契约也能成立**：当前 16 个 operation 无「按收藏号查详情/取消收藏」接口（`openapi.yaml:359-429` 仅 POST 与 GET），故今天无调用面、无需改契约；将来新增此类操作必须带 `created_at`（或月份）由应用层选月表，不得解析 `fav_` 号段（`spike-d5.md:44` R1-1），契约须在同批声明该必填参数。
  - **注**：幂等键缺失仍是 1001（公共层 `IdempotencyExecutor` 已抛，`IdempotencyExecutor.java:99-104`），不并入本节翻译。
- **主键只月表内唯一**：`favorite_id` 的 `PRIMARY KEY` 只约束单张月表（`er.md:207`、`:255`），跨月无全局唯一约束，故发号必须取全局唯一号源（`spike-d5.md:45` R1-2，见 §4）。
- **表名只含月份**：`favorite_{account}_{YYYYMM}` 形态**不支持**（实现为 `prefix + yyyyMM`，`MonthlyShardingInterceptor.java:123`），`account_id` 只用于鉴权与 `idx_account_created` 剪枝（`er.md:255`、`spike-d5.md:67` R2-1）。
- **写后立即读**：上架/下架后立即查状态、收藏后立即查列表，走主库（`er.md:152`），不吃主从延迟。

## 4. 发号

- **`item_id`（雪花）**：`bigint` 雪花，API 输出 `item_` 前缀字符串（`er.md:142`、`:185`）；生成走 `com.msz.common.idgen.SnowflakeIdGenerator`（实现 `IdGenerator.nextId(String bizTag)`，`IdGenerator.java:9-13`；公式与 `CUSTOM_EPOCH` 见 `SnowflakeIdGenerator.java:8-18`、`:21`）。
- **`favorite_id` / `inquiry_id`（业务号）**：`varchar(32)`，`fav_` / `inq_` 前缀（`er.md:143-144`、`:207`、`:220`）。`_common.idgen` **只产 `long`**（`IdGenerator.java:9-12`），故前缀由**应用侧拼接**：`fav_` + 全局唯一 `long`、`inq_` + 全局唯一 `long`；业务号必须来自全局唯一号源，**不能靠月表主键或 DB 自增**（月表内唯一不等于全局唯一，`spike-d5.md:45`）。
- **workerId**：Redis `INCR` 分配 + 租约（`er.md:147`），实现为 `com.msz.common.idgen.WorkerIdRegistry.acquire(instanceId)` / `renew()`（`WorkerIdRegistry.java:32-55`，键 `idgen:workerId` / `idgen:worker:<id>`、租约 `LEASE_SECONDS = 60`，`:18-20`）；撞车 → 拒绝发号 + P0 告警（`:36-41`）。
- **时钟回拨三档**（`er.md:148`）：L1（≤W=5s）自旋等待、L2（>W）切号段兜底、L3 号段不可用拒绝发号（L1/L2 见 `SnowflakeIdGenerator.java:85-135`，L3 fail-fast 见 `:164-168`；回拨预算 `clockRollbackBudgetMs` 默认 5000，定义在**同文件 `:180` 的内嵌 `Config`**）。**号段表已随公共层交付**：`JdbcSegmentSource.TABLE = "id_allocator"`、`DEFAULT_STEP = 1000`（`JdbcSegmentSource.java:29-36`），DDL 见 `services/_common/src/main/resources/db/id_allocator.sql`（实测存在），故 L2/L3 不阻塞本服务。L2 期间主键不含时间戳，分表路由仍以 `created_at` 为准，业务无感（`er.md:148`）。
- **外部引用 ID 不重新发号**：`supplier_id` 由本域 `supplier_binding` 登记（`s_` 前缀，账户 → 供应商多对一，绑定行由初始化/运维登记，本服务不发号），`batch_id` 保留**存量值**、不再跨服务校验（`C-09` 裁剪后无批次校验数据源）；两者均不重新发号。
- **落点**：`application/port/` 定义发号端口，`infrastructure/` 提供实现，`domain/` 只见端口；`repository/` 不感知号段来源。

## 5. 契约对应

- **契约结构**：`services/prod/docs/openapi.yaml` v1.1.0，6 个 tag（`item` / `market` / `supplier` / `assist` / `favorite` / `recommend`，`:21-33`），`paths` 段 `:38-496`，`components/schemas` 段 `:498-1037`（只放本服务私有 schema），公共结构一律 `$ref` 到 `../../_common/openapi.yaml`（`:10`），本服务**无内联公共定义**；`x-external-interfaces.endpoints` 为空（`:1039-1046`）。
- **16 个 operation 与表的映射**（下表对应契约 v1.1.0 时点的 11 条商品域 operation、行号亦为彼时实测；v1.2.0 新增的审核动作、询价收件箱与秒杀 3 条 operation 的逐条映射见 `test-plan.md` §6.1）：

| tag | operation（openapi.yaml） | 表（er.md） |
|---|---|---|
| item | `POST /prod/items`（`:39-83`） | `item`（`:181-201`） |
| market | `GET /prod/items`（`:84-186`） | `item` |
| item | `GET /prod/items/mine`（`:187-218`） | `item` |
| item | `GET /prod/items/{itemId}`（`:219-249`） | `item` |
| item | `POST /prod/items/{itemId}/delist`（`:250-295`） | `item` |
| supplier | `GET /prod/suppliers/{supplierId}`（`:296-326`） | `item` + TRACE/CRED 只读引用（`er.md:273`） |
| assist | `POST /prod/assist`（`:327-358`） | `item`（候选收敛） |
| favorite | `POST /prod/favorites`（`:359-401`） | `favorite`（`:203-214`） |
| favorite | `GET /prod/favorites`（`:402-429`） | `favorite` |
| favorite | `POST /prod/inquiries`（`:430-460`） | `inquiry`（`:216-227`） |
| recommend | `GET /prod/items/recommended`（`:461-496`） | `item`（M1 首页设计先行，服务随 M2） |

- **schema 复用**（对应 §1 的 `pojo/vo`）：`ItemSubmitResult`（`:546`）、`ItemPage`（`:590`）、`MarketPage`（`:638`）、`ItemDetailResult`（`:746`）、`DelistResult`（`:754`）、`SupplierProfileResult`（`:769`）、`AssistResult`（`:934`）、`FavoriteResult`（`:966`）、`FavoritePage`（`:994`）、`InquiryResult`（`:1030`）。`recommend` 复用 `MarketPage`/`MarketItem`，不建第二套 schema（`:469`）。
- **三处契约断点（D1/D2/D3）在本设计中的位置**：D1（审核动作，`decisions.md:19-24`）与 D2（询价收件箱，`:30-35`）都是**契约 +1 operation**（11 → 13 需两者合计），其改写归实现变更 `implement-prod-service` 首批任务，本变更**不改契约**；本设计只在 §2.2 预留 3007/3003 语义与 §2.4 的审核留痕触发点，不对新路径参数做假设。D3（强制下架生产方，`:41-46`）为纯消费侧，无前端接口，落 `infrastructure/` 的 MQ 监听 + §2.4 留痕。
- **PROD-11 口径（D6/D10）**：M1 首页设计先行、服务端实现随 M2（`:14-15`、`:471-473`）；「今日」= Asia/Shanghai 自然日、每日 02:00 生成快照并缓存至次日 02:00、跨日以快照版本号隔离（`decisions.md:74`），缓存键 MUST 含快照版本（见 §6）。
- **契约门禁**：任何契约改动后须重生成 `packages/api-client/src/generated/prod.d.ts` 并跑 `scripts/check-contract-drift.mjs`（实测存在）退出码为 0；`check-handwritten-api-types.mjs` 同批。

## 6. 配置

- **单一配置入口**：`config/ProdProperties`（`@ConfigurationProperties(prefix = "prod")`）+ 环境变量，照 07 规范 §2.10（`:203`，`@ConfigurationProperties` 一律落 `config/`）与 acc/civic 既有口径。属性类只做「绑定 + 校验」，不含业务判断；`ProdConfiguration` 是分表插件、`IdempotencyExecutor`、`HashChainService` 的唯一注入点。

| 配置项（逻辑名） | 用途 | 取值来源 / 现状 |
|---|---|---|
| `prod.datasource.*`（主库/从库） | `item`/`inquiry` 单表 + `favorite_YYYYMM` 月表；写主读从 | 部署注入（联调口径登记项，`(待补充：PROD 库连接串与从库地址，由部署方提供)`） |
| `prod.redis.*` | 幂等槽位/结果键、热点商品与信用只读缓存（短 TTL，`er.md:234`）、`WorkerIdRegistry` 租约、存证链尾 | 部署注入（`(待补充：Redis 地址与库号，由部署方提供)`） |
| `prod.idgen.worker-lease-seconds` 等 | workerId 租约与续租 | 公共层缺省 60s（`WorkerIdRegistry.java:20`） |
| `prod.idgen.biz-tag.*` | 雪花/号段轨的业务标签 | 实现变更登记（本文件不定字面量） |
| `prod.sharding.favorite.*` | `tableName=favorite` / `tablePrefix=favorite_` / `createdAtField=createdAt` | 本文件 §3 固定 |
| `prod.idempotency.ttl-seconds` | 上架幂等键 TTL | 24h（`IdempotencyExecutor.java:20`，D8） |
| `prod.trace.header-name` | traceId 头名 | `X-Request-Id`（`TraceId.java:18`），契约同源 |
| `prod.recommend.snapshot-cron` / `snapshot-zone` | PROD-11 每日 02:00 生成、Asia/Shanghai 自然日（D6） | `decisions.md:74`；缓存键 MUST 含快照版本号 |
| `prod.{credit,aicore}.base-url`（`PROD_CRED_BASE_URL` / `PROD_AICORE_BASE_URL`） | 两项出向依赖的地址 | `E-19`：CRED `http://localhost:8085`、AICORE `http://localhost:8083`（均 ★ 规划值）；**真实地址缺失见 `P-17`** |
| `prod.*.internal-token`（`PROD_*_INTERNAL_TOKEN`） | 内部鉴权头 `X-Internal-Token` | `E-20`：形态已登记；**真值由部署方注入、不入库**，缺值见 `P-17` |
| `prod.*.read-timeout-ms`（`PROD_CRED/AICORE_READ_TIMEOUT_MS`） | 两项同步读取超时 | `E-21`：**`2000` / `3000`**（空值即取上述缺省；AICORE 取 3000 因其审核为异步任务提交，已定档 2026-11-17） |
| `PROD_DEP_STUB`（D9 / `E-18`） | 依赖桩启用（等价 `spring.profiles.active=stub`） | 开关名 **`PROD_DEP_STUB`**，缺省 **`false`**（未设置或空串 = 关闭，仅字面量 `true` 启用），登记号 `E-18`（`scope.md:61`）；`.env.example` 模板行与产物排除命令随 `implement-prod-service` 建出代码模块后回填（口径 `P-06`；本轮不建空模板）。**stub 与生产 profile 互斥，生产构建物中检索不到 stub 标识**（`decisions.md:104`） |

- **随 `C-09` / `C-12` 废弃的配置项**：TRACE 出向配置（`prod.trace.*`，含地址、内部 Token、读取超时）随 `C-09`（PROD → TRACE）废弃，强制下架消费配置（`prod.mq.force-delist.*`：routing key、死信、重试、ack）随 `C-12`（`prod.force_delist`）废弃，**本表不再列出**，实现侧不保留对应属性绑定与监听器（§7）。
- **禁止**：地址、Token、桶名硬编码进 `infrastructure/`（07 规范 §2.8 `:179`）；各出向依赖的未知项一律显式写明「缺什么 + 由谁提供」，不用空白或「待定」替代（spec「依赖四要素非空」）。

## 7. 边界（明确不做）

- **M2 不引 ES（D4）**：不建 `prod_item` 索引、不引 ES 封装、不维护两套检索实现；检索走 **MySQL 近似检索**，用既有 `idx_category_status` / `idx_supplier_status`（`er.md:245`）；ES 仅在量级阈值（单表 >2000 万行 / >20GB，`er.md:129`）触发后**另立变更**。`er.md:64`、`:76`、`:153` 三处「ES 商品索引（M2）」的表述属实现变更回写范围（`decisions.md:55`），本设计不以 ES 为 M2 依赖。
- **不建进向内部接口**：`x-external-interfaces.endpoints: []`（`openapi.yaml:1046`），本期不加服务间入口。
- **不复制权威数据**：供应商归属由本域 `supplier_binding` 登记解析（§4），信用分/红黑榜/放心标识/履约率经内部接口只读引用 CRED，不落副本表、不做本地画像（`er.md:79`、`:89`）。
- **不实现 TRACE 客户端与 `prod.force_delist` 消费**：`C-09`（PROD → TRACE）与 `C-12`（`prod.force_delist`）均已废弃——不建 TRACE 取数客户端、不引 broker 依赖、不建 MQ 监听与死信处理，也没有写入 `FORCE_DELISTED` 的本服务路径；供应商归属改由 `supplier_binding` 登记（§4），`batch_id` 只保留存量值（§4）。
- **不存媒体原文**：图片/检测报告一律 OSS 前端直传，本服务只存对象键（`er.md:79`、`:193-194`、`:277`）。
- **只撮合**：不代下单、不代定价、无包赚/包销承诺（R-08）；强监管品类仅信息撮合（R-09）；排序非竞价、无广告位、无隐性扣费（P-01）（`openapi.yaml:11-12`、`er.md:83-85`）。
- **不自建公共能力**：不自建分表拦截器、不自建幂等表、不自造 traceId、不自造错误码（§2、§3 已给落点）。
- **不把 M1 当 M2**：PROD-11 维持「契约 + 前端 mock」，服务端实现随 M2（D10 = A1，`decisions.md:113-114`）；本变更不实现它，也不为它造种子数据。
- **不做 D2 的双向往来对话**：本批只到「收件箱 + 已回应状态位」，来回对话延到 M3（`decisions.md:31`）。
- **不物理删除**：下架 = 置状态留痕，`item` 行不删（`er.md:248`）。

## 8. 待确认

1. **D1~D10 除 D7 外均未定档**：本设计按 `decisions.md` 的推荐值撰写；决策人改判时须先改 `decisions.md` 同号节的「选定项」，再改本文件（`decisions.md:126`）。受影响章节：§3（D5）、§2.3（D8）、§5（D1/D2/D3/D6/D10）、§6（D9）。
2. **发号标签与 workerId 参数**：`bizTag` 字面量、`prod.idgen.*` 的具体键名与默认值未定（`(待补充：bizTag 取值、workerId 租约续期间隔，由实现变更登记)`）。
3. **`favorite` 跨月列表的分页与性能口径**：跨月归并后 `total` 是否精确计数、最多回看多少个月、P95 预算归属哪一档，均未定（`(待补充：跨月回看月数上限与 P95 预算，评审后回填 test-plan)`）。契约无 `month` 参数是本设计的硬前提（§3）。
4. **四项出向依赖的真值**：变量名与缺省已登记（`E-19` BASE_URL、`E-20` INTERNAL_TOKEN、`E-21` READ_TIMEOUT `2000/2000/3000`、`E-22` MQ broker 与 ack、`C-12` routing key 与死信）；仍缺的是**真实地址与 Token 真值**（`P-17`：TRACE 端口未规划），由部署方在联调环境注入（任务书见 `scope.md` 依赖表）。
5. **存证链尾的物理落点**：`er.md:91` 只写「审计日志 ≥6 个月（WORM/哈希链）」，链尾存 Redis 还是对象存储/WORM 介质未定，且本服务无审计表（`(待补充：链尾存储介质与出证方式，由实现变更与运维口径共同确认)`）。
6. **stub 开关的落地载体与产物排除命令**：开关名已定 **`PROD_DEP_STUB`**（口径 `E-18`，缺省 `false`），形态为 `@Profile("stub")`（D9）；`.env.example` 模板行与 `no-mock-in-build` 检索命令随 `implement-prod-service` 建出代码模块后回填（口径 `P-06`；本轮不建空模板，检索命令入 `entry-checklist.md`）（`decisions.md:105`）。
7. **PROD-11 的快照生成责任与版本号形态**：D6 定了 02:00 / Asia-Shanghai / 快照版本号隔离，但快照由本服务定时任务还是离线任务生成、版本号格式未定（`(待补充：快照生产者与版本号形态，归 D6 细化)`）。
8. **幂等键请求头（已闭环）**：`Idempotency-Key` 已在 `openapi.yaml` 的 `components.parameters` 声明，且**只被** `POST /prod/items` 引用；本设计的 §2.3 直接使用该头，不再需要补契约。