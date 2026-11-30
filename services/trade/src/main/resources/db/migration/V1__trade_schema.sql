-- ===========================================================================
-- TRADE 交易服务 · 库表结构 V1（4 张业务表：2 张月表 + 2 张单表）
-- 依据：services/trade/docs/er.md v1.1 §5.2 分片矩阵 / §5.3 分表路由规则 /
--       §5.4 主键策略 / §6.1 order / §6.2 escrow / §6.6 trade_review；
--       order_event 为 er.md 漏项，按 openspec/changes/implement-trade-service/design.md
--       D2 独立建表（列清单由本变更 G4 组定稿，见下表注释，9.1 组按此回写 er.md §6/§7）。
-- 引擎/字符集与 acc / cred / prod / profile 的迁移脚本一致：
--   ENGINE=InnoDB DEFAULT CHARSET=utf8mb4；时间为 DATETIME(3) 毫秒精度（UTC 存储）；
--   金额 DECIMAL(18,2)、费率 DECIMAL(6,4)，Java 侧一律 BigDecimal（design D13，禁 double 中转）。
-- 月表口径（design D3 / Migration Plan 第 1 步）：
--   order / escrow 按月分表 order_YYYYMM / escrow_YYYYMM，分片键 buyer_id + created_at；
--   本脚本**只建编写当月（2026-11）的物理月表**，不预建未来月表（与 favorite 的「预建 13 个月」
--   不同：交易月表按月自然产生，预算月表反而藏 bug）。运行期不做自动 DDL。
--   逻辑裸表名 order / escrow 由 MyBatis 月表拦截器按 created_at 的 UTC 月份改写为月表名
--   （MonthlyShardingInterceptor，装配见 com.msz.trade.config.TradeShardingConfiguration），
--   因此**不存在**名为 order / escrow 的物理表，本条不建。
-- 表间无物理外键（er.md §4 全为逻辑关联）；不建 database、不建用户/授权、不含 DML。
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- order 担保交易订单月表（按月分表 + buyer_id 分片键）· er.md §6.1 / §7.1
-- 主键 order_id 为雪花 BIGINT（infra-idgen），API 输出 O- 前缀业务号字符串（er.md §5.4）；
-- 状态机 9 态，默认 PENDING_PAYMENT；idem_key 由 uk_idem 做同月内幂等（NULL 豁免）；
-- created_at 是分表键：凡走分表的 SQL 必须携带该参数，否则拦截器不改写（design D3 / Ruling 7）。
-- 索引（er.md §7.1 逐条）：
--   PRIMARY KEY(order_id)
--   UNIQUE KEY uk_idem(buyer_id, idem_key)                    幂等键，同月表内唯一
--   KEY idx_buyer_created(buyer_id, created_at)               买家列表 + 分片键剪枝
--   KEY idx_seller_created(seller_id, created_at)             卖家列表（跨月扫描，见 design D3 缺陷）
--   KEY idx_status_created(status, created_at)                状态筛选 / 超时扫描
-- ---------------------------------------------------------------------------
CREATE TABLE order_202611 (
    order_id     BIGINT UNSIGNED NOT NULL COMMENT '订单 ID，雪花 ID；API 输出 O- 前缀业务号',
    buyer_id     BIGINT UNSIGNED NOT NULL COMMENT '买家账号，分片键（与 created_at 组合）',
    seller_id    BIGINT UNSIGNED NOT NULL COMMENT '卖家账号（仅卖家本人可发货/审核，越权 2002）',
    item_id      VARCHAR(64)     NOT NULL COMMENT '商品编号（只读引用 PROD）',
    item_name    VARCHAR(255)    NULL     DEFAULT NULL COMMENT '商品名称快照（脱敏展示）',
    qty          INT UNSIGNED    NOT NULL COMMENT '数量（≥1）',
    total_amount DECIMAL(18,2)   NOT NULL COMMENT '订单总额（元，含服务费）；Java BigDecimal',
    fee_rate     DECIMAL(6,4)    NOT NULL COMMENT '服务费率 0.5%~1% 分品类公开（P-01）；Java BigDecimal',
    remark       VARCHAR(200)    NULL     DEFAULT NULL COMMENT '备注（下单可选）',
    status       ENUM('PENDING_PAYMENT','PAID','SHIPPED','PENDING_ACCEPTANCE','COMPLETED','REFUNDING','REFUNDED','DISPUTING','CLOSED') NOT NULL DEFAULT 'PENDING_PAYMENT' COMMENT '订单状态机（PDD §5.9.2）',
    idem_key     VARCHAR(64)     NULL     DEFAULT NULL COMMENT '幂等键 Idempotency-Key；uk_idem(buyer_id, idem_key) NULL 豁免',
    buyer_name   VARCHAR(64)     NULL     DEFAULT NULL COMMENT '买方名称（脱敏快照，权威实名在 ACC）',
    seller_name  VARCHAR(64)     NULL     DEFAULT NULL COMMENT '卖方名称（脱敏快照）',
    created_at   DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '下单时间，分表键（UTC 归月）',
    shipped_at   DATETIME(3)     NULL     DEFAULT NULL COMMENT '发货时间',
    accepted_at  DATETIME(3)     NULL     DEFAULT NULL COMMENT '验收时间',
    PRIMARY KEY (order_id),
    UNIQUE KEY uk_idem (buyer_id, idem_key),
    KEY idx_buyer_created (buyer_id, created_at),
    KEY idx_seller_created (seller_id, created_at),
    KEY idx_status_created (status, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='担保交易订单月表 202611（按月分表 + buyer_id 分片键）';

-- ---------------------------------------------------------------------------
-- escrow 货款托管月表（随订单同分片）· er.md §6.2 / §7.2
-- 主键 escrow_id 为雪花 BIGINT，API 输出 esc_ 前缀；order_id 唯一（1:1，uk_order）；
-- buyer_id 冗余自订单（随订单落同月表，避免订单 + 托管聚合跨分片 JOIN）；
-- channel_order_no 通道交易号唯一（NULL 豁免）；hash 为 SHA-256 存证哈希链（P-02，接口不暴露）。
-- 索引（er.md §7.2 逐条）：
--   PRIMARY KEY(escrow_id)
--   UNIQUE KEY uk_order(order_id)                        1:1
--   UNIQUE KEY uk_channel_order_no(channel_order_no)      通道交易号证据链（NULL 豁免）
--   KEY idx_buyer_created(buyer_id, created_at)           分片键剪枝
-- ---------------------------------------------------------------------------
CREATE TABLE escrow_202611 (
    escrow_id        BIGINT UNSIGNED NOT NULL COMMENT '托管单号，雪花 ID；API 输出 esc_ 前缀',
    order_id         BIGINT UNSIGNED NOT NULL COMMENT '1:1 关联订单（uk_order）',
    buyer_id         BIGINT UNSIGNED NOT NULL COMMENT '分片键（冗余自订单，随订单同分片）',
    status           ENUM('FROZEN','RELEASED','REFUNDED') NOT NULL DEFAULT 'FROZEN' COMMENT '托管状态机：冻结 → 放款 / 退款',
    amount           DECIMAL(18,2)   NOT NULL COMMENT '托管金额（元）；= order.total_amount；Java BigDecimal',
    channel_order_no VARCHAR(64)     NULL     DEFAULT NULL COMMENT '通道交易号（证据链）；NULL 豁免唯一索引',
    hash             VARCHAR(128)    NOT NULL COMMENT '存证哈希 SHA-256 链（P-02，接口不暴露）',
    created_at       DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '托管时间，分表键',
    PRIMARY KEY (escrow_id),
    UNIQUE KEY uk_order (order_id),
    UNIQUE KEY uk_channel_order_no (channel_order_no),
    KEY idx_buyer_created (buyer_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='货款托管月表 202611（随订单同分片）';

-- ---------------------------------------------------------------------------
-- trade_review 交易互评（暂不分片）· er.md §6.6 / §7.6
-- 主键 review_id 为雪花 BIGINT，API 输出 trev_ 前缀；每单每方至多一条（uk_order_reviewer），
-- 重复互评由状态机 + 唯一键拦截 3007；评分 1~5 星；evidence_keys 仅存 OSS 对象键（JSON）。
-- item_id 为父 agent 裁决增列（G4 交付后 schema 增补）：7.2 内部读
--   GET /trade/internal/items/{itemId}/reviews 必须按商品聚合，而 er.md §6.6 无该列；
--   跨月 order 表 JOIN 被 §5.3 禁止，故按「冗余商品号」落列（下单时从 order.item_id 复制）。
-- 索引（er.md §7.6 + 上述增列）：
--   PRIMARY KEY(review_id)
--   UNIQUE KEY uk_order_reviewer(order_id, reviewer_id)   每单每方至多一条
--   KEY idx_order(order_id)                               订单维度读取
--   KEY idx_reviewee(reviewee_id, created_at)             被评价方聚合
--   KEY idx_item_created(item_id, created_at)             商品维度评价聚合（7.2 内部读）
-- ---------------------------------------------------------------------------
CREATE TABLE trade_review (
    review_id     BIGINT UNSIGNED  NOT NULL COMMENT '互评号，雪花 ID；API 输出 trev_ 前缀',
    order_id      BIGINT UNSIGNED  NOT NULL COMMENT '关联订单（逻辑关联，非 FK）',
    item_id       VARCHAR(64)      NOT NULL COMMENT '商品编号（冗余自订单，按商品聚合评价；只读引用 PROD）',
    reviewer_id   BIGINT UNSIGNED  NOT NULL COMMENT '评价方账号',
    reviewee_id   BIGINT UNSIGNED  NOT NULL COMMENT '被评价方账号',
    rating        TINYINT UNSIGNED NOT NULL COMMENT '评分 1~5 星',
    comment       VARCHAR(1000)    NULL     DEFAULT NULL COMMENT '评价内容（≤1000）',
    evidence_keys JSON             NULL     DEFAULT NULL COMMENT '证据附件 OSS 对象键（可选）',
    created_at    DATETIME(3)      NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '评价时间',
    PRIMARY KEY (review_id),
    UNIQUE KEY uk_order_reviewer (order_id, reviewer_id),
    KEY idx_order (order_id),
    KEY idx_reviewee (reviewee_id, created_at),
    KEY idx_item_created (item_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='交易互评（暂不分片）';

-- ---------------------------------------------------------------------------
-- order_event 订单时间轴事件（不分片）· design D2（er.md 漏项，本变更补表）
-- 为什么独立建表：时间轴要回 actorRole、note、精确发生时刻，order 只有
-- created_at / shipped_at / accepted_at 三个时刻列，派生不出「谁在什么时候做了什么」。
-- 主键 event_id 为雪花 BIGINT（对外以带前缀字符串返回，接口层加前缀；时间轴按 orderId 聚合）；
-- event_type 取 CREATED / PAID / CANCELLED / SHIPPED / ACCEPTED / REJECTED / COMPLETED / REVIEWED 等
-- （varchar 而非 ENUM：后续状态扩展不改 DDL）；actor_role 取 **ACC 六方角色**
-- （CONSUMER / MERCHANT / SUPPLIER / WORKER / REGULATOR / OPERATOR，spec「订单时间轴」原文口径）；
-- 本变更实际写入 CONSUMER（买家动作）/ MERCHANT（卖家动作），系统动作用 OPERATOR；
-- 「事件后状态」不落列：由 event_type 确定性派生（CREATED→PENDING_PAYMENT、PAID→PAID、
-- CANCELLED→CLOSED、SHIPPED→SHIPPED、ACCEPTED→COMPLETED、REJECTED→REFUNDING、REVIEWED→COMPLETED）。
-- occurred_at 是业务发生时刻（时间轴按它升序），created_at 是落库时刻，两者可不同。
-- 索引（design D2 指定）：KEY idx_order_time(order_id, occurred_at) —— 单订单时间轴升序扫描。
-- ---------------------------------------------------------------------------
CREATE TABLE order_event (
    event_id    BIGINT UNSIGNED NOT NULL COMMENT '事件 ID，雪花 ID；对外以 evt_<雪花ID> 字符串返回（接口层加前缀，DB 存 bigint）',
    order_id    BIGINT UNSIGNED NOT NULL COMMENT '关联订单（逻辑关联，非 FK）',
    event_type  VARCHAR(32)     NOT NULL COMMENT '事件类型：CREATED/PAID/CANCELLED/SHIPPED/ACCEPTED/REJECTED/COMPLETED/REVIEWED 等',
    actor_role  VARCHAR(16)     NOT NULL COMMENT '操作者角色：ACC 六方角色 CONSUMER/MERCHANT/SUPPLIER/WORKER/REGULATOR/OPERATOR',
    actor_id    BIGINT UNSIGNED NULL     DEFAULT NULL COMMENT '操作者账号（系统动作为 NULL）',
    note        VARCHAR(255)    NULL     DEFAULT NULL COMMENT '备注（可空，时间轴原样回给调用方）',
    occurred_at DATETIME(3)     NOT NULL COMMENT '业务发生时刻（时间轴升序依据）',
    created_at  DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '落库时刻',
    PRIMARY KEY (event_id),
    KEY idx_order_time (order_id, occurred_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='订单时间轴事件（不分片）';