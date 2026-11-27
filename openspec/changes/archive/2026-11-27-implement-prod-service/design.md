# Design · implement-prod-service（商品服务 PROD 变更级设计）

## Context

- 变更动机与范围见 `proposal.md`（Why / What Changes）；能力行为与验收口径见 `specs/prod-service/spec.md`。**本文与现 spec 口径一致（该 spec 现为 10 Requirement / 35 Scenario）**：出向依赖只有 **CRED + AICORE**（TRACE 随 C-09 废弃，spec 明写「本服务不接该依赖」）；**没有「强制下架事件消费」这条 Requirement**（C-12 已废弃，本变更不做，见 D7）；供应商归属由 `supplier_binding` 承载（spec「供应商身份与归属」Requirement，对应本文 D13）。
- **本文的定位**：服务级落位（七包职责表、四处横切的调用点、月表路由声明、发号公式与时钟回拨三档、配置清单、明确不做的边界）已在 `services/prod/docs/design.md` 定稿并附实测依据；本文是**变更级**决策层，只回答「为什么这样取舍」「本变更新增了什么」，凡属服务级细节一律指向该文件与其引用的 07 号分层规范，不复制其章节结构与表格。
- **代码现状（实测）**：`services/prod` 只有 `pom.xml`（仅 `spring-boot-starter-web`）、`ProdApplication`、`controller/HealthController`、`application.yml`（`${SERVER_PORT:8086}`）与 `.env.example`（E-17~E-22 的模板行已具）；`services/prod` 已在根 `pom.xml` 的 `<modules>` 中登记，`/health` 现已可用。
- **构建事实（实测根 `pom.xml`）**：`dependencyManagement` 自行管理 `com.msz:common`、`io.lettuce:lettuce-core`、`org.mybatis:mybatis`、`org.flywaydb:flyway-core|flyway-mysql`、`junit/assertj/mockito/jqwik`，并 import `spring-boot-dependencies`（3.5.0）与 `spring-cloud-dependencies`；**没有** MyBatis-Plus 条目，也**没有** testcontainers 条目；`mysql-connector-j`、各 `spring-boot-starter-*` 的版本由导入的 BOM 提供。同仓 `services/profile`、`services/cred` 的 pom 均为「`mybatis` + `flyway-core|flyway-mysql` + `spring-boot-starter-jdbc` + `mysql-connector-j` + `lettuce-core`」，`cred` 注释明写「与 acc 同口径，不引 `mybatis-spring`」。
- **可复用件（实测 `services/_common/src/main/java/com/msz/common/`）**：`web/{TraceId,ErrorResponse}`、`api/{Envelope,ErrorCode,PageResult,ApiConventions}`、`idempotency/{IdempotencyExecutor,RedisIdempotencyStore,IdempotencyStore,IdempotencyRecord,IdempotencyException}`、`evidence/{HashChainService,HashChainEntry,ChainVerificationException}`、`sharding/{MonthlyShardingInterceptor,ShardingKey}`、`idgen/{SnowflakeIdGenerator,JdbcSegmentSource,WorkerIdRegistry,IdGenerator,IdGenAlert,IdGenMetrics,TimeSource}`、`redis/{StringRedisOps,LettuceStringRedisOps}`。
- **原语边界（后面多处取舍的前提）**：`StringRedisOps` 只有 `incr / expire / get / getDel / setNx / eval` 六个操作——没有普通 `SET`、没有 List/Hash/ZSet 结构。任何「覆盖写 + TTL」「追加写」的需求只能落在 `eval`（Lua）或「按版本新开一次性键（`setNx` 自带 TTL）」上。本文所有缓存/计数/凭证设计都遵守这条边界，不改 `_common` 接口。
- **契约事实**：`services/prod/docs/openapi.yaml` v1.2.0 = 13 path / 16 operation（`POST+GET /prod/items`、`GET /prod/items/mine`、`GET /prod/items/{itemId}`、`POST …/delist`、`POST …/review`、`GET /prod/suppliers/{supplierId}`、`POST /prod/assist`、`POST+GET /prod/favorites`、`POST+GET /prod/inquiries`、`GET /prod/items/recommended`、`GET /prod/seckill/activities`、`GET …/{actId}`、`POST …/{actId}/order`）；`Idempotency-Key` 已在 `components.parameters` 定义、且只被 `POST /prod/items` 引用；`ItemSubmitResult.status` 的 enum 只有 `REVIEWING`。**必填字段集合是本文降级规则的分界线**：`MarketItem.creditScore`/`traceComplete`、`SupplierProfile.creditScore/trusted`、`SeckillActivity` 的 10 个字段、`ReviewResult.reviewedAt/reviewedBy` 属必填（其中 `traceComplete`/`trusted` 两个 boolean 有确定的降级/派生取值，见 D6），`ItemDetail.traceCode`、`SupplierProfile.creditDims`、`AssistResult.notice` 属非必填。
- **表事实**：`services/prod/docs/er.md` 已落地 **6 表**——`item`、`favorite`（按月 `favorite_YYYYMM`）、`inquiry`、`seckill_activity`、`seckill_sku`、`supplier_binding`，除 `favorite` 外均不分片（见其 §2 / §5.2 / §6.5 §6.6 §6.7 / §7.5 §7.6 §7.7）；其中 `inquiry` 的 `status` / `responded_at` 两列与第 6 张表 `supplier_binding`（账户 → 供应商多对一，`idx_supplier_id` 普通索引、不唯一）均已由 er.md 组回写（契约 `InquiryItem` 必填 `status`、`GET /prod/inquiries` 按 `PENDING`/`RESPONDED` 筛选）。六表各自的分片口径见 D13 与 Migration Plan 阶段 0。
- **登记表事实（按「用户裁定 A：裁剪口径」，此前 R4 的读法作废）**：`docs/联调口径/contract.md` 的 **C-09（PROD→TRACE）与 C-12（`prod.force_delist`）状态列即为「已废弃（随裁剪移除）」**，故本变更**不实现 TRACE 客户端、不消费强制下架事件**；在范围内的是 **C-10（CRED 只读）**、**C-11（AICORE 异步审核）**、C-08（今日推荐）与 E-17~E-22 中仍适用的变量。
- **判据事实（可执行）**：`scripts/check-java-layering.mjs` 的 `ALLOWED_TOP_DIRS` = `application|config|controller|domain|infrastructure|repository|pojo`（**7 个**；旧述「六包」不成立，`docs/standards/07` 的该表述归文档同步任务，本文以实测为准）、`FORBIDDEN_TOP_DIRS` = `service|mapper|handler|interceptor`；G-06 的 import 黑名单**包含 `pojo`**（即 `domain/` 看不见 `pojo/`）；G-09/G-14 要求 `Envelope<T>`/`PageResult<T>` 的**最内层**类型以 `View` 结尾（`@RestControllerAdvice` 内的 `Envelope<Object>` 例外）；G-10 要求 `@RequestBody` 类型以 `Body`/`Request` 结尾；G-11 禁 `pojo/entity/` 类名以 `View|Body|Result|Summary|Outcome|Item` 结尾；G-13 要求模块内简单类名唯一；G-16 禁 lombok / mapstruct / swagger-annotations。

## Goals / Non-Goals

**Goals（设计层要达到的效果）**

1. **可机械校验的落位**：16 个 operation 各自有且只有一个 controller 方法、一个 application 用例；`pojo` 四子包的边界能让 G-08…G-13 一次通过，不靠事后豁免。
2. **横切只有一个来源**：traceId / 错误信封 / 幂等 / 存证 / 月表路由 / 发号全部指向 `_common` 的具体类，`services/prod` 内不出现平行实现；每个横切写清「哪些 operation 触发、哪些明确不触发」。
3. **降级可判定**：把「依赖超时返回 `504`+`5002`」「不整页失败」两条要求收敛成一条机械规则（必填字段缺可信值 ⇒ 失败；非必填/已指定降级或派生值的字段 ⇒ 省略或降级），使二者不再互相打架。
4. **秒杀可交付**：按「父 agent 裁决 R5」的两张表落地，写清库存账本权威、并发控制次序、以及本变更与 TRADE 回补/核销的分界。
5. **归属可判定**：供应商身份不依赖已裁剪的 TRACE，而由 PROD 自有的 `supplier_binding` 解析（D13），使 `2002` 越权拦截在裁剪后仍然成立。
6. **验收可执行**：把「唯一可执行门禁是 `mvn test`」写成流程约束，并在 Migration Plan 里固定分层门禁与契约漂移门禁的执行位置。

**Non-Goals（本设计明确不覆盖）**

- **不做 TRACE 调用**（C-09 已废弃）；**不做 DASH/TICKET 强制下架事件消费**（C-12 已废弃，见 D7）。
- 不做供应商入驻/绑定类 operation：绑定行由初始化/运维登记提供（D13），入驻流程原属已裁剪的 TRACE。
- 不改 `openapi.yaml` 与 `er.md` 的口径；两处需要的补充只以「回写任务」列入 Migration Plan 或返回体，由对应 artifact 作者执行。
- 不引 ES、不建进向内部接口（契约 `x-external-interfaces.endpoints` 为空）、不做询价双向往来对话、不建审计表、不给 `item` 加库存列。**`sku` 表已改判**（2026-11-27）：`sku` 表由变更 `add-ecommerce-contract` 裁决落表（依据 `docs/adr/03-裁剪说明.md` §二、D22 的两套账前提、`04-接口文档.md` §十 的 PRD-4 依赖），列与索引见 `services/prod/docs/er.md` §6/§7；本变更仍不写该表 DDL。
- 不做秒杀超时关单回补与凭证核销（契约明写回补归 TRADE；本仓无 TRADE 服务）。
- 不做压测/韧性用例（`PERF-*` / `RES-*`），不在 `test-plan.md` 既有编号体系外自造用例编号。

## Decisions

### D1 模块装配：依赖直接落 `services/prod/pom.xml`，不抽 starter，不引 MyBatis-Plus

**结论**：在 `services/prod/pom.xml` 直接补齐依赖，形成「web + 持久化 + 缓存 + 校验 + 测试」五类；持久化取**纯 MyBatis 3.5（注解 SQL）**，不取 MyBatis-Plus（本轮父 agent 裁决已确认，依据：根 pom 只管理 `org.mybatis:mybatis 3.5.16`、profile/cred 同为 `mybatis` + `flyway` 组合、PDD 的「MyBatis-Plus」为过期表述）。

| 类别 | 依赖 | 版本来源 | 用途与约束 |
|---|---|---|---|
| 公共 | `com.msz:common` | 根 pom `${common.version}` | 四处横切 + 发号 + 月表 + Redis 抽象的**唯一**来源 |
| Web | `spring-boot-starter-web` | 根 pom BOM | 现有，保留 `/health` |
| 校验 | `spring-boot-starter-validation` | 根 pom BOM | `content ≤1000`、`quantity ≥1`、`action` 枚举、`reason ≤255`；`MethodArgumentNotValidException` 是 1002/1003 的统一入口（`starter-web` 不含 validator，必须显式加） |
| 持久化 | `spring-boot-starter-jdbc` + `mysql-connector-j`（runtime）+ `org.mybatis:mybatis` + `flyway-core`/`flyway-mysql` | BOM / BOM / 根 pom / 根 pom | 单表读写 + `favorite_YYYYMM` 月表；**Flyway 承载 6 张表 DDL**（`item`、预建月表、`inquiry`、`seckill_activity`、`seckill_sku`、`supplier_binding`）；**不引 `mybatis-spring`**（见下） |
| 缓存 | `io.lettuce:lettuce-core` | 根 pom | 装配 `LettuceStringRedisOps(String uri)` 为 `StringRedisOps` Bean；不引 `spring-boot-starter-data-redis`（会另带一套 RedisTemplate 与序列化口径，与本服务的「六原语」用法重复） |
| 测试 | `spring-boot-starter-test` | BOM | UT 基线。**不引 Testcontainers**：本机**未安装 Docker**（`docker: command not found`）、本地 Maven 仓库**无 `org.testcontainers:*`**（离线不可解析），全仓既有 pom 也从未使用过它。数据库集成测试改为「**真实 MySQL + 默认跳过**」，与 `services/profile` 的 `ProfileRepositoryMysqlTest` 同口径：类上 `@EnabledIfEnvironmentVariable(named = "PROD_IT_MYSQL", matches = "true")`，缺省连接 `jdbc:mysql://127.0.0.1:3306/prod`，可用 `-Dprod.it.url` / `-Dprod.it.user` / `-Dprod.it.password` 覆盖，测试自建数据自清理 |

**为什么持久化取纯 MyBatis 而不是 MyBatis-Plus**：① `_common` 的 `MonthlyShardingInterceptor`/`ShardingKey` 只依赖 MyBatis 3.5 SPI，其类注释明确「引入 `mybatis-plus-core` 会带入无谓的传递依赖」——引 MP 等于在横切件旁边再摆一个分页/CRUD 框架，两套语义并存；② 根 pom 没有 MP 版本条目，用 MP 必须改根 `dependencyManagement`，而本变更 Impact 只到 `services/prod`；③ 本服务 6 张表的 SQL 全是定制形态（月表改写、状态机条件更新 `UPDATE … WHERE status=?`、跨月逐表单表读、`sold/version` 乐观锁），MP 的 `BaseMapper`/分页插件提供不了任何减负，反而会与 `_common` 的 `PageResult` 夹紧口径形成两套分页；④ `services/profile`、`services/cred` 已跑通「注解 Mapper + 显式 `SqlSessionFactory` + 不引 `mybatis-spring`」，本服务照此不引 `mybatis-spring`——避免 `@MapperScan` 成为第二个注入点（G-05 要求端口实现只在 `config/` 装配）。

**为什么不做成独立 starter（`services/prod-starter`）**：① 消费者只有一个（prod），starter 的收益（跨服务复用）为零，成本（新 Maven 模块 + 根 `<modules>` + 新坐标 + 与 `_common` 的职责边界重划）立刻发生；② 平台既定分工是「公共能力进 `_common`」且 `_common` 不反向依赖业务包，starter 会造出第二个公共库，横切出现两个来源；③ 本服务的依赖组合带业务语义（哪张表按月、哪个超时 3000、哪个键 24h），抽成 starter 等于把这些变成「公共默认值」，后来者最容易误用；④ 现状 pom 只有 `starter-web`，就地补齐即可，不动聚合结构与 07 号规范的分层骨架。

**被否方案**：A) 建 `prod-starter`（理由同上）；B) 把 MyBatis/Redis 等依赖塞进 `_common`（会向 acc/cred/profile 透传传递依赖，等于给全部服务升级技术栈）；C) 继承 `spring-boot-starter-parent`（根 pom 已定「BOM import、不继承 starter-parent」的写法）；D) 用 `mybatis-plus-boot-starter`（分页拦截器与月表拦截器的链序不可控，且要改根 pom 版本）；E) 为已废弃的 C-12 预埋 `spring-boot-starter-amqp`（留下无人消费的依赖与拓扑，属沉没成本）。

### D2 分层落位：按资源切 controller、按用例切 application、pojo 四子包按「谁能看见谁」定死

**结论**：16 个 operation → 7 个 controller（按资源切，不按契约 tag 切）→ 15 个 application 用例 + 1 个归属解析支撑类 → **6 个 Mapper + 1 个 `ProdDaoSupport`**；`pojo` 四子包的分工与服务级设计一致，但**本变更补两条硬边界**（G-06 与契约「控制器不得返回 domain 类型」的合取结论）。

| controller（资源） | operation（个数） | application 用例 | domain 参与 | 落表 |
|---|---|---|---|---|
| `ItemController` | `POST /prod/items`、`GET /prod/items`、`GET /prod/items/mine`、`GET /prod/items/{itemId}`、`POST …/delist`、`POST …/review`（6） | `ItemSubmitFlow` / `MarketSearchQuery` / `MyItemQuery` / `ItemDetailQuery` / `ItemDelistFlow` / `ItemReviewFlow` | `ItemStatusMachine` | `item` |
| `SupplierController` | `GET /prod/suppliers/{supplierId}`（1） | `SupplierProfileQuery` | 不参与判定（纯聚合） | `item` + CRED 只读 |
| `AssistController` | `POST /prod/assist`（1） | `AssistQuery` | `AssistCandidatePolicy` | `item` + CRED 只读 |
| `FavoriteController` | `POST /prod/favorites`、`GET /prod/favorites`（2） | `FavoriteFlow` / `FavoriteListQuery` | `FavoriteRules` | `favorite_YYYYMM` |
| `InquiryController` | `POST /prod/inquiries`、`GET /prod/inquiries`（2） | `InquiryFlow` / `InquiryInboxQuery` | `InquiryRules` | `inquiry` |
| `RecommendController` | `GET /prod/items/recommended`（1） | `RecommendQuery` | 复用 `AssistCandidatePolicy` 的收敛口径 | `item` + Redis 快照 |
| `SeckillController` | `GET /prod/seckill/activities`、`GET …/{actId}`、`POST …/{actId}/order`（3） | `SeckillActivityQuery` / `SeckillOrderFlow` | `SeckillPurchasePolicy` | `seckill_activity` / `seckill_sku` + Redis |

- **归属解析的落点**：`application/support/SupplierBindingResolver`（一个类，被上架 / 我的商品 / 下架 / 审核 / 询价收件箱五处复用），签名只吃 `accountId`、返回 `supplierId` 或「未绑定」，不碰 Web 类型、不直接读 HTTP 头（头值由 controller 取出后传入）。它让 D13 的解析链只写一遍。

**为什么按资源切而不按 tag 切**：`GET /prod/items` 与 `POST /prod/items` 各属 `market` 与 `item` 两个 tag，却共享同一资源；按 tag 切会把同一资源的两半放进两个 controller，条件分支与校验口径随之分叉。tag 是契约分组，不是代码分层。

**pojo 四子包分工（本变更定死的规则）**

| 子包 | 只放 | 谁可以 import 它 | 禁止 |
|---|---|---|---|
| `entity/` | 行载体：`ItemEntity`、`FavoriteEntity`、`InquiryEntity`、`SeckillActivityEntity`、`SeckillSkuEntity`、`SupplierBindingEntity` | `repository/`、`application/`（做 entity→bo 映射） | 出现在控制器返回值；类名以 `View|Body|Result|Summary|Outcome|Item` 结尾（G-11）；除访问器外带方法（G-08） |
| `dto/` | 入参：`ItemCreateBody`、`ReviewActionBody`、`AssistRequestBody`、`FavoriteCreateBody`、`InquiryCreateBody`、`SeckillOrderBody` | `controller/`、`application/` | 作为 `Envelope`/`PageResult` 的类型参数（G-09） |
| `bo/` | 用例输出：`ItemSubmitOutcome`、`ItemReviewOutcome`、`ItemDetailAggregate`、`SupplierProfileAggregate`、`FavoriteCreated`、`InquiryCreated`、`SeckillDeductOutcome`、`MarketCandidate`、`AssistCandidateSet` | `application/`、`controller/`（经 `support/*ViewMapper`） | 含 domain 类型字段（见下）；含任何方法（G-08） |
| `vo/` | 响应：`ItemSubmitView`、`ItemListView`、`MarketItemView`、`ItemDetailView`、`SupplierProfileView`、`DelistView`、`ReviewView`、`AssistView`、`FavoriteItemView`、`InquiryItemView`、`SeckillActivityView`、`SeckillActivityDetailView`、`SeckillOrderView` | `controller/`（含 `controller/support/*ViewMapper`）、`application/`（仅当用例直接产出视图，本变更不用） | 出现在 `repository/` 方法返回（G-18）；引用 domain 类型 |

**两条硬边界的推导（本变更新增，服务级设计未展开）**：

1. **G-06 的 import 黑名单含 `pojo`，所以 `domain/` 根本看不见 `entity`/`bo`/`vo`/`dto`**。于是 entity→domain、domain→bo 的映射只能落在 `application/`：`domain/` 只接收原始值（`String status`、`boolean traceComplete`、int 数量）并返回判定结果与目标状态名，不持有任何 pojo 类型。
2. **契约要求控制器返回值不出现 domain 类型**，与上一条合取后，`bo/` 里的枚举一律用 `String`（由 `application/` 用 `ItemStatus.name()` 填），`vo/` 同理；domain 枚举只在 `domain/` 与 `application/` 之间流动。这样 G-09/G-14 的「最内层以 `View` 结尾」与契约的「控制器无 domain 类型」同时成立。

**返回类型形态**：分页接口返回 `Envelope<PageResult<MarketItemView>>`／`Envelope<PageResult<FavoriteItemView>>` 等。G-09/G-14 取**最内层**类型名（实测实现为 `innermostName`），`MarketItemView` 以 `View` 结尾即通过；同时 `PageResult` 是 `_common` 的唯一分页载体，`pageSize` 夹紧不另写（`ApiConventions.MAX_PAGE_SIZE = 100`）。

**被否方案**：A) 按 tag 切 7 个 controller（同资源两半分叉）；B) `domain/` 直接吃 `entity`（G-06 直接红）；C) 每个 operation 一个 `*Service`（16 个类里一半是纯转发，与「按用例切」重复）；D) 控制器里直接 `new` 视图（G-04 允许，但会把字段裁剪逻辑分散到 16 处，无法统一价格字符串化与脱敏）；E) 把归属解析写进每个 controller（5 处重复，且越权判定会出现 5 套写法）。

### D3 幂等：只有上架消费 `Idempotency-Key`，账号维度进 scene 而不进键

**结论**：只有 `POST /prod/items` 走 `IdempotencyExecutor`；键 = `prod:item:create:{客户端键}`，scene = `prod:item:create:{supplierId}`（`supplierId` 来自 D13 的归属解析，**不是**请求体里的值），TTL 用执行器缺省 `86400s`；首次结果 payload = `itemId` 字符串；重放按 `ItemSubmitView(itemId, "REVIEWING")` 组装。

- **接入点**：`application/ItemSubmitFlow` 内包裹「校验 → 落库 → 发号」段，`controller` 只把 `Idempotency-Key` 头值转交。`IdempotencyExecutor` 与 `RedisIdempotencyStore` 的唯一注入点是 `config/ProdProperties`+`config/ProdConfiguration`（Bean 形态），**不在 controller 调用**。
- **键空间防串号**：`RedisIdempotencyStore` 的槽位键是 `msz:idempotency:<key>`，**不含 scene**（实测），多服务共用同一 Redis 时同值键会互相抢占，故键统一加 `prod:item:create:` 前缀；跨**账号**的串号则由「scene 携带 `supplierId`」解决——`IdempotencyExecutor` 的 `requireOwned` 在 scene 不等时抛 `IDEMPOTENCY_CONFLICT`（3008），于是**他人复用同一 `Idempotency-Key` 得到 3008，而不是回放他人的商品号**（正好满足 `SEC-08`）。
- **被否方案**：把 `supplierId` 拼进 Redis 键（`prod:item:create:{supplierId}:{key}`）——不同账号之间不再冲突，第二个人会**新建**一件商品，`SEC-08` 期望的 3008 永远不会出现，串号从「报错」退化成「静默双写」。
- **重放语义**：payload 只存 `itemId`，不存整个响应体——`ItemSubmitResult.status` 的 enum 只有 `REVIEWING`，若重放时读库回显当前状态（可能已 `LISTED`），会直接违契约枚举；因此重放**固定**输出 `REVIEWING`。
- **异常翻译**：`IdempotencyException(1001)` → `400`；`(3008)` → `409`（同仓 `services/delivery` 契约对 `IdempotencyConflict` 用 409，口径一致），两者都经 `GlobalExceptionHandler` 走信封，不改执行器行为。
- **范围**：其余 15 个 operation **不消费**该头——下架、审核靠状态机出 3007；收藏靠同月唯一键出 3007；询价重复提交是合法业务（同一采购方可以多次询价）；秒杀靠 D9 的一人一单。
- **与「一人一单 SETNX」的关系（两套机制，不复用）**：幂等解决的是「客户端重试同一次写」，键由**客户端**给、24h 内回放同一结果；一人一单解决的是「业务资格」，键由**服务端**按 `actId+accountId` 生成、与客户端是否给键无关，且活动库存回补后必须允许再抢（幂等账本 24h 内会直接挡住，语义相反）。详见 D9。

### D4 分表：月表按 `createdAt` 的 UTC 月路由；跨月读固定回看两张月表、应用层归并，禁止 UNION

**结论**：`favorite` 的写入与读取都经 `MonthlyShardingInterceptor` 单表改写；`GET /prod/favorites` 固定回看**当月 + 上月**两张热表，**逐表单表查询 + 应用层归并分页与 `total`**；不生成跨月 UNION、不做跨表 JOIN/聚合/事务、不改契约加 `month` 参数。

- **路由声明**：`repository/FavoriteMapper` 的月表方法标 `@ShardingKey(accountIdField = "accountId", createdAtField = "createdAt")`，方法参数名与声明一致；`createdAt` 必须是 `Instant`（拦截器只接受 `Instant`/`LocalDateTime`，其它类型抛 `IllegalStateException`）。`businessKeyField` 保持缺省空串（与 acc 的 `WalletFlowMapper` 逐字同形）。
- **装配**：`config/ShardingConfiguration` 注册**一个** `MonthlyShardingInterceptor`（与 `ProdConfiguration` 分文件，避免多组并行改同一装配类），属性 `tableName=favorite` / `tablePrefix=favorite_` / `createdAtField=createdAt`；裸表名写 `favorite`（不写 `prod.favorite`）。一个实例只认一张裸表，`seckill_*`、`supplier_binding` 不分表故不再注册第二个实例。
- **为什么禁止跨月 UNION（机制原因，不是风格偏好）**：拦截器把 SQL 里**所有**匹配的裸表名替换成**同一张**月表（`tableLookup.matcher(sql).replaceAll(...)`）。也就是说，一条 SQL 里两次引用 `favorite` 必然被改写成同一个 `favorite_YYYYMM`——写 UNION 不但违反分片规范，在机械上就**不可能**取到两个不同月份的数据。要跨月只能分开发 SQL。
- **跨月读取口径（明确结论）**：
  - 列表：把「本月 1 日 `00:00:00Z`」与「上月 1 日 `00:00:00Z`」各作为 `createdAt` 入参，对同一单表方法各查一次，按月倒序归并；每张表按 `page*pageSize` 取行（上限 2×`page*pageSize` 行），在内存里合并排序后切页；`total` = 两次单表 `count` 之和（两次独立 `SELECT COUNT(*)`，仍是单表）。
  - 排序稳定性：`(created_at DESC, favorite_id DESC)`，避免同毫秒并列导致翻页重复/丢失。
  - **回看 2 张是定值，不是可调参数**：跨月去重（`uk_account_target` 只在同月表内生效）与列表同源，都只需这两张热表；更早月份按 `er.md` 的「>12 月热转冷 OSS」不在 OLTP 读路径上。**被否方案**：只查当月（用户上月收藏凭空消失，`GET /prod/favorites` 语义不成立）；建一张不分片的明细表另存（破坏「只增流水按月分表」的既定分片矩阵，且双写两个账本）；加 `month` 查询参数（改契约，且前端无此需求面）。
- **跨月重复收藏判定**：`POST /prod/favorites` 先按 `(accountId, targetType, targetId)` 查当月表、再查上月表，任一中命中即 3007；两次都是单表查询，不下推 `UNION`。
- **缺参兜底**：`favorite` 的任何查询都必须带 `createdAt`；缺参时拦截器抛 `IllegalStateException`，由 `GlobalExceptionHandler` 显式翻成 **1003 / 400**（不得落到 500/5000）。本变更 16 个 operation 里没有「按收藏号单键查」的调用面，故该兜底只作为防御存在（对应 `IT-07`）。
- **发号**：`favorite_id` 跨月无全局唯一约束，故取全局号源（D11），不用月表主键或自增。
- **写后立即读**：收藏成功后立刻查列表走**主库**，不吃主从延迟。

### D5 存证：按 `itemId` 分链，链尾存 Redis，行数据取自 `item` 行的六个留痕字段

**结论**：审核通过、审核驳回、主动下架三处留痕调 `HashChainService.compute(prevHash, rowData, occurredAt)`；链键 = `itemId`（每条商品一条链，首行以 `genesisHash()` 起链）；`rowData` 固定为 `item_id|status|reviewed_at|reviewed_by|delisted_at|delist_reason` 的拼接（可空字段归一为空串，顺序上线后冻结）；链尾存 Redis `prod:evidence:tail:{itemId}`；存证失败**阻断**该次状态迁移。

- **为什么不按「全服务一条链」**：全链会让任意两笔无关业务串行化（链尾是单一热点键），而本服务的审计对象是**单条商品的生命周期**；按 `itemId` 分链后链尾天然分散，且出证时「按商品号重算」正是契约与 `er.md` 要求的追溯口径（`delist_reason` 按商品号可追溯）。
- **与 `item` 表字段的关系**：`rowData` 就是该次迁移后 `item` 行的六个留痕字段快照，**不新增列、不新增表**（「父 agent 裁决 R5」钉住秒杀两表、本变更另加第 6 张表 `supplier_binding`，审计表都不在其中）。链尾哈希不落 `item` 表——落库会引入「业务列与审计列谁先写」的第二套一致性问题。
- **可重算校验的落地**：`verify(List<HashChainEntry>)` 的入参由 WORM 审计日志导出（`er.md` 的「审计日志 ≥6 个月（WORM/哈希链）」即该介质）：每次留痕写一条结构化审计日志（含 `prevHash`/`rowData`/`occurredAt`/`hash`），巡检与出证时按 `itemId` 过滤后重算。**被否方案**：把每条 entry 追加进 Redis（`StringRedisOps` 没有 List/追加原语，只能 `eval` 拼字符串，随链增长变成 O(n) 读改写，且仍不持久）；新建 `item_evidence` 表（多一张表且破坏「不新增审计表」的边界）。
- **失败是否阻断（结论：阻断）**：链尾写与业务行写在同一临界区——DB 事务内先更新 `item` 行、再算 hash、再写链尾，任一失败即抛异常回滚并返回 `5002`（可重试语义）。理由：审核与下架是合规留痕行为，静默放过等于审计缺行；代价是 Redis 抖动期间写路径不可用，由 `5002` 的可重试语义兜住（C-12 已废弃，不再有 MQ 退避这条路，故更依赖调用方重试）。**被否方案**：留痕失败只告警不回滚（审计出现缺口，事后无法补齐）。
- **触发点边界**：`APPROVE` 通过留痕；`REJECT` 驳回同样写留痕（理由复用 `delist_reason`，`status` 回到 `DRAFT`——「父 agent 裁决 R7」已定「无第六个终态」）；主动下架留痕。**`FORCE_DELISTED` 仍是 `ItemStatus` 的合法值，但本变更没有任何写入它的路径**（消费入口随 C-12 废弃，见 D7），故其留痕能力保留在 D5 的同一函数里、暂不触发；秒杀、收藏、询价不留痕（非状态机迁移、非审计对象）。

### D6 出向依赖：只留 CRED + AICORE 两个端口，超时 2000/3000，降级按「必填字段」判定

**结论**：`application/port` 定义 `CreditReadPort` / `AiReviewPort` 两个端口，`infrastructure/client` 用 `RestClient`（`SimpleClientHttpRequestFactory`，连接与读超时取同一值）实现，`config/` 装配；请求头 `X-Internal-Token` 取值来自 `PROD_CRED_INTERNAL_TOKEN` / `PROD_AICORE_INTERNAL_TOKEN`，未配置时不发该头（同 `services/profile` 先例）；traceId 用 `TraceId.propagate` 透传，`ABSENT` 时不写头。**TRACE 客户端与 `PROD_TRACE_*` 变量随 C-09 废弃不再出现**。

| 依赖 | 端口方法（只读/只提交） | 超时（E-21） | 失败与降级 |
|---|---|---|---|
| CRED（C-10） | 按 `subjectId` 取 `score`/`dims`；`redblackStatus` 由 `creditScore` 阈值在 PROD 侧派生（≥85 `RED` / <60 `BLACK` / 其余 `NONE`）——`GET /cred/redblack` 只有分页榜单、无按主体查询参数，不按 `subjectId` 调它 | 2000ms | `creditScore` 是 `MarketItem`/`SupplierProfile` 的**必填**字段，无可信缺省 ⇒ 超时统一 `504`+`5002`（不返回半成品页，对应 `UT-C05` 按 R3 修正后的口径）；CRED 明确 404（无该主体记录）在列表侧不阻断整页，该行按「未评级」处理；`redblackStatus` 无记录映射 `NONE` |
| AICORE（C-11） | 提交 `POST /aicore/vision/reviews`、`POST /aicore/ocr`（受理即返 `taskId`），轮询 `GET /aicore/tasks/{taskId}` | 3000ms | 提交通道失败 → `502`+`4003` 并转人工复核；超时 → `504`+`5002` 转人工；**任何结果都不改写商品终态**（R-05/C8：AI 只标记不决策），任务号只进 Redis `prod:aicore:task:{itemId}` 与审计日志（`item` 表无任务列，不改 `er.md`） |

**C-09 裁剪后的替代口径（本设计必须给定，否则 16 个 operation 里有 5 个无法判定）**

1. **`traceComplete` 恒 `false`**：契约该字段必填且是 boolean，`false` 是合法值，故不构成 503/504；`openapi.yaml` 的字段描述需补一句「C-09 裁剪后 PROD 无溯源数据源，恒 false」，属契约注释回写项（不改 schema）。
2. **`SupplierProfile.trusted` 由 CRED 信用分派生**：`creditScore ≥ 85` → `true`；`60~84`、`< 60`、无信用分记录 → `false`；三档口径与 `packages/shared/src/credit.ts` 的「≥85 放心 / 60~84 关注 / <60 风险」（用户裁定 2026-11-17）一致，避免 PROD 与前端各写一套阈值。`trusted=false` 不阻断列表与详情（该字段必填但可合法为 false）。
3. **`AssistCandidatePolicy` 的「溯源完整」条件不再参与过滤**：`traceComplete` 恒 `false`，若仍按它硬过滤会把候选清空；收敛条件只保留「在售（`LISTED`）+ 信用分 ≥ 80 + `trustOnly`（即 `trusted`）」，候选对象照常输出 `traceComplete=false` 让前端如实展示。**被否**：按 `traceComplete` 过滤（等于永远 `insufficient=true`）；伪造 `traceComplete=true`（数据造假，违 P-01 的「理由透明」）。
4. **`traceCode` / `riskNotice` 省略**：两者都非必填；`ItemDetail.traceCode` 无数据源即不输出，`riskNotice` 的「资质临期」信号随 C-09 消失，只保留「报告过期」一条（见第 5 条）。
5. **3003（检测报告过期）改为按 PROD 自有 `report_keys` 元数据判定**：C-09 本就注明 TRACE 不提供报告有效期、只能按 PROD 自有元数据判定。落地口径：`report_keys` 元素允许 `{"key","expiredAt"}` 对象；存在 `expiredAt` 且已过期 → `3003` 拒绝上架；纯字符串元素视为「未声明有效期」→ 不据此拒绝（与现状 JSON 元素兼容，不改列类型，`er.md` §6.1 的列注释需同步一句）。
6. **3005（供应商未入驻）改由 `supplier_binding` 判定，HTTP 状态按契约**：`POST /prod/items` 的请求体 `supplierId` 在 `supplier_binding` 中**查无** → **`422` + `3005`**（契约该 operation 的 `422` 描述明写「3003 资质/报告过期 / 3005 供应商未入驻」）；该账号**无绑定**或绑定值与请求值不一致 → **`403` + `2002`**（身份与目标不一致）；两类都不落库。`GET /prod/suppliers/{supplierId}` 的查无走**另一条**：契约只声明 `404`、`_common.NotFound` 固定 `3006`，**该 operation 不产生 3005**。
7. **批次存在性校验不可判**：C-09 裁剪后 PROD 无批次权威源，`POST /prod/items` 只保留「批号格式」（`b_` + 8 位日期 + 序号，与契约示例同形，规则集中一处）→ `1002`；「批次不存在 → `3006`」在该 operation 上**不可达**（保留码值，不新造语义）。收藏 `ITEM` 的对象存在性仍按本地 `item` 表判定 → `3006`；收藏 `SUPPLIER` 的存在性无权威源可用，故不校验（`favorite.name` 本就是快照）。

- **降级判定规则（把两条要求收敛成一条）**：契约里**必填且没有确定降级值**的字段（`creditScore`、`reviewedAt`、`reviewedBy`、`SeckillActivity` 的 10 项）缺可信值 ⇒ 该请求按依赖失败返回 `504`+`5002`；**非必填**字段，或**必填但有确定降级/派生值**的字段（`traceComplete=false`、`trusted=creditScore≥85`）⇒ 省略或按规则取值，接口仍 200。这样「依赖超时不整页失败」与「必填字段不得为空」不再互斥。
- **不做的事**：不写对方的库、不落权威数据副本、不做本地画像；信用分只做短 TTL 只读缓存（`er.md` 已定 30s~30min、版本化），缓存键含主体号与版本，不缓存「无记录」以外的失败。
- **stub 与「生产构建物零命中」（本变更的构造性保证）**：桩实现放 `services/prod/src/stub/java/**`（Maven `stub` profile 才添加该源集），类名统一 `Stub*Client` 并标 `@Profile("stub")`；默认（生产）构建不编译该源集，因此产物里不存在桩类，检索命中数为 **0**；`PROD_DEP_STUB`（缺省 `false`、仅字面量 `true` 生效）在**构建/启动层**翻译为 `-Pstub` + `spring.profiles.active=stub`，服务代码里没有「读该变量决定用哪个实现」的分支——这正是「开关不会把 mock 带进生产」的构造原因。桩返回的字段名/嵌套/必填性与契约逐条一致（`SEC-09` 的断言对象），**CI 不得以 stub profile 跑验收用例**。
- **与 spec 的一致性（已对齐，不是偏离）**：现 spec「出向依赖」Requirement 已写「CRED / AICORE 两类出向依赖」并明写「TRACE 已随 C-09 废弃，本服务不接该依赖」，「四处横切」也已把留痕限定为「审核、下架」（强制下架入口随 C-12 废弃）；本条只补 spec 未展开的工程取舍（两个端口、2000/3000、桩源集），无需 spec 回写。
- **被否方案**：A) 用 `WebClient`/reactive 调依赖（`starter-web` 已在、同步调用足够，引 reactor 等于为一个超时策略加一整套并发模型）；B) 上架时**同步等待** AICORE 审核结果再返回（违反 C-11「受理即返 `taskId`」的异步口径，且把 3000ms 超时叠进上架 SLA）；C) 必填字段缺值就返回 `null` 或半成品页（违契约 required，前端四态会直接崩）；D) 用 WireMock 做层 2 桩（多一个不由 BOM 管版本的依赖，且产物里会留 mock 痕迹，与「零命中」相反）；E) 让 AI 审核结果直接改写 `item.status`（违反 R-05/C8「AI 只标记不决策」）；F) 为 `traceComplete` 保留一个「假装有 TRACE」的桩实现（等于在生产路径上留假数据源）。

### D7 强制下架 MQ 消费：**不做**（C-12 已废弃，将来恢复须重开变更）

**结论**：本变更**不实现** `prod.force_delist` 的生产方对接、消费者、死信拓扑与告警出口。依据是 `docs/联调口径/contract.md` 的 C-12 状态列「已废弃（随裁剪移除）」与「用户裁定 A：裁剪口径」——生产方 `services/{dash,ticket}` 不在本仓，消费一条无人生产的事件只会得到一个永远空跑的监听器。

- **连带影响（已在别处收口）**：① `ItemStatus.FORCE_DELISTED` 仍是合法枚举值（契约与 `er.md` 都有），但本变更**没有写入路径**；② D5 的留痕函数保留该分支（同一份 `rowData` 拼接与链），只是暂不触发；③ D1 不引 `spring-boot-starter-amqp`、不引 testcontainers 的 rabbitmq 模块；④ D12 不再消费 `PROD_MQ_URI`（E-22 回写为「随 C-12 废弃不适用」）。
- **将来恢复的入口**：重开一个变更（新 OpenSpec change），把 C-12 从「已废弃」改回「已定」、补 MQ 拓扑与死信口径、再加消费者与告警；**不要**在本变更里预埋半套拓扑。
- **与 spec 的一致性（已对齐，不是偏离）**：现 spec 已无「强制下架事件消费」Requirement（10 Requirement / 35 Scenario），「四处横切」把留痕对象写成「审核、下架」并注明强制下架入口随 C-12 废弃；本条与 spec 无冲突。仍需回写的是 `test-plan.md` 的 `UT-A14`、`IT-10`（作废登记，见 D15 的落点口径）。
- **被否方案**：A) 照旧实现消费者、只把验收口径降为「stub + 假事件」（上一轮 R4 的做法——产出无人生产、无人监控的死代码与死拓扑，且 `PROD_MQ_URI`/ack 超时等变量永远拿不到真值）；B) 预留 `@RabbitListener` 但注释掉（死代码，且仍会把 amqp 依赖带进产物）；C) 用定时任务轮询替代事件（凭空发明信号源，与 C-12 的责任划分冲突）。

### D8 今日推荐：版本号即「生成日」，02:00 生成、`setNx` 一次性快照、缺版本回退上一版

**结论**：快照键 `prod:recommend:snapshot:{yyyyMMdd}`（`yyyyMMdd` 取 `Asia/Shanghai` 的**生成日**），每日 02:00 由本服务定时任务生成并用 `setNx(json, ttl)` 写入（写一次即不可覆盖），TTL 2 天；请求按「今日键存在则用今日，否则用昨日」解析出**唯一版本**并整页读同一版本；版本不存在且两版都缺时，懒加载兜底生成并回写。

- **为什么版本号用日期而不是自增计数**：`StringRedisOps` 没有「覆盖写 + TTL」，`setNx` 只能「不存在才写」。若用自增版本号，指针（当前版本）必须覆盖写——要么走 `eval` 拼 Lua，要么多一个键。用日期当版本号后，**版本号本身可由时钟推出**，无需指针键，且「同一版本写一次」与 `setNx` 语义天然吻合，跨日绝不混批。
- **02:00 与自然日的张力**：02:00 才是刷新点，而自然日 00:00 就翻页。若强制「只读今日版本」，00:00~02:00 会读到空快照。故规则定为：**请求只读一个版本**（整页一致，不跨日混批），该版本优先今日、缺失回退昨日。**被否**：把刷新点改成 00:00（与本变更定档的 02:00 冲突，且 00:00 是流量峰值）；返回空列表（首页当日无卡片，P-12 的「页面结构不变」仍会视觉崩塌）。
- **冷启动**：两个版本都不存在时，`RecommendQuery` 现场按非竞价、信用加权口径取候选（`status=LISTED` + 信用分可用，**不按溯源完整过滤**——同 D6 第 3 条）生成快照并 `setNx` 回写，随后返回；`setNx` 失败说明并发已有人写入，直接读该版本。这样首启与 Redis 清空后都不会报 500，也不会出现契约外结构。
- **排序口径**：非竞价（不把价格/广告位纳入权重，P-01）、信用加权、不做行为画像个性化（R-07）；`creditScore`/`traceComplete` 只作为前端渲染「透明理由」的字段（后者恒 `false`，见 D6），不额外返回契约外字段。
- **生成失败**：保留上一版、记 ERROR 日志并保留原 TTL；不删旧键（删除会让页面立刻无数据）。快照内容复用 `MarketItemView` 的形状，不建第二套 schema。

### D9 秒杀：按 `er.md` 落两表（R5 已实现），Redis 闸门 + DB 乐观锁对账，本变更只做扣减

**结论**：`seckill_activity`（活动主数据，**库存不在本表**）与 `seckill_sku`（`stock` = 活动分配量、`sold` = 已售、`version` 乐观锁）按 `er.md` 的 §6.5/§6.6/§7.5/§7.6 落地，本文**不另造字段集与索引**；行为判定只用「`now` 与 `start_at`/`end_at`」派生，`status` 列只作筛选与留痕；扣减次序 = Redis Lua 闸门（`prod:seckill:stock:{actId}:{spec}` + `prod:seckill:user:{actId}:{accountId}`）→ DB `sold`/`version` 乐观锁对账；`totalStock`/`remainingStock`/`soldRatio` 全由 `seckill_sku` 求和派生。

- **与 `er.md` 的引用关系**：字段、唯一键 `uk_activity_spec`（`activity_id`+`spec`，「一活动一规格一行」）、索引 `idx_status_start`/`idx_item_created`、`sold ≤ stock` 的约束都已在 `er.md` 定稿；本文只补「为什么这样分工」与「哪条判定走哪条路径」，避免两处各写一份表定义。
- **键名统一为 `prod:seckill:*`**：`er.md` §6.4 的秒杀键已由 er.md 组统一加 `prod:` 前缀（与 `prod:item:create:*`、`prod:evidence:tail:*` 同族），本文按该形态引用；键名集中在 `config/` 的一个常量类，改名只改一处。
- **状态只有一条判定路径**：契约明写「状态流转由活动时间驱动、无前端改状态接口」，故 `ONGOING` 判定与响应里的 `status` 一律由 `now` 与 `start_at`/`end_at` 派生；`seckill_activity.status` 列由 60s 定时任务按**同一个派生函数**校准（只 UPDATE 与时间不一致的行），仅服务「列表按下推筛选」与审计留痕，**不参与任何业务判定**。**被否**：只用列值判定（时间已越过边界而列未翻，会出现「`UPCOMING` 可下单」或「`ONGOING` 不可下单」）；只派生不落列（`idx_status_start` 失效，列表退化为全表扫 + 内存筛，与 P-11 会场首屏性能冲突）。
- **Redis 闸门（一次 Lua，`StringRedisOps.eval`）**：预热值取 `seckill_sku.stock - sold`（开抢前灌入 `prod:seckill:stock:{actId}:{spec}`）→ ① `prod:seckill:user:{actId}:{accountId}` 命中（`SETNX` 占位，TTL = 距 `end_at` 的剩余秒数）→ `3007`「每账号每活动一单」；② `quantity ≥ 1` 且 `≤ purchase_limit`，否则 `1002`/`3007`；③ 库存键 `DECRBY` 后 < 0 则 `INCR` 回补并返回 `3007`（售罄保留 0，不再回补）；④ 全通过则写一人一单键并返回余量。`spec` 维度来自 `seckill_sku`，本变更按「一活动一规格」处理，活动视图对多行求和兼容。
- **DB 对账（乐观锁，不是行锁排队）**：`sold` 按 `version` 乐观锁推进（`WHERE seckill_sku_id = ? AND version = ? AND sold + #{qty} <= stock`），`affected = 0` 即冲突，重读重算（有限次）后仍失败则**回补 Redis**（`INCR` 库存、`DEL` 一人一单键）并返回 `3007`；响应里的 `remainingStock` 取 DB 的 `stock - sold`，不取 Redis 值——余量是用户可见承诺，必须来自账本。**被否**：`UPDATE … SET stock = stock - n WHERE stock >= n`（`stock` 按 `er.md` 是不可变的分配量，扣它与回补口径、两套账语义全部相悖）；纯 DB 行锁排队（热点活动把并发压在同一行，秒杀场景即瓶颈）；纯 Redis 记账（R5 要求真实落库、重启丢账本、无法对账，也拿不出权威余量给 TRADE）。
- **一人一单不落表**：`er.md` 明确「不建用户购买记录表」，故一人一单只在 Redis（`SETNX`），`myPurchasedQuantity` 从该键读出；丢键时以 `purchase_limit` + `sold` 兜底并 P1 告警。
- **凭证与订单号**：`seckillVoucher = skv_` + 全局唯一号，落 `prod:seckill:voucher:{voucher}`（Hash：`actId`/`itemId`/`quantity`/`issued_at`），TTL 取 `er.md` §5.7 的 ★15 分钟（随 P-30 定档）；**一次性、由 TRADE 建单时按 C-16 三元校验核销**（一次性 / 未过期 / 与 `itemId` 匹配），本服务只签发不核销。`orderId` 返回 `null`（契约 `nullable` 且注明「未建单时为 null」），因为建单在 TRADE。
- **两套账边界（D22）**：`seckill_sku` 只服务秒杀链路，扣减**不改 `item` 任何字段**；本仓 `item` 无库存列，契约提到的普通库存 `sku.stock` **已改判**由变更 `add-ecommerce-contract` 落 `sku` 表（`er.md` §5.7 待标定项已关闭，列与索引见 §6/§7），本变更只守「两套账互不占用」的边界——**不写该表 DDL**、不给 `item` 加列。
- **本变更只做扣减**：回补（TRADE 关单 → PROD 回补）、凭证核销、活动配置写入都不在范围内；`er.md` §5.7 已把回补口径登记为 P-30（事件驱动 / 内部 HTTP / 对账补偿三条候选，由 PROD+TRADE 会话裁决），本变更不预先实现其中任何一条——契约「取消/超时回补后可再抢」的兑现点在 P-30 定档之后，因此本变更内「已下单 → 3007」，不提供再抢入口。
- **活动开抢后不可改价改量**：`seckill_price`/`purchase_limit`/`stock` 视为开抢后不可变（无运营接口即天然满足）；将来加运营接口须先定义「改量时 Redis 与 DB 的同步口径」。

### D10 测试与验证：`mvn test` 是唯一可执行验收，两条脚本门禁固定在实施序列的特定位置

**结论**：验收以「`mvn -q -pl services/prod -am test`」为**唯一可执行**门禁（数据库集成测试默认跳过，设 `PROD_IT_MYSQL=true` 才执行，报告须原样记 skipped），用例编号全部引用 `services/prod/docs/test-plan.md` 的既有体系（47 UT / 12 IT / 10 SEC，其中与已废弃能力相关的用例编号见 D7）；`node scripts/check-java-layering.mjs --service prod` 与 `node scripts/check-contract-drift.mjs` 是两条不写入 `services/**` 的脚本门禁，位置写死在 Migration Plan。

- **为什么 `mvn test` 是唯一可执行验收**：① 本仓库当前的分工是「文档会话只写 `openspec/**`，实现会话用编辑器落 `services/**` 文件」——受限会话无法写 `target/`，跑 `mvn` 等于向不可写目录输出，结果不可信；② 47/12/10 的断言对象是行为（状态码、状态机、月表落表、乐观锁冲突），只有 JUnit + Testcontainers 能给出证据；③ 脚本门禁（分层、漂移）只读文件、不写产物，因此两类会话都能跑，正好用来做「实现前后的同一条尺子」。
- **47 / 12 / 10 如何映射到任务**：以 `test-plan.md` 的**组**为验收单元，不按 operation 逐条拆——A 组（item 域，14 个 UT）挂「上架/审核/下架/详情」任务；B 组（favorite，12 个）挂「收藏与月表」任务；C 组（inquiry/assist，8 个）挂「询价/决策辅助/供应商主页」任务；D 组（检索，5 个）挂「广场与我的商品」任务；E 组（横切与发号，8 个）挂「横切与发号」任务；IT 与 SEC 按 `test-plan.md` 的覆盖映射表（§6.1/§6.2）落到对应 operation 任务。**两类用例需要按本轮裁定调整**：`UT-A14`、`IT-10`（强制下架消费）随 C-12 废弃作废（保留编号、登记原因，不删号）；`UT-A06`（3005）**仍有效但换数据源**——不再是「TRACE 桩返回未入驻」，而是 `supplier_binding` 查无该 `supplierId`，断言口径同步为 `422 + 3005`；`UT-A07`（3006 批次）与 `UT-B07` 的 SUPPLIER 分支随 C-09 废弃失去触发面（同批登记）。**秒杀 3 个 operation 的用例尚未进入映射表**，故把「`test-plan.md` 计数与 §6.1/§6.2 回写（含秒杀用例、含上述作废登记）」排为阶段 0 前置任务，实现任务只引用回写后的编号——本变更不新造编号。
- **门禁位置（写死）**：① 阶段 1（建七包骨架）后立刻跑分层门禁——这是唯一能廉价发现「包放错」的时刻；② 每次改 controller 签名后跑分层门禁（G-09/G-10/G-14 直接受影响）；③ 「契约与生成物补链」任务之后、以及收尾验收任务各跑一次 `check-contract-drift.mjs`——本变更不动契约 schema，期望恒为退出码 0，它的作用是证明「实现没有偷偷改契约」；④ 全程不以 stub profile 跑验收用例（`IT-12` 反向断言产物零命中）。
- **覆盖率**：新代码行/函数/分支 ≥80%（`DEVELOPMENT_CONSTRAINTS.md` §3），核心域（状态机、月表路由与跨月去重、上架幂等、秒杀库存对账）≥90%；jacoco 在 `services/prod` 的 `build` 里显式配置执行（根 pom 只提供了 `pluginManagement` 的版本）。
- **被否方案**：A) 用 H2 代替 MySQL 跑 UT（分表/唯一索引语义不同，`UT-B01`/`IT-06` 会假绿）；B) 用 WireMock 做层 2（要多一个不由 BOM 管版本的依赖，而 `@Profile("stub")` 已经能给出契约同形的桩）；C) 把验收写成「人工点接口」（不可复现，且对端裁剪后更无联调可言）。

### D11 发号：四类号共用一个雪花/号段源，前缀在应用层拼

**结论**：`item_id` = 雪花 `long`，输出 `item_` + 十进制串；`favorite_id` = `fav_` + 全局唯一 `long`；`inquiry_id` = `inq_` + 全局唯一 `long`；`seckillVoucher` = `skv_` + 全局唯一 `long`。号源为 `SnowflakeIdGenerator`（`WorkerIdRegistry` 领 `workerId`、`JdbcSegmentSource` 兜底号段，表 `id_allocator`、步长 1000），`bizTag` 取 `item`/`favorite`/`inquiry`/`seckill`（与表名同源，L2 回拨切号段时按 tag 分账）。

- **为什么前缀不落库**：`er.md` 的 `favorite_id`/`inquiry_id` 是 `varchar(32)` 业务号，而 `_common` 的 `IdGenerator` 只产 `long`——前缀只能由应用层拼；`item_id` 是 `bigint` 雪花，前缀只在 API 输出时拼（DB 存 bigint，避免字符串主键的索引代价）。
- **workerId 租约**：`acquire(instanceId)` 启动时执行，`renew()` 由定时任务每 30s 续（租约 60s）；撞车即拒绝发号并 P0 告警（`WorkerIdRegistry` 内建），不吞异常。
- **被否**：DB 自增（跨月表下 `favorite` 不唯一）；用月表主键当收藏号（跨月重复）；UUID（不可读、且与契约示例的形态不符）。

### D12 配置：`SERVER_PORT` 一个端口变量、只留 CRED/AICORE 两组出向变量、属性类只做绑定

**结论**：端口沿用现状 `SERVER_PORT`（值 `8086`，`application.yml` 已是 `${SERVER_PORT:8086}`），**不新增 `PROD_SERVER_PORT`、不写别名兜底**（「父 agent 裁决 R2」：E-17 与 P-16 的旧变量名/`8089` 属登记表漂移，收尾回写）；出向只落 `PROD_CRED_*` / `PROD_AICORE_*`（地址、Token、读超时 2000/3000）+ `PROD_DEP_STUB`；全部绑定到 `config/ProdProperties`（`@ConfigurationProperties(prefix="prod")`），`.env.example` 与 `application.yml` 同源，模板不含真实密钥。

- **为什么不做「双变量兼容」**：`PROD_SERVER_PORT` 与 `SERVER_PORT` 同时认会导致「哪个生效」的二义性，排障时必须读代码才知道；一个变量 + 登记表回写是唯一事实源的做法。
- **随裁剪移除的变量**：`PROD_TRACE_*`（地址/Token/超时）与 `PROD_MQ_URI` 本变更**不再出现**在 `application.yml`、`.env.example` 与代码中——保留它们等于给运维一份「配了也不生效」的清单。E-19/E-20/E-21/E-22 的对应行归收尾回写任务（标注「随 C-09/C-12 废弃不适用」）。
- **属性类边界**：`ProdProperties` 只做绑定与启动期校验（必填地址/Token 缺失时打 WARN 而非静默），不含业务判断。装配按职责分三个文件、均位于 `config/`（G-15 只要求类上有 `@Configuration` / `@ConfigurationProperties` / `@Bean`）：`ProdConfiguration`（`IdempotencyExecutor`、`HashChainService`、`StringRedisOps`、`ProdProperties`）、`ShardingConfiguration`（`MonthlyShardingInterceptor`）、`OutboundClientConfiguration`（CRED / AICORE 两个端口的 Bean 位与实现）。这样拆分是为了多组并行施工不撞同一文件，语义上仍是「每个关注点只有一个装配点」。**实现现状（组 3 落地）**：`ShardingConfiguration` 目前同时承载 `SqlSessionFactory`（`ProdDaoSupport` 用）与 `ProdIdGenerator` 两个 Bean——同包同职责、避免多组改同一文件；后续若拆出 `ProdRepositoryConfiguration` / `ProdIdGeneratorConfiguration` 属纯移动，不改语义。
- **E-19/E-20 的真值**：CRED `http://localhost:8085`、AICORE `http://localhost:8083` 为登记缺省，真实地址与 Token 由部署方注入（P-17 未关闭）；本变更不把占位当真值写进测试断言。
- **被否方案**：A) 让 `PROD_SERVER_PORT` 与 `SERVER_PORT` 并存并做兜底（两个变量同时认会产生「哪个生效」的二义性，排障必须读代码）；B) 保留 `PROD_TRACE_*`/`PROD_MQ_URI` 作为「将来可能用」的预留变量（配了不生效的开关比没有更糟）；C) 把地址/Token 写进 `infrastructure/`（07 号规范禁止硬编码地址与密钥）；D) 用 `spring-boot-starter-data-redis` 的自动装配（会引入第二套序列化与模板口径，而本服务只用 `StringRedisOps` 的六个原语）；E) 让属性类承担「缺地址就切桩」的业务判断（`config/` 的边界是绑定与启动期校验，切实现属装配决策）。

### D13 供应商归属：`supplier_binding` 解析（`account_id` ↔ `supplier_id`），不用注入头

**结论**：PROD 自建第 6 张表 `supplier_binding`（`account_id` 唯一键 ↔ `supplier_id`，一对一，均 `varchar`/`bigint` 与既有口径对齐），供应商身份**只由本表解析**：`X-User-Id`（ACC 账户号）→ 查 `supplier_binding` → `supplier_id`；查不到即「该账号未绑定供应商」。**不引入 `X-Supplier-Id` 注入头**（网关只注入 `X-User-Id/Role/Mfa/Jti`，且 `RequestSanitizerFilter` 会剥离客户端伪造的同名头，全仓无此头）。

- **解析链与五处调用面**：上架（`POST /prod/items`）、我的商品（`GET /prod/items/mine`）、下架（`POST …/delist`）、审核（`POST …/review`）、询价收件箱（`GET /prod/inquiries`）**一律**先经 `application/support/SupplierBindingResolver` 拿 `supplierId`：
  - 无绑定 + 该操作需要供应商身份 → `403`+`2002`（上架、mine、delist、review）；
  - 请求体/路径里的 `supplierId` 在 `supplier_binding` 中**查无** → **`422` + `3005`**（契约 `POST /prod/items` 的 `422` 描述口径）；能查到但与本账号的绑定不一致（或本账号无绑定）→ **`403` + `2002`**——两条正好覆盖 spec「上架归属校验」Scenario 的两个分支（「伪造他人 `supplierId` → 2002」因此仍成立）；
  - 收件箱的 `supplierId` **永不吃请求参数**，只用解析值过滤（R-03 数据隔离）。
- **绑定行从哪来**：由**初始化/运维登记**提供（Flyway 种子或运维脚本），**本变更不新增任何绑定类 operation**——供应商入驻原属已裁剪的 TRACE，PROD 侧只承接「已知的 `account_id` ↔ `supplier_id` 对应关系」。该缺口（谁来维护、走什么流程）写进 Open Questions，归属「后续供应商入驻流程变更」。
- **为什么现在不用接口补**：绑定写接口会引入「谁能创建绑定」的鉴权与审核问题（属平台侧运营动作，不是供应商自助），在没有入驻流程与运营后台之前开接口，等于开一个任何人都能给自己绑供应商的提权口子；`x-external-interfaces.endpoints` 为空亦不允许本变更新增进向接口。
- **为什么 `account_id` 唯一而 `supplier_id` 不作唯一**：一个账户当前只对应一个供应商（一对一，解析无歧义）；反过来若把 `supplier_id` 也设唯一，会把「一个供应商多账户协作」这条路提前焊死，而该需求未定。
- **表最小字段**：`account_id`（PK/UK）、`supplier_id`（NOT NULL）、`created_at`、`updated_at`；`er.md` 第七表按 `db-design` 七章补写（§2 实体清单 / §5.2 分片矩阵「不分片」/ §6.7 数据字典 / §7.7 表设计说明书）。
- **对 pre-existing 行为的连带修正（同 D6 第 6/7 条）**：`3005`（供应商未入驻）改由本表判定——`POST /prod/items` 的 `supplierId` 查无 → `422` + `3005`，无绑定或绑定不一致 → `403` + `2002`；而 `GET /prod/suppliers/{supplierId}` 查无仍按契约的 `404` + `3006`，与本表无关（不产生 3005）。`item.supplier_id` 的写入值只来自解析结果 + 一致性自检后的请求值，**永远不直接采用请求体的 `supplierId`**。
- **被否方案**：A) `X-Supplier-Id` 网关注入头（需改 ACC 令牌声明 + 网关过滤链，属跨服务契约变更，`docs/联调口径/` 无此登记，且网关当前只有四头）；B) `item.owner_account_id` 反查（只能覆盖「有商品」的账号，覆盖不了「只询供应商、不带商品」的收件箱场景，且把归属塞进商品主数据）；C) 把 `X-User-Id` 直接当 `supplier_id`（命名空间错：`item.supplier_id` 是 `s_` 号）；D) 靠 TRACE 反查 account→supplier（TRACE 已裁剪）；E) 只信请求体 `supplierId`（等于没有越权校验）。

### D14 读取层横切口径：信封、错误双轨与 pojo 命名由 `_common` + G-xx 机械约束承担

**结论**：所有 controller 的返回形态、错误出口、请求体命名与 pojo 命名不靠评审口径，而由 `_common` 的 `TraceId` / `ErrorResponse` / `Envelope`+`PageResult` 与 `scripts/check-java-layering.mjs` 的 G-09/G-10/G-11/G-13/G-14 共同机械约束；PROD 只写一个 servlet 薄适配（`controller/GlobalExceptionHandler`），不新建信封、不自造错误码、不改 `_common`。

- **traceId（只读不生成）**：`TraceId.read(X-Request-Id)`——合法（1~64 位 `[A-Za-z0-9._-]`）原样沿用，缺失/空白/非法返回 `ABSENT`（空串）且**不拒绝请求**；向下游用 `propagate`（`ABSENT` 不写头）。生成职责唯一在网关：PROD 一旦自造，同一条业务链会出现两个 id，排障时串不起来。
- **错误双轨（业务码 + HTTP 状态）**：唯一出口是 `controller/GlobalExceptionHandler`（`@RestControllerAdvice`，G-03 要求 controller 根下每个类带 `@RestController` / `@RestControllerAdvice`），用 `ErrorResponse.of(code, traceId[, details])` 构造 `Envelope<Object>` 交给 Jackson（**不走 `toJson`**：实测它只接受 `data` 为 `Map<String,String>` 或 null，而业务错误要 `data=null`）。五条固定映射：

| 情形 | HTTP | 业务码 |
|---|---|---|
| 参数缺失 / 格式 / 范围（含 `favorite` 缺 `createdAt` 的 `IllegalStateException`） | 400 | 1001 / 1002 / 1003 |
| 越权、归属不符、未绑定账号 | 403 | 2002 |
| 目标不存在（商品、活动、供应商主页查无；批次分支保留不产生） | 404 | 3006 |
| 上架 `supplierId` 查无（3005）与业务规则（状态机、重复收藏、售罄、超限购、报告过期） | 422 | 3005 / 3003 / 3007 |
| 依赖超时 / 幂等键冲突 | 504 / 409 | 5002 / 3008 |

- **为什么坚持双轨而不是「只回 200 + code」**：契约的 `responses` 本身按 HTTP 状态组织（`422` 带 3007、`404` 带 3006、`409` 带 3008），网关与前端的分层重试也按状态码分档；只回 200 会让网关分不清「可重试」与「不可重试」。
- **返回类型（G-09/G-14）**：控制器公有方法只能返回 `Envelope<*View>` / `PageResult<*View>` / `void`；校验器取**最内层**类型名判定（实测 `innermostName`），故 `Envelope<PageResult<MarketItemView>>` 合规；`@RestControllerAdvice` 内的 `Envelope<Object>` 是校验器显式豁免的唯一例外（C-2）。`@RequestBody` 参数类型须以 `Body`/`Request` 结尾（G-10），`pojo/entity/` 类名不得以 `View|Body|Result|Summary|Outcome|Item` 结尾（G-11），模块内简单类名唯一（G-13）。
- **为什么复用而不另建**：① 信封与错误码是平台契约的唯一事实源（`services/_common/openapi.yaml` + `ErrorCode`），自建一份就会与其它服务的 `code/message/traceId/timestamp` 键序分叉；② `ErrorResponse`/`TraceId` 不依赖 spring-web 类型，PROD 只需一层 servlet 适配，自建 handler 框架是重复劳动；③ 上述命名与返回形态是**机械可验**的（分层脚本一跑即知），比写在评审清单里可靠。
- **`inquiry.status` 状态位的归属（本变更明确）**：`PENDING → RESPONDED` 的**输出**由本条的读取层约束决定（只允许 `InquiryStatus` 两值，不输出 `null` 或契约外字符串），**可见范围**由 D13 的归属校验决定（列表只按 `supplier_binding` 解析出的 `supplierId` 过滤，状态位不跨账号泄漏）；本变更**没有**把状态改为 `RESPONDED` 的写入口（契约无回应接口），故 `status` 恒 `PENDING`、`respondedAt` 恒空——这是「只到收件箱 + 状态位」的裁剪边界，不是占位实现。
- **被否方案**：A) 自建 `ApiResponse`/`BizException` 体系（与 `_common` 双轨，其它服务不认）；B) 统一 `200 + code` 表达失败（网关无法分档重试，且违契约 `responses` 结构）；C) controller 直接 `new Envelope<>(...)` 拼错误（`ErrorCode.message` 的唯一文案来源丢失）；D) 把 `GlobalExceptionHandler` 放进 `config/`（G-03/G-15 语义错位：它属入站适配，不是配置）；E) 用 `ErrorResponse.toJson` 手写 JSON（`data` 只支持 `Map`，遇到其它形状就得改 `_common`）。

### D15 契约补链与文档回写的落点：只改注释、生成物只重生成、回写排在重生成之后

**结论**：`openapi.yaml` 只补**注释**（C-09/C-12 废弃标注、`403`/`2002` 声明、`traceComplete` 恒 false、`trusted = creditScore ≥ 85`），**不新增/删除 operation**（保持 13 path / 16 operation）；`prod.d.ts` 与 `openapi.apifox.json` 一律由 `.dsh/regen-apifox.cjs` 重生成、**不得手改**；文档回写（`docs/design/05`、`services/prod/docs/design.md`、`test-plan.md`）**必须排在契约重生成与漂移门禁之后**。

- **为什么只补注释**：契约是 `packages/api-client` 的生成源，动 operation 会连带改前端类型、端点函数与后端实现三处；而本轮所有变化（C-09/C-12 裁剪、`trusted` 派生、`403` 声明）都不改变请求/响应形状，注释足够承载语义且漂移门禁可恒绿。
- **生成物只有一个入口**：`node .dsh/regen-apifox.cjs prod` 产出 apifox 包，`prod.d.ts` 由同一契约生成；**手改生成物会在下次重生成时被覆盖**，并让 `scripts/check-contract-drift.mjs` 的结论失真。顺序固定为「改 `openapi.yaml` 注释 → 重生成 → `node scripts/check-contract-drift.mjs`（退出码 0）→ 再动文档」。
- **为什么文档回写必须排在重生成之后**：`docs/design/05`、`services/prod/docs/design.md`、`test-plan.md` 里都写着 operation/path 计数与端点函数清单；先改文档会出现「文档已说 16 个、产物声明尚未更新」的窗口，漂移门禁与文档一致性脚本在这个窗口里必红，最后没人分得清是文档错还是产物错。

| 落点 | 改什么 | 顺序 |
|---|---|---|
| `services/prod/docs/openapi.yaml` | 只补注释：C-09/C-12 废弃标注、`POST /prod/items` 的 `403`（2002）与 `mine`/`delist`/`review` 的 `403`、`traceComplete` 恒 false、`trusted = creditScore ≥ 85` | 1（最先） |
| `packages/api-client/src/generated/prod.d.ts`、`services/prod/docs/openapi.apifox.json` | 由 `.dsh/regen-apifox.cjs` 重生成，禁手改 | 2 |
| `scripts/check-contract-drift.mjs` | 跑一次，退出码 0 才继续 | 3 |
| `test-plan.md` | 计数 16/13；作废用例登记（`UT-A14`/`IT-10`、`UT-A06`/`UT-A07`、`UT-B07` 的 SUPPLIER 分支）；§6.2 表映射 3→6 | 4 |
| `docs/design/05`、`services/prod/docs/design.md` | operation 计数、驳回路径、幂等头、TRACE/MQ 章节标注「随 C-09/C-12 废弃」 | 5 |
| `docs/联调口径/` | E-17/P-16 端口、E-19~E-22 的 TRACE/MQ 行、C-08 刷新时刻 | 6（收尾） |

- **不动的东西**：本变更不改 `openapi.yaml` 的 schema、不改 `er.md` 表口径（第 6 表由 er.md 组补）、不改 spec；三者只在本文里被引用。
- **被否方案**：A) 直接手改 `prod.d.ts`（下次重生成即丢，漂移门禁失去意义）；B) 为 C-09 裁剪删掉 `traceComplete` 字段（改 schema → 前端类型与四态全要改，且契约已发布）；C) 先改文档再重生成（漂移窗口里门禁必红且难归因）；D) 把废弃标注写成 operation 级 `deprecated: true`（会让前端生成物把仍要调用的接口标成废弃，语义反了）。

## Risks / Trade-offs

- [CRED 不可用会让列表/广场/主页直接 `504`（因 `creditScore` 是必填）] → 短 TTL 只读缓存优先命中（`er.md` 已定 30s~30min、版本化）；缓存未命中且超时才失败，并在日志里区分「缓存缺失」与「依赖劣化」两类计数。
- [`traceComplete` 恒 `false`，前端「溯源完整」标签与 assist 的溯源加分全部失去信息量] → 契约字段仍合法（boolean），assist 不再按它过滤（D6 第 3 条）；`openapi.yaml` 注释标「C-09 已废弃」并触发前端按「暂不可用」文案渲染（属前端与契约回写项）。
- [`trusted` 改由信用分派生，与 TRACE 原来的动态授予/撤销不再是同一信号] → 明确以 `packages/shared/src/credit.ts` 的 ≥85 档为唯一口径，PROD 与前端不各写一套；派生值写进响应前不做二次加工，避免「PROD 自造放心标识」的误读。
- [幂等账本依赖 Redis，Redis 不可用时上架写路径整体不可用] → 幂等失败按 `5002` 返回（可重试语义，不落半条数据）；不降级为「跳过幂等」——跳过等于允许重复上架。
- [跨月归并的深页要读两张表且每表取 `page*pageSize` 行] → 固定回看 2 张月表、从库读、`pageSize` 由 `ApiConventions` 夹紧到 100；P95 预算按 `services/prod/docs/README.md` 的接口上限控制，专值在提测阶段回填 `test-plan.md`。
- [存证失败阻断状态迁移，Redis 抖动时审核/下架不可用] → 链尾写与业务行同临界区 + `5002` 可重试；C-12 废弃后没有 MQ 退避兜底，故错误码必须保持「可重试」语义，不伪装成业务失败。
- [stub 源集构建出的产物可能被当成联调证据] → 桩只覆盖 CRED/AICORE 两个端口，验收结论里必须写明构建 profile 与「未联调」字样，禁止用 stub 跑验收用例（`IT-12` 反向断言）。
- [`supplier_binding` 由运维种子提供，漏登记会让供应商「突然不能上架」] → 种子脚本纳入发布清单（阶段 9 校验行数），无绑定时错误码固定为 `2002` 且日志带上 `accountId`（不打印 `supplier_id` 之外的敏感信息），便于值班 5 分钟内定位。
- [秒杀 Redis 闸门与 DB 账本短暂不一致] → DB 为权威：`version` 冲突先有限次重读重算，仍失败（或 `sold + qty > stock`）即回补 Redis（`INCR` 库存、`DEL` 一人一单键）并返回 `3007`；`remainingStock` 取 DB 的 `stock - sold`；Redis 丢键时以 `stock - sold` 重新预热并 P1 告警。
- [`PROD_DEP_STUB` 的语义停在构建/启动层，运维直接设它不会切桩] → 启动日志打印当前依赖实现来源（真实/桩）与激活 profile；E-18 回写时把「`-Pstub` + `spring.profiles.active=stub`」的等价命令写清楚。
- [月表按月增长，新月份没有表就写失败] → Flyway 迁移预建未来 13 个月表；运行期命中缺表快速失败并告警，**不做运行期自动 DDL**（自动建表会把权限与可审计性一起丢掉）。
- [活动价与商品价双源，容易被读成「平台改价」] → `seckillPrice` 只出现在活动视图，`item.price` 不被任何秒杀路径改写（R-08 不代定价）。
- [分页排序参数若拼进 SQL 会有注入面] → 排序维度走 `domain` 枚举白名单，`sortBy`/`sortOrder` 非法值直接 `1003`，SQL 只拼接白名单常量（`SEC-06` 的断言对象）。

## Migration Plan

**阶段 0 · 文档前置（先改文档，再改代码；本节列出的事项由对应 artifact 作者执行，本设计不改它们）**

1. `er.md`：`inquiry` 的 `status`/`responded_at` 已由 er.md 组回写（本设计按「列已补」写）；仍需补 **第 6 张表 `supplier_binding`**（§2 实体清单 / §5.2 分片矩阵「不分片」/ §6.7 数据字典 / §7.7 表设计说明书），并把 §6.4 秒杀键统一为 `prod:seckill:*`（已完成的部分以 er.md 现文为准）；`services/prod/docs/README.md` §5 的表数同步为 6。
2. `test-plan.md`：operation/path 计数回写为 16/13，§6.1 映射补 `POST …/review`、`GET /prod/inquiries` 与秒杀 3 个 operation；`UT-C05` 的 `503+5002` 按 R3 改 `504`；§6.2 表映射 3→6；**登记作废用例**：`UT-A14`/`IT-10`（C-12 废弃）、`UT-A06`/`UT-A07`/`UT-B07` 的 SUPPLIER 分支（C-09 废弃）。
3. `specs/prod-service/spec.md`：**已按 C-09/C-12 回写完毕**（实测 10 Requirement / 35 Scenario；出向只有 CRED + AICORE；无「强制下架事件消费」Requirement）——本阶段不再改 spec，只核对 `proposal.md` 的对应段落（TRACE/MQ 两处）与 spec 是否同步。
4. `services/prod/docs/design.md` 的过期表述同批回写：operation 计数（11→16）、「驳回路径不存在」按 R7 改为「`REJECT → DRAFT`，理由复用 `delist_reason`」、「`Idempotency-Key` 未声明」按契约实况改为「已声明并被 `POST /prod/items` 引用」、TRACE 客户端与 MQ 消费者相关章节标注「随 C-09/C-12 废弃」。
5. `docs/联调口径/` 回写（收尾任务）：E-17/P-16 的端口变量名与目标端口按 R2 更正为 `SERVER_PORT`/`8086`；E-18 补「等价 `-Pstub` + `spring.profiles.active=stub`」；E-19~E-22 的 TRACE/MQ 行标注「随 C-09/C-12 废弃不适用」；C-08 的刷新时刻填 `02:00`。

**阶段 1 · 模块装配与七包骨架**：补 `pom.xml` 依赖（D1）+ `stub` profile 源集；建 7 个顶层包与 `pojo` 四子包、每包 `package-info.java`；保留 `ProdApplication` 与 `/health` **路径**，但返回体改为 `Envelope<HealthView>`（`pojo/vo/HealthView`）——现行裸 `Map`/`String` 返回会被 G-14 判红（最内层类型不以 `View` 结尾），这是骨架阶段就要过的一道门。门禁：`node scripts/check-java-layering.mjs --service prod` 退出码 0。

**阶段 2 · 表与持久化**：Flyway 迁移 **6 张表**（`item`、`favorite_YYYYMM` 预建 13 个月、`inquiry` 含 `status`/`responded_at`、`seckill_activity`、`seckill_sku`、`supplier_binding`）+ `supplier_binding` 的种子脚本；`ProdDaoSupport` 装配 `SqlSessionFactory` 与月表拦截器；**6 个 Mapper**（`ItemMapper`、`FavoriteMapper`（带 `@ShardingKey`）、`InquiryMapper`、`SeckillActivityMapper`、`SeckillSkuMapper`、`SupplierBindingMapper`）。门禁：`mvn -pl services/prod -am test` 的 Mapper/结构测试（含 `UT-B04` 声明一致性）。

**阶段 3 · 横切、发号与出向端口接口（读接口的前置）**：`GlobalExceptionHandler`（`ErrorResponse` + `TraceId`、`ISE→1003`、`IdempotencyException→400/409`）、`IdempotencyExecutor`/`RedisIdempotencyStore`、`HashChainService` 与链尾适配、`ProdIdGenerator`/`WorkerIdRegistry` 续租、`ProdProperties`/`ProdConfiguration`、`SupplierBindingResolver`，以及 **`CreditReadPort`/`AiReviewPort` 两个端口接口 + `config/` 装配**——**只放接口与装配，真实客户端实现落阶段 7**（与 tasks 的组序一致：10.1/10.2 属组 10）。**顺序理由**：阶段 4 的 `creditScore` 与 `supplierProfile` 依赖的是这两个端口的**接口**，接口与装配不先落地，读接口只能先写死依赖再返工。组 6/9 的读接口测试一律用测试假件（`FakeCreditReadPort` / `FakeAiReviewPort`），**不依赖真实客户端**。门禁：E 组 UT（`UT-E01`~`UT-E06`）+ 端口装配的结构测试。

**阶段 4 · 读接口**（前置：`CreditReadPort`/`AiReviewPort` 的接口与装配已在阶段 3 落地，本阶段不新建端口）：`GET /prod/items`、`/mine`、`/{itemId}`、`/suppliers/{supplierId}`、`POST /prod/assist`、`GET /prod/items/recommended`（含快照与冷启动）。门禁：D 组 UT + `IT-02`/`IT-03`/`IT-05`。

**阶段 5 · 写接口与状态机**：`POST /prod/items`（归属解析 + 幂等 + 校验 + 3003/1002/2002）、`POST …/review`（APPROVE/REJECT）、`POST …/delist`，三处接存证。门禁：A 组 UT（含作废登记后的有效集合）+ `IT-01`/`IT-04`。

**阶段 6 · 收藏与询价**：月表写入/跨月去重/跨月归并列表、询价创建与收件箱（收件箱用 `SupplierBindingResolver`）。门禁：B 组 + C 组 UT、`IT-06`/`IT-07`/`IT-08`/`IT-09`。

**阶段 7 · 真实客户端、桩源集与出向验收**：先落 CRED / AICORE 两个**真实客户端实现与降级逻辑**（tasks 组 10 的 10.1/10.2），再补 `src/stub/java/**` 的 `@Profile("stub")` 桩与 profile 装配，并核对 `ProdProperties` 的 CRED/AICORE 绑定。门禁：`IT-11`/`IT-12` + E 组余项。

**阶段 8 · 秒杀**：两表读写、Redis 预热与 Lua 闸门、DB 乐观锁对账与回补、凭证签发。门禁：`test-plan.md` 阶段 0 回写后的秒杀用例。

**阶段 9 · 收尾**：全量 `mvn -q -pl services/prod -am test` 绿、覆盖率 ≥80%（核心域 ≥90%）、分层门禁 0、`check-contract-drift.mjs` 退出码 0；`services/prod/.env.example` 只保留 `SERVER_PORT` / `PROD_CRED_*` / `PROD_AICORE_*` / `PROD_DEP_STUB`（补 `PROD_DEP_STUB` 一行）；校验 `supplier_binding` 种子已灌入；阶段 0 的回写项逐条销账。

**回滚策略**：`services/prod` 尚未上线，回滚以「代码回退 + Flyway 只前向（只加表/加列、不删列）」为主，DDL 保持向后兼容以便任一阶段单独回滚；`seckill_activity`/`seckill_sku`/`supplier_binding` 与 `inquiry` 新列留空不影响其余 operation；网关 `P-16` 路由在阶段 9 之后才启用，回滚只需撤路由（前端继续走 mock/E-16 通道），不涉及数据回滚。

## Open Questions

1. **`supplier_binding` 的绑定登记来源与维护责任**：本变更是「运维/初始化种子」提供绑定行，缺口是「谁在什么流程里创建第一条绑定」。**延后到后续供应商入驻流程变更**，由产品 + 运营 + 架构共同裁决（候选：运营后台录入 / TRACE 恢复后的入驻回调 / 两者并存）。本变更不新增绑定 operation，也不影响 16 个 operation 的任务拆分。
2. **秒杀回补口径（P-30）与凭证 TTL**：`er.md` §5.7 已把「TRADE 关单 → PROD 回补」登记为 P-30（事件驱动 / 内部 HTTP 同步 / 对账补偿三条候选），并把 `seckillVoucher` TTL 记为 ★15 分钟。**延后到 P-30 定档时**，由 PROD 会话 + TRADE 会话裁决、用户拍板后回写 C-16 与 `er.md` §5.7；本变更只做扣减与签发，回补/核销不在任务拆分内。
3. **跨月收藏列表的 P95 专值与压测标定**：本设计已定「回看 2 张月表 + 从库读」的结构性口径，具体 P95 数值需要压测样本。**延后到提测阶段**，由测试会话在 `test-plan.md` 的 §4 `IT-09` 回填；即便数值超预算，替代方案是「只查当月 + 前端分月入口」，属口径调整而非结构重做。