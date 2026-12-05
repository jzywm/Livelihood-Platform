# 交易服务（TRADE）数据库设计说明书

> 内容：**ER 图 + 分库分表方案 + 数据字典 + 表设计说明书**（§1 图 / §2 实体清单 / §3 设计约定 / §4 关系说明 / §5 分库分表 / §6 数据字典 / §7 表设计说明书）。
> 依据文档：`docs/design/产品设计文档.md` v1.0（基线）（§5.9 / §6.4.8 / §8.3.1）、`docs/design/微服务边界与职责基准.md` v1.6（§2.9 / §3 / §4.5）、
> `docs/design/高并发架构演进设计.md` v1.0（§2.1~§2.6）、`services/trade/docs/openapi.yaml` v1.5.0（**唯一可手改源**）、
> `services/trade/src/main/resources/db/migration/V1__trade_schema.sql` ~ `V5__trade_order_delivery_order_id.sql`（**唯一 DDL 事实**，本版列与索引以这五支脚本实读为准）。
> 数据域归属：⑧ 交易域（`order`、`escrow`、`order_event`，M2）。**物理表口径（2026-11-30 修正，见 §2 / §5.2）**：业务表 **4 张**（`order_YYYYMM` / `escrow_YYYYMM` / `trade_review` / `order_event`）+ 基础设施表 **2 张**（`scheduled_task_lease` / `trade_write_idempotency`）= **合计 6 张**；两张基础设施表**不分片**、不属业务实体，仅承担调度互斥与写操作幂等。设计口径仍 **8 表**（`order` / `escrow` / `dispute` / `return_order` / `trade_review` / `home_service` / `order_event` + `split_record`〔逻辑标注，权威在 SETTLE〕）——`dispute` / `return_order` / `home_service` 本期不建表。分账记录 `split_record` 已按 §4-C07 决策（2026-09-08）迁入 ⑨ 结算域 SETTLE——本服务**只触发分账、不落表**（2026-09-11 终审回改）。
> 口径：与 openapi.yaml 冲突时以 openapi.yaml 为准；与 `V1__trade_schema.sql` 冲突时以该 DDL 为准（列类型/长度/可空/默认值/索引逐项对齐）。
> 版本：v1.4 · 2026-12-05（**`wire-trade-delivery` 回写**，只回写文档、不改契约与既有 DDL）：`order_YYYYMM` 追加 **`delivery_order_id varchar(64) NULL`**（V5，design D4 / 口径 P-61；可空、无默认值、不回填既有行，未建单 / 历史行 / 未带收货坐标 / 取货点未登记 / DELIVERY 不可用时均为 `NULL`，**MUST NOT 用交易单号或空串兜底**），§1 图 / §5.6 迁移链 / §6.1 字典 / §7.1 说明书同步；**收货坐标不落订单表**（`receiverLng` / `receiverLat` 只用于建单请求，不建列、不可回查）；建单与失败语义见 `services/trade/docs/README.md` §3.6。
> 版本：v1.3 · 2026-11-30（**complete-trade-service 收口回写**，只回写文档、不改契约与 DDL）：① **`order_YYYYMM` 补收货信息三列** `receiver_name varchar(64)` / `receiver_phone varchar(32)` / `receiver_address varchar(255)`（V2，design D3；一律可空 + `DEFAULT NULL`、不回填既有行，§6.1 / §7.1 与 §5.6「先加列后收紧」）；② **新增两张基础设施表**——`scheduled_task_lease`（调度任务数据库租约，V2，design D4；主键 `task_name`、行存在且未过期 = 被占用）与 `trade_write_idempotency`（写操作幂等记录，V3，design D6；主键 `idem_key` = `order_id:operation:客户端 Idempotency-Key`），两表**均不分片**，§1 图 / §2 清单 / §5.2 矩阵 / §5.4 主键 / §6.9+§6.10 字典 / §7.9+§7.10 说明书同步；③ **物理表数口径改对**：业务 4 + 基础设施 2 = **6 张**（原「4 张」漏计基础设施表；设计口径 8 表不变，其中 3 张本期不建）；④ **迁移链与月表补齐**：`V1 建表 → V2 收货三列 → V3 幂等表 → V4 历史月表补齐`（V4 遍历 `information_schema` 中 `^order_[0-9]{6}$` 逐表缺列补齐、可重复执行），未来月表用 `CREATE TABLE ... LIKE order_202611` 或同款动态补齐脚本生效（§5.2 / §5.6）；⑤ **履约时效自动流转已交付**（`@Scheduled` + 数据库租约，15 分钟关单 / 48h 自动确认，六项参数可配；P-35 收口），`order_event.actorRole=OPERATOR` 的系统事件已真实产生（§3 / §6.8 / §7.11）。
> 版本（历史）：v1.2 · 2026-11-29（**最小实现回写**：① 补 `order_event` 表——**设计表数 7 → 8**（v1.1 行「6 表」为不含 `split_record` 逻辑标注的计数口径，本文统一按 §2 清单 8 表计），§1 图 / §2 清单 / §4 关系 / §5.2+§5.4 / §6.8 字典 / §7.8 说明书六处同步；② `trade_review` 增列 `item_id varchar(64)` + `KEY idx_item_created(item_id, created_at)`（7.2 商品维度评价聚合，跨月 `order` JOIN 被 §5.3 禁止，故冗余商品号）；③ 状态与生命周期口径回写——`REFUNDING` 为本期**事实终态**（D8，退款链路未交付）、验收同时受理 `SHIPPED`（D9 实现回注，DELIVERY 回调缺口 P-34）、月表只建当月 `order_202611`/`escrow_202611`（§5.2 / §5.7））。
> 版本（历史）：v1.1 · 2026-09-11（v1.0 首版 2026-09-10：七章齐全；**终审回改**——`split_record` 按 §4-C07 迁出本域（权威在 SETTLE ⑨ 结算域，本服务只触发不落表），交易域 6 表 + Redis 辅助结构；D-04 退货状态机按基线补齐 6 态）。

## 1. ER 图（Mermaid）

```mermaid
erDiagram
    %% TRADE 交易域 ER 图 · 担保交易 + 货款托管 + 分账触发 + 争议仲裁 + 退货退款 + 交易互评 + 上门服务 + 订单时间轴(T-11~T-15/D-04/T-23/A-09/TRD-9)
    %% 分表：order/escrow 按月分表 + 按买家 buyer_id hash 二级(buyer_id + created_at,M2,高并发§2.2)
    %% 权威数据(实名/商品/信用分)经内部接口只读引用；分账记录 split_record 权威在 SETTLE(⑨ 结算域,C07 已决策),本服务经 POST /settle/split/execute 触发；证据附件仅存 OSS 对象键——逻辑关联、非外键

    ORDER {
        bigint order_id PK "雪花ID,API输出O-前缀业务号"
        bigint buyer_id "买家账号,分片键(hash二级)"
        bigint seller_id "卖家账号,仅卖家可发货/审核(2002)"
        varchar item_id "商品编号,只读引用PROD"
        varchar item_name "商品名称快照"
        int qty "数量"
        decimal total_amount "订单总额含服务费,API输出string"
        decimal fee_rate "服务费率0.5%~1%分品类公开(P-01)"
        enum status "订单状态机:PENDING_PAYMENT/PAID/SHIPPED/PENDING_ACCEPTANCE/COMPLETED/REFUNDING/REFUNDED/DISPUTING/CLOSED"
        varchar idem_key UK "幂等键Idempotency-Key,uk_idem(buyer_id,idem_key)NULL豁免"
        varchar buyer_name "买方名称,脱敏快照"
        varchar seller_name "卖方名称,脱敏快照"
        varchar receiver_name "收货人姓名,下单快照(D3),可空NULL;R-03仅买家本人可见"
        varchar receiver_phone "收货人联系电话,下单快照,可空NULL;R-03仅买家本人可见"
        varchar receiver_address "收货地址,下单快照,可空NULL;R-03仅买家本人可见,输出脱敏"
        varchar delivery_order_id "配送单号(DELIVERY返回D-前缀),V5可空NULL,未建单/历史行为NULL;只读回显(P-61)"
        datetime created_at "下单时间,分表键"
        datetime shipped_at "发货时间"
        datetime accepted_at "验收时间"
    }

    ESCROW {
        bigint escrow_id PK "托管单号,API输出esc_前缀"
        bigint order_id UK "1:1关联订单"
        bigint buyer_id "分片键(冗余自订单)"
        enum status "托管状态机:FROZEN/RELEASED/REFUNDED"
        decimal amount "托管金额,API输出string"
        varchar channel_order_no UK "通道交易号(证据链),NULL豁免"
        varchar hash "存证哈希SHA-256链(P-02),接口不暴露"
        datetime created_at "托管时间,分表键"
    }

    SPLIT_RECORD {
        bigint split_id PK "分账单号,API输出spl_前缀——权威在SETTLE(⑨结算域),本域不落表,仅逻辑标注"
        bigint order_id UK "1:1关联订单"
        decimal goods_amount "卖方货款,API输出string"
        decimal fee_amount "平台服务费,API输出string"
        enum status "分账状态:PENDING/SUCCESS/FAILED"
        datetime created_at "分账创建时间"
    }

    DISPUTE {
        bigint dispute_id PK "争议单号,API输出D-前缀"
        bigint order_id UK "关联订单,1:0..1,重复争议3007"
        bigint claimant_id "发起方账号"
        varchar claim "争议主张≤2000"
        json evidence_keys "证据附件OSS对象键"
        enum status "争议状态:DISPUTING/ARBITRATED"
        varchar verdict "仲裁结论(放款/退款),脱敏公示(R-03)"
        datetime published_at "公示时间"
        datetime created_at "发起时间"
    }

    RETURN_ORDER {
        bigint return_id PK "退货单号,API输出R-前缀"
        bigint order_id UK "关联订单,1:0..1"
        bigint buyer_id "申请买家"
        varchar reason "退货原因≤1000"
        json evidence_keys "证据附件OSS对象键"
        enum status "退货状态:PENDING_REVIEW/APPROVED/REJECTED(完整枚举待评审)"
        varchar review_reason "驳回原因(驳回必填)"
        datetime reviewed_at "审核时间"
        datetime created_at "申请时间"
    }

    TRADE_REVIEW {
        bigint review_id PK "互评号,API输出trev_前缀"
        bigint order_id "关联订单(逻辑关联,非FK)"
        varchar item_id "商品编号,冗余自订单,按商品聚合评价(idx_item_created)"
        bigint reviewer_id "评价方账号"
        bigint reviewee_id "被评价方账号"
        int rating "评分1~5星"
        varchar comment "评价内容≤1000"
        json evidence_keys "证据附件(可选)"
        datetime created_at "评价时间"
    }

    HOME_SERVICE {
        bigint order_id PK "服务单号,API输出O-前缀"
        bigint consumer_id "消费者账号(预约人)"
        bigint provider_id "服务方账号(接单后回填)"
        varchar service_type "服务类型(家政/维修等)"
        varchar address "服务地址,加密存储,输出脱敏"
        datetime time "预约时间"
        enum status "服务单状态机:PENDING_ACCEPT/ACCEPTED/SERVING/COMPLETED"
        datetime created_at "预约时间"
        datetime accepted_at "接单时间"
    }

    ORDER_EVENT {
        bigint event_id PK "事件ID,雪花ID(API输出evt_前缀字符串,DB存bigint;时间轴按orderId聚合)"
        bigint order_id "关联订单(逻辑关联,非FK;idx_order_time)"
        varchar event_type "事件类型:CREATED/PAID/CANCELLED/SHIPPED/ACCEPTED/REJECTED/COMPLETED/REVIEWED(varchar非ENUM)"
        varchar actor_role "操作者角色:ACC六方CONSUMER/MERCHANT/SUPPLIER/WORKER/REGULATOR/OPERATOR"
        bigint actor_id "操作者账号,系统动作为NULL"
        varchar note "备注≤255,可空,时间轴原样回给调用方"
        datetime occurred_at "业务发生时刻,时间轴升序依据"
        datetime created_at "落库时刻"
    }

    SCHEDULED_TASK_LEASE {
        varchar task_name PK "任务名(V2建表),同一任务全局一行:trade.order-auto-flow"
        varchar holder "持有者=trade.instance-id,多副本互斥依据"
        datetime expires_at "租约过期时刻(UTC);行存在且未过期=被占用"
        datetime updated_at "租约最后更新时间"
    }

    TRADE_WRITE_IDEMPOTENCY {
        varchar idem_key PK "作用域键 order_id:operation:客户端Idempotency-Key(V3建表)"
        bigint order_id "订单ID,作用域第一维,idx_order_id(非唯一)"
        varchar operation "操作名:cancel/accept/review"
        varchar state "IN_PROGRESS已抢占未完成/DONE已完成并回填结果"
        varchar result_snapshot "首次结果快照,DONE时非空,重放原样返回"
        datetime created_at "抢占时刻(UTC)"
        datetime expires_at "过期时刻=created_at+idempotency-ttl,本期只写不清理"
    }

    ORDER ||--|| ESCROW : "下单即托管,1:1,同分片"
    ORDER ||--o| SPLIT_RECORD : "验收通过触发分账,1:1(权威在SETTLE⑨结算域,§4-C07)"
    ORDER ||--o| DISPUTE : "争议仲裁,1:0..1"
    ORDER ||--o| RETURN_ORDER : "退货退款,1:0..1"
    ORDER ||--o{ TRADE_REVIEW : "双方互评,1:0..2"
    ORDER ||--o{ ORDER_EVENT : "订单时间轴,1:0..n,只增不改"
    ORDER ||--o{ TRADE_WRITE_IDEMPOTENCY : "写操作幂等记录,1:0..n(按orderId作用域,逻辑关联非FK)"

    %% 基础设施表(不分片,非业务实体):scheduled_task_lease(调度租约,V2)、trade_write_idempotency(写操作幂等,V3)
    %% 两表主键即天然唯一键(task_name / idem_key),不另建 uk;scheduled_task_lease 与业务表无任何关联(纯调度互斥)
    %% trade_write_idempotency.order_id → ORDER 为逻辑关联(非外键),作用域=orderId+operation,同单 cancel/accept 互不干扰
    %% 收货信息三列(D3)随订单落同一个月表:不进独立表、不进 escrow(跨月 JOIN 被 §5.3 禁止);三列可空,历史行不回填

    %% 外部逻辑关联(经内部接口/事件,非外键):
    %% ORDER.buyer_id/seller_id → ACC(实名/账号只读); ORDER.item_id → PROD(商品只读)
    %% ORDER_EVENT.actor_id → ACC(账号只读,系统动作 NULL); ORDER_EVENT 不分片,按 order_id 聚合成时间轴
    %% 「事件后状态」不落列:由 event_type 确定性派生(CREATED→PENDING_PAYMENT、PAID→PAID、CANCELLED→CLOSED、SHIPPED→SHIPPED、ACCEPTED→COMPLETED、REJECTED→REFUNDING、REVIEWED→COMPLETED)
    %% SPLIT_RECORD 为逻辑标注(非本域表):权威在 SETTLE(⑨ 结算域,§4-C07 已决策迁入),本服务经 POST /settle/split/execute 触发、不落表
    %% TRADE_REVIEW/DISPUTE.verdict → CRED(/cred/score/events 评分事件,信用联动)
    %% 防刷单/合规监控 → DASH; 托管结果回调 ← 支付分账通道; 证据附件仅存 OSS 对象键
    %% HOME_SERVICE 与 ORDER 无外键(独立服务单流,同用 O- 前缀,待评审§5.7)
```

## 2. 实体清单

| 实体（表名） | 存储介质 | 说明 |
|---|---|---|
| `order` | MySQL **按月分表 + buyer_id hash 二级** | 担保交易订单（T-11/T-12/T-14），担保交易状态机，买卖双方脱敏快照 + **收货信息快照三列**（`receiver_name`/`receiver_phone`/`receiver_address`，V2 / design D3，可空、历史行不回填） |
| `escrow` | MySQL **随订单同分片（按月分表）** | 货款托管（R-01 持牌机构托管，平台不沉淀），1:1，通道交易号证据链 |
| `split_record` | **SETTLE（⑨ 结算域，本域不落表）** | 分账记录（I-04）：卖方货款 + 平台服务费；权威在 SETTLE（§4-C07 已决策迁入），本服务经 `POST /settle/split/execute` 触发 |
| `dispute` | MySQL（不分片） | 争议仲裁（T-15）：双方主张 + 证据 + 仲裁结论脱敏公示（R-03） |
| `return_order` | MySQL（不分片） | 退货退款（D-04）：验收通过后申请 → 审核 → 寄回/上门取 → 退款 |
| `trade_review` | MySQL（暂不分片） | 交易互评（T-13）：双方互评 1~5 星，评分事件上报 CRED（信用联动） |
| `home_service` | MySQL（不分片） | 上门服务单（T-23）：预约 → 接单 → 上门 → 完成，扫码核验复用 TRACE |
| `order_event` | MySQL（不分片） | 订单时间轴（TRD-9，design D2）：状态事件的**只增流水**——`event_type` + `actor_role` + `occurred_at` + `note`；「事件后状态」由 `event_type` 确定性派生、不落列；`order` 的三个时刻列派生不出「谁在何时做了什么」 |
| `scheduled_task_lease` | MySQL（**不分片，基础设施表**） | 调度任务数据库租约（V2，design D4）：`task_name` 主键即「同一任务全局至多一行」，行存在且 `expires_at > NOW(3)` = 被占用；多副本互斥**不依赖 Redis**（本机/CI 无 Redis 也成立）；不属业务实体 |
| `trade_write_idempotency` | MySQL（**不分片，基础设施表**） | 写操作幂等记录（V3，design D6 / Ruling G12）：`cancel` / `accept` / `review` 三写操作的「同键重放返回首次结果」由本表承载（`claim` / `complete` / `find` / `release` 四操作），**正确性不依赖 Redis**；`expires_at` 本期只写不清理；不属业务实体 |
| `trade:idem:{Idempotency-Key}` | Redis（不入库） | 资金类接口幂等缓存（下单/退款/申诉），防跨月重放；**仅前置缓存**，`trade_write_idempotency` 才是写操作幂等的唯一事实源 |
| 防刷计数器 | Redis（不入库） | R-15 同 IP/设备高频、价格异常拦截计数（系统动作） |

> 证据附件（图片/视频）一律 OSS 前端直传、本服务仅存对象键；权威数据（实名、商品、信用分）经内部接口只读引用；分账执行、评分事件经内部接口/事件出方向依赖（非外键）。
> **表的计数口径（2026-11-30）**：本清单上段 8 行是**设计口径**（含 `split_record` 逻辑标注、含 3 张本期不建表）；**物理表 6 张** = 业务 4（`order_YYYYMM` / `escrow_YYYYMM` / `trade_review` / `order_event`）+ 基础设施 2（`scheduled_task_lease` / `trade_write_idempotency`）。两张基础设施表**不分片**、无月表、无业务读写接口，故不进 §5.2 的分片讨论与 §6 的业务字段口径之外（仍按 §6.9 / §6.10 全字段登记）。

## 3. 关键设计约定

- **R-01 不碰货款 = 不二清**：货款托管于持牌机构（`escrow`，非平台账户），平台仅收服务费（`fee_rate` 0.5%~1% 分品类公开，P-01）；`order.total_amount = escrow.amount`（全额托管 → 验收后由 SETTLE 拆分 `goods_amount + fee_amount` 入 `split_record`）；不设平台资金余额字段。
- **R-15 防刷单防作弊**：同 IP/设备高频、价格异常拦截（Redis 计数，系统动作无前端接口）；风控拦截留痕、违规商家计入信用分（上报 CRED）。
- **R-03 数据分级授权**：争议仲裁结论（`dispute.verdict`）脱敏公示；买卖双方名称（`buyer_name`/`seller_name`）脱敏快照展示（如 李\*店）；`home_service.address` L1 敏感，AES-256-GCM 加密存储 + 脱敏输出。
- **分表定位**：`order`/`escrow` 按月分表 + 按买家 `buyer_id` hash 二级（分片键 `buyer_id + created_at`，M2，高并发 §2.2 已定）；分账记录 `split_record` 落 SETTLE 结算域（同按月口径，权威在 SETTLE）；其余工作单/主数据不分片（详见 §5）。**月表按自然月产生**：`V1__trade_schema.sql` 只建编写当月 `order_202611` / `escrow_202611`，**不预建未来月表、运行期不做自动 DDL**；`V4__trade_order_receiver_all_months.sql` 只对**已存在**的 `order_YYYYMM` 逐表补齐收货三列（缺哪列补哪列、可重复执行），**不创建月表**。后续月表由运维 / 后续任务按 §5.2 的两种方式之一创建（§5.2 / §5.6 / §5.7）。
- **基础设施表（不分片）**：`scheduled_task_lease`（调度租约）与 `trade_write_idempotency`（写操作幂等）**不随 `created_at` 路由、不进月表、不分片**——前者是调度互斥的全局单表（主键 `task_name`），后者按 `order_id` 作用域点查（主键 `idem_key`）；两者都由 V2 / V3 建表，不属于任何业务实体，也不参与 §5.3 的分片键下推规则。
- **分库定位**：P1 共享主库 + `trade_` schema 前缀隔离；P2 交易/结算独立库（SETTLE 先拆、TRADE 随后独立部署）（详见 §5.1）。
- **幂等**：① **下单**携带 `Idempotency-Key`，`order.idem_key` 唯一键（`uk_idem(buyer_id, idem_key)` NULL 豁免），重复下单 3008 幂等返回；② **写操作**（`/cancel`、`/accept`、`/review`）契约声明 `Idempotency-Key`（三处均 `$ref` 到 `_common` 的 `components.parameters.IdempotencyKey`，描述写明必填；**契约里没有单独的「可选幂等键」参数组件**），由 `trade_write_idempotency` 承载「同键重放返回首次结果、不产生二次副作用」（D6；键 = `order_id:operation:客户端键`，`IN_PROGRESS` 占位 → 等 2s 超时回 `409 + 3008`、`DONE` 回放首次结果快照、首次异常 `release` 使同键可重试）；③ 重复争议/互评由状态机拦截（3007）；支付通道回调服务端验签 + 幂等（x-external-interfaces）；资金类接口幂等键 + 状态机 + 对账补偿最终一致。**写操作幂等的正确性不依赖 Redis**（本机 / CI 无 Redis 亦成立；Redis 若可用只作前置缓存）。
- **状态机**：订单 `PENDING_PAYMENT → PAID(托管) → SHIPPED(在途) → PENDING_ACCEPTANCE(48h) → COMPLETED(放款+互评)`；分支 `REFUNDING → REFUNDED`、`DISPUTING → CLOSED`；托管 `FROZEN → RELEASED/REFUNDED`；分账状态机（`PENDING → SUCCESS/FAILED`）在 SETTLE；争议 `DISPUTING → ARBITRATED`；退货 `PENDING_REVIEW → APPROVED → RETURNED → REFUNDING → REFUNDED / REJECTED`（D-04 基线 6 态，2026-09-11 补齐）；上门服务 `PENDING_ACCEPT → ACCEPTED → SERVING → COMPLETED`。超时未发货自动催发/可取消、验收超期自动确认（系统动作 JOB/MQ）。**本期最小实现口径**：① `REFUNDING` 为**事实终态**（退款链路 `/refund` 未交付，design D8）——拒收/部分拒收停在 `REFUNDING`，后续退款由后续变更承接；② 验收同时受理 `PENDING_ACCEPTANCE` 与 `SHIPPED`（design D9 实现回注）：DELIVERY 到货回调缺口（P-34）导致 `SHIPPED → PENDING_ACCEPTANCE` 本期无系统动作，验收在同一事务内两跳推进、不跳过链上状态；③ **「超时未支付自动关单」与「验收超期自动确认」已交付**（P-35 收口，design D4）：`@Scheduled`（`fixedDelay`）+ `scheduled_task_lease` 数据库租约，默认 **15 分钟关单 / 48h 自动确认**（`TRADE_PAY_TIMEOUT` / `TRADE_ACCEPTANCE_TIMEOUT` 可配）；关单 = 「订单 `CLOSED` + 托管 `FROZEN → REFUNDED` + `CANCELLED` 系统事件」同一事务，自动确认 = 「订单 `COMPLETED` + 托管 `FROZEN → RELEASED` + `ACCEPTED` 系统事件 + 分账出口」同一事务，条件更新 0 行即跳过（多副本只推进一次）；系统事件的 `actor_role` 一律 `OPERATOR`、`actor_id` 为 NULL。**「超时未发货自动催发」仍未实现**（契约仅作为系统动作描述，无触发口径）；④ **收货信息是订单快照**（design D3）：`receiver_name` / `receiver_phone` / `receiver_address` 随订单落同一个月表，三列可空、历史行不回填，仅订单详情按 R-03 回给**买家本人**（非本人 `403 + 2002` 且响应不含这三项）。
- **订单时间轴（只增不改）**：`order_event` 记录「谁在什么时候对哪张订单做了什么」——下单/支付/取消/发货/验收/互评各写一条，`event_type` 取 `CREATED/PAID/CANCELLED/SHIPPED/ACCEPTED/REJECTED/COMPLETED/REVIEWED`，`actor_role` 取 ACC 六方角色词表（本期实际写 `CONSUMER`/`MERCHANT`，系统动作 `OPERATOR` + `actor_id=NULL`），`occurred_at` 为业务发生时刻、与落库时刻 `created_at` 可不同；**「事件后状态」不落列**，由 `event_type` 确定性派生（CREATED→PENDING_PAYMENT、PAID→PAID、CANCELLED→CLOSED、SHIPPED→SHIPPED、ACCEPTED→COMPLETED、REJECTED→REFUNDING、REVIEWED→COMPLETED）；时间轴按 `idx_order_time(order_id, occurred_at)` 升序读取，仅交易双方/监管可见（2002）。
- **越权（IDOR）**：订单详情/发货/验收/退款仅交易双方/监管可见（2002）；卖家发货、退货审核仅卖家本人；互评仅交易双方；上门服务接单仅服务方角色。
- **敏感操作 MFA**：放款/退款/申诉类敏感操作强制 MFA（2003 拦截）。
- **存证（P-02）**：`escrow.hash` SHA-256 哈希链 + `channel_order_no` 通道交易号，证据链只增不改、可出证。
- **加密与脱敏**：`home_service.address` 密文（AES-256-GCM）；`buyer_name`/`seller_name` 脱敏快照（权威实名在 ACC，本服务只存脱敏展示值不复制实名原文）；`verdict` 脱敏公示；证据附件仅 OSS 对象键。
- **审计**：操作审计日志 ≥6 个月（WORM/哈希链）；争议/退货/互评留痕不删。

## 4. 关系说明

| 关系 | 基数 | 说明 |
|---|---|---|
| ORDER — ESCROW | 1 : 1 | 下单即托管（FROZEN），1:1 同分片；托管状态机 FROZEN→RELEASED/REFUNDED |
| ORDER — SPLIT_RECORD | 1 : 1 | 验收通过触发分账（PENDING→SUCCESS/FAILED）；**split_record 权威在 SETTLE（⑨ 结算域，§4-C07 已决策），本服务只触发不落表** |
| ORDER — DISPUTE | 1 : 0..1 | 争议仲裁（T-15）；重复争议 3007（状态机拦截）；DISPUTING→ARBITRATED，结论脱敏公示 |
| ORDER — RETURN_ORDER | 1 : 0..1 | 验收通过后退货（D-04）；状态机 申请→审核→寄回/上门取→退款→完成/驳回 |
| ORDER — TRADE_REVIEW | 1 : 0..2 | 双方互评（T-13），每方至多一条（uk 约束），重复互评 3007；评分事件上报 CRED；`item_id` 为冗余商品号，支撑 7.2 内部读按商品聚合 |
| ORDER — ORDER_EVENT | 1 : 0..n | 订单时间轴（TRD-9）：每次状态动作**只增**一条，不物理删除；按 `order_id + occurred_at` 升序读；`event_type` 派生「事件后状态」，不另落状态列 |
| HOME_SERVICE | 独立 | 上门服务单（T-23），与担保订单无外键（独立服务单流，同用 O- 前缀，待评审） |
| ORDER — TRADE_WRITE_IDEMPOTENCY | 1 : 0..n | 写操作幂等记录（D6）：作用域 `orderId + operation`（`idem_key` = `order_id:operation:客户端 Idempotency-Key`），同一订单的 cancel 与 accept 即使复用同一客户端键也互不干扰；**逻辑关联、非外键**；`DONE` 行回放首次结果快照，`IN_PROGRESS` 行占位 2s 后回 `409 + 3008` |
| SCHEDULED_TASK_LEASE | 独立 | 调度任务租约（D4）：**与业务表无任何关联**，`task_name` 主键即「同一任务全局至多一行」，行存在且未过期 = 被占用；不分片、不归档 |
| → ACC / PROD / SETTLE / CRED / DASH / 支付通道 / OSS | 逻辑关联 | 实名账号、商品（只读引用）；分账执行（SETTLE）；信用联动（评分事件）；合规监控（上报 DASH）；托管回调（通道）；证据附件（OSS 键） |

---

## 5. 分库分表方案

> 平台级策略以《高并发架构演进设计》v1.0 §2.1~§2.6 为准，本节只做「平台策略 → TRADE 交易域」的落地映射。§2.2 已给本服务 `order`/`escrow` 分表方案，**原样采用、不改口径**（`split_record` 分表方案随 SETTLE 结算域）。

### 5.1 分库与隔离

| 阶段 | 平台形态 | TRADE 落位 |
|---|---|---|
| P1 地基期（M1） | 模块化单体共享主库（MySQL 8，主从读写分离） | 占位期不建表（本服务 M2 交付）；交付时表落共享主库，**以 `trade_` schema 前缀隔离**（对齐高并发 §6 优化点① 硬边界：禁跨域直连读表） |
| P2 服务化期（M2） | 交易/结算独立库，其余域共享主库 | **TRADE 独立成库（拆分第二顺位）**：SETTLE（写吞吐最急）先拆、TRADE（M2 购买链路）随后，先后拆独立部署（高并发 §1.4） |
| 容灾 | 两地三中心：同城双活 + 异地灾备 | RPO≤15min / RTO≤30min（L1，对齐 TRADE README §4.1） |

### 5.2 分片矩阵

| 表 | 分片方式 | 分片键 | 表命名 | 归档策略 | 里程碑 |
|---|---|---|---|---|---|
| `order` | **按月分表 + 按买家 `buyer_id` hash 二级（已定）** | `buyer_id` + `created_at` | `order_YYYYMM` | 同钱包流水：>12 月热转冷 OSS（Parquet/压缩），保留热表 12 个月 | M2 |
| `escrow` | **按月分表 + `buyer_id` hash 二级（随订单同分片）** | `buyer_id` + `created_at` | `escrow_YYYYMM` | 同钱包流水 | M2 |
| `split_record` | **SETTLE（⑨ 结算域）** | `order_id` + `created_at` | `split_record_YYYYMM` | 同钱包流水 | M2 |
| `dispute` | 不分片（工作单类，1:0..1 行数可控） | — | `dispute` | 不归档（仲裁留痕 ≥6 月 WORM/哈希链） | M2 |
| `return_order` | 不分片（工作单类） | — | `return_order` | 不归档（退款留痕） | M2 |
| `trade_review` | 暂不分片（阈值触发再分，预留 `order_id` + `created_at`） | `order_id` + `created_at`（预留） | `trade_review` | 审计留痕 ≥6 月 | M2 |
| `home_service` | 不分片（工作单类） | — | `home_service` | 完成单归档 | M2 |
| `order_event` | **不分片**（纯只增事件流水，单订单行数可控，按 `order_id` 聚合） | — | `order_event` | 不归档（随订单审计留痕 ≥6 月，只增不改） | M2 |
| `scheduled_task_lease` | **不分片**（基础设施表，调度互斥用全局单表） | — | `scheduled_task_lease` | 不归档（租约行随任务释放删除） | M2 |
| `trade_write_idempotency` | **不分片**（基础设施表，按 `idem_key` 点查） | — | `trade_write_idempotency` | **本期只写不清理**：`expires_at = created_at + trade.idempotency-ttl`（缺省 24h），过期行留待后续清理任务（P-30 同类待定项），不影响正确性 | M2 |

> **分片阈值**（平台级建议初值，压测/数据增长标定）：单表 >2000 万行 或 >20GB 触发再分；`order`/`escrow` 按月分表天然可控，冷数据到点即归档，避免单表膨胀到亿级。
> **二级 hash 分片说明**：`order`/`escrow` 在「按月分表（时间一级）」之上，M2 分库时再按买家 `buyer_id` hash 二级分库；`escrow` 冗余 `buyer_id`，随订单落同分片，保证「订单 + 托管」详情聚合不跨分片 JOIN（分账记录 `split_record` 在 SETTLE 同月分表，金额拆分经 `POST /settle/split/execute` 回执留痕，不参与本域聚合）。
> **月表创建与补齐口径（2026-12-05 现状）**：`V1__trade_schema.sql` **只建编写当月** `order_202611` / `escrow_202611`，不预建未来月表、运行期不做自动 DDL。收货三列（V2）只 `ALTER` 了当月表，故 **V4** 遍历 `information_schema.tables` 中 `table_name REGEXP '^order_[0-9]{6}$'` 的**已存在**月表逐表补齐三列（缺哪列补哪列、可重复执行、过程用完即 DROP），**但 V4 不创建月表**；配送单号列 `delivery_order_id`（V5）同款逐表补齐、**同样不建月表**。**未来月表**按下面两种方式之一创建后，必须同样带上收货三列与 `delivery_order_id`，否则新月份「写收货信息 / 回写配送单号」会报 `Unknown column`：
> ① `CREATE TABLE order_YYYYMM LIKE order_202611;`（推荐，自动继承 V1 建表列 + V2/V5 追加列与全部索引——V2 注释里的模板即此口径）；
> ② 按 V1 的 `CREATE TABLE` 建表后，再执行 V2 / V5 的 `ALTER TABLE ... ADD COLUMN`，或直接复用 V4 / V5 同款动态补齐脚本。
> 月表创建本身仍**由运维 / 后续任务承接**（本期实现固定当月，不预建、无自动 DDL 调度，待标定项见 §5.7）；`escrow_YYYYMM` 同口径但无三列问题。`order_event` 为不分片单表，无月表问题。
> **基础设施表**：`scheduled_task_lease` / `trade_write_idempotency` **不参与分片**（无月表、无分片键、不归档），上表两行只为「物理表全量」可追溯而列，不属 §5.3 的分片路由范围。

### 5.3 分表路由规则

- **路由层**：M1 用 MyBatis-Plus 自定义分表插件（拦截按月路由）+ 统一 `ShardingKey` 注解；M2 分库后评估 ShardingSphere-Proxy（业务零改造），或先自研轻量路由。
- **写入**：按 `created_at` 月份路由到 `{表}_YYYYMM`，`ShardingKey(buyer_id, created_at)` 显式声明；`escrow` 以订单 `buyer_id` + 自身 `created_at` 落同分片。
- **查询**：订单列表/详情（GET /trade/orders、GET /trade/orders/{orderId}）**必须携带 `buyer_id` 下推**（分片键剪枝 + 水平越权校验）；订单详情聚合 {order, escrow} 按 `order_id` + `buyer_id` 逐表下推、同月直查；分账状态经 SETTLE 接口查询/回执（`split_record` 可能跨月），聚合走异步/从库。
- **跨月查询**：禁止 SQL UNION 全表扫描；优先「buyer_id + created_at」索引下推；跨月聚合（如对账/监管汇总）走异步/从库。
- **禁止跨分片 JOIN / 聚合 / 事务**：对账/监管跨月汇总不进 OLTP 主库（§5.5）。

### 5.4 分布式 ID 与主键策略

| 表 | 主键 | 生成方式 | 说明 |
|---|---|---|---|
| `order.order_id` | bigint 雪花 ID | 统一组件 `infra-idgen` | API 输出字符串带 `O-` 前缀业务号（openapi 示例 O-20260901001） |
| `escrow.escrow_id` | bigint 雪花 ID | `infra-idgen` | API 输出 `esc_` 前缀 |
| `split_record.split_id` | bigint 雪花 ID | `infra-idgen` | API 输出 `spl_` 前缀（权威在 SETTLE） |
| `dispute.dispute_id` | bigint 雪花 ID | `infra-idgen` | API 输出 `D-` 前缀业务号 |
| `return_order.return_id` | bigint 雪花 ID | `infra-idgen` | API 输出 `R-` 前缀业务号 |
| `trade_review.review_id` | bigint 雪花 ID | `infra-idgen` | API 输出 `trev_` 前缀 |
| `home_service.order_id` | bigint 雪花 ID | `infra-idgen` | API 输出 `O-` 前缀（服务单） |
| `order_event.event_id` | bigint 雪花 ID | `infra-idgen` | 对外以 `evt_<雪花ID>` 字符串返回（**接口层加前缀，DB 存 bigint**），示例 `evt_202611300000000001`（十进制雪花；openapi 里的 `evt_8f7e6d5c4b3a` 仅为示意）；时间轴对外按 `orderId` 聚合 |
| `scheduled_task_lease.task_name` | varchar(64) 业务键 | **非雪花**（任务名即身份） | 取值常量 `trade.order-auto-flow`；主键即「同一任务全局至多一行」，不另建唯一键（避免同一语义两套约束）；租约抢占走**「条件 `UPDATE`（`WHERE expires_at <= NOW(3) OR holder = 自己`）+ 缺失才 `INSERT` + 回读 `countHeld(holder=自己 AND expires_at > NOW(3))` 判定」**，**禁止用 affectedRows 判定是否抢到**（裁决 G5；`ScheduledTaskLeaseSqlShapeTest` 反向断言 Mapper 里不得出现 `ON DUPLICATE KEY UPDATE`） |
| `trade_write_idempotency.idem_key` | varchar(160) 作用域键 | **非雪花**（`order_id:operation:客户端 Idempotency-Key`） | 唯一性由主键承担；`order_id` 单列索引 `idx_order_id` 仅供排障（按订单查幂等记录），**不参与唯一性** |

- **主键与分片键解耦**：主键雪花 ID（全局唯一、趋势递增），分片用业务键 `buyer_id` + 时间 `created_at`；**严禁把雪花 ID 直接当 hash 分片键**（低 12 位是毫秒内自增序列，会打散热点）。
- workerId：Redis `INCR` 分配 + 实例重启复用（租约），撞车 → 拒绝发号 + P0 告警。
- **时钟回拨三档预案**（《高并发架构演进设计》§2.3.1~§2.3.4，经 `infra-idgen` 统一组件，禁自研）：L1 轻微回拨（≤5s）退避等待 → L2 超预算**自动切号段模式兜底**（`id_allocator` 表 DB 自增，不依赖时钟）→ L3 号段不可用**拒绝发号 + 快速失败**（资金链路暂停、幂等键/状态机兜底）；Prometheus 指标 + Alertmanager 分级告警（资金链路拒绝发号 → P0）+ NTP 治理。L2 号段兜底期间主键不含时间戳，**分表路由仍以业务字段 `created_at` 为准，不依赖 ID 内嵌时间戳**。
- **待评审（§5.7）**：`O-`/`D-`/`R-` 前缀在 openapi 示例为可读业务号（`O-YYYYMMDD-SEQ`），是否改用号段（`id_allocator`）生成连续可读单号（对齐工单编号 `TKT-YYYYMMDD-XXXX` 场景），或以雪花 + 前缀直出，待评审；`esc_`/`trev_` 为雪花 + 前缀（无争议；`spl_` 前缀随分账记录归 SETTLE）。

### 5.5 读写分离与冷热归档

- **读写分离**：主库写、从库读（读是写 3 倍以上）；读请求经 `@ReadOnly` 注解路由到从库；关键资金「写后立即读」（下单后立即查托管状态、验收/退款后立即查状态）**强制走主库**，避免主从延迟读到旧状态。
- **冷热归档**：`order`/`escrow` >12 月热转冷 OSS（Parquet/压缩），查询走归档快照；对账/审计按需回捞。
- **存证**：托管只增不改 + `escrow.hash` 哈希链（P-02），归档前后哈希链不断（分账流水存证在 SETTLE，同 P-02 口径）。
- **对账补偿**：每日对账 JOB 补差（与 SETTLE 联动），资金一致性最终一致（幂等键 + 状态机 + 对账补偿）。

### 5.6 演进步骤（expand-migrate-contract）

> 任何表结构/分表规则变更按「扩展 → 迁移 → 收缩」执行，禁止破坏性 DDL 直上生产（对齐高并发 §2.6）：
> ① **双写**：新表上线，旧表 + 新表双写（幂等）→ ② **回灌**：历史数据按分片键回灌新表，校验一致性 → ③ **切读**：读流量切新表，旧表降级只读 → ④ **收缩**：观察稳定后下线旧表。

**本域当前迁移链（`db/migration/`，Flyway 顺序执行、只增不改）**

| 版本 | 内容 | 关键口径 |
|---|---|---|
| `V1__trade_schema.sql` | 建表：`order_202611` / `escrow_202611` / `trade_review` / `order_event` | 只建编写当月月表，**不预建未来月表**、运行期无自动 DDL；月表逻辑裸名 `order`/`escrow` 由 `MonthlyShardingInterceptor` 按 `created_at` 的 UTC 月份改写 |
| `V2__trade_order_receiver.sql` | `order_202611` 加收货三列（`receiver_name` / `receiver_phone` / `receiver_address`）+ 建 `scheduled_task_lease` | **只加列、不收紧**：三列一律 `NULL DEFAULT NULL` 且**不回填既有行**；滚动发布期间旧实例仍在执行不含三列的 INSERT，直接 `NOT NULL` 会让旧实例整批下单失败 |
| `V3__trade_write_idempotency.sql` | 建 `trade_write_idempotency` | 写操作幂等的**唯一事实源**；`idem_key` 主键即作用域键，不依赖 Redis |
| `V4__trade_order_receiver_all_months.sql` | 对**已存在**的全部 `order_YYYYMM` 逐表补齐收货三列 | 因 V2 只 `ALTER` 了当月表；遍历 `information_schema`、缺哪列补哪列、可重复执行；**不创建月表**、不留存储过程 |
| `V5__trade_order_delivery_order_id.sql` | 对**已存在**的全部 `order_YYYYMM` 逐表追加 `delivery_order_id varchar(64) NULL` | `wire-trade-delivery` design D4 / P-61；**只加列不收紧**：可空 + `DEFAULT NULL`、不回填历史行（历史订单没有真实配送单号，回填只能造假）；缺哪列补哪列、可重复执行；**不创建月表** |

- **「先加列后收紧」口径（必须遵守）**：收货三列先在 V2 以**可空**形态加列并保持历史行 `NULL`，原因是①滚动发布期间旧实例会继续写不含三列的 INSERT，`NOT NULL` 会让其整批失败；②历史订单没有真实收货信息，回填只能造假地址，读侧对 `NULL` 如实返回空值。**收紧到 `NOT NULL`** 属独立后续变更，前置条件是「旧实例全部下线 + 历史行可判定」；回滚方式为 `DROP COLUMN`（三列均可空、无数据丢失）。
- **V4 为何另开一支而不改 V2**：V2 已在测试/开发库应用，改内容会改 Flyway checksum 使 `validate` 失败；且 V2 之后环境里可能已存在更早/更晚的月表（它们是 V1 结构、没有三列），跨月读详情会报 `Unknown column`。两支互不依赖，先 V3 后 V4 顺序无副作用。

### 5.7 待标定项
> ✅ 2026-09-11 评审定档:共性项(分片阈值 2000 万行/20GB、回拨窗口 W=5s/step=1000、热表 12 个月)已评审通过;带 ★ 项初值已定、压测/运行标定;本表待决项裁决与遗留见 [docs/待评审事项汇总.md](/docs/待评审事项汇总.md) 顶部「⭐ 定档记录(2026-09-11)」与 §6 数据库待标定项。

| 项 | 建议初值 | 裁决方式 |
|---|---|---|
| 分片阈值 | 单表 >2000 万行 / >20GB | 评审 + 数据增长标定 |
| 回拨容忍窗口 W / 号段步长 | W=5s、step=1000（高并发 §2.3.2） | 评审 + 压测标定 |
| 热表保留月数 | 12 个月 | 评审 |
| 订单/争议/退货单号格式 | openapi 示例可读号 `O-YYYYMMDD-SEQ`，vs 平台默认雪花 + 前缀 | 评审（是否用 `id_allocator` 号段） |
| `split_record` 归属 | ✅ 已定档：已按 §4-C07 迁 ⑨ 结算域 SETTLE（本服务不落表，只触发分账；2026-09-11 终审回改） | 已定档 |
| 退货状态机完整枚举 | ✅ 已定档：D-04 基线 6 态 `PENDING_REVIEW → APPROVED → RETURNED → REFUNDING → REFUNDED / REJECTED`（2026-09-11 补齐 openapi/数据字典） | 已定档 |
| `home_service` 与 `order` 是否共表/共用 O- 前缀 | 独立表 + 共用 O- 前缀（本文档初设） | 评审 |
| 验收结果（AcceptType）留痕 | 瞬态不落列；如需审计留痕加列 | 评审 |
| 互评分表触发阈值 | 单表逼近 2000 万行 | 数据增长标定 |
| 月表创建（后续月份） | `V1__trade_schema.sql` **只建当月** `order_202611`/`escrow_202611`；V4 只补齐**已存在**月表的三列、**不建表**；后续月表按自然月创建（`CREATE TABLE order_YYYYMM LIKE order_202611` 或按 V1 建表后跑 V2 同款 ALTER / V4 同款动态补齐脚本），**月表创建由运维 / 后续任务承接，本期实现固定当月**（不预建、无自动 DDL 调度） | 评审（是否补调度任务 / 运维 SOP） |
| 收货三列收紧为 `NOT NULL` | 当前三列一律可空、历史行 `NULL`（V2「先加列后收紧」）；收紧的唯一阻碍是滚动发布期的旧实例与历史行判定 | 独立后续变更（前置：旧实例全部下线 + 历史行可判定）；回滚 `DROP COLUMN` |
| 库存回补机制（`P-30`） | **单一可替换出口已落地**：`OrderCommandService` 与超时关单都只经 `StockBackfillOutlet`（`StockBackfillPort` + 默认实现 `NoopStockBackfillPort` **只记日志、不写库存数字**）触发（`TRIGGER_CANCEL` / `TRIGGER_TIMEOUT_CLOSE`）；**去重范围限定为「单进程内」**——`StockBackfillOutlet` 用 JVM 内 `ConcurrentHashMap` 记录「同一订单只调一次」，**进程重启后同一订单可再触发一次、集合无清理，不是全局幂等**；跨进程 / 重启后的幂等留待 `P-30` 定档时下沉到幂等表；**回补机制本身仍未定**（事件驱动 / 内部 HTTP / 对账补偿三选一，P-30） | 评审（机制随「首次产生真实 `sku.stock`」收口） |
| `trade_write_idempotency` 过期行清理 | 本期**只写不清理**（`expires_at` 到点后行留存，正确性不依赖过期时间）；清理任务与 `P-30` 同线待定 | 评审（补清理任务或运维 SOP） |
| `REFUNDING` 事实终态 | 本期停在中态、前端只展示不驱动（design D8；退款链路由后续变更承接，P-30 同线收口） | 后续变更（退款链路交付时改回可流转中态） |

---

## 6. 数据字典

> 通用约定：MySQL 8.0，引擎 InnoDB，字符集 utf8mb4；时间 `datetime(3)` 毫秒精度、UTC 存储、输出 Asia/Shanghai；金额 `decimal(18,2)` 存储、API 输出字符串小数（防浮点误差）；费率 `decimal(6,4)`；评分 `tinyint UNSIGNED`；数组/内嵌对象用 JSON 列；「密文」= AES-256-GCM 加密存储（L1 敏感）；**枚举值与 openapi.yaml `components.schemas` 一一对应**；证据附件一律仅存 OSS 对象键；带 ★ 的值为建议初值、待标定（§5.7）。

### 6.1 order（担保交易订单，按月分表 + buyer_id hash 二级 order_YYYYMM）

| 字段 | 类型 | 空 | 键 | 默认 | 说明 |
|---|---|---|---|---|---|
| order_id | bigint UNSIGNED | NO | PK | — | 订单 ID，雪花 ID；API 输出 `O-` 前缀业务号字符串 |
| buyer_id | bigint UNSIGNED | NO | — | — | 买家账号，**分片键**（与 created_at 组合；hash 二级） |
| seller_id | bigint UNSIGNED | NO | — | — | 卖家账号（仅卖家本人可发货/审核，越权 2002） |
| item_id | varchar(64) | NO | — | — | 商品编号（引用 PROD，只读引用） |
| item_name | varchar(255) | YES | — | NULL | 商品名称快照（脱敏展示） |
| qty | int UNSIGNED | NO | — | — | 数量（≥1） |
| total_amount | decimal(18,2) | NO | — | — | 订单总额（元，含服务费）；API 输出 string |
| fee_rate | decimal(6,4) | NO | — | — | 服务费率 0.5%~1% 分品类公开（P-01） |
| remark | varchar(200) | YES | — | NULL | 备注（下单可选） |
| status | enum('PENDING_PAYMENT','PAID','SHIPPED','PENDING_ACCEPTANCE','COMPLETED','REFUNDING','REFUNDED','DISPUTING','CLOSED') | NO | — | PENDING_PAYMENT | 订单状态机（PDD §5.9.2）：待付款→已付款(托管)→已发货→待验收(48h)→已完成(放款+互评)；分支 退款中→已退款 / 争议中→已关闭。**本期 `REFUNDING` 为事实终态**（退款链路未交付，design D8） |
| idem_key | varchar(64) | YES | UK(联合) | NULL | 幂等键 Idempotency-Key；`uk_idem(buyer_id, idem_key)` NULL 豁免（同月表内唯一） |
| buyer_name | varchar(64) | YES | — | NULL | 买方名称（脱敏快照，如 李\*店；权威实名在 ACC） |
| seller_name | varchar(64) | YES | — | NULL | 卖方名称（脱敏快照，如 XX农资） |
| receiver_name | varchar(64) | YES | — | NULL | **收货人姓名**（下单快照，V2 / design D3）；下单必填（缺项 `400 + 1001` 且不落单），落库可空以兼容历史行；R-03：仅买家本人可见 |
| receiver_phone | varchar(32) | YES | — | NULL | **收货人联系电话**（下单快照，V2 / D3）；R-03：仅买家本人可见，非本人不返回 |
| receiver_address | varchar(255) | YES | — | NULL | **收货地址**（下单快照，V2 / D3）；R-03：仅买家本人可见、非本人不返回（输出脱敏由展示层按口径处理） |
| delivery_order_id | varchar(64) | YES | — | NULL | **配送单号**（DELIVERY 建单返回，`D-` 前缀；V5 / design D4 / P-61）；**可空 + `DEFAULT NULL`、不回填既有行**，未建单 / 历史行 / 未带收货坐标 / 取货点未登记 / DELIVERY 不可用均为 `NULL`；**只读回显**（`OrderDetail.deliveryOrderId`），MUST NOT 用交易单号或空串兜底 |
| created_at | datetime(3) | NO | — | CURRENT_TIMESTAMP(3) | 下单时间，**分表键** |
| shipped_at | datetime(3) | YES | — | NULL | 发货时间 |
| accepted_at | datetime(3) | YES | — | NULL | 验收时间 |

> 验收结果（AcceptType：ACCEPTED/PARTIAL_REJECT/FULL_REJECT）与后续动作（action：RELEASE/REFUND）为验收接口瞬态值，不单独落列，其结果反映在 `status` 与 `escrow`/退款记录中（分账记录在 SETTLE；如需审计留痕加列，§5.7）。

### 6.2 escrow（货款托管，随订单同分片 escrow_YYYYMM）

| 字段 | 类型 | 空 | 键 | 默认 | 说明 |
|---|---|---|---|---|---|
| escrow_id | bigint UNSIGNED | NO | PK | — | 托管单号，雪花 ID；API 输出 `esc_` 前缀 |
| order_id | bigint UNSIGNED | NO | UK | — | 1:1 关联订单（`uk_order(order_id)`） |
| buyer_id | bigint UNSIGNED | NO | — | — | **分片键**（冗余自订单，随订单同分片） |
| status | enum('FROZEN','RELEASED','REFUNDED') | NO | — | FROZEN | 托管状态机：托管冻结 → 放款 / 退款 |
| amount | decimal(18,2) | NO | — | — | 托管金额（元）；API 输出 string；= order.total_amount |
| channel_order_no | varchar(64) | YES | UK | NULL | 通道交易号（证据链）；NULL 豁免唯一索引 |
| hash | varchar(128) | NO | — | — | 存证哈希：SHA-256(前链 hash + 行数据 + 时间戳)，哈希链（P-02，接口不暴露） |
| created_at | datetime(3) | NO | — | CURRENT_TIMESTAMP(3) | 托管时间，**分表键** |

### 6.3 split_record（分账记录，权威在 SETTLE ⑨ 结算域，本域不落表）

> **本服务不设计该表**（§4-C07 已决策迁 ⑨ 结算域 SETTLE）。分账记录结构见 `services/settle/docs/er.md` §6.5（`split_id` 雪花 ID `spl_` 前缀、`order_id` 1:1、`goods_amount`/`fee_amount` 金额 string 输出、状态机 PENDING→SUCCESS/FAILED、按月分表 `split_record_YYYYMM`）；本服务验收通过后经 `POST /settle/split/execute` 触发，拒收/退货经分账反向退款，查询经 SETTLE 接口回执。

### 6.4 dispute（争议单，不分片）

| 字段 | 类型 | 空 | 键 | 默认 | 说明 |
|---|---|---|---|---|---|
| dispute_id | bigint UNSIGNED | NO | PK | — | 争议单号，雪花 ID；API 输出 `D-` 前缀业务号 |
| order_id | bigint UNSIGNED | NO | UK | — | 关联订单（1:0..1；重复争议 3007，`uk_order(order_id)`） |
| claimant_id | bigint UNSIGNED | NO | — | — | 发起方账号（争议发起人） |
| claim | varchar(2000) | NO | — | — | 争议主张（≤2000） |
| evidence_keys | JSON | YES | — | NULL | 证据附件 OSS 对象键（证据不足提示补充 1001） |
| status | enum('DISPUTING','ARBITRATED') | NO | — | DISPUTING | 争议状态机（仲裁完成后 CLOSED，对应 order.status=CLOSED） |
| verdict | varchar(255) | YES | — | NULL | 仲裁结论（放款/退款），**脱敏公示**（R-03） |
| published_at | datetime(3) | YES | — | NULL | 公示时间 |
| created_at | datetime(3) | NO | — | CURRENT_TIMESTAMP(3) | 发起时间 |

### 6.5 return_order（退货单，不分片）

| 字段 | 类型 | 空 | 键 | 默认 | 说明 |
|---|---|---|---|---|---|
| return_id | bigint UNSIGNED | NO | PK | — | 退货单号，雪花 ID；API 输出 `R-` 前缀业务号 |
| order_id | bigint UNSIGNED | NO | UK | — | 关联订单（1:0..1，`uk_order(order_id)`） |
| buyer_id | bigint UNSIGNED | NO | — | — | 申请买家 |
| reason | varchar(1000) | NO | — | — | 退货原因（≤1000） |
| evidence_keys | JSON | YES | — | NULL | 证据附件 OSS 对象键 |
| status | enum('PENDING_REVIEW','APPROVED','RETURNED','REFUNDING','REFUNDED','REJECTED') | NO | — | PENDING_REVIEW | 退货状态机（D-04 基线 6 态，2026-09-11 定档）：申请待审核 → 审核通过 → 已寄回/已上门取 → 退款中 → 退款完成；驳回（REJECTED，自 PENDING_REVIEW） |
| review_reason | varchar(1000) | YES | — | NULL | 驳回原因（驳回必填） |
| reviewed_at | datetime(3) | YES | — | NULL | 审核时间 |
| created_at | datetime(3) | NO | — | CURRENT_TIMESTAMP(3) | 申请时间 |

### 6.6 trade_review（交易互评，暂不分片）

| 字段 | 类型 | 空 | 键 | 默认 | 说明 |
|---|---|---|---|---|---|
| review_id | bigint UNSIGNED | NO | PK | — | 互评号，雪花 ID；API 输出 `trev_` 前缀 |
| order_id | bigint UNSIGNED | NO | — | — | 关联订单 |
| item_id | varchar(64) | NO | — | — | 商品编号（**冗余自订单 `order.item_id`**，只读引用 PROD）；支撑 7.2 内部读按商品聚合，配 `idx_item_created(item_id, created_at)` |
| reviewer_id | bigint UNSIGNED | NO | — | — | 评价方账号 |
| reviewee_id | bigint UNSIGNED | NO | — | — | 被评价方账号 |
| rating | tinyint UNSIGNED | NO | — | — | 评分 1~5 星 |
| comment | varchar(1000) | YES | — | NULL | 评价内容（≤1000） |
| evidence_keys | JSON | YES | — | NULL | 证据附件（可选） |
| created_at | datetime(3) | NO | — | CURRENT_TIMESTAMP(3) | 评价时间 |

> 防刷（R-15）+ 重复互评（3007）：UNIQUE KEY `uk_order_reviewer(order_id, reviewer_id)`——每单每方至多一条；恶意差评走 TICKET D-03 申诉（复用，不建第二套）。
> **`item_id` 冗余说明（2026-11-29，父裁决 / design D2 实现回注）**：7.2 的服务端间内部读 `GET /trade/internal/items/{itemId}/reviews` 必须**按商品聚合**，而本节原无该列；跨月 `order_YYYYMM` 表 JOIN 被 §5.3「禁止跨分片 JOIN」明确禁止，故在**下单/互评写入时从 `order.item_id` 复制**一列商品号，并以 `idx_item_created(item_id, created_at)` 支撑商品维度聚合。列与索引以 `V1__trade_schema.sql` 为准（`item_id varchar(64) NOT NULL`；`KEY idx_item_created (item_id, created_at)`）。

### 6.7 home_service（上门服务单，不分片）

| 字段 | 类型 | 空 | 键 | 默认 | 说明 |
|---|---|---|---|---|---|
| order_id | bigint UNSIGNED | NO | PK | — | 服务单号，雪花 ID；API 输出 `O-` 前缀（独立服务单流） |
| consumer_id | bigint UNSIGNED | NO | — | — | 消费者账号（预约人） |
| provider_id | bigint UNSIGNED | YES | — | NULL | 服务方账号（接单后回填；仅服务方角色可接单，2002） |
| service_type | varchar(50) | NO | — | — | 服务类型（家政/维修等；不存在 → 3006） |
| address | varchar(200) | NO | — | — | 服务地址，**密文**（AES-256-GCM）；输出脱敏 |
| time | datetime(3) | NO | — | — | 预约时间 |
| remark | varchar(500) | YES | — | NULL | 备注（可选） |
| status | enum('PENDING_ACCEPT','ACCEPTED','SERVING','COMPLETED') | NO | — | PENDING_ACCEPT | 服务单状态机：预约 → 接单 → 上门 → 完成 |
| created_at | datetime(3) | NO | — | CURRENT_TIMESTAMP(3) | 预约时间 |
| accepted_at | datetime(3) | YES | — | NULL | 接单时间 |

### 6.8 order_event（订单时间轴事件，不分片）

| 字段 | 类型 | 空 | 键 | 默认 | 说明 |
|---|---|---|---|---|---|
| event_id | bigint UNSIGNED | NO | PK | — | 事件 ID，雪花 ID（**DB 存 bigint**）；对外以 `evt_<雪花ID>` 字符串返回（**接口层加前缀**，时间轴内唯一，openapi `OrderEvent.eventId`），示例 `evt_202611300000000001`（十进制雪花；openapi 示例 `evt_8f7e6d5c4b3a` 仅为示意） |
| order_id | bigint UNSIGNED | NO | — | — | 关联订单（**逻辑关联、非外键**）；`idx_order_time(order_id, occurred_at)` 的联合首列 |
| event_type | varchar(32) | NO | — | — | 事件类型：`CREATED`/`PAID`/`CANCELLED`/`SHIPPED`/`ACCEPTED`/`REJECTED`/`COMPLETED`/`REVIEWED` 等；**用 varchar 不用 ENUM**——后续状态扩展不改 DDL |
| actor_role | varchar(16) | NO | — | — | 操作者角色，取 ACC 六方角色词表 `CONSUMER`/`MERCHANT`/`SUPPLIER`/`WORKER`/`REGULATOR`/`OPERATOR`（openapi `ActorRole`）；本期实际写 `CONSUMER`/`MERCHANT`，系统动作写 `OPERATOR` |
| actor_id | bigint UNSIGNED | YES | — | NULL | 操作者账号（只读引用 ACC）；系统动作为 NULL |
| note | varchar(255) | YES | — | NULL | 备注（可空，时间轴原样回给调用方）；系统动作写原因（如「超时未支付，系统自动关闭（阈值 15 分钟）」「超期未验收，系统自动确认收货并放款给卖方（阈值 48 小时）」；系统动作**已交付**，见 §7.9 / P-35） |
| occurred_at | datetime(3) | NO | — | — | **业务发生时刻**（时间轴按它升序，UTC 存储；与落库时刻 `created_at` 可不同） |
| created_at | datetime(3) | NO | — | CURRENT_TIMESTAMP(3) | 落库时刻 |

> **「事件后状态」不落列**：由 `event_type` **确定性派生**——`CREATED`→`PENDING_PAYMENT`、`PAID`→`PAID`、`CANCELLED`→`CLOSED`、`SHIPPED`→`SHIPPED`、`ACCEPTED`→`COMPLETED`、`REJECTED`→`REFUNDING`、`REVIEWED`→`COMPLETED`（openapi `OrderEvent.status`，事件发生后的订单状态）。**只增不改**：不 UPDATE、不物理删除；不分片，单订单时间轴按 `order_id + occurred_at` 直接扫描。
> 为何独立建表（design D2）：`order` 只有 `created_at`/`shipped_at`/`accepted_at` 三个时刻列，**派生不出「谁在什么时候做了什么」**，也装不下 `note` 与六方角色；复用审计日志则与「按订单升序、可对买家展示」的语义不符（R-03 分级授权会被搅浑）。

### 6.9 scheduled_task_lease（调度任务数据库租约，不分片 · 基础设施表）

> **不分片**（V2 建表，design D4）。语义：**行存在且 `expires_at > NOW(3)` = 被占用**；抢占走**「条件 `UPDATE`（`WHERE expires_at <= NOW(3) OR holder = 自己`）+ 缺失才 `INSERT` + 回读 `countHeld(holder=自己 AND expires_at > NOW(3))` 判定」**——**不得用 affectedRows 判定是否抢到**（裁决 G5）；执行完 `DELETE` 释放。`task_name` 作主键即「同一任务全局至多一行」，唯一性由 `PRIMARY KEY` 承担、不另建 uk。当前唯一使用方：`trade.order-auto-flow`（15 分钟关单 / 48h 自动确认扫描）。
> **勘误（2026-11-30）**：`V2__trade_order_receiver.sql` 注释中的「`INSERT ... ON DUPLICATE KEY UPDATE`」为**早期方案**，已被 **G5 裁决取代**（Flyway checksum 冻结、V2 不改）；实现以 `ScheduledTaskLeaseMapper` 的条件 `UPDATE` + 缺失才 `INSERT` + 回读判定为准。

| 字段 | 类型 | 空 | 键 | 默认 | 说明 |
|---|---|---|---|---|---|
| task_name | varchar(64) | NO | PK | — | 任务名（主键；同一任务全局至多一行租约）；当前取值 `trade.order-auto-flow` |
| holder | varchar(64) | NO | — | — | 持有者（实例标识，多副本互斥依据；对应 `trade.instance-id` = `TRADE_INSTANCE_ID`） |
| expires_at | datetime(3) | NO | — | — | 租约过期时刻（UTC 墙钟）；行存在且未过期 = 被占用；租约时长 = `TRADE_SCAN_LEASE_TTL`（缺省 5m） |
| updated_at | datetime(3) | NO | — | CURRENT_TIMESTAMP(3)（`ON UPDATE` 同步） | 租约最后更新时间 |

### 6.10 trade_write_idempotency（写操作幂等记录，不分片 · 基础设施表）

> **不分片**（V3 建表，design D6 / Ruling G12）。承载 `/cancel`、`/accept`、`/review` 三写操作的「同键重放返回首次结果、不产生二次副作用」，与 `_common IdempotencyStore` 四操作一一对应：`claim`（`INSERT IGNORE ... state=IN_PROGRESS`，affected=1 = 抢到）/ `complete`（`UPDATE ... SET state='DONE', result_snapshot=? WHERE idem_key=? AND state='IN_PROGRESS'`）/ `find`（点查：`IN_PROGRESS` 占位态等 2s 超时回 `409 + 3008`、`DONE` 回放 `result_snapshot`）/ `release`（首次执行抛异常则 `DELETE`，使同键可重试）。**正确性不依赖 Redis**：本机 / CI 无 Redis 也必须成立。

| 字段 | 类型 | 空 | 键 | 默认 | 说明 |
|---|---|---|---|---|---|
| idem_key | varchar(160) | NO | PK | — | 幂等作用域键：`<order_id>:<operation>:<客户端 Idempotency-Key>`；主键即作用域键，同单 cancel 与 accept 复用同一客户端键也互不干扰 |
| order_id | bigint UNSIGNED | NO | — | — | 订单 ID（雪花；作用域第一维）；单列索引 `idx_order_id` 仅供排障，不参与唯一性 |
| operation | varchar(16) | NO | — | — | 操作名：`cancel` / `accept` / `review`（作用域第二维 / 场景名；跨场景复用同一键时可识别冲突） |
| state | varchar(16) | NO | — | — | 执行状态：`IN_PROGRESS` 已抢占未完成 / `DONE` 已完成并回填结果 |
| result_snapshot | varchar(255) | YES | — | NULL | 首次结果快照（`DONE` 时非空；重放原样返回） |
| created_at | datetime(3) | NO | — | — | 抢占时刻（UTC 墙钟） |
| expires_at | datetime(3) | NO | — | — | 过期时刻（`created_at` + `TRADE_IDEMPOTENCY_TTL`，缺省 24h）；**本期只写不清理**，不影响正确性 |

### 6.11 辅助结构（Redis / MQ / OSS）

| 结构 | 类型 | 说明 |
|---|---|---|
| `trade:idem:{Idempotency-Key}`（Redis） | 幂等缓存 | 资金类接口（下单/退款/申诉）幂等键缓存，TTL 短（如 24h★），防跨月重放（DB `uk_idem` 仅同月内唯一）；**写操作（cancel/accept/review）的幂等事实源是 `trade_write_idempotency`（§6.10），Redis 若可用只作前置缓存、正确性不依赖它** |
| 防刷计数 key（Redis） | 风控计数 | R-15 同 IP/设备高频、价格异常拦截计数（系统动作，无前端接口）；拦截留痕 + 违规商家上报 CRED |
| 评分事件（MQ/内部接口） | 出方向 | 互评/仲裁结论 → `/cred/score/events` 评分事件（T-05/A-07 信用联动，CRED 权威唯一） |
| 分账触发（内部接口） | 出方向 | 验收通过 → `POST /settle/split/execute`（SETTLE 执行，§4-C07） |
| 合规监控（MQ/内部接口） | 出方向 | 防刷单风控 + 交易合规监控上报 DASH |
| OSS 对象（evidence_keys 所指） | 附件 | 证据图片/视频前端直传，本服务仅存对象键 |

---

## 7. 表设计说明书

### 7.1 order（担保交易订单，按月分表 + buyer_id hash 二级）

- **用途**：担保交易订单主数据（T-11/T-12/T-14）——下单托管、发货、验收、退款、争议的状态机载体；订单详情聚合 {order, escrow} + SETTLE 分账回执（PDD §6.4.8）。
- **主键（策略）**：`order_id` bigint 雪花 ID（`infra-idgen`），API 输出 `O-` 前缀业务号字符串。
- **索引**：PRIMARY KEY(`order_id`)；KEY `idx_buyer_created`(`buyer_id`, `created_at`)——买家列表 + **分片键剪枝**；KEY `idx_seller_created`(`seller_id`, `created_at`)——卖家列表；KEY `idx_status_created`(`status`, `created_at`)——状态筛选/超时扫描（催发/自动确认 JOB）；UNIQUE KEY `uk_idem`(`buyer_id`, `idem_key`)——**幂等键**，NULL 豁免（同月表内唯一）。
- **约束**：订单状态机（9 态，PDD §5.9.2）；`buyer_id`/`seller_id` 只读引用 ACC、`item_id` 只读引用 PROD（不复制权威数据）；状态流转校验（非已付款不可发货 3007、非待验收不可验收 3007；**本期验收同时受理 `SHIPPED`**——D9 实现回注，同事务两跳、不跳过链上状态，DELIVERY 回调缺口 P-34）；**收货三列**（V2 / D3）下单必填——任一为 `null`/空串/纯空白 → `400 + 1001` 且不落单（在抢占幂等槽位之前抛出，不占键），落库本身可空以兼容历史行，长度上限 64 / 32 / 255（与列宽一致）；**`delivery_order_id`**（V5 / D4 / P-61）由 DELIVERY 建单结果回填、**只读回显**，未建单为 `null`、MUST NOT 用交易单号兜底，**收货坐标不落本表**（只在建单请求里使用，不可回查）；敏感操作（放款/退款）强制 MFA（2003）；越权 2002。
- **安全**：`buyer_name`/`seller_name` 脱敏快照（权威实名在 ACC）；**收货信息（姓名/电话/地址）仅买家本人可见**（R-03）——非本人读详情 `403 + 2002` 且响应不含这三项；备注无敏感信息要求。
- **生命周期**：>12 月热转冷 OSS（Parquet/压缩），保留热表 12 个月；对账/审计按需回捞。
- **接口映射**：POST /trade/orders（下单）、GET /trade/orders（列表）、GET /trade/orders/{orderId}（详情聚合）、POST /trade/orders/{orderId}/ship（发货）、POST /trade/orders/{orderId}/accept（验收）、POST /trade/orders/{orderId}/refund（拒收退款）。

### 7.2 escrow（货款托管，随订单同分片）

- **用途**：货款托管（R-01 持牌机构托管、平台不沉淀），承载托管状态机与通道交易号证据链。
- **主键（策略）**：`escrow_id` 雪花 ID，API 输出 `esc_` 前缀；`order_id` 唯一（1:1）。
- **索引**：PRIMARY KEY(`escrow_id`)；UNIQUE KEY `uk_order`(`order_id`)——1:1；UNIQUE KEY `uk_channel_order_no`(`channel_order_no`)——NULL 豁免（通道交易号证据链）；KEY `idx_buyer_created`(`buyer_id`, `created_at`)——分片键剪枝。
- **约束**：托管状态机 FROZEN→RELEASED/REFUNDED；只增不改（状态流转走 UPDATE 但不物理删除）；`hash` 哈希链（P-02）完整可验；托管回调（POST /trade/order/callback）服务端验签 + 幂等。
- **安全**：无 L1 敏感字段；`channel_order_no`/`hash` 证据链留痕。
- **生命周期**：随订单 >12 月热转冷 OSS；哈希链跨归档连续。
- **接口映射**：GET /trade/orders/{orderId}（详情内嵌 EscrowInfo）；POST /trade/order/callback（通道托管结果回调，x-external-interfaces）。

### 7.3 split_record（分账记录，权威在 SETTLE，本域不落表）

- **用途**：分账记录（I-04）——卖方货款 + 平台服务费拆分留痕；**权威在 SETTLE（⑨ 结算域，§4-C07 已决策迁入），本服务只触发、不落表**（结构/索引/约束见 `services/settle/docs/er.md` §6.5/§7.5）。
- **接口映射**：GET /trade/orders/{orderId}（详情内嵌 SplitInfo，数据经 SETTLE 查询）；出方向 POST /settle/split/execute（触发分账，x-external-interfaces）。

### 7.4 dispute（争议单，不分片）

- **用途**：争议仲裁（T-15）——验收分歧/货款争议存证仲裁，双方提交证据、平台给出结论并脱敏公示（R-03），计入双方信用分。
- **主键（策略）**：`dispute_id` 雪花 ID，API 输出 `D-` 前缀业务号；`order_id` 唯一（1:0..1）。
- **索引**：PRIMARY KEY(`dispute_id`)；UNIQUE KEY `uk_order`(`order_id`)——重复争议 3007；KEY `idx_status_created`(`status`, `created_at`)——仲裁队列/监管列表；KEY `idx_claimant`(`claimant_id`)。
- **约束**：争议状态机 DISPUTING→ARBITRATED（对应 order.status=CLOSED）；证据不足提示补充（1001）；结论脱敏公示（R-03）；`verdict` 脱敏后计入双方信用分（评分事件上报 CRED）。
- **安全**：`verdict` 脱敏公示；证据仅 OSS 键。
- **生命周期**：不归档（仲裁留痕 ≥6 月 WORM/哈希链）。
- **接口映射**：POST /trade/orders/{orderId}/dispute（发起）、GET /trade/disputes/{disputeId}（详情与仲裁结论公示）。

### 7.5 return_order（退货单，不分片）

- **用途**：退货退款（D-04）——验收通过后买家申请退货，商家审核 → 寄回/上门取 → 退款（分账反向，SETTLE 执行）→ 完成/驳回；争议复用 T-15。
- **主键（策略）**：`return_id` 雪花 ID，API 输出 `R-` 前缀业务号；`order_id` 唯一（1:0..1）。
- **索引**：PRIMARY KEY(`return_id`)；UNIQUE KEY `uk_order`(`order_id`)；KEY `idx_buyer`(`buyer_id`, `created_at`)；KEY `idx_status_created`(`status`, `created_at`)——审核队列。
- **约束**：退货状态机（D-04 基线 6 态：PENDING_REVIEW→APPROVED→RETURNED→REFUNDING→REFUNDED / REJECTED，2026-09-11 定档）；驳回必填 `review_reason`；退款经 SETTLE 分账反向；敏感操作（退款）强制 MFA（2003）；非已完成状态不可退货（3007）。
- **安全**：证据仅 OSS 键；原因/驳回原因不脱敏（业务留痕）。
- **生命周期**：不归档（退款留痕）。
- **接口映射**：POST /trade/orders/{orderId}/return（申请）、POST /trade/returns/{returnId}/review（商家审核）。

### 7.6 trade_review（交易互评，暂不分片）

- **用途**：交易完成双方互评（T-13）——评分 + 评价 + 可附证据，评分事件上报 CRED（更新 T-05 供应商信用与 A-07 商户信用）；恶意差评走 TICKET D-03 申诉。
- **主键（策略）**：`review_id` 雪花 ID，API 输出 `trev_` 前缀。
- **索引**：PRIMARY KEY(`review_id`)；UNIQUE KEY `uk_order_reviewer`(`order_id`, `reviewer_id`)——**每单每方至多一条**（重复互评 3007）；KEY `idx_order`(`order_id`)；KEY `idx_reviewee`(`reviewee_id`, `created_at`)——被评价方聚合；KEY `idx_item_created`(`item_id`, `created_at`)——**商品维度评价聚合**（7.2 内部读 `GET /trade/internal/items/{itemId}/reviews`，2026-11-29 增列后补的索引）。
- **约束**：评分 1~5 星；仅交易双方可评（2002）；防刷拦截（R-15）；评分事件上报 CRED（异步，不直接写信用分表）；恶意差评走 TICKET D-03 申诉（复用）。**`item_id` 为冗余列**（非外键）：下单/互评写入时从 `order.item_id` 复制，理由是 7.2 必须按商品聚合、而跨月 `order_YYYYMM` JOIN 被 §5.3 禁止（列表与索引以 `V1__trade_schema.sql` 为准）。
- **安全**：证据仅 OSS 键；评价内容敏感词 + 人工复核（如需）。
- **生命周期**：审计留痕 ≥6 月；暂不分片（阈值触发再分）。
- **接口映射**：POST /trade/orders/{orderId}/review（互评，返回互评号）；服务端间 `GET /trade/internal/items/{itemId}/reviews`（单品评价聚合读，PROD → TRADE，内部 Token、不进网关，x-external-interfaces）。

### 7.7 home_service（上门服务单，不分片）

- **用途**：上门服务预约（T-23）——消费者预约 → 服务方接单 → 上门 → 双方扫码核验（复用 TRACE 溯源/信用链路）；服务方信用档案复用 T-05 思路。
- **主键（策略）**：`order_id` 雪花 ID，API 输出 `O-` 前缀（独立服务单流，与担保订单同前缀，待评审 §5.7）。
- **索引**：PRIMARY KEY(`order_id`)；KEY `idx_consumer_created`(`consumer_id`, `created_at`)——我的预约；KEY `idx_provider_status`(`provider_id`, `status`)——待接单/进行中；KEY `idx_status_created`(`status`, `created_at`)。
- **约束**：服务单状态机 PENDING_ACCEPT→ACCEPTED→SERVING→COMPLETED；服务类型不存在 → 3006；仅服务方角色可接单（2002）；超时未接单 → 取消/重新匹配（系统动作）；已接单 → 3007。
- **安全**：`address` **密文**（AES-256-GCM），输出脱敏；扫码核验复用 TRACE（不另建接口）。
- **生命周期**：完成单归档；不物理删除。
- **接口映射**：POST /trade/home-service（预约）、GET /trade/home-services（列表）、POST /trade/home-services/{orderId}/accept（服务方接单）。

### 7.8 order_event（订单时间轴事件，不分片）

- **用途**：订单状态时间轴（TRD-9）——记录「谁在什么时候对哪张订单做了什么」，供「我的订单」详情页渲染状态机可视化（P-13）与审计留痕；每次状态动作写一条（下单 / 支付 / 取消 / 发货 / 验收 / 互评），**不承载业务状态本身**（状态仍在 `order.status`）。
- **主键（策略）**：`event_id` bigint 雪花 ID（`infra-idgen`，**DB 存 bigint**）；对外以 `evt_<雪花ID>` 字符串返回（**接口层加前缀**），示例 `evt_202611300000000001`（十进制雪花；openapi 示例 `evt_8f7e6d5c4b3a` 仅为示意）。
- **索引**：PRIMARY KEY(`event_id`)；KEY `idx_order_time`(`order_id`, `occurred_at`)——**单订单时间轴升序扫描**（design D2 指定，唯一二级索引）。
- **约束**：**只增不改**——无 UPDATE、无物理删除；写事件与状态条件更新（`UPDATE ... WHERE status = 期望旧值`）**同一事务**，0 行即 3007、事件不落库；`event_type` 与动作一一对应（CREATED/PAID/CANCELLED/SHIPPED/ACCEPTED/REJECTED/COMPLETED/REVIEWED），**「事件后状态」由 `event_type` 确定性派生、不落列**；`actor_role` 只接受 ACC 六方角色词表，`actor_id` 在系统动作时为 NULL；不分片、无外键。
- **安全**：无 L1 敏感字段；`note` 由服务端生成（动作原因 / 系统动作原因），不接收前端自由文本；时间轴仅交易双方 / 监管可见（越权 2002，订单不存在 3006）。
- **生命周期**：不归档；随订单审计留痕 ≥6 月，跨归档前后只增不改、可回溯。
- **接口映射**：GET /trade/orders/{orderId}/events（时间轴，openapi `OrderEventsResult`，按 `occurredAt` 升序）；写入方为 POST /trade/orders（CREATED）、/pay（PAID）、/cancel（CANCELLED）、/ship（SHIPPED）、/accept（ACCEPTED 或 REJECTED）、/review（REVIEWED）——均为同事务内部写，无独立写接口。

### 7.9 scheduled_task_lease（调度任务数据库租约，不分片 · 基础设施表）

- **用途**（V2，design D4）：给「履约时效自动流转」的两条系统动作（15 分钟超时关单 / 48h 超期自动确认）做**多副本互斥**。单进程 `@Scheduled` + 本表租约，**不依赖 Redis**（本机与 CI 无 Redis）。语义：**行存在且 `expires_at > NOW(3)` = 被占用**；抢占走**「条件 `UPDATE`（`WHERE expires_at <= NOW(3) OR holder = 自己`）+ 缺失才 `INSERT` + 回读 `countHeld(holder=自己 AND expires_at > NOW(3))` 判定」**——**不得用 affectedRows 判定抢到**（裁决 G5；V2 注释里的 ODKU 表述已作废，见 §6.9 勘误），`finally` 里 `DELETE` 释放；抢不到只记一条 INFO 就返回，**不扫库、不写数据**。
- **主键（策略）**：`task_name` varchar(64) —— **任务名即租约身份**，主键即「同一任务全局至多一行」，不另建 uk（避免同一语义两套约束）。当前唯一取值 `trade.order-auto-flow`。
- **索引**：PRIMARY KEY(`task_name`)——**唯一索引即主键**，无二级索引。
- **约束**：行存在且未过期 = 被占用；`holder` 必须等于 `trade.instance-id`（`TRADE_INSTANCE_ID`，多副本必须互不相同，否则「持有者校验」会误判）；租约 TTL = `TRADE_SCAN_LEASE_TTL`（缺省 5m），崩溃后靠过期自动释放，**无人工清理**；**不分片、不归档、无月表**。两层安全：租约保证「同一时刻至多一个实例在跑」，状态推进一律条件更新（`WHERE order_id = ? AND status = 期望旧值`）保证「即使双执行也只推进一次」（0 行即跳过）。
- **安全**：无敏感字段；`holder` 是实例标识、非密钥。
- **生命周期**：行随任务释放删除（正常路径 0 行残留；异常退出留一行至 `expires_at` 过期）。
- **接口映射**：**无对外接口**（纯调度基础设施，不经任何 HTTP operation）。

### 7.10 trade_write_idempotency（写操作幂等记录，不分片 · 基础设施表）

- **用途**（V3，design D6 / Ruling G12）：`POST /trade/orders/{orderId}/cancel`、`/accept`、`/review` 三个写操作的「**同键重放 MUST 返回首次结果、MUST NOT 产生二次副作用**」。落 MySQL 而非 Redis 的原因：本机 / CI 无 Redis，若建在 Redis 上，无 Redis 环境只能 fail-open，重放会落到状态机返回 3007（不是契约要求的「首次结果」）；**本表是唯一事实源，Redis 若可用只做前置缓存**。
- **主键（策略）**：`idem_key` varchar(160) —— `<order_id>:<operation>:<客户端 Idempotency-Key>`；**主键即作用域键**，同一订单的 `cancel` 与 `accept` 即使复用同一把客户端键也互不干扰（D6）。
- **索引**：PRIMARY KEY(`idem_key`)；KEY `idx_order_id`(`order_id`)——**仅供排障**（按订单查幂等记录），**不参与唯一性**。
- **约束**：四操作语义固定——`claim` = `INSERT IGNORE ... state='IN_PROGRESS'`（affected=1 = 首次执行）；`complete` = `UPDATE ... SET state='DONE', result_snapshot=? WHERE idem_key=? AND state='IN_PROGRESS'`（首次写入生效、不覆盖已有结果）；`find` = 点查（`IN_PROGRESS` 为占位态，调用方等 2s 后回 `409 + 3008`；`DONE` 回放首次响应体 200）；`release` = 首次执行抛异常时 `DELETE` 该行使同键可重试（不覆盖业务异常）。**不分片、无月表**；`expires_at` 本期只写不清理（不影响正确性，主键唯一性不依赖过期时间）。
- **安全**：`result_snapshot` 只存首次结果的**状态快照**（varchar(255)，不含资金明细与收货信息）；`idem_key` 含客户端键，不落用户口令/令牌。
- **生命周期**：`expires_at = created_at + TRADE_IDEMPOTENCY_TTL`（缺省 24h）；过期行留待后续清理任务（§5.7 待标定项），本期不做清理。
- **接口映射**：不直接对应 operation；被 `/cancel`、`/accept`、`/review` 三者内部使用（三处契约均已声明 `Idempotency-Key`，缺键 `400 + 1001`）。

### 7.11 出方向依赖（跨服务，逻辑关联）

- **取数（只读引用）**：ACC（买卖双方实名/账号，`buyer_id`/`seller_id`）、PROD（商品信息，`item_id`）。
- **分账执行**：SETTLE（`POST /settle/split/execute`）——验收通过触发、拒收/退货反向退款；**分账记录 `split_record` 权威在 SETTLE（⑨ 结算域，§4-C07 已决策），本服务只触发不落表**。
- **信用联动**：CRED（`/cred/score/events` 评分事件）——交易互评/仲裁结论更新 T-05 供应商信用与 A-07 商户信用（CRED 权威唯一）。
- **合规监控**：DASH——防刷单风控 + 交易合规监控上报（A-08 聚合）。
- **外部通道**：支付分账通道——货款托管 + 托管结果回调（POST /trade/order/callback，验签 + 幂等）。
- **附件**：OSS 前端直传后回传对象键，本服务不存储证据媒体原文。
- **系统动作（JOB/MQ）**：**已交付**——「超时未支付自动关单」（15 分钟，`TRADE_PAY_TIMEOUT`）与「验收超期自动确认」（48h，`TRADE_ACCEPTANCE_TIMEOUT`），经 `@Scheduled` + `scheduled_task_lease` 数据库租约触发（P-35 收口，§7.9）；**未交付**——「超时未发货自动催发」、同 IP/设备高频/价格异常拦截（无前端接口，后者为 R-15 口径）。

---

*文档结束 · 与 `services/trade/docs/openapi.yaml`（唯一可手改源）、`services/trade/src/main/resources/db/migration/V1__trade_schema.sql` ~ `V5__trade_order_delivery_order_id.sql`（唯一 DDL 事实）、《高并发架构演进设计》v1.0 §2、《产品设计文档》v1.0（基线） §5.x/§6.4.x、《微服务边界与职责基准》v1.6 §2.x 同步维护。*
