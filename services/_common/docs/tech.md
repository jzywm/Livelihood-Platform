# 公共组件库（`_common` · lib）机制文档

> **本库不起进程、不是可部署服务**：`services/_common` 是被 7 个 Java 服务以 Maven 依赖引用的 jar（`com.msz:common`），
> 没有端口、没有启动类、没有自己的库，不参与部署拓扑，也不出现在网关路由表里。
>
> 章节形态由 `docs/standards/14-服务技术文档规范.md` §3.4 规定：依赖库**不套 14 章骨架**，改按
> **信封 / 幂等 / ID 生成 / 分片路由 / Redis 机制**五节组织；每节写清解决什么问题、实现落点、被哪些服务引用、
> 不一致时怎么排查。字段与 schema 一律回指契约文件，本文不复制。

## 0. 文档元信息

### 0.1 基本信息

| 项 | 内容 |
|---|---|
| 服务码 | `_common`（与服务目录 `services/_common` 同名） |
| 构件坐标 | `com.msz:common`（`services/_common/pom.xml`，打包 `jar`） |
| 类型 | `lib` —— 依赖库，**不是可部署进程**；无端口、无启动类、无独立库表 |
| 文档状态 | 已成稿；交付登记状态以 `docs/技术文档索引.md` 为准（该文件的 `_common` 行类型记 `lib`） |
| 写作依据 | 14 号规范 §3.4（五节形态）、§五、§六、§七；不适用 14 章骨架，五节齐全且顺序固定 |
| 维护触发 | 公共类增删、错误码分段变化、幂等/发号语义变化、路由键口径变化、Redis 原语增删 |

### 0.2 唯一出处表（按依赖库改写，不适用项显式声明）

| 事实类别 | 唯一出处 |
|---|---|
| 契约 | 本库无独立业务契约：公共组件（包络 / 分页 / 错误码 / traceId / 幂等冲突 / 存证校验）定义在 `services/_common/openapi.yaml`，不含业务路径；各引用方 operation 见各自 `services/<svc>/docs/openapi.yaml` |
| 库表 | 不适用：本库不持有业务表。唯一 SQL 资产是号段兜底表 DDL `services/_common/src/main/resources/db/id_allocator.sql`，表结构以该 DDL 为准 |
| 服务定位与边界 | 本文件 §0.1 与各节「被哪些服务引用」 |
| 端口与环境变量 | 不适用（不起进程、无端口）。Redis / 数据库连接由引用方配置，取值见 `docs/联调口径/env.md` |
| 基线数字 | `BASELINE.md` |
| 跨服务字段口径 | `docs/联调口径/contract.md` |

这张表是「本文事实从哪来」的溯源入口，正文与表内出处是**单向依赖**：只引用，不反向定义事实（码值以 `components.schemas.ErrorCode` 为准，号段表列以 DDL 与引用方 `er.md` 为准）。

### 0.3 引用概览（细目见各节 x.3）

**信封**：7 个 Java 服务全部引用。**幂等**：`acc` / `cred` / `prod` / `trade`，存储实现各不相同（见 §2.3）。**ID 生成**：除 `gateway` 外 6 个。
**分片路由**：`acc` / `prod` / `trade` / `profile`（`delivery` 仅声明注解未启用）。**Redis 机制**：除 `gateway` 外 6 个（`gateway` 用自建 reactive 适配）。
口径来自各服务 `src/main/java` 对 `com.msz.common.*` 的 import，测试代码不计入；「未引用」指该服务没有这类写入或存储，不是缺口。

---

## 一、信封（统一响应与错误码）

### 1.1 解决什么问题

平台内 7 个 Java 服务的成功/失败响应必须是同一副结构，前端才能用一条 `code === 0` 判断成功、联调才能复用同一套错误处理。
信封把四件事收敛到公共层：**响应外形**（`code / message / data / traceId / timestamp`）不各写一套；
**错误码分段**（0 成功 / 1xxx 参数 / 2xxx 鉴权 / 3xxx 业务 / 4xxx 第三方 / 5xxx 系统）避免同一失败两服务两个码；
**分页归一**（默认页码、默认每页、上限夹紧）避免同一参数被解释成不同结果；**traceId 只读透传**（生成职责唯一归网关）避免下游重造标识后链路断成两截。

### 1.2 关键实现落点

| 类 | 路径 | 职责 |
|---|---|---|
| `Envelope` | `services/_common/src/main/java/com/msz/common/api/Envelope.java` | 统一响应 record；`ok` / `fail` 两个工厂，失败时 `data` 恒为 `null` |
| `ErrorCode` | `.../common/api/ErrorCode.java` | 平台码常量（分段）+ `message(int)` 默认文案；码值口径回指 `services/_common/openapi.yaml` |
| `PageResult` | `.../common/api/PageResult.java` | 分页结果 record；构造处归一 `page`/`pageSize`（缺省回落、超上限夹紧，不抛错） |
| `TraceId` | `.../common/web/TraceId.java` | 读取/透传 `X-Request-Id`（1~64 位字母数字点下划线连字符）：合法原样沿用，缺失或不合法返回空串，**不生成、不拒绝、不抛异常** |
| `ErrorResponse` | `.../common/web/ErrorResponse.java` | 由业务码 + traceId + 可选 details 构造错误信封并序列化为 JSON 文本（不引 Jackson、不引 servlet/webflux 类型） |

分页默认值与幂等键头名在 `ApiConventions`（`.../common/api/ApiConventions.java`）。
配套文件：`services/_common/openapi.yaml` 的 `components.schemas` 是信封、错误码、分页、traceId 的**结构事实源**，
各服务契约通过相对路径引用它；本文不复制该文件的 schema 字段。

### 1.3 被哪些服务引用

7 个 Java 服务全部引用（`gateway` 也引用，网关自己的错误响应同样套信封）：6 个业务服务经
`services/<svc>/src/main/java/com/msz/<svc>/controller/GlobalExceptionHandler.java` 做 `Envelope` + `ErrorCode` 映射；
`gateway` 不在此列，改用 `services/gateway/src/main/java/com/msz/gateway/error/GatewayErrorWebExceptionHandler.java`
（按异常类型定 HTTP 状态 + 业务码）与 `services/gateway/src/main/java/com/msz/gateway/error/EnvelopeResponses.java`
（复用 `ErrorResponse` 写出信封体）完成同等映射，两者均 import `Envelope` / `ErrorCode`；
另有 `prod/infrastructure/web/TraceIdSupport.java`（traceId 读取适配）、
`gateway/filter/TraceIdFilter.java`（**唯一**生成 traceId 的位置）。

### 1.4 不一致时的排查方式

**先看什么**：抓一次实际响应体，按 `code → message → data → traceId → timestamp` 对一遍；再对照该服务的异常出口
是否用了 `Envelope` / `ErrorCode`（业务服务看 `controller/GlobalExceptionHandler`；`gateway` 看
`error/GatewayErrorWebExceptionHandler` + `error/EnvelopeResponses`），而不是自己拼 JSON。

常见错因与对应结论：

1. **`traceId` 恒为空**：服务没从请求头取 `X-Request-Id` 交给 `TraceId.read`，或网关 `TraceIdFilter` 没跑到。
   本库按设计返回空串（不伪造值），先查取头与网关注入，不要改 `TraceId` 去生成。
2. **失败响应 `data` 不是 `null`**：走了自定义构造而非 `Envelope.fail`；`ErrorResponse.toJson` 只接受 `Map<String,String>` 或 `null`，传别的类型会抛 `IllegalArgumentException`。
3. **同一语义两个码**（「未登录」一处 2001、一处 401）：码值必须取自 `ErrorCode`，新增码要同步 `services/_common/openapi.yaml` 的枚举；本库不自行发明码。
4. **分页超上限报错而不是夹紧**：服务自己实现了分页，绕过 `PageResult` 构造归一；本库口径是 `pageSize > 100` 静默夹到上限。
5. **HTTP 状态与业务码只出现一个**（限流只给 429、没给 2004）：信封要求两者同时出现，前端只看 `code`；
   `timestamp` 若形如本地时间，说明服务注入了别的时钟格式化（本库用 `Instant.now().toString()`）。

> 契约定版以 `services/_common/openapi.yaml` 为准；本文刻意不写契约版本号与码表，避免形成第二套口径。

---

## 二、幂等（写操作去重与首次结果回放）

### 2.1 解决什么问题

网络重试、客户端连点、超时重发都会把同一个业务意图送两次。只靠状态机不够：状态机对「同一状态重复请求」
可能返回 3xxx 而不是首次结果，时间轴事件还会被多写一条。本库把「抢占槽位 → 执行 → 回填首次结果 → 同键回放」
收敛成一个执行器，服务只提供存储实现与业务动作。两个边界同样由它兜住：**同键不同意图**必须显式拒绝（不能静默当新请求）；
**没有 Redis 的环境**（本机、CI）也要正确——所以存储是接口，JDBC 与 Redis 实现都合法。

### 2.2 关键实现落点

| 类 | 路径 | 职责 |
|---|---|---|
| `IdempotencyExecutor` | `.../common/idempotency/IdempotencyExecutor.java` | `execute(scene, key, action)`：`claim` 成功即首次执行并回填；失败即重放轮询（等待窗 2s、轮询 5ms）；缺键抛 1001，同键冲突/首次未完成抛 3008；默认保留 24h（可构造覆盖） |
| `IdempotencyStore` | `.../common/idempotency/IdempotencyStore.java` | 四操作抽象：`claim` / `complete` / `find` / `release`，不绑定表、Mapper 或数据库方言 |
| `RedisIdempotencyStore` | `.../common/idempotency/RedisIdempotencyStore.java` | 每个幂等键占两个键（均 SET NX + TTL）：槽位键 `msz:idempotency:<key>`（值 `秒级时间戳#场景名`）、结果键 `msz:idempotency:<key>:result`（值 `业务码#秒级时间戳#首次结果`）；槽位先落、结果后填，按结果键是否存在区分「等待」与「回放」 |
| `IdempotencyRecord` | `.../common/idempotency/IdempotencyRecord.java` | 不可变记录；`pending` / `completed` 工厂；`isPending()` 表示首次结果尚未回填 |
| `IdempotencyException` | `.../common/idempotency/IdempotencyException.java` | 携带平台业务码（1001 / 3008 / 5000），供上层 `GlobalExceptionHandler` 翻 HTTP 状态 |

**场景名（scene）的语义**：只用于识别「同一把键被不同业务场景复用」，不参与结果判定。执行器不解析取值，
由调用方传自己的场景名（例如 `cred.score.event`、trade 的 `cancel` / `accept` / `review`）。

### 2.3 被哪些服务引用

| 服务 | 存储实现 | 落点与键口径 |
|---|---|---|
| `acc` | 自实现 `JdbcIdempotencyStore`（表 `acc_idempotency_record`） | `services/acc/src/main/java/com/msz/acc/repository/JdbcIdempotencyStore.java`；`.../acc/application/IdempotentWrites.java` 把公共码翻成 ACC 业务异常；入口 `BindFlow` / `ReconcileFlow`。**`release` 是空实现**：槽位随请求级事务回滚释放，且最小权限账号无 DELETE 权限 |
| `cred` | `RedisIdempotencyStore` | `services/cred/src/main/java/com/msz/cred/application/score/ScoreEventService.java`：scene `cred.score.event`，键 `cred:score:event:{source}:{bizId}`；TTL 由 `CredConfiguration` 从配置构造 |
| `prod` | `RedisIdempotencyStore` | `services/prod/src/main/java/com/msz/prod/config/ProdConfiguration.java` 装配；`.../prod/application/item/ItemSubmitFlow.java` 使用，槽位键 `prod:item:create:{Idempotency-Key}`、scene 带供应商维度 |
| `trade` | 自实现 `JdbcWriteIdempotencyStore`（表 `trade_write_idempotency`，`IN_PROGRESS` / `DONE` 两态） | `services/trade/src/main/java/com/msz/trade/application/order/OrderWriteIdempotency.java`：scene = 操作名，键 = `订单号:操作名:Idempotency-Key`；另有第 1 层 `RedisOrderIdempotencyGuard`（`trade:idem:{buyerId}:{key}`，可失败开放） |
| `delivery` | **不引用执行器** | 自建键指纹：`delivery:idem:{Idempotency-Key} → tradeOrderId`（SET NX + 24h），正确性锚点仍是 `uk_trade_order`；见 `.../delivery/application/order/DeliveryOrderCreationService.java` |
| `profile` / `gateway` | 不涉及 | 无走幂等执行器的写接口 |

### 2.4 不一致时的排查方式

**先看什么**：确认该写口用哪个存储（Redis 还是 JDBC），再按存储查对应位置——
Redis 查 `msz:idempotency:*` 两个键；JDBC 查服务自己的幂等表与 `IN_PROGRESS` 行。

常见错因与对应结论：

1. **一直 3008「首次执行未在等待窗内完成」**：首次请求仍在执行（超过 2s 等待窗）属正常并发拒绝；若首次早已结束仍 3008，
   查槽位键是否残留、`complete` 是否失败、`release` 是否被跳过。
2. **同键不同场景被 3008**：正常——键被别的 scene 占用。若业务上本应允许，是调用方把不同操作的键拼成了同一个，
   应像 trade 那样把「订单号 + 操作名」放进键，而不是放宽执行器。
3. **重放返回 3007 / 404 而不是首次结果**：服务绕过了执行器直接走状态机；这类链路必须把动作整体包进 `execute`。
4. **acc 环境里「键删不掉」**：`release` 是空实现（设计如此），不要用 SQL 删槽位；正常路径是请求事务回滚，残留等过期或人工处置。
5. **缺键返回 500 而不是 1001**：上层没把 `IdempotencyException.getCode()` 翻成响应码；trade 还把超 64 字符判 1002，两者别混。
6. **TTL 到期后同键被当新请求**：属预期。要更长的去重窗口，改调用方传入的 TTL，不要改执行器默认值（多服务共用口径）。

---

## 三、ID 生成（雪花 + 号段双轨与时钟回拨）

### 3.1 解决什么问题

订单号、流水号、审计主键需要**全局唯一、趋势递增、不依赖单点数据库**的号源，且**机器时钟回拨**时不能发重复号。
本库给两条轨：**雪花轨（默认）**——毫秒时间戳 + workerId + 序列，进程内自增、无网络往返；**号段轨（兜底）**——
从数据库按 `bizTag` 领一段连续号，ID 不依赖时间戳，用于回拨超预算时继续发号。两轨由同一个实现类切换，调用方只看 `IdGenerator` 接口。

### 3.2 关键实现落点

| 类 | 路径 | 职责 |
|---|---|---|
| `IdGenerator` | `.../common/idgen/IdGenerator.java` | 三方法：`nextId()`（默认业务标签）、`nextId(bizTag)`（号段轨按标签分段）、`mode()`（`snowflake` / `segment`） |
| `SnowflakeIdGenerator` | `.../common/idgen/SnowflakeIdGenerator.java` | 雪花公式 `(当前毫秒 - CUSTOM_EPOCH) << 22 \| workerId << 12 \| sequence`；自定义纪元 `2026-01-01T00:00:00Z`；12 位序列（同毫秒 4096 个，用尽自旋到下一毫秒）、10 位 workerId（0~1023，越界构造即拒绝）；时钟抽象 `TimeSource` 由构造注入 |
| `JdbcSegmentSource` | `.../common/idgen/JdbcSegmentSource.java` | 号段源 `SegmentSource` 的数据库实现：表 `id_allocator`，一行一个 `biz_tag`；缺省步长 1000、租约 200ms、领取等待预算 2000ms；`INSERT IGNORE 建行 → 读当前最大号 → 条件更新推进`，条件更新是乐观 CAS，区间不相交；时间取数据库时钟 `NOW(3)` |
| `WorkerIdRegistry` | `.../common/idgen/WorkerIdRegistry.java` | workerId 租约：`INCR idgen:workerId` 取号 → `SETNX idgen:worker:{id} <实例标识>` 60s 租约；被不同实例占用即 `IdGenException` + P0 告警；`renew()` 续租 |
| 告警与指标 | `.../common/idgen/IdGenAlert.java`、`IdGenMetrics.java`、`DefaultIdGenMetrics.java` | 告警级别取值见 `IdGenAlert` 注释（0 = P0「拒绝发号」/ 1 = P1 / 2 = P2），触发原因另计（L2 回拨切号段轨上报 2 级）；`IdGenAlert` 仅为接口，仓库内无外部上报实现，默认装配的是内存计数实现 `DefaultIdGenMetrics`；`IdGenException` 是发号失败统一异常 |

**时钟回拨三档**（位于 `SnowflakeIdGenerator`）：**L1 回拨 ≤ W** 自旋等待（1ms 轮询）到时钟追平；
**L2 回拨 > W** 切号段轨、雪花挂起、`mode()` 返回 `segment` 并上报 2 级告警；
**L3 号段不可用** 抛 `IdGenException` 快速失败 + 0 级告警，**拒绝发号**，不发出可疑 ID。预算 W 缺省 5000ms，可构造覆盖。

### 3.3 被哪些服务引用

| 服务 | workerId 来源 | 号段源 | 落点 |
|---|---|---|---|
| `acc` | 固定 `1` | 直接抛 `IdGenException`（未部署号段表，L3 语义） | `services/acc/src/main/java/com/msz/acc/config/AccConfiguration.java` |
| `cred` | 配置 `workerId` | `JdbcSegmentSource`（实例标识取配置） | `services/cred/src/main/java/com/msz/cred/config/CredConfiguration.java` |
| `prod` | `WorkerIdRegistry` 向 Redis 领取并持租约，30s 续租（租约 60s） | `JdbcSegmentSource` | `services/prod/src/main/java/com/msz/prod/infrastructure/idgen/ProdIdGenerator.java`、`.../idgen/Slf4jIdGenAlert.java` |
| `trade` | 配置 `effectiveWorkerId()` | `JdbcSegmentSource`（`effectiveInstanceId()`） | `services/trade/src/main/java/com/msz/trade/config/TradeOrderConfiguration.java` |
| `delivery` | 固定 `0`（演示口径） | 直接抛 `IdGenException`（本期无 `id_allocator`） | `services/delivery/src/main/java/com/msz/delivery/config/DeliveryOrderConfiguration.java` |
| `profile` | 环境变量 `PROFILE_WORKER_ID`，缺省 `2` | 直接抛 `IdGenException`（纯雪花轨） | `services/profile/src/main/java/com/msz/profile/application/support/ProfileAuditIdSource.java` |
| `gateway` | 不使用 | — | 网关无发号需求 |

### 3.4 不一致时的排查方式

**先看什么**：`IdGenerator.mode()` 是 `snowflake` 还是 `segment`（说明是否已切兜底轨），再看 workerId 是谁给的。

常见错因与对应结论：

1. **出现重复 ID**：优先查 workerId 是否撞车——同机多实例、或同一服务 `new SnowflakeIdGenerator` 了两次
   （各自维护 sequence，同毫秒必撞）。`prod` 查 `idgen:worker:{id}` 占用者，其余服务查配置项与环境变量；
   租约只防「两实例领同一个号」，防不了「配置写死同一个号」。
2. **发号变慢或超时**：`mode()` 已变 `segment` 说明回拨超预算，每领一段都要访问数据库，慢是预期；追时钟漂移来源，别靠调大 W 掩盖。
3. **号段领取超时（缺省 2000ms）**：该 `bizTag` 的租约被别的实例持有且未到期（旧实例崩溃遗留）。查持有者与到期时间，
   到期会自动接管，不要手工删行。
4. **`IdGenException: 号段发号不可用`**：`acc` / `delivery` / `profile` 本期没有号段表，这是**设计内的快速失败**，不是缺陷。
5. **ID 反解出的时间不对**：雪花 ID 只含「相对 `2026-01-01T00:00:00Z` 的毫秒偏移」，号段 ID 完全不含时间；
   **不要把 ID 当业务时间用**（分片路由用业务时间字段，见 §4）。workerId 越界（合法 0~1023）在构造期即拒绝，这是有意的 fail-fast。

---

## 四、分片路由（按月分表与跨分片约束）

### 4.1 解决什么问题

流水、订单、行为事件这类只增数据按「月」分表后，业务 SQL 不应该关心物理表名。本库在 MyBatis 执行前把**裸表名**
按**业务时间字段的 UTC 月份**改写成月表名，让业务代码始终写裸表名。它明确**只做分表、不做分库**，也**不做 SQL 静态校验**——
跨分片约束以评审清单形式存在（SC-1…SC-4，见 4.2）。

### 4.2 关键实现落点

| 类/文件 | 路径 | 职责 |
|---|---|---|
| `MonthlyShardingInterceptor` | `.../common/sharding/MonthlyShardingInterceptor.java` | MyBatis `Interceptor`，拦 `StatementHandler.prepare`；按词边界匹配配置的裸表名，用路由键的 **UTC 月份**（`yyyyMM`）替换为 `前缀 + yyyyMM`；配置键 `tableName` / `tablePrefix` / `createdAtField`（MyBatis 插件 `<property>`）；缺省值 `wallet_flow` / `wallet_flow_` / `createdAt` |
| `ShardingKey` | `.../common/sharding/ShardingKey.java` | Mapper 方法级注解：`accountIdField` / `businessKeyField` / `createdAtField`。**只有 `createdAtField` 参与路由**，其余两个是「声明得出来、评审读得到」的评审依据 |
| `sharding/package-info.java` | `.../common/sharding/package-info.java` | 路由口径与跨分片评审清单 SC-1…SC-4 |

**路由行为的三条硬约定**：

1. **一个实例只认一张裸表名**：多张月表各注册一个拦截器实例；多注册或表名配错会误改其它表名，且插件链顺序不可控。
2. **路由键缺失或类型非法 → 抛 `IllegalStateException`**：只接受 `Instant` 或 `LocalDateTime`；参数对象可以是 `Map`（按 key 取）或 POJO（先 getter 再字段）。
3. **已带月份后缀的表名不会被二次替换**：`wallet_flow_202601` 里的 `_` 属单词字符，词边界匹配不命中裸表名。

**跨分片评审清单（本库不做运行期强制，提 PR 逐条对照）**：SC-1 禁止跨分片 JOIN（随主表同月分表，或拆两次单表查询在应用层拼装）；
SC-2 禁止跨分片聚合（跨月统计走异步快照/汇总表）；SC-3 禁止跨分片事务（拆两个本地事务 + 幂等键与状态机补偿，不用分布式事务）；
SC-4 禁止跨分片页表游标（按「月份 + 键」逐月驱动）。四条出处在 `package-info.java`，命中任一条须在 PR 说明为何不拆。

### 4.3 被哪些服务引用

只列**路由规则与键的推导方式**，物理表清单与字段以各服务 `er.md` 为准：

| 服务 | 路由配置（举例） | 落点 |
|---|---|---|
| `acc` | 裸表 `wallet_flow` → `wallet_flow_YYYYMM`，路由键 `createdAt`；查询侧用逐表 `${tableName}` 且由 `TableNameGuardInterceptor` 校验表名形态 | `services/acc/src/main/java/com/msz/acc/repository/DaoSupport.java`、`.../repository/WalletFlowMapper.java` |
| `trade` | 两个实例：`order` → `order_YYYYMM`、`escrow` → `escrow_YYYYMM`；`trade_review` / `order_event` 不分片 | `services/trade/src/main/java/com/msz/trade/config/TradeShardingConfiguration.java`、`.../infrastructure/sharding/package-info.java` |
| `prod` | 单实例：`favorite` → `favorite_YYYYMM`；其它表不注册 | `services/prod/src/main/java/com/msz/prod/config/ShardingConfiguration.java`、`.../repository/FavoriteMapper.java` |
| `profile` | 两个实例：`behavior_event` 按 `createdAt`、`behavior_daily_agg` 按 `statDate` | `services/profile/src/main/java/com/msz/profile/repository/ProfileDaoSupport.java`、`.../repository/BehaviorEventMapper.java` |
| `delivery` | **只声明注解未启用**：Mapper 带 `@ShardingKey(businessKeyField = "orderId")`，不注册拦截器，物理上仍是单表 | `services/delivery/src/main/java/com/msz/delivery/repository/DeliveryOrderMapper.java` |
| `cred` | 无月表 | — |

> 路由键的推导方式统一为：**取业务时间字段 → 转 UTC → 取年月 → 拼 `前缀 + YYYYMM`**。
> 业务键（账户、商户、帖子等）只写进 `@ShardingKey` 作声明，**不参与**路由计算。

### 4.4 不一致时的排查方式

**先看什么**：先看报错形态——「表不存在」（SQL 没被改写，路由没生效）、「参数缺失 / 1003」（改写到了但取不到路由键），
还是「落到错误月份」（路由生效但键取错）。

常见错因与对应结论：

1. **报「按月分表缺少 createdAt 参数」或返回 1003/400**：Mapper 漏传路由键，或参数名与 `createdAtField` 不一致；
   拦截器按字段名/Map key 取，取不到必抛，不会退化成「落到裸表」。
2. **SQL 没被改写、打到裸表报「表不存在」**：拦截器没注册、表名带库名前缀（`prod.favorite`）、`tableName` 与 SQL 写法不一致，
   或两个实例抢同一张表名；逐项对照装配类。
3. **落到错误月份**：路由键不是「业务发生时间」而是「当前时间」；或同一链路一处用 UTC、一处用本地时区。
   月表名是 UTC 年月，不是本地年月。
4. **查询侧报「非法动态表名」**：`acc` 这类逐表查询用 `${tableName}`，表名必须匹配 `^<前缀>_\d{6}$`，不要拼接用户输入。
   月表不存在时先补建表脚本/迁移——拦截器只改 SQL、不建表。
5. **跨月列表/统计报错或结果不全**：命中 SC-1…SC-4，跨月必须逐月查询后在应用层归并。
   `delivery` 只保留注解声明、本期单表，启用时要补「订单 `created_at`」入参并注册拦截器。

---

## 五、Redis 机制（缓存原语、键规范与过期口径）

### 5.1 解决什么问题

服务侧对 Redis 的需求大多是最小原语（计数、幂等槽位、覆盖写、原子脚本），各引一套客户端会让「同一个坑各踩一遍」。
本库提供一层**最小字符串操作抽象**，把客户端差异、Lua 返回值解码、TTL 单位这类易错点收在一处；它也被自身的幂等实现与 workerId 租约复用。
本库**不提供**：连接池管理、缓存击穿保护、互斥重建、限流/熔断组件、分布式锁。缓存未命中直接回源；需要互斥重建的服务自行实现租约
（例如 `profile` 的 `RedisHabitRecomputeLease`，在服务侧而不在本库）。

### 5.2 关键实现落点

| 类 | 路径 | 职责 |
|---|---|---|
| `StringRedisOps` | `.../common/redis/StringRedisOps.java` | 六原语：`incr` / `expire` / `get` / `getDel` / `setNx` / `eval`；外加两个 default 方法：`set(key,value,ttlSeconds)`（覆盖写 + 秒级 TTL，**未覆盖即抛** `UnsupportedOperationException`）与 `evalInteger`（整数回复脚本，default 委托 `eval`） |
| `LettuceStringRedisOps` | `.../common/redis/lettuce/LettuceStringRedisOps.java` | Lettuce 实现（构造即建连，`AutoCloseable`）；`eval` 按 `VALUE` 解码、`evalInteger` 按 `INTEGER` 解码、`set` 走 `SET ... EX`（秒） |

原语与用法的三个要点：**TTL 一律秒**（`setNx` 与 `set` 都落到 Redis `EX`，没有毫秒重载）；**整数回复脚本必须走 `evalInteger`**
（真实缺陷 P-62 的修复结论：`VALUE` 解码器不认整数回复，秒杀扣减/凭证脚本会抛 `ValueOutput does not support set(long)` 并折成 5002）；
**`set` 是 default 方法**（只为「加原语不改既有实现签名」，内存替身与历史实现没覆盖时调用即抛，**不静默 no-op**）。

**键规范**（前缀即归属）：

| 键 | 归属 | 说明 |
|---|---|---|
| `msz:idempotency:<幂等键>` / `msz:idempotency:<幂等键>:result` | 本库（§2） | 幂等槽位与首次结果 |
| `idgen:workerId` / `idgen:worker:<id>` | 本库（§3） | workerId 发号器与租约 |

服务侧前缀由各服务自定但必须带服务语义（排障时按前缀定位归属），实际使用举例：
`acc:captcha:*`、`cred:score:event:*`、`prod:recommend:snapshot:*`、`prod:evidence:tail:*`、`prod:aicore:task:*`、
`trade:idem:*`、`delivery:rider:loc:*`、`delivery:rider:hb:*`、`delivery:idem:*`；
网关自建的 `revoked:jti:*` 与 `rl:*` 属网关自己的限流/吊销实现，与本库无关。

### 5.3 被哪些服务引用

| 服务 | 实现/适配 | 落点 |
|---|---|---|
| `acc` | 服务侧 `AccLettuceStringRedisOps` 适配 | `services/acc/src/main/java/com/msz/acc/config/AccConfiguration.java`（会话、验证码、链尾存储） |
| `cred` | `LettuceStringRedisOps` + 内存替身 | `services/cred/src/main/java/com/msz/cred/config/CredConfiguration.java` |
| `prod` | `LettuceStringRedisOps`（懒加载，装配期不拨号） | `.../prod/config/ProdConfiguration.java`；使用方：秒杀闸门、凭证存储、存证链尾、推荐快照 |
| `trade` | 服务侧 `SpringStringRedisOps` 适配 | `services/trade/src/main/java/com/msz/trade/config/TradeOrderConfiguration.java`；`.../infrastructure/idempotency/RedisOrderIdempotencyGuard.java` |
| `delivery` | `LettuceStringRedisOps` + 内存替身 | `services/delivery/src/main/java/com/msz/delivery/config/DeliveryRuntimeConfiguration.java`；骑手实时位置用**覆盖写**（`set`）刷新 |
| `profile` | `LettuceStringRedisOps` | `services/profile/src/main/java/com/msz/profile/config/ProfileHabitConfiguration.java`；`.../infrastructure/client/RedisHabitRecomputeLease.java` |
| `gateway` | **不引用本库**：自建 `GatewayRedisOps` / `LettuceGatewayRedisOps`（reactive） | `services/gateway/src/main/java/com/msz/gateway/redis/`；故障映射为 5003，fail-closed |

### 5.4 不一致时的排查方式

**先看什么**：先确认异常类型——解码错、未实现错、还是连接错；再看键前缀与 TTL，最后看该链路的降级方向。

常见错因与对应结论：

1. **`ValueOutput does not support set(long)`**：整数回复的 Lua 走了 `eval`（`VALUE`），改 `evalInteger`；返回数组/字符串的脚本仍走 `eval`。
2. **`UnsupportedOperationException: 当前 StringRedisOps 实现未覆盖 SET`**：拿到的是没覆盖 `set` 的实现（内存替身常见），
   确认注入的是生产实现或让其补 `set`，不要吞成 no-op。
3. **TTL 差 1000 倍 / 很快过期**：把毫秒当秒传了，`setNx` 与 `set` 只有秒语义。
4. **读到别的服务的键 / 键互相覆盖**：前缀没带服务语义，或共享键（如网关吊销名单）被下游按自己的格式重写；共享键必须单写多读。
5. **本地/CI 起不来**：`LettuceStringRedisOps` 构造即建连，装配期就会拨号；生产用 `@Lazy`/懒加载代理，测试用内存替身。
6. **Redis 故障时行为不一致**：本库不统一降级策略——`trade` 下单幂等**失败开放**（靠数据库唯一键兜底），网关 **失败关闭**（5003），
   商品读取**失败关闭**；排障先确认该链路期望方向，别把一处的 fail-open 抄到只读链路。
7. **回源风暴**：本库没有互斥重建能力（设计上「未命中即回源」），要抑制就到服务侧加租约/单飞，别在本库找并不存在的组件。

---

## 附录

### 附录 A 术语

| 术语 | 含义 |
|---|---|
| 信封（Envelope） | 统一响应结构 `code/message/data/traceId/timestamp`，前端按 `code === 0` 判成功 |
| 业务码分段 | 0 成功 / 1xxx 参数 / 2xxx 鉴权 / 3xxx 业务 / 4xxx 第三方 / 5xxx 系统 |
| 幂等槽位 / 首次结果回放 | 槽位是首次执行的占位记录；同键重放返回首次原结果，不再执行 |
| 场景名（scene） | 调用方传入的业务场景标识，仅用于识别同键跨场景复用 |
| 雪花 ID / 自定义纪元 | 时间戳 + workerId + 序列拼成的 64 位 ID；时间戳起点为 `2026-01-01T00:00:00Z` |
| 号段（segment） | 从数据库一次领取的连续 ID 区间；回拨预算 W 是允许自旋等待的回拨毫秒数（缺省 5000ms） |
| workerId 租约 | Redis 上的 `idgen:worker:<id>` 键，60s 一个持有者 |
| 裸表名 / 月表 | SQL 里写的逻辑表名（如 `favorite`）；运行期改写成 `前缀 + YYYYMM`（UTC 年月） |
| 路由键 / 跨分片 | 参与路由的业务时间字段（`@ShardingKey.createdAtField`）；跨分片指一次操作触及多张月表（受 SC-1…SC-4 约束） |
| lib | 依赖库类型，门禁按五节机制校验而非 14 章骨架 |

### 附录 B 自检命令

| 校验目的 | 命令 | 预期结果 |
|---|---|---|
| lib 五节机制（齐备且非空） | `node scripts/check-service-tech-docs.mjs` | 退出码 0；输出含 `_common(依赖库)` 行与「机制节 5/5」。实跑输出：`_common(依赖库): 机制节 5/5 · services/_common/docs/tech.md`，汇总 `PASS 410 / FAIL 0 / SKIP 2` |
| 同上，机器可读 / 逐节明细 | `node scripts/check-service-tech-docs.mjs --json`、`node scripts/check-service-tech-docs.mjs --verbose` | 退出码 0；JSON 内无针对 `_common` 的问题项，明细打印五个机制节的命中行号 |
| 五节标题可逐节检索（不依赖门禁） | `Select-String -Path 'services/_common/docs/tech.md' -Pattern '^## .*(信封|幂等|ID 生成|分片路由|Redis 机制)'` | 命中 5 行 |
| `E-`/`P-`/`C-` 编号有效性（全仓 `.md` 扫描） | `node scripts/check-doc-consistency.mjs` | 退出码 0；PASS 计数含本文件 |
| 契约与文档状态 / 契约漂移（只报告） | `node scripts/check-doc-contract-status.mjs`、`node scripts/check-contract-drift.mjs --report` | 均退出码 0；漂移项逐条打印 |

抽查本文是否违反禁止事项（三条都应打印 0）：

```powershell
(Select-String -Path 'services/_common/docs/tech.md' -Pattern '(\d+\.){2}\d+').Count
(Select-String -Path 'services/_common/docs/tech.md' -Pattern '共\s*\d+\s*个\s*operation').Count
(Select-String -Path 'services/_common/docs/tech.md' -Pattern '^\|\s*(字段名|字段类型|列名)\s*\|').Count
```

> 三条命令退出码均为 0 才是通过，命中数非 0 即返工。`docs/技术文档索引.md` 中 `_common` 行为「已交付」，
> 门禁对本文实际判红并打印「机制节 5/5」；「五节标题可逐节检索」一行保留为不依赖门禁的独立旁证。

#### 人工核对（契约与库表一致性）

本库是依赖库、不持有业务库表，核对对象与进程型服务不同，按 lib 形态对照：

| 核对对象 | 对照文件 | 判定标准 |
|---|---|---|
| 本库是否持有业务库表 | 无（依赖库不起进程） | 判定为「不适用（不持有业务库表）」；**唯一例外**是本库自带的号段兜底表 `id_allocator`（即 §0.2 唯一出处表「库表」行登记的「唯一 SQL 资产」，用途为雪花轨时钟回拨超预算时切号段轨取号，表结构以 `services/_common/src/main/resources/db/id_allocator.sql` 为准）——该表是公共层资产、落共享主库，**不计越界**；除此之外若发现本库自建业务持久化表，即为越界 |
| 分片路由规则与各引用方一致性 | `services/<svc>/docs/er.md` 的分库分表方案节（任取一个引用方，如 trade / profile） | 本文「分片路由」节的键推导与规则，与引用方 `er.md` 的分片键结论不矛盾 |
| 信封/幂等/ID 机制与引用方口径 | `docs/联调口径/contract.md` 与各引用方 `openapi.yaml` 的错误码 | 错误码与信封形状一致，无第二套口径 |

本类核对**无机械脚本**（全仓不存在 `er.md` ↔ `tech.md` 校验器），由评审按上表人工比对；不得编造脚本命令。

### 附录 C 维护约定与未覆盖能力

**维护约定**：正文与唯一出处表是单向依赖（只引用，不定义事实，不一致改本文）；本库增删公共类、改错误码分段/幂等/发号语义、
改路由键口径、增删 Redis 原语，或某服务接入/退出某套机制，均须同 PR 更新对应节与 §0.3 引用概览。五节标题是门禁常量：
改节名必须同批改 `docs/standards/14-服务技术文档规范.md` §3.4 与 `scripts/check-service-tech-docs.mjs` 的 `LIB_SECTIONS`，
否则会出现「规范改了、门禁没跟上」的假绿。本文对 14 号规范的落点：§1.2/§3.4 五节形态对应全文五节，§3.4 的
「被哪些服务引用 / 排查方式」对应每节 x.3 与 x.4，§五/§六/§七 对应不复制事实、§0.2 出处表与附录 B，§八 对应登记表 `lib` 行。

**本库明确未提供**（排障时不要假设存在）：限流/熔断/重试/超时控制组件（错误码有 2004、5002 分段但实现不在本库）；
缓存击穿/雪崩保护、互斥重建、分布式锁；配置中心、服务注册发现、连接池管理；日志/指标/trace 的采集与上报
（本库只提供 `traceId` 读取约定与告警/指标扩展点）。