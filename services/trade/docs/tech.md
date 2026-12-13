# 交易服务（TRADE）技术文档

> 服务码：`trade`（与服务目录同名）· 文档路径：`services/trade/docs/tech.md`
> 骨架与写作口径：`docs/standards/14-服务技术文档规范.md`（章节名与裁剪规则的唯一来源）
> 本文只承载「结构 / 链路 / 机制 / 非功能 / 运维 / 债」这一层判断；接口字段、表结构与字段类型、基线数字一律引用唯一出处，不在本文复制。

## 1. 文档元信息

### 1.1 身份与状态

| 项 | 取值 | 说明 |
|---|---|---|
| 服务码 | `trade` | 与 `services/trade/` 目录同名 |
| 服务类型 | 有库 Java 进程 | Java 17 + Spring Boot 3.5，持有关系库，14 章 + 附录全章齐备，**无裁剪章节** |
| 进程端口 | `8087` | 端口与环境变量的唯一出处见下表第 4 行 |
| 运行时形态 | 单进程（模块化单体内的交易域） | 出向依赖经服务间直连，不经网关 |
| 实现程度 | 最小实现（契约保留全量、实现面按本期裁剪） | 交付面与未交付面逐条见 §7 |
| 本文核对基准 | 仓库当前工作区状态（2026-12-07） | 未回写登记表的「最近核对 commit」，该列由变更收口方维护 |
| 文档登记状态 | 以 `docs/技术文档索引.md` 为准 | 本文落盘不改变登记表；置「已交付」后门禁才开始校验本文件 |

### 1.2 唯一出处表（六行固定）

| 事实类别 | 唯一出处 |
|---|---|
| 契约 | `services/trade/docs/openapi.yaml` |
| 库表 | `services/trade/docs/er.md` |
| 服务定位与边界 | 同服务 `README.md` |
| 端口与环境变量 | `docs/联调口径/env.md` |
| 基线数字 | `BASELINE.md` |
| 跨服务字段口径 | `docs/联调口径/contract.md` |

这张表是本文数字的唯一回溯路径。正文与它是**单向依赖**：正文引用表内出处，不反向定义事实；正文结论与出处冲突时改本文，不改契约或库表去迁就文档。

### 1.3 写作边界

- **本文不写**：契约版本号、operation 总数、测试用例总数、表结构与字段类型、未实测的性能数字、不存在的监控面板（判断口径见 14 号规范 §五）。
- **引用方式**：接口以「方法 + 路径」引用，表以表名与分片结论引用，数字以「结论 + 出处」引用；字段明细指向 `er.md`，请求/响应结构指向 `openapi.yaml`。
- **五个关键结论**：公开 operation 本期交付 9 条、未交付 10 条（§7）；物理表 6 张（§8）；货款不落平台账户、不做二清（R-01，§2.5）；超时关单与超期自动确认已交付、超时未发货催发未实现（§6.5）；未引入 actuator/micrometer，指标缺失（§12）。

## 2. 服务定位与边界

### 2.1 一句话定位

`trade` 是交易域的执行者：把「下单 → 支付 → 发货 → 验收 → 放款/互评」的担保交易状态机跑完，记录托管状态与订单时间轴，并在交易完成后触发分账、信用与行为事件等跨域出口。定位原文见 `services/trade/docs/README.md` §1。

### 2.2 负责什么

| 职责 | 落点 | 说明 |
|---|---|---|
| 担保交易订单生命周期 | `application/order/OrderCommandService` | 下单、模拟支付、取消、发货、到货验收；状态推进一律条件更新 |
| 货款托管状态与存证 | `escrow_YYYYMM` + `application/order` | 下单即 `FROZEN`，验收通过 `RELEASED`，取消/拒收/超时关单 `REFUNDED`；哈希链存证 |
| 订单时间轴 | `order_event` + `application/query` | 只增不改；「事件后状态」由 `event_type` 派生，不落状态列 |
| 交易互评 | `trade_review` + `application/review` | 每单每方至多一条；评分事件上报 CRED（best-effort） |
| 履约时效自动流转 | `application/schedule` | 15 分钟未支付关单、48 小时未验收自动确认；数据库租约做多副本互斥 |
| 单品评价内部读 | `application/review/ItemReviewQueryService` | 服务端间通道，仅供 PROD 聚合与 ASSIST 推荐权重复用 |
| 分账触发 | `application/port/SplitPort` | 验收通过 / 自动确认后调用；本期为桩，权威记录在 SETTLE |

### 2.3 明确不负责什么

| 不负责 | 归属 | 边界证据 |
|---|---|---|
| 资金托管、清结算、二清 | 持牌机构 + SETTLE（⑨ 结算域） | 平台不设资金余额字段；`split_record` 已迁 SETTLE，本服务只触发不落表 |
| 支付通道对接与回调验签 | 支付分账通道（服务端间接口） | 本期支付为模拟；`escrow.channel_order_no` 允许为空 |
| 配送执行、骑手派单、到货回调 | DELIVERY | 只在下单后旁路建配送单并回写单号；回调未交付 |
| 商品主数据、库存扣减与回补 | PROD | 商品只读引用；库存回补机制未裁决（P-30），只留单一出口 |
| 实名、账号与角色权威 | ACC | 身份经网关注入的受信头传递；本服务只存脱敏快照 |
| 信用分计算 | CRED | 只上报评分事件，分数由 CRED 计算 |
| 行为画像 | PROFILE | 只发行为事件，失败不回滚 |
| 争议仲裁、退货退款、上门服务的**实现** | 本服务契约已声明、本期不实现 | 对应表本期不建；见 §7.3 与 §14.1 |

### 2.4 上下游

| 方向 | 对方 | 交互 | 失败语义 |
|---|---|---|---|
| 入向（同步） | 网关 | 转发 `/api/v1/trade/**`，注入 `X-User-Id` / `X-User-Role` / `X-User-Mfa` | 网关注入缺失时 fail-closed：`401 + 2001` |
| 入向（同步，内部） | PROD / ASSIST | 单品评价内部读（`X-Internal-Token`） | 缺失/不符/服务端未配置一律 `401 + 2001`，且在任何库读取之前拒绝 |
| 出向（同步） | PROD | 商品读、卖家账户映射、秒杀凭证核销、取货点读 | 商品/卖家/凭证 **fail-closed**（`5002` 或业务码）；取货点拿不到只跳过建单 |
| 出向（同步） | DELIVERY | 下单后旁路建配送单 | **best-effort**：只记 WARN「配送单未建」，订单不回滚、不重试、不造假号 |
| 出向（同步） | CRED / PROFILE | 评分事件 / 行为事件 | **best-effort**：失败只记 WARN，不回滚主链 |
| 出向（同步） | SETTLE | 分账执行 | 本期为桩（只记「分账未执行」）；验收/自动确认不因分账失败回滚 |
| 存储 | MySQL 8 / Redis | 6 张物理表；Redis 仅作下单幂等前置槽位 | MySQL 是正确性前提；Redis 不可用时下单降级为仅靠唯一键，**不 500** |

### 2.5 平台红线 R-01 的落地

> **R-01 不沉淀资金 / 不做二清**：货款托管于持牌机构（非平台账户），平台只收服务费（费率 0.5%~1% 分品类公开，P-01）。本服务不设平台资金余额字段，`escrow` 是托管**状态与证据**的记录，不是平台代收代付账户；`order.total_amount = escrow.amount` 表示全额托管，验收后由 SETTLE 拆分货款与服务费。任何把 `escrow` 写成「平台代收」「平台钱包」「平台余额」的表述都与本约束冲突。

这条约束同时约束实现与文档：§6.4 的验收链路、§8.3 的收货信息、§9.4 的脱敏与存证都以「资金不落平台账户」为前提。

### 2.6 交付边界

- 本期**实现**担保交易主链 + 互评 + 内部评价读 + 履约时效自动流转。
- 本期**不实现**退款、争议、退货、上门服务、未成年人校验五组公开 operation；契约保留、实现面不落，逐条见 §7.3。
- 状态机里 `REFUNDED` / `DISPUTING` 仍在枚举中，但本期没有写入路径；`REFUNDING` 是**事实终态**（拒收后停在退款中，退款链路由后续变更承接）——读成「退款已完成」是错的。

## 3. 架构总览

### 3.1 形状

```mermaid
flowchart LR
    GW[网关] -->|/api/v1/trade/**| C[controller 入站适配]
    PROD[PROD] -->|内部评价读| C
    C --> A[application 用例编排]
    A --> D[domain/support 业务异常]
    A --> R[repository DAO / Mapper]
    R --> DB[(MySQL 8<br/>6 张物理表)]
    A --> P[application/port 出向端口]
    P --> I[infrastructure/client 适配器]
    I --> PROD
    I --> CRED[CRED]
    I --> PROFILE[PROFILE]
    I --> DELIVERY[DELIVERY]
    I --> SETTLE[SETTLE 分账桩]
    A -. 幂等前置槽位 .-> REDIS[(Redis)]
    S[infrastructure/schedule<br/>@Scheduled + 租约] --> A
    S --> L[(scheduled_task_lease)]
```

这是一个**分层单体进程**：入站适配（`controller`）只做取身份、解析参数、包统一信封；业务编排（`application`）承担状态机、幂等、越权与跨表顺序；持久化（`repository` + `pojo/entity`）一方法一 SQL；跨域调用收在 `application/port` 接口后，由 `infrastructure/client` 提供 HTTP 实现。资金与状态类写入全部落 MySQL；Redis 只是下单幂等的前置槽位，故障时降级而不是阻断。调度不是独立组件，而是进程内 `@Scheduled` 触发点 + 数据库租约表，因此不需要 Redis、也不需要额外调度中间件。

### 3.2 进程内组件

| 组件 | 位置 | 职责 | 关键约束 |
|---|---|---|---|
| 订单写控制器 | `controller/OrderCommandController` | 下单、支付、取消、发货、验收、互评 | 不写业务判断；身份缺失 `401 + 2001` |
| 订单读控制器 | `controller/OrderQueryController` | 列表、详情、时间轴 | 角色分流与越权判定在应用层 |
| 内部评价读控制器 | `controller/InternalReviewController` | 单品评价聚合 | 只认 `X-Internal-Token`；不进公开 `paths` |
| 健康检查 / 统一错误出口 | `controller/HealthController`、`GlobalExceptionHandler` | `/health`、错误码翻译 | `/health` 不在公开契约内；错误码来源是 `_common` |
| 订单写用例 | `application/order/OrderCommandService` | 下单/支付/取消/发货/验收 | 唯一业务编排点；条件更新 + 同事务事件 |
| 查询与互评用例 | `application/query`、`application/review` | 跨月归并、详情聚合、时间轴、互评 | 不 UNION、不跨分片 JOIN；唯一键兜底重复互评 |
| 自动流转 | `application/schedule` + `infrastructure/schedule` | 超时关单、超期自动确认 | 抢不到租约不扫库；单行失败不阻塞其余行 |
| 月表目录 | `infrastructure/sharding/OrderMonthCatalog` | 列出库中已存在的 `order_YYYYMM` | 短缓存；不从雪花 ID 反推月份 |
| 出向适配器 | `infrastructure/client/*` | PROD / CRED / PROFILE / DELIVERY / 凭证核销 | 读超时 2000ms、连接超时 1000ms（代码常量） |

### 3.3 为什么没有 MQ、业务缓存与分布式事务

- **没有 MQ**：跨域出口都是同步 best-effort 调用（建配送单、评分、行为事件、分账），失败只记日志。引入 MQ 会多一套投递语义与幂等要求，超出本期交付面。
- **没有业务缓存层**：唯一使用 Redis 的地方是下单幂等槽位；Redis 不可用时下单照常（fail-open 到数据库唯一键），因此「缓存击穿/一致性」不属于本服务机制范围。
- **没有分布式事务**：跨服务动作都发生在本地事务提交之后，且被明确降级为 best-effort；跨月/跨表写入靠同库同会话事务，不引入两阶段提交。代价是「配送单/分账/行为事件可能与订单不一致」，收益是订单主链不被外部依赖拖死。
- **运行形态**：单进程、单数据源；多副本可行——状态推进靠条件更新、调度靠数据库租约，均不依赖进程内锁；但 `TRADE_INSTANCE_ID` 与 `TRADE_WORKER_ID` 在多副本下必须互不相同（E-47）。

## 4. 代码结构与分层

### 4.1 包结构

```
services/trade/src/main/java/com/msz/trade/
├── TradeApplication.java          启动类（只做 run + 包扫描）
├── config/                        配置绑定（@ConfigurationProperties）与 Bean 装配
├── controller/                    入站适配：6 写 + 3 读 + 1 内部读、统一错误出口、健康检查
├── application/
│   ├── order/                     下单/支付/取消/发货/验收、月表定位、写幂等闸门、回补出口
│   ├── query/                     列表/详情/时间轴
│   ├── review/                    互评写入、单品评价聚合
│   ├── schedule/                  自动流转策略、扫描用例、租约接口
│   └── port/                      出向端口（PROD / CRED / PROFILE / DELIVERY / SETTLE 等）
├── domain/support/                业务异常（TradeBusinessException）
├── infrastructure/
│   ├── auth/ client/ idempotency/ redis/ schedule/ sharding/   适配器与基础设施实现
├── repository/                    DAO / Mapper / 幂等存储 / 租约存储
└── pojo/bo|dto|entity|vo/         四子包按 07 号规范落位
```

### 4.2 分层落点

| 层 | 允许依赖 | 本服务实际落点 | 备注 |
|---|---|---|---|
| `controller` | `application`、`pojo`、`domain` | 只做身份、参数、信封 | 返回类型统一 `Envelope<*View>`；身份解析由 `OrderCommandController.actor` 提供并被查询控制器复用 |
| `application` | `domain`、`repository`、`application/port`、`pojo` | 状态机、幂等、越权、事务顺序、跨月归并 | **不 import `infrastructure`**：月表目录以 `OrderMonthLocator` 反转依赖 |
| `domain` | 不依赖外层 | 仅 `TradeBusinessException` 与包说明 | 业务规则当前以事务脚本形态放在 `application`，见 §4.3 |
| `repository` | `pojo/entity`、MyBatis-Plus | 一方法一 SQL；同会话多表写入封装在 DAO | 条件更新与事件写入绑定在同一 DAO 方法内 |
| `infrastructure` | `application/port`、`repository`、`config` | HTTP 客户端、Redis 槽位、租约实现、月表目录 | 端口实现在此，应用层只认接口 |
| `config` | 全部 | 属性绑定与 Bean 装配 | 属性类为只读 record；装配集中在 `TradeOrderConfiguration` / `TradeScheduleConfiguration` / `TradeOutboundConfiguration` |

### 4.3 偏差与取舍（如实登记）

1. **`domain` 层很薄**：业务规则集中在 `application` 的用例类（事务脚本风格），`domain` 当前只有异常类型。这是本服务既有形态，不是本文的主张；若要引入充血模型，需先把状态机与金额规则从用例中抽出，属独立重构。
2. **`application` 直接依赖 `repository`**：同服务内允许应用层调用本域 DAO（不是跨域直连读表）；跨服务读取一律走端口，不允许直接连对方库。
3. **`config` 是六包骨架外的附加包**：本仓库把配置绑定与 Bean 装配统一放 `config/`（07 号规范的目录示意包含 `config/`），不构成「第七个业务包」。
4. **控制器里有一处静态身份解析**：`OrderCommandController.actor` 被查询控制器复用，避免「缺 `X-User-Id` 时一个 401 一个 403」的口径分叉；代价是控制器之间有一处静态耦合。
5. **规则号不在本文复述**：六包骨架与 G-01…G-18 的条款定义以 `docs/standards/07-目录结构与命名约定.md` 与 `scripts/check-java-layering.mjs` 为准，本文只写落点与偏差。

## 5. 领域模型

### 5.1 核心概念

| 概念 | 承载 | 生命周期 | 说明 |
|---|---|---|---|
| 订单 Order | `order_YYYYMM` | 下单 → 支付 → 发货 → 待验收 → 完成/退款中/关闭 | 交易聚合根；金额、费率、收货快照、幂等键都在订单行上 |
| 托管 Escrow | `escrow_YYYYMM` | `FROZEN` → `RELEASED` / `REFUNDED` | 与订单 1:1、同月同分片；记录托管状态与存证哈希，不是资金账户 |
| 订单事件 OrderEvent | `order_event` | 只增不改 | 「谁在何时对哪张订单做了什么」；事件类型派生事件后状态 |
| 互评 TradeReview | `trade_review` | 每单每方至多一条 | 评分 1~5；商品号冗余以支撑按商品聚合 |
| 写幂等记录 | `trade_write_idempotency` | `IN_PROGRESS` → `DONE` | `cancel` / `accept` / `review` 的「同键重放返回首次结果」 |
| 调度租约 | `scheduled_task_lease` | 抢占 → 过期/释放 | 同一任务全局一行；行存在且未过期 = 被占用 |
| 分账 Split（逻辑） | SETTLE | 验收通过后触发 | 本服务只发命令、不落表；`split_record` 权威在 SETTLE |

`dispute` / `return_order` / `home_service` 三张表只存在于**设计口径**（`er.md` 的 8 表清单），本期不建、无实体类、无读写路径；对应 operation 见 §7.3。

### 5.2 订单状态机

```mermaid
stateDiagram-v2
    [*] --> PENDING_PAYMENT: 下单（托管 FROZEN）
    PENDING_PAYMENT --> PAID: 模拟支付
    PENDING_PAYMENT --> CLOSED: 取消 / 15 分钟超时关单
    PAID --> SHIPPED: 卖家发货
    SHIPPED --> PENDING_ACCEPTANCE: 到货（本期无回调，验收时两跳补齐）
    PENDING_ACCEPTANCE --> COMPLETED: 验收通过 / 48 小时超期自动确认
    SHIPPED --> COMPLETED: 验收通过（同事务两跳）
    PENDING_ACCEPTANCE --> REFUNDING: 部分/全额拒收
    SHIPPED --> REFUNDING: 拒收（同事务两跳）
    REFUNDING --> REFUNDED: 退款（本期未交付，事实终态）
    DISPUTING --> CLOSED: 仲裁关闭（本期未交付）
```

- 合法迁移只有图上这些，其余一律 `422 + 3007`。判定不靠「先查后改」，而是 `WHERE order_id = ? AND status = <期望旧值>` 的条件更新，影响 0 行即拒绝。
- `REFUNDING` 是**事实终态**：拒收后托管保持 `FROZEN`，退款链路未交付，读侧只展示不驱动。
- `PENDING_ACCEPTANCE` 与 `SHIPPED` 都受理验收：DELIVERY 到货回调缺失，故在同一事务内先 `SHIPPED → PENDING_ACCEPTANCE`、再推进终态，不跳过链上状态；回调补齐后必须删掉这条兼容分支（§14.2）。
- `DISPUTING` / `REFUNDED` 本期没有写入路径：枚举保留是为了契约与历史数据兼容，不代表能力已交付。

### 5.3 托管状态与资金不变量

| 托管状态 | 进入时机 | 资金语义（对外表述） |
|---|---|---|
| `FROZEN` | 下单成功；拒收后保持 | 货款已由持牌机构冻结，平台未收款 |
| `RELEASED` | 验收通过 / 超期自动确认 | 放款给卖方，平台只计服务费，由 SETTLE 拆分 |
| `REFUNDED` | 取消 / 超时关单 | 托管释放回买家；不是平台退款账户出款 |

不变量：

1. `order.total_amount = escrow.amount`（全额托管）；托管金额不随后续费率调整变化。
2. 订单与托管 1:1、同月同分片；不允许跨月聚合订单详情。
3. 订单状态与托管状态必须在同一事务内推进：不允许「订单已关、钱还冻着」或「订单已完成、托管仍冻结」。
4. `escrow.hash` 是存证哈希链的一环，接口不暴露；`channel_order_no` 是通道证据，允许为空（本期无真实通道）。
5. 平台不留存资金、不做二清：没有平台余额字段，也没有「平台收款账户」概念（R-01）。

### 5.4 事件与状态派生

| event_type | 事件后状态 | 写入方 |
|---|---|---|
| `CREATED` | `PENDING_PAYMENT` | 下单 |
| `PAID` | `PAID` | 支付 |
| `CANCELLED` | `CLOSED` | 取消 / 超时关单（系统动作） |
| `SHIPPED` | `SHIPPED` | 发货 |
| `ACCEPTED` | `COMPLETED` | 验收通过 / 超期自动确认（系统动作） |
| `REJECTED` | `REFUNDING` | 拒收 |
| `REVIEWED` | `COMPLETED` | 预留（本期互评不写时间轴事件） |

系统动作的 `actor_role` 一律 `OPERATOR`、`actor_id` 为空；人工动作按 ACC 六方角色词表写 `CONSUMER` / `MERCHANT`。表外的 `event_type` 在读侧返回空状态，不猜测。

### 5.5 不变量与代码落点

1. **一单一托管**：`escrow.order_id` 唯一；缺失托管属异常数据，详情只记 WARN、不编造金额。
2. **幂等唯一性**：`uk_idem(buyer_id, idem_key)` 是下单幂等的最终事实；Redis 只是前置槽位。
3. **写幂等作用域**：`orderId + operation + 客户端键`；同单的 `cancel` 与 `accept` 复用同一把键也互不干扰。
4. **互评唯一性**：`uk_order_reviewer(order_id, reviewer_id)`，每单每方至多一条；重复提交是 `3007`，不是 500。
5. **时间轴只增**：`order_event` 不更新、不物理删除；时间轴按 `occurred_at` 升序。
6. **金额冻结**：分账金额用订单行冻结的 `fee_rate` 计算，不用当前配置，避免历史订单漂移。
7. **月表路由**：写按 `created_at` 的 UTC 月份路由；只拿到订单号时逐月点查，不从雪花 ID 反推月份。
8. **收货信息只属于买家**：三项快照仅订单详情回给买家本人；卖家与其他角色 `403 + 2002` 且响应不含这三项。

代码落点：状态与事件常量在 `application/order/OrderCommandService`；事件→状态派生在 `application/query/OrderQueryService#statusAfter`；托管与事件同事务写入在 `repository/OrderDao`；互评唯一性与评分映射在 `application/review/ReviewCommandService`；系统动作在 `application/schedule/OrderAutoFlowService`；实体在 `pojo/entity`。

### 5.6 模型缺口

- 争议、退货、上门服务只有概念与契约，没有实体、表与状态机实现。
- 退款没有领域对象：拒收只把订单推进到 `REFUNDING`，没有退款单、退款金额拆分与通道交互。
- 「超时未发货自动催发」没有模型：既无催发事件类型，也无触发阈值配置。
- 验收证据附件当前只记日志条数，不落库（`order_event` 无证据列）；对外不宣称「证据已保存」。

## 6. 关键链路

以下五条链路覆盖本期实现的全部写路径与主要读路径。跨域调用一律在本地事务提交之后发生。

### 6.1 下单（担保下单 + 托管冻结 + 首条事件 + 旁路建配送单）

1. 网关转发并注入身份头；控制器取 `X-User-Id`，缺失即 `401 + 2001`。
2. 校验 `Idempotency-Key`：缺失/空白 `400 + 1001`，超长 `400 + 1002`。
3. 校验收货信息三项（姓名/电话/地址）：任一缺失、空串或纯空白 → `400 + 1001`，且**在抢占幂等槽位之前**拒绝，不落单、不占键。
4. 校验收货坐标（可选、成对）：只传一个、越界或超 6 位小数 → `400 + 1002`，同样不落单；都不传合法。
5. 幂等第 1 层：Redis `SET NX` 抢占 `trade:idem:{buyerId}:{idemKey}`；已被占用 → `409 + 3008`。Redis 不可用 → 记 WARN、视为抢占成功（fail-open），由第 2 层兜底。
6. 读 PROD 商品（fail-closed）并校验在售；携带秒杀凭证时先判「同键订单是否已存在」，再向 PROD 原子核销凭证并校验商品匹配。
7. 解析卖家账户（fail-closed），按商品单价 × 数量算总额（两位小数、四舍五入），费率取 `trade.fee-rate`（启动期已校验区间）。
8. 组装订单（`PENDING_PAYMENT`、收货三项快照、幂等键、费率）、托管（`FROZEN`、哈希链存证）、首条 `CREATED` 事件。
9. **同一 SqlSession 一次提交**订单 + 托管 + 事件；`uk_idem` 命中 → 整体回滚并返回 `409 + 3008`，不会出现「订单有了托管没有」。
10. 事务提交后两个旁路：PROFILE 行为事件、建配送单（见 6.2），均 best-effort。
11. 返回订单号与托管状态 `FROZEN`。

失败分支：缺键/缺收货项/坐标非法 → `400` 且无副作用；槽位占用或唯一键命中 → `409 + 3008`，不产生第二张订单、不重复冻结托管；PROD 不可达或商品不在售 → `5002`/业务码且不落单（非 3008 失败会释放 Redis 槽位）；凭证已核销后落库失败 → 凭证无法回滚（已知代价，记 WARN 供人工补偿，P-47）；建单或埋点失败 → 下单仍成功，只记 WARN。

### 6.2 建配送单（下单后旁路）

1. 订单事务提交后调用 `OrderDeliveryWiring#afterOrderCreated`。
2. 三条齐备性同时成立才继续：收货坐标成对存在；收货详址非空且长度 ≤ 200（DELIVERY 契约上限）；取货点三项齐备且供应商绑定非禁用。
3. 任一不满足 → 记 WARN（含可辨识原因）并返回，**不调 DELIVERY**。
4. 调 DELIVERY 内部建单，幂等键 `trade-delivery:<orderId>`；读超时 2000ms、连接超时 1000ms。
5. 返回合法配送单号 → 独立条件更新写回 `delivery_order_id`（`WHERE delivery_order_id IS NULL`，先写者胜）。
6. 超时 / 5xx / 不可达 / 响应不合法 → 只记 WARN「配送单未建」，订单不回滚、不重试、不造假号。

`delivery_order_id` 只读回显，未建单时为 `null`；**不得**用交易单号或空串兜底。建单与订单非原子，补偿/重试任务本期不做。

### 6.3 支付与取消

**支付**：按订单号定位月表行（逐月点查，命中后用真实 `created_at` 走后续），查无 → `404 + 3006`；仅买家本人，否则 `403 + 2002`；已 `PAID` → 幂等返回首次 `paidAt`（取首条 `PAID` 事件的发生时刻，不改写）；`PENDING_PAYMENT` → 「状态 + `PAID` 事件」同事务条件更新，0 行时回读，若并发下已 `PAID` 仍幂等返回，否则 `3007`；成功后 PROFILE 支付事件（best-effort）。支付不要求也不读 `Idempotency-Key`，幂等由状态机保证。

**取消**：定位 + 仅买家本人；`Idempotency-Key` 必填，写幂等闸门作用域 `orderId + cancel`，同键重放直接返回首次结果（不再条件更新、不再写第二条事件）；「订单 `CLOSED` + 托管 `FROZEN → REFUNDED` + `CANCELLED` 事件」同事务条件更新，托管 0 行则整笔回滚；0 行（重复取消、已支付、已发货等）→ `422 + 3007`；成功后经**唯一出口** `StockBackfillOutlet` 触发一次库存回补（`TRIGGER_CANCEL`）。出口默认实现只记「回补待定 P-30」，**不写库存数字**；出口异常被吞掉，不影响取消成功。回补去重是 JVM 内 `ConcurrentHashMap`：只在单进程内有效，重启后同单可再触发一次，**不是全局幂等**（P-30 待下沉到幂等表）。

### 6.4 到货验收（放款 / 拒收）

1. 定位订单；仅买家本人（卖家也是 `403 + 2002`）。
2. MFA 闸门：`X-User-Mfa` 必须逐字 `true`，否则 `403 + 2003`；身份校验先于 MFA，避免非买家探测 MFA 缺失。
3. `Idempotency-Key` 必填；写幂等作用域 `orderId + accept`，同键重放返回首次 `status|action`。
4. 受理态：`PENDING_ACCEPTANCE` 直接受理；`SHIPPED` 也受理（同事务两跳）。其余状态 `3007` 且不改数据。
5. `ACCEPTED`：订单 → `COMPLETED`、托管 → `RELEASED`、写 `ACCEPTED` 事件、事务提交后调分账（best-effort）与 PROFILE 事件。
6. `PARTIAL_REJECT` / `FULL_REJECT`：订单 → `REFUNDING`、**托管保持 `FROZEN`**、写 `REJECTED` 事件、不调分账；停在中态（退款链路未交付）。
7. `order.accepted_at` 通过/拒绝都写（验收动作时刻）。
8. 验收证据附件只记日志条数，不落库、不宣称已保存。

失败面：MFA 缺失 `2003`、越权 `2002`、状态不允许 `3007`、事务异常 `5000`（订单与托管整体回滚）。分账失败只记 WARN「分账未执行」，不回滚已完成订单——钱已放出去，分账记录失败不能把交易打回验收前。

### 6.5 履约时效自动流转（调度）

1. `@Scheduled(fixedDelay)` 按 `trade.schedule.scan-interval-ms` 触发；首轮延迟 `initial-delay-ms`。
2. 抢 `scheduled_task_lease` 中 `task_name = trade.order-auto-flow` 的租约；抢不到只记 INFO 返回，不扫库。
3. 抢到后按「现有月表」逐月扫描：`PENDING_PAYMENT` 且 `created_at <= now - 15m`、`PENDING_ACCEPTANCE` 且进入待验收时刻 `<= now - 48h`；每张月表每方向至多 `batch-size` 行，最老优先。
4. 超时关单：复用取消事务（订单 `CLOSED` + 托管 `REFUNDED` + `CANCELLED` 系统事件）条件更新；0 行即跳过；成功后经回补出口触发 `TRIGGER_TIMEOUT_CLOSE`。
5. 超期自动确认：复用验收事务（订单 `COMPLETED` + 托管 `RELEASED` + `accepted_at` + `ACCEPTED` 系统事件）；0 行即跳过；成功后调分账（best-effort）。
6. `finally` 释放租约；单行失败只记 ERROR 并继续，下一轮会再扫到它（状态没变 = 仍满足条件）。
7. 阈值、频率、批量、租约 TTL 六项均可配（E-51），调度默认开启、不设开关。

「进入待验收的时刻」取 `COALESCE(shipped_at, created_at)`：订单表没有单独的「进入待验收」列，且加列不在本期写域；用发货时刻起算 48 小时，刚发货的订单不会被误判超期。未实现：**超时未发货自动催发**（既无扫描条件也无催发事件）。多副本安全由「租约互斥 + 条件更新」两层保证：即使租约偶发双执行，状态也只会推进一次。

### 6.6 列表、详情与时间轴

**列表**：角色分流（`CONSUMER` 按 `buyer_id`、`MERCHANT` 按 `seller_id`，其他角色含监管 → `403 + 2002`）；`status` 筛只接受 9 个合法枚举，非法 `400 + 1003`；分页默认 1/20、上限 100；对现有月表逐月查（每表取 `offset + size` 条），内存按 `created_at DESC, order_id DESC` 归并后截取，`total` 为各月计数之和——**不 UNION、不扫全表**。

**详情**：按订单号逐月定位；仅买家本人（卖家也 `403 + 2002`）；聚合同月 `order` + `escrow`；分账块按订单冻结费率计算金额，`status` 恒 `PENDING`（权威在 SETTLE）；不返回托管哈希、不返回任何平台余额或收款凭证字段；收货三项只回买家本人。

**时间轴**：买家、卖家、`REGULATOR` 可见，其余 `403 + 2002`；按 `occurred_at` 升序读 `order_event`；无事件返回空数组（HTTP 200）；每条事件的状态由 `event_type` 派生，表外类型返回空、不猜测。

**跨月与降级**：月表清单来自 `OrderMonthCatalog` 的短缓存；新增月份表未建时，该月订单不可见/不可定位——这是「月表创建由运维承接」的直接后果，排障见 §12。

## 7. 接口契约

### 7.1 口径

- 契约唯一出处是 `services/trade/docs/openapi.yaml`；请求体、响应体、字段约束、示例一律以该文件为准，本节不复制字段与结构。
- 本节只回答两件事：**哪些 operation 本期交付、哪些没有**，以及未交付项的去向。交付状态只有三种：`已交付`（本期实现、有对应控制器与测试）、`未交付`（契约有、本期不落）、`内部读`（服务端间通道，不计入公开 operation）。
- 规模口径：本期**交付 9 条公开 operation、未交付 10 条**；两条清单之和即契约 `paths` 下的 operation 全集（以契约文件为准，本文不复述总数）。未交付条数与「契约 operation 数 − 已交付数」的实测差额一致，核对方法见 §7.4 与附录「自检命令」。

### 7.2 已交付（9 条）

- `POST /trade/orders` —— 担保下单：校验幂等键与收货信息、冻结托管、写首条事件、旁路建配送单。缺键/缺收货项 `400 + 1001`、同键重放 `409 + 3008`、依赖不可用 `5002`。**已交付**。
- `GET /trade/orders` —— 订单列表：按角色分流、状态筛选、跨月内存归并分页。非放行角色 `403 + 2002`。**已交付**。
- `GET /trade/orders/{orderId}` —— 订单详情：订单 + 托管 + 分账块聚合；仅买家本人；收货三项只回本人。**已交付**。
- `POST /trade/orders/{orderId}/pay` —— 模拟支付：状态机幂等，重复支付返回首次支付时刻；不改写、不要求幂等键。**已交付**。
- `POST /trade/orders/{orderId}/cancel` —— 取消待支付订单：带 `Idempotency-Key`，订单关闭 + 托管释放 + 事件同事务，触发回补出口。**已交付**。
- `GET /trade/orders/{orderId}/events` —— 订单时间轴：买家/卖家/监管可见，按事件发生时刻升序，状态由事件类型派生。**已交付**。
- `POST /trade/orders/{orderId}/ship` —— 卖家发货：`PAID → SHIPPED`，条件更新 0 行即 `422 + 3007`；物流信息本期只记日志。**已交付**。
- `POST /trade/orders/{orderId}/accept` —— 到货验收：MFA 必过、`Idempotency-Key` 必填、受理 `SHIPPED` 两跳；通过则放款 + 分账（best-effort），拒收停在 `REFUNDING`。**已交付**。
- `POST /trade/orders/{orderId}/review` —— 交易互评：仅交易双方、仅已完成订单、每方一次；评分事件上报 CRED（best-effort）。**已交付**。

补充：`/health` 是进程健康检查端点，**不在公开契约的 `paths` 内**，不作为 operation 计入；它的存在只说明进程可启动，不代表业务能力。

### 7.3 未交付（10 条，逐条）

**退款（1 条）**

- `POST /trade/orders/{orderId}/refund` —— 未交付。**原因**：退款通道、分账反向执行与退款状态机均未实现；拒收后订单停在 `REFUNDING`（事实终态），托管保持 `FROZEN`，没有退款动作把托管转成 `REFUNDED` 并出款。**去向**：§14.1 R1。

**争议（2 条）**

- `POST /trade/orders/{orderId}/dispute` —— 未交付。**原因**：争议表本期不建（设计 8 表中的 `dispute` 不在物理 6 表内），无争议单落库、无证据附件与仲裁流程。**去向**：§14.1 D1。
- `GET /trade/disputes/{disputeId}` —— 未交付。**原因**：同上，没有争议单可查；仲裁结论的脱敏公示也未实现。**去向**：§14.1 D1。

**退货（3 条）**

- `POST /trade/orders/{orderId}/return` —— 未交付。**原因**：退货表本期不建（`return_order` 不在物理 6 表内），退货申请与六态状态机未实现。**去向**：§14.1 T1。
- `POST /trade/returns/{returnId}/review` —— 未交付。**原因**：同上，没有退货审核对象；驳回原因、审核时刻等字段无落点。**去向**：§14.1 T1。
- `POST /trade/returns/{returnId}/ship-back` —— 未交付。**原因**：同上，寄回/上门取件环节未实现，且与售后物流、退款动作强耦合。**去向**：§14.1 T1。

**上门服务（3 条）**

- `POST /trade/home-service` —— 未交付。**原因**：上门服务表本期不建（`home_service` 不在物理 6 表内），独立服务单流（预约 → 接单 → 上门 → 完成）未实现。**去向**：§14.1 H1。
- `GET /trade/home-services` —— 未交付。**原因**：同上，无服务单可查。**去向**：§14.1 H1。
- `POST /trade/home-services/{orderId}/accept` —— 未交付。**原因**：同上，服务方接单与角色校验未实现。**去向**：§14.1 H1。

**未成年人校验（1 条）**

- `POST /trade/order/age-check` —— 未交付。**原因**：下单链路未接年龄判定，本期既无独立校验端点，也没有在下单事务前置的拦截逻辑；该能力依赖的年龄数据来源与跨服务字段尚未登记。**去向**：§14.1 A1。

> 未交付的共同口径：**契约保留、实现面不落**。这些路径出现在契约里不等于能力存在；联调、前端与自动化都不得按「已可用」对待。任何一条补齐后，必须同步改本节、§14 的债表、以及登记表里的实现程度。

### 7.4 差额核对

- 已交付 9 条（§7.2）+ 未交付 10 条（§7.3）= 契约 `paths` 下的 operation 全集（数值以 `openapi.yaml` 为准）。
- 未交付条数与「契约 operation 数 − 已交付数」的差额一致：差额 = 10，清单也正好 10 条，没有遗漏、没有把内部读混入公开 operation。
- 核对方式：用附录的 operation 统计命令按 method 键数出契约 operation 数，减去本节已交付 9 条，应等于 §7.3 的 10 条。**不要**用「路径条数」代替「operation 条数」——一个路径可以挂多个 method。

### 7.5 内部读通道（不计入公开 operation）

单品评价聚合：路径 `/trade/internal/items/{itemId}/reviews`，服务端间通道，只认 `X-Internal-Token`（非 Bearer），不进公开 `paths`，写在契约文末 `x-external-interfaces` 附录。调用方是 PROD 的商品评价聚合与 ASSIST 的推荐权重；网关命中内部前缀返回 `404 + 3006`，前端不可达。鉴权 fail-closed：服务端未配置 Token、请求缺失、取值不符都返回 `401 + 2001`，且发生在任何库读取之前。响应与 PROD 的评价分页同形，无评价返回合法空聚合（HTTP 200）。

### 7.6 契约一致性守卫

- 契约 ↔ 产物漂移：`node scripts/check-contract-drift.mjs --report`（只报告，不改文件）。
- 文档引用可解析：本文所有「方法 + 路径」引用都能在 `openapi.yaml` 顶层 `paths` 解析；外部服务路径（DELIVERY 建单、SETTLE 分账、CRED/PROFILE 事件、PROD 内部核销）**不带 method 前缀**书写，避免被误认为本服务 operation。
- 字段级契约不进本文：需要请求/响应结构时直接读契约，避免出现第三份会过期的字段说明。

## 8. 数据与存储

### 8.1 介质划分

| 介质 | 承载 | 是否权威 | 说明 |
|---|---|---|---|
| MySQL 8（InnoDB / utf8mb4） | 6 张物理表 | **是** | 订单、托管、互评、事件、调度租约、写幂等；事务与唯一键都在这里 |
| Redis | 下单幂等前置槽位 `trade:idem:{buyerId}:{idempotencyKey}` | 否 | 仅挡并发重放；不可用时降级到数据库唯一键，下单不失败 |
| OSS | 证据附件对象键 | 否（内容） | 只存对象键，不存文件；本期验收证据不落库 |
| SETTLE | 分账记录 `split_record` | 是（本域不落表） | 只触发分账、不建表、不存分账金额明细 |

**资金不落平台账户**（R-01）：MySQL 里没有平台余额表、没有收款账户表；`escrow` 记录的是持牌机构的托管状态与存证，不是平台可支配资金。

### 8.2 六张物理表

| 表名 | 类别 | 分片 | 主键 / 索引用途 | 写入方 | 用途 |
|---|---|---|---|---|---|
| `order_YYYYMM` | 业务 | **按月分表**；M2 再按 `buyer_id` hash 二级；分片键 `buyer_id` + `created_at` | 主键 `order_id`；下单幂等由唯一键承担；状态扫描按状态 + 时间 | 下单、支付、取消、发货、验收、调度、配送单号写回 | 订单聚合根：状态、金额、费率、收货快照、配送单号 |
| `escrow_YYYYMM` | 业务 | **随订单同月同分片**（冗余 `buyer_id`）；分片键 `buyer_id` + `created_at` | 主键 `escrow_id`；订单 1:1 由唯一键保证 | 下单、取消、验收、调度 | 托管状态、金额、通道号、存证哈希 |
| `trade_review` | 业务 | **不分片**（阈值触发再分，预留 `order_id` + `created_at`） | 主键 `review_id`；订单 + 评价人唯一；按商品 + 时间聚合 | 互评 | 双方互评与按商品聚合 |
| `order_event` | 业务 | **不分片**（按 `order_id` 聚合的只增流水） | 主键 `event_id`；按订单 + 发生时间检索 | 下单、支付、取消、发货、验收、调度 | 订单时间轴，「事件后状态」由事件类型派生 |
| `scheduled_task_lease` | 基础设施 | **不分片**（全局单表） | 主键 `task_name`（任务名即身份，不另建唯一键） | 定时触发点 | 多副本调度互斥：行存在且未过期 = 被占用 |
| `trade_write_idempotency` | 基础设施 | **不分片**（按 `idem_key` 点查） | 主键 `idem_key`（`order_id:operation:客户端键`）；按订单排障 | 取消、验收、互评 | 写操作幂等：首次结果快照与占位状态 |

口径说明：

- **业务 4 张 + 基础设施 2 张 = 物理 6 张**。业务 4 张中只有 `order_YYYYMM` / `escrow_YYYYMM` 按月分表，`trade_review` / `order_event` 不分片；基础设施 2 张均不分片、无月表、不随 `created_at` 路由。
- 设计口径是 8 张表：`order` / `escrow` / `dispute` / `return_order` / `trade_review` / `home_service` / `order_event` + `split_record`（逻辑标注，权威在 SETTLE）。其中 `dispute` / `return_order` / `home_service` **本期不建表**，`split_record` 不属本域——这就是「设计 8 表、物理 6 表」的差额来源，与未交付 operation 一一对应。
- 表结构、列类型、默认值、完整索引清单见 `er.md` 与 `db/migration/` 的 DDL；本文不复制字段，也不把索引清单当成第二份 DDL。

### 8.3 收货信息（快照 + 必填校验 + 仅买家可见）

- **落点**：随订单落同一个月表，三个快照列（姓名 / 电话 / 地址），不建独立收货表、不放进托管表。原因：跨月 JOIN 被分片规则禁止，收货信息必须与订单同行。
- **写入**：下单三项必填，任一缺失/空白 → `400 + 1001`，且**在抢占幂等槽位之前**拒绝（不落单、不占用键）；列本身可空，是为了兼容历史行与滚动发布期的旧实例（「先加列后收紧」）。
- **读取**：仅订单详情回给**买家本人**；卖家与其他角色 `403 + 2002`，响应不含这三项。输出侧按 R-03 做脱敏展示。
- **坐标不落库**：收货经纬度只用于下单当次「是否建配送单」的判定，不建列、不可回查；历史订单无法回查收货坐标。这是明确的取舍，不是遗漏。
- **配送单号**：`delivery_order_id` 单独一列、可空、只读回显；未建单 / 历史行 / 未带坐标 / 取货点未登记 / DELIVERY 不可用时都是 `null`，**不得**用交易单号或空串兜底（P-61）。
- **可空性债务（结论，非字段定义）**：收货三列当前一律可空，把三列收紧为 `NOT NULL` 属独立后续变更，前置条件是旧实例全部下线且历史行可判定。字段类型与可空性以 `services/trade/docs/er.md` 为准，本节只记这笔债及其收债前置。

### 8.4 写操作幂等键

本服务有三层幂等，作用域与承载介质不同，不能混写：

1. **下单（`POST /trade/orders`）**：客户端 `Idempotency-Key` 必填。
   - 第 1 层：Redis `SET NX` 抢占 `trade:idem:{buyerId}:{idempotencyKey}`，TTL 由 `trade.idempotency-ttl` 控制；不可用时 fail-open。
   - 第 2 层：数据库 `uk_idem(buyer_id, idem_key)`，NULL 豁免；跨进程、跨月、Redis 失效后都由它兜底。
   - 两层命中都是 `409 + 3008`，不产生第二张订单、不重复冻结托管。
2. **写操作（`/cancel`、`/accept`、`/review`）**：客户端 `Idempotency-Key` 必填，作用域 `orderId + operation + 客户端键`。
   - 承载：`trade_write_idempotency`（主键 `idem_key = order_id:operation:客户端键`），不依赖 Redis。
   - 语义：首次请求写 `IN_PROGRESS` 占位 → 业务动作成功写 `DONE` 并回填首次结果快照 → 同键重放直接返回快照（`cancel` 返回 `CLOSED`、`accept` 返回 `status|action`、`review` 返回互评号），不重复写事件、不重复变更托管、不重复上报 CRED。
   - 并发：首请求仍在执行时，同键第二个请求等待约 2 秒仍见 `IN_PROGRESS` → `409 + 3008`；首次业务异常时释放占位，同键可重试。
   - 正确性不依赖 Redis：Redis 若可用只作前置缓存；本机/CI 无 Redis 时语义不变。
3. **状态机幂等（不依赖幂等键）**：`/pay` 重复支付幂等返回首次 `paidAt`；`/ship` 重复发货是 `3007`（发货未声明幂等键）；调度自动流转靠条件更新，0 行即跳过。
4. **跨服务幂等**：建配送单用 `trade-delivery:<orderId>` 作为对 DELIVERY 的幂等键；分账、评分、行为事件当前是 best-effort，没有本地重试表。

过期与清理：`trade_write_idempotency.expires_at` 本期**只写不清理**，正确性不依赖过期时间；清理任务与 P-30 同线待定。

### 8.5 调度落点

| 项 | 落点 | 说明 |
|---|---|---|
| 触发 | `infrastructure/schedule/OrderAutoFlowScheduler` 的 `@Scheduled(fixedDelay)` | 上一轮跑完再计时，避免堆积；首轮延迟避开启动期迁移/预热；无开关，默认开启 |
| 互斥 | `scheduled_task_lease`（`task_name = trade.order-auto-flow`） | 条件更新抢占 + 缺失才插入 + 回读判定；**不用 affectedRows 判定是否抢到**；`finally` 释放 |
| 扫描 | `OrderAutoFlowService#runOnce` + `OrderMonthLocator` | 按现有月表逐月、每方向 `LIMIT batch-size`、最老优先；不 UNION、不全表扫 |
| 推进 | `repository/OrderDao` 的条件更新 | 关单复用取消事务、自动确认复用验收事务；事件与状态同事务，托管 0 行整笔回滚 |
| 系统事件 | `order_event`（`actor_role = OPERATOR`、`actor_id = NULL`） | 关单写 `CANCELLED`、自动确认写 `ACCEPTED`；`note` 写真实阈值与「系统自动」原因 |
| 阈值 | `trade.schedule.*`（E-51 六项） | 15 分钟关单、48 小时自动确认；频率、首延迟、批量、租约 TTL 均可配 |
| 时钟 | UTC 墙钟、毫秒精度 | 判定用精确时刻，事件文案自适应秒/分钟/小时 |

「进入待验收的时刻」取 `COALESCE(shipped_at, created_at)`：订单表没有「进入待验收」列，48 小时从发货时刻起算；刚发货的订单不会被误判超期。代价是该表达式用不上 `created_at` 索引，靠状态+时间索引的 status 前缀收窄候选、再 `LIMIT` 截断。

### 8.6 事务边界

**本地事务单元**（同库、同 SqlSession，要么全成要么全滚）：

| 用例 | 一个事务内包含 | 边界语义 |
|---|---|---|
| 下单 | 订单 + 托管 + 首条 `CREATED` 事件 | 唯一键冲突时三者一起回滚，不产生半成品 |
| 支付 | 订单状态 + `PAID` 事件 | 事件写失败则状态回滚，不出现「已支付但时间轴缺事件」 |
| 取消 / 超时关单 | 订单 `CLOSED` + 托管 `REFUNDED` + `CANCELLED` 事件 | 托管 0 行整笔回滚，不允许「订单已关、钱还冻着」 |
| 发货 | 订单 `SHIPPED` + `shipped_at` + `SHIPPED` 事件 | 条件更新 0 行即 `3007` |
| 验收 / 自动确认 | （可选两跳）+ 订单终态 + 托管（仅通过时 `RELEASED`）+ `accepted_at` + 事件 | 托管 0 行整笔回滚，不允许「订单已完成、钱还冻着」 |
| 互评 | 单条互评行 | 唯一键冲突翻 `3007`；CRED 上报在事务之外 |
| 配送单号写回 | 单条条件更新（`WHERE delivery_order_id IS NULL`） | 独立事务、先写者胜，0 行只记 WARN |

**事务外动作**（本地事务提交后才执行，失败不回滚）：建配送单、配送单号写回、分账执行（SETTLE 桩）、CRED 评分事件、PROFILE 行为事件、库存回补出口（只登记「待定」，不写库存）。

**边界结论**：不跨月开事务、不跨库开事务、不跨服务开分布式事务。跨月查询用「逐月查 + 内存归并」，跨服务一致性用「本地事务 + best-effort + 对账/人工补偿」；资金链路的最终一致性依赖幂等键、状态机与每日对账（与 SETTLE 联动）。

### 8.7 迁移脚本

| 脚本 | 用途 | 关键口径 |
|---|---|---|
| `V1__trade_schema.sql` | 建 4 张业务表：`order_202611` / `escrow_202611` / `trade_review` / `order_event` | 只建编写当月月表；不预建未来月表；运行期无自动 DDL |
| `V2__trade_order_receiver.sql` | 当月订单表加收货三列 + 建 `scheduled_task_lease` | 只加列不收紧：三列可空、不回填历史行，避免滚动发布期旧实例写入失败 |
| `V3__trade_write_idempotency.sql` | 建 `trade_write_idempotency` | 写操作幂等的唯一事实源；不依赖 Redis |
| `V4__trade_order_receiver_all_months.sql` | 对**已存在**的全部订单月表逐表补齐收货三列 | 遍历 `information_schema`、缺哪列补哪列、可重复执行；**不创建月表** |
| `V5__trade_order_delivery_order_id.sql` | 对**已存在**的全部订单月表追加 `delivery_order_id` | 可空、无默认值、不回填；不创建月表；缺哪列补哪列 |

- **月表由谁创建**：V1 只建当月；后续月份由运维/后续任务按 `CREATE TABLE order_YYYYMM LIKE order_202611` 或「按 V1 建表 + V2/V5 同款补列」创建，**必须带上收货三列与配送单号列**，否则新月份写入报 `Unknown column`。运行期不做自动 DDL。
- **为什么 V4 另开一支而不改 V2**：V2 已在环境应用，改内容会改 Flyway checksum 使 `validate` 失败；且 V2 之后可能已存在结构更早的月表。两支互不依赖。
- **回滚**：三列与配送单号列均可空，回滚是 `DROP COLUMN`，无数据丢失；`trade_write_idempotency` 与租约表可整表删除（不影响订单主链正确性，但会丢幂等快照与调度互斥）。
- 迁移在启动期由 Flyway 执行（`baseline-on-migrate: true`、`baseline-version: 0`）；本服务不手工执行 DDL。

### 8.8 分片与查询约束

- **写入路由**：按 `created_at` 的 UTC 月份改写为 `order_YYYYMM` / `escrow_YYYYMM`；`escrow` 随订单同分片，保证「订单 + 托管」详情不跨分片。
- **按订单号定位**：只拿到 `order_id` 时逐月点查（`OrderMonthLocator` 提供现有月表清单），命中后再用真实 `created_at` 走条件更新与托管读写；**不从雪花 ID 反推月份**（L2 号段兜底期间主键不含时间戳）。
- **列表**：逐月查 + 内存归并，禁用 `UNION`；`total` 为各月计数之和。
- **禁止**：跨分片 JOIN、跨月聚合进 OLTP 主库、全表扫描；跨月对账/监管汇总走异步或从库。
- **热点**：分片键用 `buyer_id` 而不是订单主键；雪花 ID 低 12 位是毫秒内序列，直接当 hash 键会打散热点。
- **二级 hash 分片**是 M2 分库时的事，本期只落「按月分表 + 按 `buyer_id` 下推」的代码约束。

### 8.9 字段与索引的引用纪律

本文只写到「表名 / 分片键 / 事务边界 / 迁移脚本 / 幂等键语义」这一层。列名、类型、可空、默认值、枚举取值与完整索引定义一律以 `er.md` 与迁移脚本为准；两者冲突时以 DDL 为准，DDL 与契约冲突时以契约的语义为准并回写 `er.md`。任何字段级变更（加列、收紧、改索引）都必须先改 DDL 与 `er.md`，再改本文的结论（如果结论受影响）。

## 9. 横切机制

### 9.1 鉴权与身份

- **入站身份**：生产由网关在转发时注入 `X-User-Id` / `X-User-Role` / `X-User-Mfa`；`infrastructure/auth/TrustedHeaderAuthFilter` 解析后写入请求属性，控制器优先读属性、缺失时按同一口径从请求头兜底（切片测试不注册过滤器）。
- **fail-closed**：两条路径都缺 `X-User-Id`、或账号号非法 → `401 + 2001`，且在任何业务视图组装之前抛出。
- **越权**：订单详情/验收/取消/支付仅买家本人；发货仅卖家本人；互评仅交易双方；时间轴额外放行监管角色；订单列表只放行买家/卖家。非本人 → `403 + 2002`，响应不含商品名、金额与收货信息。
- **MFA**：验收是放款类敏感操作，`X-User-Mfa` 必须逐字 `true`（`TRUE`、`1` 均不通过），否则 `403 + 2003`；身份校验先于 MFA。
- **内部通道**：单品评价读只认 `X-Internal-Token`，与 `X-User-*` 互不替代；服务端未配置 Token 时拒绝所有请求（不允许「忘配即免鉴权」）。
- **网关边界**：公开路径经 `/api/v1/trade/**` 转发；内部前缀在网关被拦为 `404 + 3006`，前端不可达。

### 9.2 幂等

三层幂等的完整语义见 §8.4，这里只补充设计取舍：

- **为什么下单要两层**：Redis 挡并发重放（低延迟），唯一键挡跨进程、跨月与 Redis 失效后的重放（最终事实）。只有 Redis 会在故障时丢幂等，只有唯一键会在并发时打到数据库并返回冲突而非首次结果——两层合起来才是「不重复下单 + 可重试」。
- **为什么写操作要显式键而不是只靠状态机**：状态机对 `/cancel`、`/accept` 是幂等的，但**时间轴事件不是**——重放会多写一条事件；`/review` 虽有唯一键兜底，重放会走异常分支返回 `3007` 而不是首次结果。显式键同时解决「返回首次结果」与「不重复写事件/评价」。
- **为什么写幂等落数据库而不是 Redis**：本机与 CI 无 Redis；若只靠 Redis fail-open，重放会落到状态机返回 `3007`，不满足「同键重放返回首次结果」。数据库表是唯一事实源，Redis 只做可选前置缓存。

### 9.3 事务与最终一致性

见 §8.6。补充两条横切结论：

- **不做补偿事务框架**：跨域失败只记可辨识 WARN（「配送单未建」「分账未执行」「回补待定 P-30」），由人工/对账兜底；没有重试队列、没有本地消息表。
- **资金一致性**：幂等键 + 状态机 + 条件更新保证单库内不重复扣款/入账；跨服务（SETTLE）的最终一致靠每日对账补差（与 SETTLE 联动），本期分账是桩，对账尚未联调。

### 9.4 脱敏、加密与存证

- **R-03 数据分级**：订单详情只回买家本人；买卖双方名称是脱敏快照（如「李\*店」），权威实名在 ACC，本服务不复制实名原文；争议结论若未来交付，必须脱敏公示。
- **收货信息**：三项快照仅买家本人可见；输出侧脱敏由展示层按口径处理。
- **加密**：上门服务地址按设计是 AES-256-GCM 密文存储（该表本期不建，能力未落地）；本期没有其他列级加密。
- **存证**：托管哈希链（SHA-256，前链哈希 + 行数据 + 时间戳）只增不改，接口不暴露 `hash`；通道交易号是证据链一环，本期允许为空。
- **审计**：`order_event` 只增不改，操作留痕不删除；审计日志保留 ≥6 个月（平台基线），本期没有独立审计表。

### 9.5 缓存与 Redis 降级

- **唯一用途**：下单幂等槽位。没有商品缓存、没有会话缓存、没有分布式锁。
- **降级**：连接失败、超时、命令报错一律记 WARN 并视为抢占成功（fail-open），由数据库唯一键兜底；释放失败只让键在 TTL 内多占一会儿（表现为一次多余 `3008`），不替换原始业务异常。
- **不依赖 Redis 的能力**：写操作幂等、调度互斥、状态机全部不依赖 Redis；本机/CI 无 Redis 也能跑通主链与测试。

### 9.6 限流、熔断与出向治理

- 本服务**不内置**限流、熔断、重试框架；入口流量治理归网关（路由、限流档位以 `services/gateway/docs/README.md` 为准），本文不复述网关档位。
- 出向调用只有超时（读 2000ms / 连接 1000ms）与失败语义，没有熔断器；PROD 商品读 fail-closed，其余 best-effort。
- 这是明确的缺口：下游持续不可用时，本服务会持续发请求并按失败语义降级，没有自动熔断保护。补齐方向见 §14.2。

| 出向 | 地址来源 | 超时 | 失败语义 |
|---|---|---|---|
| PROD 商品/卖家/取货点/凭证 | E-43 / 内部接口 | 读 2000ms、连接 1000ms | 商品/卖家/凭证 fail-closed；取货点缺失只跳过建单 |
| CRED 评分事件 / PROFILE 行为事件 | E-43 | 读 2000ms | best-effort，只记 WARN |
| DELIVERY 建单 | E-60 | 读 2000ms、连接 1000ms | best-effort，只记 WARN「配送单未建」 |
| SETTLE 分账 | 未登记地址（桩） | — | 只记 WARN「分账未执行」，不回滚 |

所有出向都带 `X-Internal-Token` 或按对端要求带身份头；不重试、不伪造成功。地址与超时的唯一出处是 `docs/联调口径/env.md`，本文只写失败语义。

### 9.7 时钟、错误信封与错误码

- **时钟**：存储 UTC、毫秒精度；输出按 Asia/Shanghai 展示（平台统一口径）。`occurred_at` 是业务发生时刻，`created_at` 是落库时刻，两者可以不同；时间轴排序用 `occurred_at`。
- **信封**：所有响应走平台统一信封（成功带数据与 `traceId`，失败带错误码与消息）；错误码来源是 `_common` 与契约，本文不复述码表。
- **行为口径**：参数缺失/格式错 → `400`；未认证 → `401`；越权或 MFA 未通过 → `403`；状态不允许/重复 → `422`；依赖不可用 → `504` 或 `5002`；未知异常 → `500`。码值以契约与 `_common` 为准。
- **拒绝时机**：拒绝发生在业务视图组装之前，错误响应不含商品名、金额、收货信息。

## 10. 非功能与容量

### 10.1 可用性

- 本服务按交易核心链路定级 **L1（≥99.95%）**（`README.md` §4.2 的结论；SLO 基线口径见 `BASELINE.md`）。
- 单点依赖：MySQL 是硬依赖，不可用时无法下单/查询；Redis 不是硬依赖；PROD 在商品读上是硬依赖（fail-closed），CRED / PROFILE / DELIVERY / SETTLE 不是。
- 容灾：平台基线是同城双活 + 异地灾备（RPO ≤15min、RTO ≤30min，L1）；本服务自身没有跨机房写入逻辑，依赖数据库层容灾。

### 10.2 性能

- **待补充**：仓库内没有本服务的接口压测、容量标定或线上观测记录，本文不给出 QPS、P95/P99 或连接数结论。
- 需求基线（非实测）：核心读首屏 P95 ≤2s、核心写 P95 ≤3s、API P95 ≤500ms / P99 ≤1s，见 `README.md` §4.1 与 `BASELINE.md`；这些是目标，不是本服务的实测结果。
- 已知性能相关设计：列表逐月查 + 内存归并（月表数量增长会线性增加查询次数）；调度单轮每表每方向 `LIMIT batch-size`；月表按月隔离避免单表膨胀。

### 10.3 并发与线程

- Web 层使用 Spring Boot 默认线程池（本服务未自定义 Tomcat 线程参数）；数据库连接池也未在本服务显式配置，取 Spring Boot 默认（容量结论待补充）。
- 调度使用 Spring 默认调度线程（`@EnableScheduling` 在 `TradeScheduleConfiguration`，未自定义 `TaskScheduler`）；`fixedDelay` 语义保证上一轮跑完再计时，不会自我堆积。
- 并发正确性不靠进程内锁：状态推进用条件更新，调度用数据库租约；`synchronized` 在多副本下无效，代码中未使用。
- 唯一进程内状态是库存回补出口的 `ConcurrentHashMap` 去重——**只在单进程内有效**，不是全局幂等（见 §14.2）。

### 10.4 容量与分表

- `order` / `escrow` 按月分表，热表保留 12 个月，超期转冷存储（平台基线，见 `er.md` §5.2/§5.5）。
- 再分阈值：单表 >2000 万行或 >20GB 触发再分（平台建议初值，需压测/数据增长标定；本文不把它当实测结论）。
- `trade_review` 暂不分片，逼近阈值再按 `order_id` + `created_at` 分；`order_event` 不分片（单订单事件量可控）。
- 容量结论：**待补充**。当前没有行数、增长率、存储占用的实测数据。

### 10.5 降级、背压与数据保留

- 下单主链不因配送/分账/埋点失败而降级失败：这些动作在事务提交后执行且被吞异常。
- 商品读失败是硬失败（`5002`），因为订单金额与卖家归属都依赖商品数据；不会用缓存或默认值兜底。
- 调度有天然背压：单轮限量 + 上一轮跑完再计时 + 单行失败不阻塞其余行。
- 没有队列缓冲、没有请求排队上限；突发流量由网关与数据库承受。
- 数据保留：订单/托管热表 12 个月后冷存（归档前后哈希链不断）；`order_event` 与互评不归档、只增不改，审计留痕 ≥6 个月；写幂等记录本期只写不清理；调度租约随释放/过期消失。

## 11. 配置与部署

### 11.1 配置来源

- 配置载体：`services/trade/src/main/resources/application.yml` + 环境变量覆盖（`${ENV:default}` 形式）。
- 密钥与口令一律环境变量注入，仓库内不落真实值；模板在 `services/trade/.env.example`。
- 键名、缺省值与环境变量族的唯一出处是 `docs/联调口径/env.md`；本文只写「有哪些配置、影响什么」，不抄取值。

### 11.2 配置项清单（按用途）

| 用途 | 配置 / 变量族 | 出处 | 备注 |
|---|---|---|---|
| 端口 | `SERVER_PORT` | E-09 | 缺省 8087；网关路由 `trade` 已就绪 |
| 数据源 | `TRADE_DB_URL` / `TRADE_DB_USER` / `TRADE_DB_PASSWORD` | E-48 | 生产由部署方注入；本机联调模板取 3307，yml 缺省是平台兜底 |
| Redis | `TRADE_REDIS_URI` | E-48 | 只装配连接工厂，不 ping；无 Redis 也能启动 |
| 费率 | `TRADE_FEE_RATE` | E-48 | 启动期校验区间，越界即启动失败 |
| 内部 Token | `TRADE_INTERNAL_TOKEN` | E-44 | 入向守卫 + 出向 PROD/CRED/PROFILE/DELIVERY 复用同一枚 |
| 出向地址 | `TRADE_PROD_BASE_URL` / `TRADE_CRED_BASE_URL` / `TRADE_PROFILE_BASE_URL` | E-43 | 服务间直连，不经网关 |
| 出向读超时 | `TRADE_PROD_READ_TIMEOUT_MS` / `TRADE_CRED_READ_TIMEOUT_MS` / `TRADE_PROFILE_READ_TIMEOUT_MS` | E-45 | 连接超时是代码常量，不入环境变量 |
| DELIVERY 出向 | `TRADE_DELIVERY_BASE_URL` / `TRADE_DELIVERY_READ_TIMEOUT_MS` | E-60 | 建单失败只降级 |
| 演示骑手 | `TRADE_DELIVERY_RIDER_ACCOUNT_ID` | E-61 | 本期无派单，取演示账号；接真实派单后改由派单结果决定 |
| 下单幂等 TTL | `TRADE_IDEMPOTENCY_TTL` | E-46 | Redis 槽位存活期；数据库侧不受此键影响 |
| 实例 / worker | `TRADE_INSTANCE_ID` / `TRADE_WORKER_ID` | E-47 | 多副本必须互不相同 |
| 调度六项 | `TRADE_PAY_TIMEOUT` / `TRADE_ACCEPTANCE_TIMEOUT` / `TRADE_SCAN_INTERVAL_MS` / `TRADE_SCAN_INITIAL_DELAY_MS` / `TRADE_SCAN_BATCH_SIZE` / `TRADE_SCAN_LEASE_TTL` | E-51 | 阈值、频率、批量、租约 TTL |

### 11.3 启动依赖与顺序

1. **MySQL 必须可连**：Flyway 在启动期执行迁移；连不上或迁移失败即启动失败（数据源不是可选依赖）。
2. **Redis 可选**：只装配连接工厂、不建连接、不 ping；不可用只影响下单幂等第 1 层。
3. **出向服务不参与启动**：PROD/CRED/PROFILE/DELIVERY/SETTLE 都是调用时失败，不会阻断启动。
4. **调度默认开启**：启动后按 `initial-delay-ms` 开始首轮扫描；多副本部署前必须确认实例标识与 worker 号唯一。
5. **网关**：路由就绪即可转发；本服务不校验调用方来源，只信任网关注入的受信头（生产必须保证网关是唯一入口）。

### 11.4 多副本与滚动发布

- `TRADE_INSTANCE_ID` 必须唯一：同名副本会互相认为租约是自己的，调度互斥失效。
- `TRADE_WORKER_ID` 必须唯一（雪花 worker 号范围有限）：冲突会产生重复订单号。
- 写幂等不依赖实例标识；状态推进不依赖进程内锁；调度靠数据库租约，因此副本数扩展不需要额外协调组件。
- 滚动发布期：收货三列与配送单号列都保持可空，旧实例写不含新列的 INSERT 不会失败；待旧实例全部下线后才考虑收紧。

### 11.5 配置校验与失败语义

- `trade.fee-rate` 越界（不在 0.5%~1%）→ 启动失败（fail-fast），避免带着越界费率上线污染每一张订单。
- 调度阈值/频率/批量写成 0 或负数 → 回落 spec 缺省值，不阻断启动。
- 内部 Token 为空 → 内部读 fail-closed，不放行任何请求。
- 数据源为空/不可用 → 启动失败；Redis 地址不可用 → 启动成功、调用时降级。
- 部署形态：单进程部署、挂 MySQL；Redis 可选；不需要消息队列、不需要调度中间件。M2 规划是「交易/结算独立库 + 独立部署」，本服务排在 SETTLE 之后；本文不描述未发生的拆分拓扑。月表创建是部署/运维动作，不是应用启动动作。

## 12. 可观测与运维

### 12.1 能力现状（缺口登记）

| 能力 | 现状 | 结论 |
|---|---|---|
| 指标（Metrics） | **未引入** actuator / micrometer（`services/trade/pom.xml` 复核，无相关依赖） | **指标缺失**：没有 JVM、HTTP、数据库、业务指标 |
| 面板（Dashboard） | 无 | 不描述任何面板，仓库内没有本服务的 Grafana/监控配置 |
| 告警（Alerting） | 无 | 没有告警规则；不要在文档里虚构阈值与通知渠道 |
| 分布式追踪（Tracing） | 无 span 采集 | 只有 `X-Request-Id` 透传，不是完整链路追踪 |
| 日志 | Spring Boot 默认 Logback 控制台输出，无自定义 `logback-spring.xml` | 结构化程度靠日志文本约定，未接集中采集 |
| 健康检查 | `/health` 返回统一信封 | 只证明进程可启动，不检查数据库/Redis/下游 |

这不是「暂未写进文档」，而是**能力确实不存在**。补齐方向见 §14.2 M1。

### 12.2 日志约定（当前唯一可用的观测手段）

关键日志都带可检索的业务键（订单号、买家/卖家账号、状态、阈值），并用固定短语区分失败类型，便于 grep：

| 短语 | 含义 | 排障含义 |
|---|---|---|
| `担保下单成功` | 下单主链成功 | 含订单号、商品、数量、总额、托管状态 |
| `配送单未建：…` | 建单被跳过或失败 | 冒号后是原因（坐标缺失/详址超长/取货点未登记/建单未成功/编排异常） |
| `分账未执行` / `回补待定 P-30` | 分账端口异常 / 回补出口未执行 | 订单已完成但分账记录缺失；回补机制未定，不代表已回补 |
| `验收事务失败` / `取消事务失败` | 本地事务回滚 | 订单与托管均未变更 |
| `履约时效扫描完成 holder=… closed=… confirmed=…` | 每轮调度统计 | 长期 `closed=0 confirmed=0` 需查租约与阈值 |
| `超时关单跳过` / `自动确认跳过` | 条件更新 0 行 | 已被其他动作推进，属正常竞争 |
| `下单幂等 Redis 不可用` | 降级到唯一键 | 需要关注 Redis 健康，但下单未失败 |

### 12.3 traceId 与排障手册

- 请求头 `X-Request-Id` 由网关/调用方传入；本服务**只读取、不生成**，并原样放进响应信封的 `traceId`。
- 排障路径：从错误响应拿 `traceId` → 在日志中检索同一 `X-Request-Id` → 串起网关与本服务的日志。跨服务调用不自动传播该头，因此跨服务追链路目前需要靠订单号关联。缺失或格式非法时 `traceId` 为空串，不阻断请求。

| 现象 | 先查什么 | 常见原因 | 处置 |
|---|---|---|---|
| 下单返回 `409 + 3008` | 是否同键重放；Redis 是否有残留槽位；订单表 `uk_idem` 是否已有行 | 客户端复用键、上次失败未释放、Redis 键未过期 | 换键重试；确认订单是否已创建；必要时等 TTL |
| 下单返回 `5002` | PROD 是否可达、商品是否在售、卖家映射是否成功 | 下游超时/5xx、商品下架、供应商未绑定账号 | 查 PROD 与供应商主数据；本服务不缓存兜底 |
| 验收返回 `3007` | 订单当前状态；是否已验收过；两跳是否被并发推进 | 重复验收、状态已 `COMPLETED`/`REFUNDING` | 查时间轴与订单状态；不要重复提交 |
| 订单详情 `deliveryOrderId` 为空 | 下单是否带成对坐标、收货地址是否 >200、取货点是否登记、DELIVERY 是否可达 | 四个条件任一不满足 | 查对应 WARN；这是合法空值，不是数据丢失 |
| 自动关单/自动确认不生效 | 租约是否被占用、`TRADE_INSTANCE_ID` 是否重复、阈值是否被改大、月表是否存在 | 租约未释放、实例标识冲突、配置覆盖、缺少月表 | 查 `scheduled_task_lease` 行与调度日志；核对 E-51 |
| 新月订单报 `Unknown column` | 新月表是否用 `LIKE order_202611` 创建、是否带齐收货三列与配送单号列 | 手工建表漏列 | 按 §8.7 补列；不要改历史迁移脚本 |

### 12.4 运维任务与缺口

- **月表创建**：自然月前创建 `order_YYYYMM` / `escrow_YYYYMM`，订单表必须带齐收货三列与 `delivery_order_id`；不预建、无自动 DDL。
- **幂等记录清理**：本期不做；`trade_write_idempotency` 会持续增长，需与 P-30 一起定清理策略。
- **租约表**：正常情况下只有一行且随任务释放；异常残留靠 `expires_at` 过期，不需要人工删。
- **迁移**：只经 Flyway；不要手工执行 DDL 或修改已应用的脚本（会破坏 checksum）。
- **多副本**：扩容前检查实例标识与 worker 号；缩容不需要清理租约（过期自动失效）。
- **缺口补齐**：引入 actuator + micrometer（仅本服务，与网关指标口径对齐）→ 暴露 HTTP/JVM/连接池指标 → 为「下单失败率、验收失败率、调度推进数、配送单未建数」加业务计数 → 再接告警。在这之前，运维只能依赖日志与 `X-Request-Id`，本文不承诺任何指标名或面板。

## 13. 测试与验收

### 13.1 分层

| 层 | 形态 | 覆盖对象 | 运行前提 |
|---|---|---|---|
| 单元测试 | 纯 JUnit，注入内存替身（内存库/内存租约/记录型端口） | 状态机、幂等闸门、金额与费率、调度策略与阈值文案、端口适配器的错误翻译 | 无外部依赖 |
| Web 切片 | `@WebMvcTest` 风格的 HTTP 测试 | 9 条已交付公开 operation 的入参校验、越权、错误码、信封；内部评价读的鉴权 | 不连数据库 |
| 客户端契约测试 | WireMock | PROD / CRED / PROFILE / DELIVERY 出向的成功、超时、5xx、响应不合法 | 本机端口，无需真实下游 |
| 数据库集成测试 | 真实 MySQL + Flyway | 月表路由、条件更新、唯一键冲突、事务回滚、调度租约、迁移脚本 | 需本地 MySQL 与 `TRADE_IT_MYSQL=true`（默认跳过） |
| 启动级验收 | `@SpringBootTest` 随机端口 | 生产装配下的迁移结果（业务 4 表 + 基础设施 2 表）、下单落月表 | 同上 |

### 13.2 覆盖范围结论

- 已交付的 9 条公开 operation 都有对应的 HTTP 层测试；主链（下单、支付、取消、发货、验收、互评、时间轴、详情、列表）均覆盖成功与主要失败分支。
- 事务与并发语义由数据库集成测试覆盖：条件更新 0 行、唯一键冲突、托管与订单同事务回滚、两实例抢租约只一个成功。
- 迁移与 schema 形状有专门断言：迁移脚本顺序、月表列补齐、租约 SQL 形状（禁止 `ON DUPLICATE KEY UPDATE`）、状态查询 SQL 形状。
- **不覆盖**：未交付的 10 条 operation（没有实现，也就没有测试）；真实资金通道、真实 SETTLE 分账、DELIVERY 到货回调、库存回补（机制未定）；性能与容量（无压测）。

### 13.3 运行方式与门禁

- 默认测试不需要 MySQL：数据库相关测试用环境变量开关跳过。
- 启用数据库集成测试需本机 MySQL 与对应环境变量（测试会使用独立库，避免污染联调库）；具体库名与开关以测试类注释为准，本文不复述连接串。
- 构建命令：`mvn -pl services/trade -am test`（仓库未提供 Maven Wrapper，需本机 Maven；本命令属构建侧，不在文档门禁的自检范围内）。
- 验收门禁：文档侧跑附录「自检命令」中的脚本；代码侧 `node scripts/check-java-layering.mjs --service trade` 必须为 0；契约侧 `node scripts/check-contract-drift.mjs --report` 只报告、不阻断——发现漂移应改文档或补实现，而不是改报告。
- 测试口径纪律：本文不写用例数量、不写覆盖率百分比、不把「测试通过」当成能力已交付的证明。

## 14. 技术债与演进

### 14.1 未交付 operation 的去向

| 编号 | 范围 | 现状 | 去向与前置条件 |
|---|---|---|---|
| R1 | 退款（1 条） | 拒收停在 `REFUNDING`，托管仍 `FROZEN`；无退款单、无通道、无反向分账 | 随真实资金通道 + SETTLE 反向分账一起交付；前置：通道联调、退款状态机定稿、`REFUNDING` 改回可流转中态 |
| D1 | 争议（2 条） | `dispute` 表不建；无仲裁流程、无证据、无公示 | 建表 + 仲裁状态机 + 证据 OSS 键 + 结论脱敏公示；前置：R-03 公示口径与运营仲裁角色 |
| T1 | 退货（3 条） | `return_order` 表不建；六态状态机未实现 | 建表 + 申请/审核/寄回/退款串联；前置：退款链路（R1）与售后物流口径 |
| H1 | 上门服务（3 条） | `home_service` 表不建；服务单流未实现 | 建表 + 预约/接单/上门/完成 + 地址加密；前置：服务方角色与核验方式 |
| A1 | 未成年人校验（1 条） | 无端点、下单链路无拦截 | 先登记年龄字段的跨服务口径（`docs/联调口径/contract.md`），再接 ACC 数据并在下单前置拦截 |

共同前置：这五组都要先补契约与库表的差异说明，再动实现；补一条就同步改 §7、本节与登记表，避免文档先于能力。

### 14.2 已交付能力中的不完整项

| 编号 | 缺口 | 影响 | 去向 |
|---|---|---|---|
| M1 | **指标缺失**：无 actuator/micrometer、无面板、无告警 | 只能靠日志排障，无法量化失败率与延迟 | 引入 actuator + micrometer，先做 HTTP/JVM/连接池与四个业务计数；与网关指标口径对齐 |
| M2 | 分账为桩：验收/自动确认只记「分账未执行」 | 放款已发生但分账记录缺失，依赖人工核对 | 接 SETTLE 分账执行与回执；补对账 |
| M3 | DELIVERY 到货回调未交付 | `SHIPPED → PENDING_ACCEPTANCE` 无系统动作，验收保留两跳兼容 | 回调补齐后删除两跳分支，恢复「仅待验收可验收」的单跳校验（P-34） |
| M4 | 库存回补机制未定（P-30） | 取消/超时关单只触发「未执行」出口；去重仅 JVM 内有效 | 定机制（事件/HTTP/对账补偿三选一）并下沉跨进程幂等；当前禁止宣称已回补 |
| M5 | 退款终态 `REFUNDING` | 订单停在中态，前端只展示不驱动 | 随 R1 一起改回可流转中态 |
| M6 | 月表创建靠人工 | 新月未建表 → 订单不可见/报 `Unknown column` | 补运维 SOP 或调度任务；建表必须带齐新列 |
| M7 | 写幂等记录只写不清理 | 表持续增长 | 与 P-30 同线补清理任务或运维 SOP |
| M8 | 可空性债务：收货三列可空（字段定义以 `er.md` 为准，本条只记债） | 历史行与异常数据无法区分「未采集」与「空值」 | 独立变更收紧为 `NOT NULL`；前置：旧实例下线、历史行可判定 |
| M9 | 物流信息不落库 | 发货只记日志，事后无法按运单号查 | 需要时加列并同步契约与 `er.md`；当前不得对外承诺可查 |
| M10 | 验收证据不落库 | 证据附件只记条数 | 需要时加证据表/列；当前不得宣称已保存 |
| M11 | 无熔断/重试 | 下游持续故障时持续发请求 | 与 M1 一并评估；引入前不要虚构熔断能力 |
| M12 | 费率是单一常量 | 分品类费率（P-01）未定档 | 定档后只改 `trade.fee-rate` 一处 |
| M13 | 托管无真实通道号 | `channel_order_no` 恒空，证据链不完整 | 接真实托管通道后回填；当前不伪造 |
| M14 | 设计表与物理表差 3 张 | 争议/退货/上门服务无落点 | 随 D1/T1/H1 建表 |

### 14.3 优先级与演进

1. **资金闭环优先**：R1（退款）→ T1（退货）依赖退款；M2（分账）与 M13（通道号）是资金证据链的前置。
2. **可观测性其次**：M1 是运维与容量结论的前置——没有指标就无法给性能数字，也无法验证 M4/M6 的运行状态。
3. **一致性收口**：M3（回调）、M4（回补）、M7（幂等清理）都是「机制未定」类债务，适合与真实履约链路一起收口。
4. **schema 收紧最后**：M8 必须等旧实例下线与历史数据判定，不能与功能交付同批做破坏性变更。
5. **演进判断（不是承诺）**：短期补指标与告警；中期接真实分账与到货回调、删两跳兼容分支、退款与退货成链；长期 M2 分库后按 `buyer_id` 二级分片、争议/上门服务按独立工作单模型落地、费率分品类定档。
6. **不变的红线**：无论怎么演进，资金都不落平台账户、不做二清；`escrow` 始终是托管状态与证据，不是平台钱包。

## 附录

### A. 术语

| 术语 | 含义 |
|---|---|
| 担保交易 | 买家付款后货款由持牌机构冻结，验收通过才放款给卖方的交易模式 |
| 托管 / Escrow | 对「货款已冻结、待放款/待退回」这一状态的记录；不是平台账户余额 |
| 二清 | 平台代收再代付（二次清算），本服务明确不做（R-01） |
| 事实终态 | 状态枚举上还有后继，但本期没有写入路径的状态；`REFUNDING` 即此类 |
| 两跳验收 | 因到货回调缺失，验收时在同一事务内先 `SHIPPED → PENDING_ACCEPTANCE` 再推进终态 |
| 月表 | 按 `created_at` 的 UTC 月份路由的物理表，命名 `order_YYYYMM` / `escrow_YYYYMM` |
| 分片键 | 决定数据落哪个分片的业务字段：订单/托管为 `buyer_id` + `created_at` |
| 幂等键 | 客户端提交的 `Idempotency-Key`；下单与三个后置写操作必填 |
| 写幂等作用域 | `orderId + operation + 客户端键`；同单不同操作互不干扰 |
| 租约 | `scheduled_task_lease` 中的一行；行存在且未过期表示任务被某实例持有 |
| 条件更新 | `UPDATE … WHERE order_id = ? AND status = <期望旧值>`，以影响行数判定成败 |
| 回补出口 | 库存回补的唯一可替换出口（`StockBackfillPort`），当前默认实现只记日志 |
| 内部读 | 服务端间只读通道，用 `X-Internal-Token` 鉴权，不进公开契约 `paths` |
| 事件后状态 | 由 `order_event.event_type` 确定性派生的订单状态，不单独落列 |
| 交付面 | 本期实际实现并可调用的 operation 集合；与契约全集不同 |

### B. 自检命令

以下命令均在仓库根执行（PowerShell 5.1 读中文文件请带 `-Encoding utf8`）。

| 校验目的 | 命令 | 预期结果 |
|---|---|---|
| 章节完整性 + 裁剪标记 + 路径可解析 | `node scripts/check-service-tech-docs.mjs` | 退出码 0，输出含本服务的通过行：`trade(进程型): 章节 15/15 · 自检命令 5/5 · 路径引用 20/20`，且无缺章 / 空章 |
| 同上，机器可读明细 | `node scripts/check-service-tech-docs.mjs --json` | 退出码 0；JSON 内本服务无 `problems`，`summary.delivered` 为 10、`undeliveredServices` 为空数组 |
| `E-`/`P-`/`C-` 编号有效性（全仓 `.md` 扫描） | `node scripts/check-doc-consistency.mjs` | 退出码 0；PASS 计数包含 `services/trade/docs/tech.md`，无悬空编号 |
| 契约与文档状态一致性 | `node scripts/check-doc-contract-status.mjs` | 退出码 0 |
| 契约 ↔ 产物漂移（只报告） | `node scripts/check-contract-drift.mjs --report` | 退出码 0；已知落后项逐条打印，不修改文件 |
| Java 分层 | `node scripts/check-java-layering.mjs --service trade` | 退出码 0，trade 服务规则全部通过 |
| 章节数（本文骨架） | `(Select-String -Path 'services/trade/docs/tech.md' -Pattern '^## ').Count` | 输出 `15`（14 章 + 附录） |
| operation 差额（只读契约） | `node -e "const fs=require('fs');const s=fs.readFileSync('services/trade/docs/openapi.yaml','utf8');const m=[...s.matchAll(/^    (get|post|put|patch|delete|options|head):/gm)];console.log('operations='+m.length)"` | 打印 method 键总数；该数减去 §7.2 的已交付 9 条，应等于 §7.3 的未交付 10 条 |

补充说明：

- `check-service-tech-docs.mjs` 的判红范围由 `docs/技术文档索引.md` 决定：`trade` 行为「已交付」，门禁对本文**实际判红**并打印上表首行的通过行。若该行被改回其他状态，本文会退化为「只统计」，此时**不能**据此宣称本文已通过骨架校验。
- 文档里引用的脚本路径都必须在仓库内真实存在；新增自检命令时先 `Test-Path` 再写入本文。
- 本文的「方法 + 路径」引用只写本服务公开 operation；外部服务路径与内部读路径不带 method 前缀，避免被门禁误判为本服务 operation。

#### 人工核对（契约与库表一致性）

| 核对对象 | 对照文件 | 判定标准 |
|---|---|---|
| 表数量与表名 | `services/trade/docs/er.md` 实体清单 | 逐表一一对应，无增无减 |
| 分片键与分表策略 | `services/trade/docs/er.md` 的分库分表方案节 | 分片键与「哪些表按月」结论一致 |
| 事务边界与幂等键 | `services/trade/docs/er.md` 的关键设计约定节 + 本文件对应章 | 表述互相引用且无矛盾 |

本类核对**无机械脚本**（全仓不存在 `er.md` ↔ `tech.md` 校验器），由评审按上表人工比对；不得编造脚本命令。

### C. 引用文件清单

| 文件 | 用途 |
|---|---|
| `services/trade/docs/openapi.yaml` | 契约唯一出处（operation、字段、错误码） |
| `services/trade/docs/er.md` | 库表唯一出处（表、字段类型、索引、分片与迁移链） |
| `services/trade/docs/README.md` | 服务定位、实现程度、非功能基线 |
| `services/trade/src/main/resources/db/migration/` | DDL 唯一事实（V1~V5） |
| `docs/联调口径/env.md` | 端口与环境变量的唯一出处 |
| `docs/联调口径/contract.md` | 跨服务字段口径 |
| `BASELINE.md` | 基线数字 |
| `docs/standards/14-服务技术文档规范.md` | 章节骨架与写作口径的唯一来源 |
| `docs/standards/07-目录结构与命名约定.md` + `scripts/check-java-layering.mjs` | 分层规则与校验 |
| `docs/技术文档索引.md` | 本文交付状态与门禁判红入口 |

### D. 维护约定

- **改章节名**：必须同批改 14 号规范 §二、`scripts/check-service-tech-docs.mjs` 的章节常量、以及所有已交付服务的 `tech.md` 标题；只改一处会造成门禁假绿或误伤。
- **改契约或库表**：先改 `openapi.yaml` / DDL / `er.md`，再改本文结论；本文不得成为第二份事实源。
- **补交付面**：每补一条 operation，同步改 §7 的交付/未交付清单、§14 的债表、登记表的实现程度；未交付清单条数必须始终等于「契约 operation 数 − 已交付数」。
- **改端口/配置**：先登记 `docs/联调口径/env.md`，再改本文的配置项清单；本文不写取值。
- **新增指标/面板**：只能写实际存在的能力；没有就是缺口，不许先写文档再补实现。