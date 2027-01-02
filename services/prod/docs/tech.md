# 商品服务（PROD）技术文档

> 本文回答「PROD 的代码怎么分层、主链路怎么走、机制怎么复用、运维怎么排障、债在哪里」。
> 事实层（契约字段、表结构、端口与变量清单、基线数字）一律不复制，只给引用位置。
> 写作基线：`git HEAD` = `85dbfa3`（未计入工作区未提交文件；在途实现的处理见 §14.3）。

## 1. 文档元信息

| 项 | 取值 |
|---|---|
| 服务码 | `prod`（商品服务） |
| 文档路径 | `services/prod/docs/tech.md` |
| 文档类型 | 有库 Java 服务（Spring Boot 单进程，端口 8086） |
| 骨架口径 | `docs/standards/14-服务技术文档规范.md` §二 / §3.1：14 章 + 附录全章齐备，**无裁剪章** |
| 交付状态基线 | 契约 `paths:` 下已交付 16 条 operation、未交付 2 条，逐条见 §7.2 / §7.4；契约规模与版本以 `openapi.yaml` 为准 |
| 最近核对 commit | `85dbfa3`（写作时 `git HEAD`） |

### 1.1 唯一出处表（六行，固定）

| 事实类别 | 唯一出处 |
|---|---|
| 契约 | `services/prod/docs/openapi.yaml` |
| 库表 | `services/prod/docs/er.md` |
| 服务定位与边界 | 同服务 `README.md` |
| 端口与环境变量 | `docs/联调口径/env.md` |
| 基线数字 | `BASELINE.md` |
| 跨服务字段口径 | `docs/联调口径/contract.md` |

正文与这张表是**单向依赖**：正文只引用表内出处，不反向定义事实。表内数字与正文冲突时，改本文，不改契约与库表。

### 1.2 裁剪与章内约定

- **裁剪**：本服务持有关系库且为 Java 进程，不适用 §三 的无库网关裁剪与 Python 分层替换，14 章 + 附录全章齐备，文档元信息章因此**没有被裁剪章节需要汇总**。
- **第 5、8 章的边界**：只写领域概念、状态、不变量与存储结论；实体字段、列类型、表 DDL 一律指向 `er.md`，接口字段与 schema 指向 `openapi.yaml`。
- **接口引用格式**：operation 一律写作「方法 + 空格 + 路径」连写（如 `POST /prod/items`），便于门禁按 `paths` 解析；服务端间端点不在公开 `paths` 内，写作「方法 X、路径 `/prod/internal/...`」的分离形式，避免被误当作公开 operation。
- **时间与金额口径**：库内时间按 UTC 存储、对外展示按 Asia/Shanghai；金额存定点数、API 输出字符串小数（防浮点误差）。两条均为 `er.md` §6 的通用约定，本服务不另立口径。
- **不写什么**：不写契约版本号、不写 operation 总数、不写测试用例数、不抄表结构与字段类型、不描述不存在的监控面板、不给未实测的性能数字。

## 2. 服务定位与边界

### 2.1 一句话定位

PROD 是**商品域的权威写入方与选品读模型**：承接供应商上架受理与平台审核、组织跨行业选品广场与商品透明详情、维护收藏/询价/秒杀活动，并把「信用」这类他域权威数据**只读聚合**进商品视图。

对应产品模块为 PRD T 组 T1 选品广场（T-02 上架审核 / T-03 检索 / T-04 透明详情 / T-21 采购决策辅助），里程碑 M2；功能口径回指同服务 `README.md`。

### 2.2 负责什么

| 能力 | 本服务的职责 | 主要落点 |
|---|---|---|
| 上架受理 | 校验（批号格式、报告有效期）、幂等去重、发号、落 `item`（`DRAFT → REVIEWING`） | `application/item/ItemSubmitFlow` |
| 审核与下架 | 平台角色审核（通过 → `LISTED`，驳回 → `DRAFT`）、主动下架留痕、哈希链存证 | `application/review/ItemReviewFlow`、`ItemDelistFlow` |
| 选品检索 | 仅 `LISTED` 商品的分类/信用/价格/关键词筛选与白名单排序，MySQL 近似检索 | `application/market/MarketSearchQuery` |
| 透明详情 | `item` + 供应商画像聚合；资质临期风险提示；`trusted` 由信用分派生 | `application/item/ItemDetailQuery`、`supplier/SupplierProfileQuery` |
| 采购决策辅助 | 候选收敛（信用门槛）、`insufficient` 提示、非竞价排序 | `application/assist/AssistQuery` |
| 收藏 | 按月分表写入、同月唯一去重、跨月列表归并 | `application/favorite/FavoriteFlow`、`FavoriteListQuery` |
| 询价 | 询价单落 `inquiry`、供应商收件箱（`PENDING → RESPONDED` 状态位） | `application/inquiry/InquiryFlow`、`InquiryInboxQuery` |
| 秒杀 | 会场与详情（状态由时间派生）、Redis 闸门扣减、活动账本对账、一次性凭证签发 | `application/seckill/*` |
| 供应商归属 | `account_id → supplier_id` 绑定登记与解析（唯一解析链） | `application/support/SupplierBindingResolver` |

### 2.3 明确不负责什么

| 不负责 | 归属 | 本服务的处理 |
|---|---|---|
| 信用分、红黑榜、信用构成、履约率的计算与判定 | **CRED**（唯一权威） | 只经内部接口只读引用，不落副本表、不做本地评分；`trusted` 仅由 `creditScore ≥ 85` 派生 |
| 评价的写入与评价聚合的持久化 | **TRADE**（评价写归交易域） | 商品详情的评价区是**只读聚合**；本域不建评价表 |
| 订单、支付、担保交易、退款 | **TRADE** | 秒杀只签发一次性凭证并扣活动账本，`orderId` 恒为空，不代建订单 |
| 供应商入驻与资质核定、批次存在性校验 | 原 TRACE，**已随 `C-09` 裁剪** | 不再建 TRACE 客户端；`batch_id` 只保留存量值、不做存在性校验 |
| 强制下架事件的产生与消费 | 平台事件；`C-12` 已废弃 | 无 MQ 监听、无写 `FORCE_DELISTED` 的路径；该枚举值只为库表约束与存量数据可读而保留 |
| 图片/检测报告的存储与视觉审核实现 | **AICORE**、OSS 直传 | 本服务只存对象键，异步提交视觉审核，失败不阻断受理 |
| 投诉受理 | 投诉/工单域（D-02） | 详情页只给风险提示与入口，不承接工单 |
| 竞价广告、隐性扣费、包赚承诺 | 平台红线禁止 | 排序非竞价、无广告位（P-01）；只撮合不代下单不代定价（R-08）；强监管品类仅信息撮合（R-09） |

### 2.4 上下游与红线

- **上游**：gateway（唯一入口，负责鉴权、`X-User-*` 与 traceId 注入、`/api/v1/prod/**` 转发）。直连 8086 只发生在服务端间通道。
- **下游**：MySQL（共享主库 `prod` schema）、Redis（幂等槽位、快照、秒杀结构、存证链尾）、CRED（信用只读）、AICORE（异步视觉审核）。评价只读通道对接 TRADE，属未交付项（§7.4）。
- **数据分级（R-03）**：商品与评价内容对外按数据分级授权口径输出——商品只暴露目录级字段并仅存 OSS 对象键；评价内容由 TRADE 脱敏后给出（买家名掩码），PROD 不落买家身份明文、不做二次拼装。**信用判定不在本服务**：本服务只展示 CRED 返回的分数与派生标识，争议以 CRED 为准。
- **平台红线落地**：`R-08` 轻资产（不代下单/不代定价/无包赚）、`R-09` 强监管品类仅信息撮合、`P-01` 排序非竞价、无广告位与隐性扣费。

## 3. 架构总览

### 3.1 形状

```
小程序 / PC / 管理端
        │ HTTPS
        ▼
   gateway（鉴权、traceId 注入、/api/v1/prod/** 转发）
        │
        ▼
prod —— Spring Boot 单进程（:8086）
┌──────────────────────────────────────────────────────────────────────┐
│ controller/        REST 端点 + GlobalExceptionHandler（唯一错误出口） │
│      │                                                               │
│      ▼                                                               │
│ application/       *Flow / *Query / *Rules：编排、事务边界、幂等      │
│      │                   │                        │                  │
│      ▼                   ▼                        ▼                  │
│ domain/            application/port/         infrastructure/         │
│ 状态机、枚举、     CreditReadPort 等端口     client / evidence /     │
│ 业务异常           （实现由 config 注入）    idgen / web             │
│      │                                           │                  │
│      ▼                                           │                  │
│ repository/         MyBatis 注解式 Mapper（手写工厂，无 mybatis-spring）
└──────┼───────────────────────────────────────────┼──────────────────┘
       ▼                                           ▼
 MySQL（prod schema，7 张逻辑表）            Redis（幂等/快照/秒杀/链尾）
                                                   │
                                     CRED（信用只读）· AICORE（异步图像审核）
```

一段话概括：PROD 是**模块化单体**——一个 Spring Boot 进程、六包分层 + `config/` + `pojo/` 四子包；读走 MyBatis 注解式 Mapper，写用例自己开 `SqlSession` 并显式提交；跨服务只通过 `application/port` 的端口出向，实现按 profile 在 `config/` 注入；热点（秒杀库存、推荐快照、幂等槽位、存证链尾）压在 Redis，库层只做最终对账。

### 3.2 关键组件清单

| 组件 | 位置 | 说明 |
|---|---|---|
| Web 入口 | `controller/` | 公开端点按 tag 分组；`HealthController` 提供 `/health`，返回统一信封而非 actuator 探针 |
| 错误出口 | `controller/GlobalExceptionHandler` | 全服务唯一：HTTP 状态 + 业务码双轨，响应体经公共层 `ErrorResponse` 构造 |
| 内部守卫 | `infrastructure/web/InternalTokenFilter` | 只守 `/prod/internal/**`，`X-Internal-Token` fail-closed（401 + 2001） |
| 用例层 | `application/{item,market,review,favorite,inquiry,assist,recommend,seckill,supplier}/` | 一次业务动作一个编排类；事务、幂等、发号调用都在这一层 |
| 领域层 | `domain/` | `ItemStatus` 五值枚举、`ItemStatusMachine` 迁移表、`ReviewAction`、`ProdBusinessException`；无框架注解 |
| 端口层 | `application/port/` | `CreditReadPort`、`AiReviewPort`、`ItemEvidencePort` 等，屏蔽具体 HTTP 客户端 |
| 持久化 | `repository/` | 注解式 Mapper + `ProdDaoSupport` 手写 `SqlSessionFactory`（不引 `mybatis-spring`、不建 `@MapperScan`） |
| 出向客户端 | `infrastructure/client/` | `CredClient`、`AicoreClient`、`ClientHeaders`；真实实现 `@Profile("!stub")`，桩在 `src/stub/java` |
| 存证 | `infrastructure/evidence/` | `ItemEvidenceRecorder` 拼行、`HashChainService`（公共层）算链、`RedisEvidenceTailStore` 存链尾 |
| 发号 | `infrastructure/idgen/ProdIdGenerator` | 雪花/号段一号源，前缀在应用层拼；workerId 租约 + 30s 续租 |
| 定时任务 | `application/recommend/RecommendSnapshotTask`、`RecommendStartupWarmup`、`seckill/SeckillStatusCalibrationTask` | 每日 02:00（Asia/Shanghai）生成推荐快照；启动时两版快照皆缺则预热今日快照（N-01）；秒杀余量对账 |
| 装配点 | `config/` | `ProdConfiguration`（幂等/Redis/存证）、`ShardingConfiguration`（月表/工厂/发号）、`OutboundClientConfiguration`（出向端口） |

**刻意没有的东西**：没有消息队列（`C-12` 废弃）、没有检索引擎（ES 待量级阈值触发后另立变更）、没有指标组件（§12 登记为缺口）、没有熔断器框架（依赖超时直接翻译 504 + 5002）。

## 4. 代码结构与分层

### 4.1 六包骨架的实际落点

分层规则唯一来源是 07 号规范（`docs/agent-sdlc-standard/docs/07-微服务工程目录分层规范.md`，G-01…G-18），本节只写「落在哪、偏差在哪」，不复制规则条文。

| 层（物理包） | 放什么（本服务实际） | 不放什么 | 相关规则号 |
|---|---|---|---|
| `controller/`（含 `support/`） | `@RestController` 端点、`GlobalExceptionHandler`、`support/*ViewMapper`、`support/AccountHeader` | SQL、事务边界、`domain`/`bo`/`entity` 出现在 public 返回值 | G-03 / G-04 / G-09 / G-14 |
| `application/`（含 `port/`、`support/`） | 编排类 `*Flow`/`*Query`、规则类 `FavoriteRules`/`InquiryRules`、`port/*` 端口、`support/` 的解析器与工具 | Web 类型、具体 Mapper 的越层调用、`new` 端口实现 | G-05 |
| `domain/` | `ItemStatus`、`ItemStatusMachine`、`ReviewAction`、`support/ProdBusinessException` | 任何 Spring/MyBatis/Servlet 注解、IO 与事务、与契约 schema 同名的类型 | G-06 |
| `pojo/bo` `pojo/dto` `pojo/entity` `pojo/vo` | 应用结果 / 入参 / 行载体 / 响应视图四子包 | 业务方法、反向 import、把 `entity` 当响应 | G-08 / G-14 / G-18 |
| `infrastructure/` | `client/`（出向）、`evidence/`（链尾）、`idgen/`（发号）、`web/`（traceId、内部 Token 过滤器） | 业务判断、错误码出口、硬编码地址与密钥 | G-04 / G-15 |
| `repository/` | 注解式 Mapper、`ProdDaoSupport`（工厂装配点） | 业务规则、跨表事务编排、返回 `*View` | G-18 |
| `config/`（第七个物理包） | 三处装配：横切（幂等/Redis/存证）、数据接入（月表/工厂/发号）、出向端口 | 业务规则、静态工具 | G-05 / G-15 |

### 4.2 依赖方向与跨边界约束

- **单向**：`controller → application → domain / port`；`infrastructure` 实现 `port`，被 `config` 注入；`repository` 只被用例层调用。`domain` 与 `application` 都不 import `controller`、`infrastructure`。
- **返回值边界**：controller 的 public 方法只返回 `Envelope<*View>` 或 `Envelope<PageResult<*View>>`；`bo` 与 `entity` 在 controller 内即被 `*ViewMapper` 转成视图。主键一律转字符串（`item_` / `fav_` / `inq_` / `act_` / `skv_` / `sku_` 前缀），避免前端大数精度问题。
- **端口边界**：出向能力只以端口形式进入用例层——`CreditReadPort`（信用读）、`AiReviewPort`（视觉审核提交）、`ItemEvidencePort`（留痕）。实现类带 `@Profile("!stub")`，桩类带 `@Profile("stub")`，两边互斥；服务代码不读环境变量选实现（`PROD_DEP_STUB` 只在构建/启动层翻译 profile）。
- **数据访问边界**：不使用 `@Transactional`、不引 `mybatis-spring`。每个用例自己 `openSession()` + 显式 `commit()`，用 try-with-resources 保证异常路径关闭即回滚（详见 §8.4）。

### 4.3 与 `design.md` 的偏差（照实登记）

| 偏差 | `design.md` 的说法 | 代码现状 | 影响 |
|---|---|---|---|
| 规则类位置 | `domain/` 放 `FavoriteRules` / `InquiryRules` | 实际在 `application/favorite/`、`application/inquiry/` | 规则只被同层用例调用、无独立状态，落 application 不破坏依赖方向；若将来需要跨用例复用再上移 |
| 配置类数量 | 1 个 `ProdConfiguration` | 3 个装配点（横切 / 数据接入 / 出向） | 关注点隔离更清楚，注入点仍唯一 |
| 数据表规模 | 设计稿成文时按更少的表描述 | 现为 7 张逻辑表（含 `sku` 与秒杀两表） | 以 `er.md` 为准，本文不复制表结构 |
| 契约规模 | 设计稿成文时的 operation 快照 | 契约已扩到含秒杀三条与两条子资源读 | 本文按当前 `paths:` 逐条标注交付状态，不记总数 |

### 4.4 怎么验证分层没破

```bash
node scripts/check-java-layering.mjs --service prod
```

预期：退出码 0，输出 `violations=0`（G-01…G-18 全覆盖；豁免与基线条目应为空，若有新增即评审）。

## 5. 领域模型

本章只写概念、状态与不变量，实体字段与列约束见 `er.md` §6 / §7。

### 5.1 核心概念

| 概念 | 落地 | 说明 |
|---|---|---|
| 商品 Item | `item` 表 + `domain/ItemStatus` | 目录主数据，承载状态机与审核/下架留痕；不物理删除 |
| 规格 SKU | `sku` 表 + `SkuMapper`（迁移在途，见 §14.3） | 商品按规格拆行，是**普通库存账本**；`item.price` 收窄为起售价 |
| 收藏 Favorite | `favorite_YYYYMM` 月表 | 商品/供应商多态引用，只增流水 |
| 询价 Inquiry | `inquiry` 表 | 工作单，只有「未回应 / 已回应」两个状态位 |
| 秒杀活动 | `seckill_activity` + `seckill_sku` | 活动主数据 + **活动库存独立账本**；状态由时间派生 |
| 供应商绑定 | `supplier_binding` | 账户 → 供应商多对一映射，是归属解析的唯一落点 |

### 5.2 商品状态机（五条边）

```
DRAFT ──上架受理──▶ REVIEWING ──审核通过──▶ LISTED ──主动下架──▶ DELISTED
                       │                      ▲                    │
                       └──审核驳回──▶ DRAFT    └────重新上架────────┘

FORCE_DELISTED：只保留枚举值与库表约束，无任何入边/出边（C-12 已废弃）
```

- 迁移表是唯一判定处：`ItemStatusMachine.allowedTargets/transit`，非法迁移与「目标等于当前」一律 `3007`。
- 审核驳回**不新增终态**：退回 `DRAFT`，驳回理由复用 `delist_reason` 列，可按商品号追溯；审核时间与审核人回填 `reviewed_at` / `reviewed_by`。
- 审核是平台动作：`X-User-Role` 必须是 `OPERATOR` / `REGULATOR`，且账户不得命中 `supplier_binding`（供应商不得自审/审他人），否则 `403 + 2002`。

### 5.3 不变量

| # | 不变量 | 强制点 | 破了会怎样 |
|---|---|---|---|
| 1 | `item.price` 恒等于该商品最便宜 SKU 的 `price`（起售价） | `er.md` §3 的单写路径约定；规格读路径落地后生效（§14.3） | 出现两套价格口径，详情与列表不一致 |
| 2 | 普通库存 `sku.stock` 与活动库存 `seckill_sku.stock` 是两套互不占用的账 | 秒杀链路只扣活动账本 | 秒杀售罄会误伤商品页可见性与正常售卖 |
| 3 | 同月同账户同目标只能有一条收藏 | `uk_account_target` 唯一索引 | 重复收藏 → `3007`；跨月重复由应用层「当月 + 上月」两次单表查询兜住 |
| 4 | `favorite` 主键只在单张月表内唯一 | 发号取全局唯一号源再拼 `fav_` 前缀 | 跨月出现重复收藏号，凭据失效 |
| 5 | 只有 `status=ACTIVE` 的绑定算有效绑定 | `SupplierBindingResolver`；`DISABLED` 与查无同义 | 解绑账户仍能上架/查单，越权 |
| 6 | 一人一单、限购在 Redis 原子判定，Redis 不可用即拒绝 | 秒杀 Lua 闸门 | 降级成「无限购」会超卖 |
| 7 | 上架幂等键 24h 内同键返回首次商品号 | `IdempotencyExecutor` + `prod:item:create:{key}` | 重放造重单 |
| 8 | 写后立即读走主库 | 收藏后查列表、上架后查状态 | 主从延迟导致「刚提交看不到」 |

### 5.4 其余状态

- **询价**：`PENDING → RESPONDED`，只有供应商应答才迁移并回填 `responded_at`；采购方不可改，无已读/撤回中间态。
- **秒杀**：`UPCOMING → ONGOING → ENDED`，由 `start_at` / `end_at` 与服务端时间派生，无改状态接口；仅 `ONGOING` 可下单，`ENDED` 仍可查详情。
- **绑定**：`ACTIVE ⇄ DISABLED`，解绑置状态不删行。

## 6. 关键链路

每条链路给「步骤 → 失败分支」。事务边界统一为「一个用例一个 `SqlSession`」，跨 Redis/MySQL 的步骤不承诺原子，按 §6.6 的口径处理。

### 6.1 上架受理（`POST /prod/items`）

1. 控制器取 `X-User-Id` 与 `Idempotency-Key`，交给 `ItemSubmitFlow`。
2. 归属解析：`SupplierBindingResolver` 用账户号查 `supplier_binding`；查无 → `422 + 3005`；`DISABLED`/无绑定 → `403 + 2002`；请求体里的 `supplierId` 只做一致性自检，不一致同样 2002。解析出的 `supplierId` 是幂等 scene 与落库值的唯一来源。
3. 幂等包裹：槽位键 `prod:item:create:{客户端键}`、scene `prod:item:create:{supplierId}`、TTL 24h；同键重放直接回放首次 `itemId`，不新增行；缺键 → `1001`；同键跨场景 → `409 + 3008`。
4. 校验链：批号格式（`b_` + 8 位日期 + 序号）非法 → `1002`；`report_keys` 中 `expiredAt` 已过期 → `3003`；必填/长度/价格格式 → `1002`。全部校验在 insert 之前完成，失败不落库。
5. 状态机 `DRAFT → REVIEWING`、发号（`item_` + 雪花）、`insert`、`commit`，返回 `itemId` + `status=REVIEWING`。
6. 图片审核异步提交：拿到 `AiReviewPort` 才提交视觉审核，任务号落 Redis；**提交失败只记 WARN、转人工复核，不阻断已受理结果**。

### 6.2 审核与下架（`POST /prod/items/{itemId}/review`、`POST /prod/items/{itemId}/delist`）

1. 角色与归属前置：审核要求平台角色；下架要求商品属于本账户解析出的供应商。
2. `ItemIdText.parse` 严格解析 `item_<雪花>`，形态非法与查无同码 `404 + 3006`。
3. 状态机判定：`APPROVE` 走 `REVIEWING → LISTED`，`REJECT` 走 `REVIEWING → DRAFT` 并写入驳回理由；下架走 `LISTED → DELISTED`。非法/重复 → `3007`。
4. 更新用条件更新（`affected == 1` 才继续），并发下第二个请求自然落 3007。
5. 留痕：在提交前把 `item_id|status|reviewed_at|reviewed_by|delisted_at|delist_reason` 拼行，经 `HashChainService` 续链、链尾写 Redis；**留痕与业务更新在同一 `SqlSession` 临界区**，提交前完成 append。
6. 链尾不可用时按基础设施异常记录（ERROR），不把已生效的审核结果回滚成 500——留痕缺口由 §12 的排障路径兜。

### 6.3 选品检索与详情聚合（`GET /prod/items`、`GET /prod/items/{itemId}`、`GET /prod/suppliers/{supplierId}`）

1. 检索只取 `status=LISTED`，分类精确匹配，价格区间按定点数比较（不按字符串字典序），`pageSize` 由公共层夹紧（上限 100），`page` 缺省 1；排序只按白名单维度单键，同值按 `itemId` 升序稳定。
2. 信用是按需聚合：候选页对每个 `supplier_id` 查一次 CRED（页内按 `supplier_id` 去重缓存），`creditMin` 用它过滤；**CRED 明确 404（无记录）降级为 `0.0` 且 `trusted=false`，依赖超时/熔断则上抛 `504 + 5002`**——「没有信用分」和「读不到信用」是两件事。
3. 详情聚合 `item` + 供应商画像（信用、红黑榜、商品数），并给资质临期风险提示；不返回半成品页：信用维度缺失按 200 降级、通道失败按 504。
4. 检索不依赖检索引擎：`item` 既有索引承担 MySQL 近似检索，量级阈值（单表 2000 万行 / 20GB）触发后另立变更。
5. 距离参数（`lng`/`lat`/`distanceKm`）是契约既有入参，但本服务无供应商坐标数据源，**只接受不参与筛选**，契约也不允许返回距离字段——不存在「静默改排序」的路径（已知缺口见 §14.2）。

### 6.4 收藏写入与跨月列表（`POST /prod/favorites`、`GET /prod/favorites`）

1. 写入：校验目标存在与可收藏 → 发号（全局唯一 + `fav_` 前缀）→ `FavoriteMapper.insert`，SQL 写裸表名 `favorite`，由公共层月表拦截器按 `createdAt` 的 **UTC 月份**改写为 `favorite_YYYYMM`。
2. 同月重复：`uk_account_target` 拒绝（0 行）→ `3007`；跨月重复：写入前对「当月 + 上月」各做一次单表查询做应用层去重。
3. 路由缺参：`@ShardingKey(accountIdField, createdAtField)` 声明的方法必须带 `createdAt`；漏带时拦截器抛 `IllegalStateException`，由 `GlobalExceptionHandler` 显式翻 `400 + 1003`，**不得落 500**。
4. 列表：跨月不生成 UNION，按「应用层按月窗口循环 + 每轮单表查询」归并分页与 `total`；收藏后立即查列表走主库。
5. 物理表名只含月份（`favorite_YYYYMM`），不含账户段；`account_id` 只用于鉴权与索引剪枝。

### 6.5 秒杀下单（`POST /prod/seckill/activities/{actId}/order`）

1. 参数与活动：`quantity` 非正整数 → `1002`；活动查无 → `404 + 3006`；派生状态非 `ONGOING` → `3007`。
2. 活动账本：读 `seckill_sku` 行，余量不足 → `3007`；**只扣活动账本，不动 `sku.stock`**。
3. Redis 闸门：预热键 `prod:seckill:stock:{actId}:{spec}`，单次 Lua 完成「一人一单 + 限购 + 扣减」；Redis 不可用 → `504 + 5002`，不降级为无限购。
4. DB 对账：`UPDATE ... SET sold = sold + ?, version = version + 1 WHERE ... AND version = ? AND sold + ? <= stock`，冲突有限次重读重算；仍失败则回补 Redis（`INCR` 库存 + `DEL` 一人一单键）并返回 `3007`。
5. 凭证：`skv_` + 全局号，Hash 落 `prod:seckill:voucher:{voucher}`，TTL 按 `er.md` §5.7 的初值（待最终标定）；核销由 TRADE 调本服务的内部端点完成。

### 6.6 失败与降级的统一口径

| 场景 | 行为 |
|---|---|
| 业务规则拒绝 | `3003` / `3005` / `3007` → `422`；越权 `2002` → `403`；不存在 `3006` → `404` |
| 参数/路由非法 | `1001` → 400，`1002` → 400，`1003` → 400（含月表路由缺 `created_at`） |
| 依赖读失败 | 超时/连接失败/信封不合法 → `504 + 5002`，不返回半成品页 |
| 降级型依赖（信用无记录、AICORE 提交、推荐快照生成） | 按业务语义降级并记日志；**降级不等于返回伪造数据** |
| 存证链尾不可用 | 记 ERROR，不静默吞掉，也不回滚已生效的业务结果 |

## 7. 接口契约

### 7.1 契约口径

- **唯一来源**：`services/prod/docs/openapi.yaml`（唯一可手改源）。本文只给 operation 台账与交付状态，字段、示例、错误码定义不在本文复述；公共结构 `$ref` 到 `services/_common/openapi.yaml`，本服务不内联公共定义。
- **规模口径**：本文不记 operation 总数与契约版本号——它们以契约文件为准；本文只给「已交付 / 未交付」的差额结论并逐条列名。
- **服务端间面**：另有 3 条进向内部端点写在契约的 `x-external-interfaces` 附录里，**不进公开 `paths`、不计入公开 operation**，统一被 `InternalTokenFilter` 以 `X-Internal-Token` fail-closed 守卫（§9.6）。

### 7.2 已交付 operation 台账（逐条）

| # | tag | operation | 交付状态 | 落点 / 备注 |
|---|---|---|---|---|
| 1 | item | `POST /prod/items` | 已交付 | `ItemSubmitFlow`；幂等 24h，重复提交回放原商品号 |
| 2 | market | `GET /prod/items` | 已交付 | `MarketSearchQuery`；MySQL 近似检索，分页夹紧到 100 |
| 3 | item | `GET /prod/items/mine` | 已交付 | `MyItemQuery`；`supplier_id` 由绑定解析，篡改 → 2002 |
| 4 | item | `GET /prod/items/{itemId}` | 已交付 | `ItemDetailQuery`；查无 → 404 + 3006，资质临期给风险提示 |
| 5 | item | `POST /prod/items/{itemId}/delist` | 已交付 | `ItemDelistFlow`；重复下架 → 3007 |
| 6 | item | `POST /prod/items/{itemId}/review` | 已交付 | `ItemReviewFlow`；通过 → LISTED，驳回 → DRAFT；**与评价读不是同一端点**（见 §7.4 第 2 条） |
| 7 | supplier | `GET /prod/suppliers/{supplierId}` | 已交付 | `SupplierProfileQuery`；信用只读聚合，504 + 5002 不返回半成品 |
| 8 | assist | `POST /prod/assist` | 已交付 | `AssistQuery`；候选按信用门槛收敛，不足给 `insufficient` |
| 9 | favorite | `POST /prod/favorites` | 已交付 | `FavoriteFlow`；月表路由 + 同月唯一 + 跨月去重 |
| 10 | favorite | `GET /prod/favorites` | 已交付 | `FavoriteListQuery`；跨月应用层归并，走主库 |
| 11 | favorite | `POST /prod/inquiries` | 已交付 | `InquiryFlow`；`inq_` 发号，单表落库 |
| 12 | favorite | `GET /prod/inquiries` | 已交付 | `InquiryInboxQuery`；按鉴权上下文解析的 `supplier_id` 隔离，含 `RESPONDED` 状态位 |
| 13 | recommend | `GET /prod/items/recommended` | 已交付 | `RecommendQuery`；每日 02:00 快照，缓存键含生成日版本 |
| 14 | seckill | `GET /prod/seckill/activities` | 已交付 | `SeckillActivityQuery`；默认「进行中 + 预告」，同状态按开抢时间升序 |
| 15 | seckill | `GET /prod/seckill/activities/{actId}` | 已交付 | `SeckillActivityQuery`；`serverTime` / `soldRatio` / 限购 / 我的已购 |
| 16 | seckill | `POST /prod/seckill/activities/{actId}/order` | 已交付 | `SeckillOrderFlow`；Redis 闸门 + DB 乐观锁对账 + `skv_` 凭证 |

### 7.3 交付结论

- **差额**：契约内已交付 16 条、未交付 2 条，逐条见 §7.4；两条都落在 `item` tag 的商品详情子资源读上。
- **契约门禁**：任何契约改动后须重生成 `packages/api-client/src/generated/prod.d.ts` 并跑 `node scripts/check-contract-drift.mjs --report`，漂移项逐条打印。

### 7.4 未交付清单（逐条）

| # | operation | 未交付原因 | 去向 |
|---|---|---|---|
| 1 | `GET /prod/items/{itemId}/skus` | 契约已定（规格列表只读、不分页，价格与库存只从 `sku` 取），但服务端规格读用例与视图映射未落地，商品详情的 SKU 区当前无数据源 | 归「小程序页面缺陷」批次的 P-52（PROD 实现规格读）；落地时须同时补 `sku` 表迁移与读用例测试，并回写本节与 §14 |
| 2 | `GET /prod/items/{itemId}/reviews` | 评价写归 TRADE，PROD 只做只读聚合；PROD 侧聚合用例未交付，其依赖的 TRADE 内部读通道按 trade 契约的服务端间附录登记，是否可用以该契约为准。**注意与 `POST /prod/items/{itemId}/review` 区分**：后者是平台审核动作（已交付），本条是商品评价列表（未交付） | 归同一批次的 P-53（走 TRADE 内部读、失败降级为空聚合）；TRADE 未就绪期间前端评价区不得伪造评价或好评率 |

### 7.5 非 `paths` 端点（提醒读者别混进 operation 台账）

- **健康检查**：`/health`（GET），返回统一信封，用于进程存活探测，**不是** actuator 探针。
- **服务端间进向**：秒杀凭证核销（`/prod/internal/seckill/vouchers/{voucher}/consume`，方法 POST，口径 `C-18`）、卖家账户权威映射读（`/prod/internal/suppliers/{supplierId}/account`，GET，`C-19`）、供应商取货点读（`/prod/internal/suppliers/{supplierId}/pickup`，GET，`C-21`）。三条均不进公开 `paths`；经网关访问恒 `404 + 3006`，直连端口无正确 `X-Internal-Token` 则 `401 + 2001`。

## 8. 数据与存储

本章只写**介质划分、分片结论、事务边界、迁移脚本**；表与字段、列类型、DDL 一律指向 `services/prod/docs/er.md`（§2 实体清单 / §5 分库分表方案 / §6 数据字典 / §7 表设计说明书）。

### 8.1 介质划分

| 介质 | 承载什么 | 边界 |
|---|---|---|
| MySQL（共享主库 `prod` schema） | 7 张逻辑业务表；主从读写分离 | 主数据（`item`/`sku`/`supplier_binding`/秒杀两表）与工作单（`inquiry`）不分片；只有收藏按月分表 |
| Redis | 幂等槽位与结果、推荐快照、秒杀库存/一人一单/一次性凭证、存证链尾 | 全部**不入库**；键口径见 §9.7 |
| OSS | 图片与检测报告原文 | 本服务只存对象键，不落媒体原文，也不代理上传 |
| 消息队列 | **无** | `C-12` 废弃后不引 broker，不建监听与死信 |

### 8.2 七张逻辑表与分片结论

| 表 | 分片方式 | 分片键 | 索引要点（结论，不抄 DDL） | 迁移脚本 |
|---|---|---|---|---|
| `item` | 不分片 | — | 我的商品列表靠 `idx_supplier_status`；广场检索靠 `idx_category_status`；审核队列/监管列表靠 `idx_status_updated` | `V1__prod_schema.sql` |
| `sku` | 不分片 | — | `uk_item_spec` 保证「一商品一规格一行」；`idx_item_id` 供详情与规格列表点查 | `V5__sku.sql`（在途，见 §14.3） |
| `favorite` | **按月分表** | `account_id` + `created_at` | 主键仅月表内唯一；`idx_account_created` 供列表与分片剪枝；`uk_account_target` 承担同月去重 | `V2__favorite_monthly_tables.sql` |
| `inquiry` | 不分片 | — | `idx_account_created` 供本人列表；`idx_supplier_status` 供收件箱按状态筛选 | `V1__prod_schema.sql` |
| `seckill_activity` | 不分片 | — | `idx_status_start` 供会场默认排序；`idx_item_created` 供商品维度秒杀历史 | `V1__prod_schema.sql` |
| `seckill_sku` | 不分片 | — | `uk_activity_spec` 保证「一活动一规格一行」，活动维度求和走其最左前缀 | `V1__prod_schema.sql` |
| `supplier_binding` | 不分片 | — | `account_id` 为主键（一账户一条）；`idx_supplier_id` 非唯一（一供应商可多账户）；取货点三列不另建索引 | `V1__prod_schema.sql` + `V3__supplier_binding_seed.sql` + `V4__supplier_binding_pickup.sql` |

### 8.3 分表路由的四个结论

1. **物理表名只含月份**：`favorite_YYYYMM`，**不含账户段**；`account_id` 只用于鉴权与索引剪枝。
2. **路由只由月份的 UTC 归月决定**：拦截器按 `created_at` 的 UTC 月份改写；月度边界用例取「月末 23:59:59.999Z」与「次月 00:00:00Z」两侧验证，落表必须不同。主键类型内嵌不内嵌时间戳都不参与路由。
3. **跨月不生成 UNION**：一次改写只出一张月表，跨月列表在应用层按月窗口循环、每轮单表查询后归并分页与 `total`；不接受「给列表加 `month` 参数」这种改契约的做法。
4. **按主键单键定位不可路由**：`favorite_id` 单键查询不带 `created_at` 时拦截器直接抛异常，本服务在 API 层强制 `created_at` 并把该异常显式翻 `400 + 1003`，不允许回落 500。当前无「按收藏号查详情/取消收藏」的 operation，故无调用面；将来新增必须同批在契约声明该必填参数。

### 8.4 事务边界

- **一个用例一个 `SqlSession`**：写用例 `openSession()` → 业务更新 → 提交前留痕 → `commit()`；异常路径由 try-with-resources 关闭即回滚。不引 `@Transactional`，不做跨用例事务。
- **不做跨存储事务**：MySQL 与 Redis 的写不承诺原子——幂等槽位先占位后回填、存证链尾与业务行分属两个存储、秒杀「Redis 扣减 + DB 对账」是两段提交并对失败显式回补。缺口由补偿与对账兜（§6.5 / §6.6）。
- **不做跨月事务**：收藏的跨月去重是两次独立单表查询，不是分布式事务；唯一性最终由各月表的唯一索引各自保证。
- **写后立即读走主库**：上架/下架后查状态、收藏后查列表，避免主从延迟被读成「操作没生效」。
- **终态不可逆**：下架与驳回都是「置状态 + 留痕」，不物理删除行；`favorite` 与 `inquiry` 同理（见 `er.md` §3）。

### 8.5 迁移脚本清单

| 脚本 | 用途 | 现状 |
|---|---|---|
| `V1__prod_schema.sql` | 建 5 张不分片表（`item` / `inquiry` / `seckill_activity` / `seckill_sku` / `supplier_binding`） | 已提交 |
| `V2__favorite_monthly_tables.sql` | 按模板预建 13 个月表，覆盖编写当月 + 未来 12 个月；后续月份由运维按模板追加，**运行期不做自动 DDL** | 已提交 |
| `V3__supplier_binding_seed.sql` | 绑定种子行（账户 → 供应商），幂等写入、只 DML；含一条 `DISABLED` 样例证明「解绑置状态不删行」 | 已提交 |
| `V4__supplier_binding_pickup.sql` | 绑定表追加取货点三列，全部可空、先加列不回填、不用 0 占位 | 已提交 |
| `V5__sku.sql` | 建 `sku` 表（规格 + 普通库存账本），`uk_item_spec` + `idx_item_id` | **在途未提交**（§14.3） |

- Flyway 固定 `classpath:db/migration`、`baseline-on-migrate` 开启（公共号段表可能先落库，非空 schema 也能启动）。
- 脚本数量与表数量不构成「结构说明」：任一列的定义、可空性、默认值都以 `er.md` 为准。

### 8.6 发号与主键口径（只给结论）

- `item_id` / `sku_id` / `seckill_sku_id` 是雪花 `long`，API 输出拼前缀字符串；`favorite_id` / `inquiry_id` / `activity_id` 是带前缀的业务号，**前缀在应用层拼、不落库也不靠库自增**。
- 号源统一走公共层 `SnowflakeIdGenerator` + 号段兜底；workerId 由 Redis 领取并持租约，撞车即拒绝发号并 P0 告警。
- 时钟回拨三档（退避等待 / 切号段 / 拒绝发号）由公共层实现，本服务不另写一套；L2 期间主键不含时间戳，但分表路由仍按业务字段 `created_at`，业务无感。
- 外部引用 ID 不重新发号：`supplier_id` 由本域绑定表登记，`batch_id` 保留存量值且不再跨服务校验。
- 细节与阈值口径回指 `design.md` §4 与 `er.md` §5.4，本文不重复参数表。

## 9. 横切机制

四处横切（traceId / 错误响应 / 幂等 / 存证）**全部调用 `services/_common` 的公共实现**，本服务不自建平行实现；另有两处公共能力（分表、发号）同样复用公共层。逐项落点如下。

### 9.1 traceId：只读取、不生成

- 落点：`infrastructure/web/TraceIdSupport`（servlet 薄适配）+ `controller/GlobalExceptionHandler` 把读到的值写进响应信封。
- 头名统一 `X-Request-Id`；合法则原样沿用，缺失/空白/非法一律留空串，**不生成、不拒绝请求、不抛异常**。
- 生成职责唯一归网关；本服务不得自造 traceId，也不覆盖下游已有头。向下游透传用公共层的 propagate，值为空即不写该头。

### 9.2 错误响应：唯一出口

- `controller/GlobalExceptionHandler`（`@RestControllerAdvice`）是全服务唯一错误出口：响应体一律经 `ErrorResponse` 构造，键序固定 `code/message/data/traceId/timestamp`，`data` 恒空。
- HTTP 与业务码的映射是一张表：缺幂等键 → 400/1001；参数格式/枚举 → 400/1002；`IllegalArgumentException`/`IllegalStateException`（含月表路由缺参）→ 400/1003；越权 → 403/2002；不存在 → 404/3006；其余 3xxx → 422 原码；幂等冲突 → 409/3008；依赖超时/熔断 → 504/5002。
- **不自造码值**：一律取公共层 `ErrorCode` 常量；新增码值必须同批改 `_common/openapi.yaml` 与 `ErrorCode.java`。
- 日志分级随码走：5xxx 记 ERROR、业务码记 WARN，两条日志都带 traceId，构成 §12 的排障入口。

### 9.3 幂等：三套机制各管一段

| 场景 | 机制 | 说明 |
|---|---|---|
| 上架 `POST /prod/items` | 接口级 `Idempotency-Key` + 公共层执行器 | 槽位键带服务前缀与 scene（scene 取绑定解析出的 `supplierId`，不取请求体值），TTL 24h；同键重放回放首次结果；缺键 1001、跨场景 3008 |
| 收藏 | 唯一索引 | 同月由 `uk_account_target` 拒绝 → 3007；跨月由应用层「当月 + 上月」两次单表查询兜住；**不加幂等键** |
| 下架 / 审核 | 状态机 + 条件更新 | 重复或非法迁移 → 3007；`affected == 1` 才继续，天然幂等 |
| 秒杀 | Redis `SETNX` 一人一单 | 不复用接口级幂等键（扣活动库存与 TRADE 建单是两步，跨服务幂等键无意义）；Redis 丢键时按限购 + 已售记账兜底并告警 |

### 9.4 鉴权与数据分级

- **入向身份**：`X-User-Id` / `X-User-Role` 由网关注入，本服务只读取不解析令牌。供应商归属一律走「账户号 → `supplier_binding.supplier_id`（`ACTIVE`）」这一条链；请求里的 `supplierId` 只做一致性自检，不一致 2002。
- **平台动作**：审核要求 `OPERATOR`/`REGULATOR` 角色，且供应商账号不得参与审核（fail-closed：角色缺失按 2002，不默认放行）。
- **数据分级（R-03）**：本域无实名/手机号/证件类 L1 字段落库；供应商名与审核人按脱敏展示（`ReviewerMask`）；附件只存对象键。商品与评价内容对外按分级授权口径输出，评价内容由 TRADE 脱敏后给出，PROD 不做二次拼装、不兜底伪造。
- **信用不做判定**：信用分、红黑榜、信用构成均为 CRED 权威数据，本服务只读引用、不建副本表、不与本地数据融合出「平台信用结论」。

### 9.5 分页与参数夹紧

分页统一走公共层 `PageResult`，`pageSize` 由 `ApiConventions.MAX_PAGE_SIZE` 夹紧（服务内不重写夹紧逻辑），`page` 缺省 1；排序维度走枚举白名单，非法值按参数错误拒绝，不做字符串拼 SQL。

### 9.6 内部端点守卫（fail-closed）

- `InternalTokenFilter` 只守 `/prod/internal/**` 前缀，校验 `X-Internal-Token`；期望值未配置、头缺失、头不匹配一律 `401 + 2001` 并**不进入下游 FilterChain**，不产生任何副作用。
- 用前缀而非枚举路径：后续内部端点复用同一守卫；公开接口不在前缀内，不受影响。
- 网关对内部前缀已登记为恒 `404 + 3006`，本过滤器是第二道守卫——即使绕过网关直达端口，没有正确 Token 也进不去。

### 9.7 Redis 键口径（只列用途，不列参数）

| 用途 | 键族 | 失效口径 |
|---|---|---|
| 上架幂等槽位与结果 | `prod:item:create:*` | 24h TTL |
| 推荐快照 | `prod:recommend:snapshot:{yyyyMMdd}` | 写一次不覆盖，TTL 覆盖「今日 + 昨日回退」 |
| 秒杀活动库存预热 | `prod:seckill:stock:{actId}:{spec}` | 随活动结束与对账重建 |
| 秒杀一人一单 | `prod:seckill:user:{actId}:{accountId}` | TTL 至活动结束；回补时显式删除 |
| 秒杀一次性凭证 | `prod:seckill:voucher:{voucher}` | 与订单待支付窗口对齐（具体值待定，P-30） |
| 存证链尾 | 链尾键由存证适配器持有 | 与审计留存期对齐（≥6 个月） |

缓存不追求「万物皆缓存」：只有热点读（广场商品、信用只读、推荐快照）与并发闸门进 Redis，业务行以 MySQL 为准。

### 9.8 存证：哈希链留痕

- 触发点：审核通过、审核驳回、主动下架。行内容为固定顺序的留痕字段拼接，**顺序与分隔符上线后冻结**，可空字段先归一为空串。
- 首行以创世哈希起链，续链只追加不修改；巡检重算断链即抛校验异常，异常内索引 0 起（出证换算须 +1）。
- 链尾存储适配在 `infrastructure/evidence/`，本服务不新增审计业务表；链尾介质与出证方式仍属待确认项（§14.2）。

### 9.9 发号：一号源、前缀在应用层

发号能力以 `IdGenerator` 形式注入用例，`repository` 不感知号段来源；业务前缀（`item_`/`fav_`/`inq_`/`act_`/`skv_`/`sku_`）只在输出或落库前拼接。回拨三档与 workerId 租约全部委托公共层，本服务只提供告警出口（SLF4J 三级映射）。

## 10. 非功能与容量

### 10.1 目标与来源

- 可用性目标：L2（≥99.9%），选品检索属该档覆盖对象；平台通用性能基线（首屏、写、API 的 P95/P99）与容灾指标回指 `README.md` §4.1 与 `BASELINE.md`，本文不复述数值。
- 本文所有性能结论均标注**目标/设计约束**，不等同实测；本仓无该服务链路的实测记录（§10.4）。

### 10.2 超时与并发

- 出向读超时按 `docs/联调口径/env.md` 的 `E-21` 登记值取缺省，连接与读超时同值；超时统一翻译 `504 + 5002`，不无限等待。
- 线程模型是标准 Servlet 同步模型：一个请求一个线程走完用例，不用响应式栈；出向调用是阻塞式，因此超时值就是最坏占用上界。
- 秒杀的并发压力落在 Redis（单次 Lua 完成判重 + 限购 + 扣减），DB 只做有限次乐观锁对账（有限重试，不在库层排队）；Redis 不可用即拒绝服务，**不降级为无限购**。
- 不存在自建线程池与异步队列：定时任务与请求线程隔离靠 Spring 调度线程。

### 10.3 容量结论

- 存储增长的主因是收藏流水，故只对它按月分表并保留 12 个月热数据，冷数据归档到 OSS；主数据与工作单不分片。
- 分片阈值（单表行数 / 体积）与回拨窗口、热表月数同为一组已评审的平台初值，口径回指 `er.md` §5.7，本文不复制数值。
- 检索不建独立检索引擎：量级阈值触发后另立变更，本服务不预留双实现。
- 秒杀容量受活动库存账本与 Redis 预热值约束，活动售罄不影响商品页可见性与正常售价售卖（两套账，见 §5.3）。

### 10.4 实测缺口

- 本服务没有压测报告、没有链路级 P95/P99 实测、没有容量水位记录：**性能数字待补充**，不以估计值代替。
- 已有基线证据只有构建与测试层面的执行记录（`BASELINE.md` 的 Maven 与门禁行），它证明「能构建、用例能跑」，不证明任何吞吐或延迟结论。

## 11. 配置与部署

### 11.1 配置来源（不抄值）

| 配置逻辑名 | 环境变量 | 用途 | 登记口径 |
|---|---|---|---|
| `server.port` | `SERVER_PORT` | 服务端口（缺省与网关转发目标一致） | `E-09` |
| `spring.datasource.*` | `PROD_DB_URL` / `PROD_DB_USER` / `PROD_DB_PASSWORD` | 主库连接（写主读从） | `E-09` 同族；口令由部署方注入，仓库不落真值 |
| `prod.redis.uri` | `PROD_REDIS_URI` | 幂等、快照、秒杀、链尾 | 部署注入 |
| `prod.credit.base-url` / `internal-token` / `read-timeout-ms` | `PROD_CRED_BASE_URL` / `PROD_CRED_INTERNAL_TOKEN` / `PROD_CRED_READ_TIMEOUT_MS` | CRED 只读 | `E-19` / `E-20` / `E-21` |
| `prod.aicore.base-url` / `internal-token` / `read-timeout-ms` | `PROD_AICORE_BASE_URL` / `PROD_AICORE_INTERNAL_TOKEN` / `PROD_AICORE_READ_TIMEOUT_MS` | AICORE 异步审核提交 | `E-19` / `E-20` / `E-21` |
| `prod.internal-token` | `PROD_INTERNAL_TOKEN` | 进向内部端点的期望 Token | `E-50`、`C-18` |
| `prod.dep-stub` | `PROD_DEP_STUB` | 依赖桩开关（只在构建/启动层翻译 profile） | `E-18` |
| Flyway 开关与位置 | — | `classpath:db/migration`、baseline 开启 | `application.yml` |

- 唯一配置入口是 `config/ProdProperties`（`@ConfigurationProperties(prefix = "prod")`）+ 环境变量；属性类只做「绑定 + 校验」，不含业务判断。三处装配点（横切 / 数据接入 / 出向）是这些 Bean 的唯一注入点。
- **地址与 Token 一律不进 `infrastructure/` 硬编码**；未知项显式写明「缺什么 + 由谁提供」，不用空白或「待定」搪塞。当前仍缺真实地址与 Token 真值（`P-17`），由部署方在联调环境注入。

### 11.2 启动依赖

1. MySQL 可达且 `prod` schema 完成 Flyway 迁移（含月表预建）。
2. Redis 可达——**但启动不拨号**：Redis 相关 Bean 全是懒加载，首次使用才建链，因此无 Redis 的构建机与单测仍可起容器。
3. 发号器首次取号时向 Redis 领 workerId；领不到即按 P0 拒绝发号，不静默降级。
4. 出向依赖（CRED / AICORE）不可达不阻塞启动，只在对应请求上表现为 `504 + 5002`。

### 11.3 部署形态

- **单进程**：一个 Spring Boot 可执行构件（`spring-boot-maven-plugin` 已配置），无 sidecar、无独立 worker 进程。
- **入口**：只经网关暴露；网关把 `/api/v1/prod/**` 转发到本服务端口，内部前缀由网关先挡一层。
- **profile 边界**：真实客户端带 `@Profile("!stub")`，桩在独立源集 `src/stub/java`（仅 `-Pstub` 编译），两边互斥；**生产构建物中检索不到 stub 标识**，服务代码不读环境变量选实现。
- **本地启动**：按 `services/prod/.env.example` 模板注入变量；模板行与产物排除命令的维护口径随实现变更登记（`P-06`）。
- **回滚**：无状态进程，回滚即回退构件；数据库变更按「扩展 → 迁移 → 收缩」执行，禁止破坏性 DDL 直上生产。

## 12. 可观测与运维

### 12.1 指标缺失（如实登记）

- 本服务**未引入 actuator、未引入 micrometer**（`pom.xml` 无这两个依赖；全仓唯一引入者是 gateway），因此：**没有指标端点、没有指标名、没有监控面板、没有告警规则、没有 trace 后端**。本节不描述任何不存在的面板或截图。
- 当前替代手段只有三样：结构化日志（含 traceId）、`/health` 存活探测、按需重算的存证链校验（无对外命令，见 §12.2）。三者覆盖范围**不等于**指标：回答不了 QPS、P99 与错误率曲线。

### 12.2 现有可观测能力

| 能力 | 落点 | 能回答什么 |
|---|---|---|
| 请求日志与 traceId | 各层 SLF4J + `X-Request-Id` 透传 | 一次请求经过哪些分支；跨服务能否串起来取决于上游是否注入 |
| 错误出口日志 | `GlobalExceptionHandler`：5xxx → ERROR、业务码 → WARN，均带 traceId | 哪类错误在涨、对应哪个 traceId |
| 依赖失败日志 | 出向客户端与降级分支（CRED/TRADE 读失败、AICORE 提交失败、快照生成失败） | 依赖是否在抖，降级是否发生 |
| 发号告警日志 | `Slf4jIdGenAlert` 把 P0/P1/P2 映射成 ERROR/WARN/INFO | workerId 撞车、回拨切号段、拒绝发号 |
| 存活探测 | `/health`（统一信封） | 进程是否活着（不判断依赖健康） |
| 存证校验 | 公共层 `verify` + 链尾读取（无对外命令） | 抽样重算时判断留痕是否被篡改、链是否断 |
| 定时任务日志 | 推荐快照生成/失败、秒杀余量对账 | 快照是否按日生成、对账差额是否出现 |

### 12.3 排障路径

| 症状 | 先看什么 | 命令 / 动作 |
|---|---|---|
| 接口 500 / 5xxx | 错误出口日志里的 traceId 与码值 | 按 traceId 检索日志；5xxx 优先查依赖连通性与超时 |
| 401 / 2001（内部端点） | `PROD_INTERNAL_TOKEN` 是否注入且与调用方一致 | 比对两侧环境变量；未注入时按设计即全部 401 |
| 400 / 1003（收藏相关） | 是否传入 `created_at` / 月份 | 该类错误是调用形态非法，不是系统故障 |
| 403 / 2002 | 账户是否命中 `supplier_binding` 且 `ACTIVE` | 查绑定表；`DISABLED` 与查无同义 |
| 进程活着但业务全超时 | MySQL / Redis 连通性 | 先 `/health`，再看依赖客户端日志 |
| 收藏数据「查不到」 | 是否跨月、是否走了从库 | 核对 `created_at` 归月与「写后立即读走主库」口径 |
| 发号异常 | 告警日志级别与 workerId 租约 | P0 表示拒绝发号，需人工介入而非重试风暴 |
| 留痕断链 | 链尾与重算结果 | 跑存证校验；断链索引 0 起，出证换算 +1 |

### 12.4 运维动作

- **月表**：预建窗口用尽前由运维按模板追加迁移；**运行期不做自动 DDL**（自动建表会丢权限与可审计性）。
- **归档**：收藏热表保留 12 个月，超期热转冷到 OSS，查询走归档快照；主数据不归档、不物理删除。
- **快照**：推荐快照每日 02:00（Asia/Shanghai）生成；服务启动时若今日、昨日两版快照皆缺，会在对外监听端口前同步预热今日快照（避免冷启动首请求触发约 2 秒的现场生成、超过网关 1 秒路由超时）；已有今日快照或可回退昨日时跳过预热。预热失败只记日志、不阻断启动，首个请求仍走懒加载兜底。生成失败保留上一版、不删旧键，首页不空窗。
- **对账**：秒杀余量与活动账本的差额入对账告警；**不自动回灌库存**，避免越权改账。

## 13. 测试与验收

本章只写分层与覆盖范围的**结论**；用例编号、用例数与执行结果一律以 `services/prod/docs/test-plan.md` 与测试报告为准，本文不复制数量。

### 13.1 测试分层

| 层 | 形态 | 触发 |
|---|---|---|
| 单元 | JUnit 5 + AssertJ + Mockito，纯单测不连外部依赖 | 每次提交 |
| 集成 | Spring Boot 测试 + 真实 MySQL（环境开关门控，缺省跳过）+ stub profile 桩 | 每次 MR |
| 预发验收 | 真实 CRED / AICORE 等依赖就绪后跑全链路 | 提测 / 上线前 |
| 生产冒烟 | 只读探测 + traceId 抽样核对 | 每次发布后 |

- 数据访问层不用内存数据库：月表与唯一索引语义在内存库上不可信，故集成测试直连真实 MySQL，靠环境开关控制是否执行。
- 桩只用于「依赖未就绪」的场景，**桩的形状必须与契约一致**，不得用桩替代契约；CI 不得以 stub profile 跑验收结论。

### 13.2 覆盖范围结论

- 覆盖率门槛按平台口径执行（新代码行/函数/分支均设下限），核心域（商品状态机与下架留痕、收藏月表路由与跨月去重、上架幂等）另行加严；具体阈值以 `DEVELOPMENT_CONSTRAINTS.md` 与 `test-plan.md` 为准。
- 安全侧覆盖越权矩阵、列表数据隔离、注入 payload、幂等串号、日志脱敏；「列表越权」按数据隔离断言而非业务码断言（契约未在列表声明 403）。
- 契约侧覆盖 schema 校验（spectral）与派生类型漂移（`check-contract-drift.mjs`）；分层侧覆盖 G-01…G-18（`check-java-layering.mjs`）。

### 13.3 怎么复核「测试没退化」

```bash
mvn -B -pl services/prod -am test -DargLine=-Djdk.attach.allowAttachSelf=true
```

预期：`BUILD SUCCESS`，失败数为 0；需要真实 MySQL 的用例通过环境变量开启，未开启时计入跳过而非失败。历史执行记录与耗时见 `BASELINE.md`，**不把通过数抄进本文**。

## 14. 技术债与演进

### 14.1 交付缺口（与 §7.4 同源）

两条未交付 operation（规格列表、评价列表）都在商品详情子资源读上，去向分别见 §7.4 第 1/2 条：P-52（PROD 实现规格读，前置补 `sku` 表迁移与读用例测试）、P-53（走 TRADE 内部读、TRADE 未就绪期间降级为空聚合）；验收口径以 §7.4 为准。它们的共同影响是「商品详情页的规格区与评价区暂无服务端数据源」，不影响已交付的详情主读模型。

### 14.2 已知能力缺口与待定项

| # | 缺口 / 待定 | 现状 | 去向 |
|---|---|---|---|
| 1 | 指标与告警缺失 | 无 actuator/micrometer、无面板无告警，只有日志与 `/health` | 待「是否给有库服务补指标」决策；本服务不虚构 |
| 2 | 距离筛选无数据源 | 契约有 `lng`/`lat`/`distanceKm`，但本服务无供应商坐标，只接受不参与筛选 | 属跨服务字段口径问题（`docs/联调口径/contract.md`）；补坐标源须另立变更并同批改契约 |
| 3 | 秒杀多规格下单无规格字段 | 契约下单请求只有数量，实现落在「规格升序第一行」 | 多规格活动需契约补 `spec` 字段后另立变更 |
| 4 | 活动库存回补机制未定 | 三条候选（事件 / 内部同步 / 对账补偿）未裁决 | 待 `P-30` 定档后回写 §6.5 与 `er.md` |
| 5 | 一次性凭证 TTL 未定 | 与订单待支付窗口对齐是方向，具体值待定 | 随回补机制联合标定 |
| 6 | 跨月收藏回看月数与 P95 预算未定 | 列表已按应用层月窗口归并，回看上限与性能预算未定 | 评审后回填 `test-plan.md`，本文不预估 |
| 7 | 存证链尾介质未定 | 当前为 Redis 适配实现 | 链尾介质与出证方式待运维口径确认 |
| 8 | 出向依赖真值缺失 | 变量名与缺省已登记，真实地址/Token 未注入 | `P-17`，部署方注入 |
| 9 | 收藏跨月 `total` 精确性 | 归并后的 `total` 是否精确计数未定 | 与第 6 条一并决策 |
| 10 | 推荐快照生成责任与版本形态 | 已由本服务定时任务按日生成并使用当日版本 | `design.md` §8 待确认项，若改由离线任务生成需同步改本文与 §6 |

### 14.3 写作基线说明（在途实现）

- 本文按 `git HEAD` 的**已提交状态**统计交付差额（16 已交付 / 2 未交付），工作区存在未提交的在途文件（商品规格与评价读的控制器、用例、视图与 `sku` 表迁移等），它们属另一变更的实施批次（分别对应 P-52 规格读、P-53 评价读），**不计入本基线**。
- 若该批实现合入：§7.2 应补两行「已交付」、§7.3 的差额归零、§7.4 整节改为「无未交付 operation」并在 §14.1 记「缺口已关闭」；同时 `docs/90-文件清单.md` 的 prod 行与 `docs/技术文档索引.md` 的核对 commit 需同批回写。**改这些位置属于另一次文档回写，不在本文写作范围内。**
- 若只合入一半（如只有规格列表），差额应按实测重算并逐条列名，不得沿用本文的 2。

### 14.4 演进顺序

1. **先补交付缺口**：规格与评价两个子资源读落地（含 TRADE 内部读通道）。
2. **再补可观测**：至少让错误率与依赖超时可被曲线观察，再谈容量与告警。
3. **按阈值触发结构演进**：检索量级触发后另立变更引入检索引擎；单表量级触发后再评估分库；收藏继续按月滚动归档。
4. **机制演进只在公共层做**：分表、发号、幂等、存证的新能力优先落 `_common`，本服务只升级依赖，不复制实现。

## 附录

### 术语

| 术语 | 含义 |
|---|---|
| operation | 契约 `paths` 下「路径 + HTTP 方法」的组合，接口计数与交付状态的单位 |
| 上架受理 | 供应商提交商品进入待审核的动作，成功后状态为 `REVIEWING` |
| 起售价 | `item` 展示价恒等于该商品最便宜规格的价格，只从 `sku` 取 |
| 两套账 | 普通库存 `sku.stock` 与活动库存 `seckill_sku.stock` 互不占用、互不回补 |
| 月表 | `favorite_YYYYMM`，按 `created_at` 的 UTC 月份路由的物理表 |
| 分片剪枝 | 用分片键（`account_id`）缩小查询范围，同时承担越权隔离 |
| 归属解析链 | `X-User-Id` → `supplier_binding.supplier_id`（`ACTIVE`）的唯一映射 |
| 幂等键 | 客户端传入的 `Idempotency-Key`，仅上架接口使用，24h 内同键回放首次结果 |
| 一人一单 | 秒杀期内的短时并发约束，由 Redis `SETNX` 承担，不建用户购买记录表 |
| 一次性凭证 | 秒杀下单成功后签发、交 TRADE 核销的短时凭据（`skv_` 前缀） |
| 链尾 | 哈希链最后一条记录的存储位置，本服务当前落在 Redis |
| 桩（stub） | 依赖未就绪时的替身实现，只在 `-Pstub` 源集编译，与真实实现互斥 |
| 降级 | 依赖不可用时返回契约合法的保守结果（如空聚合、`trusted=false`），不等于伪造数据 |
| 交付差额 | 契约 operation 中「已交付」与「未交付」的条数差，本文逐条列名而非只报总数 |

### 自检命令

以下命令均在仓库根执行；预期结果写「退出码 + 可核对输出特征」。

| 校验目的 | 命令 | 预期结果 |
|---|---|---|
| 章节完整性 + 裁剪标记 + 路径引用可解析 | `node scripts/check-service-tech-docs.mjs` | 退出码 0，输出含本服务的通过行：`prod(进程型): 章节 15/15 · 自检命令 5/5 · 路径引用 30/30` |
| 同上，机器可读明细 | `node scripts/check-service-tech-docs.mjs --json` | 退出码 0；JSON 内本服务无 `problems` |
| 编号引用有效性（全仓 `.md` 扫描） | `node scripts/check-doc-consistency.mjs` | 退出码 0；PASS 计数含本文件 |
| 契约与文档状态一致性 | `node scripts/check-doc-contract-status.mjs` | 退出码 0；无「文档声明与契约不一致」条目 |
| 契约 ↔ 产物漂移（只报告） | `node scripts/check-contract-drift.mjs --report` | 退出码 0；已知落后项逐条打印 |
| Java 分层 | `node scripts/check-java-layering.mjs --service prod` | 退出码 0；输出 `violations=0` |

#### 人工核对（契约与库表一致性）

| 核对对象 | 对照文件 | 判定标准 |
|---|---|---|
| 表数量与表名 | `services/prod/docs/er.md` 实体清单 | 逐表一一对应，无增无减 |
| 分片键与分表策略 | `services/prod/docs/er.md` 的分库分表方案节 | 分片键与「哪些表按月」结论一致 |
| 事务边界与幂等键 | `services/prod/docs/er.md` 的关键设计约定节 + 本文件对应章 | 表述互相引用且无矛盾 |

本类核对**无机械脚本**（全仓不存在 `er.md` ↔ `tech.md` 校验器），由评审按上表人工比对；不得编造脚本命令。

### 维护约定

- 改本文前先确认唯一出处表里的六份文件是否已变；**只改结论与引用，不搬事实**。
- 交付状态变化（新增已交付 / 新增未交付）必须同时改 §7.2、§7.3、§7.4 与 §14.1，四处数字与条名保持一致。
- 章节名与顺序以 14 号规范 §二 为准；本文新增 `###` 小节可以，新增 `##` 章会破坏骨架判定。
- 本文出现的方法 + 路径引用必须能在 `services/prod/docs/openapi.yaml` 的顶层 `paths` 解析；服务端间端点按 §1.2 的分离写法书写。
