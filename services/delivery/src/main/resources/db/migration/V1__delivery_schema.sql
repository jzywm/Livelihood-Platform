-- ===========================================================================
-- DELIVERY 配送服务 · 库表结构 V1（本期 4 张单表）
-- 依据：services/delivery/docs/er.md v1.3（库表唯一可手改源）
--   列定义：§6.1 delivery_order / §6.2 delivery_order_event / §6.3 delivery_track / §6.7 delivery_track_anchor
--   索引与约束：§7.1 / §7.2 / §7.3 / §7.8
--   单表口径：§5.2 分片矩阵注 + §5.3 分表路由规则末条
-- 设计裁决：openspec/changes/implement-delivery-realtime/design.md
--   D5  四表单表 + Mapper 保留 @ShardingKey 声明但**不启用**按月路由（不注册 MonthlyShardingInterceptor）
--   D8  建单幂等以 uk_trade_order（trade_order_id 唯一索引）为准，与必填 Idempotency-Key 双保险
--   D9  同单轨迹串行用 delivery_track_anchor 行锁（SELECT ... FOR UPDATE），不引 Redis 锁
--   R4  total_amount / delivery_fee 本期占位 0.00（DELIVERY 不计算、不结算，红线 R-01）
--   R8  trade_order_id varchar(64) NULL + UNIQUE KEY uk_trade_order（NULL 不参与唯一判定）
--   R3  真库口径 127.0.0.1:3307 / root / 空口令，只约束测试示例值，不写进本脚本
-- 引擎/字符集口径与 acc / cred / prod / trade 的迁移脚本一致：
--   ENGINE=InnoDB DEFAULT CHARSET=utf8mb4；时间 DATETIME(3) 毫秒精度、UTC 存储；
--   金额 DECIMAL(18,2)；经纬度 DECIMAL(10,6)；密文列 VARCHAR(255)（R-07：IV+Tag+Base64）；
--   枚举值与 openapi.yaml components.schemas 一一对应（er.md §6 通用约定）。
-- 表间无物理外键：er.md §4 全为逻辑关联（consumer_id→ACC、merchant_id→TRADE、
--   trade_order_id→TRADE.order、rider_account_id→ACC.account），不建 FK。
-- **本期单表**：四张表名不带 _YYYYMM 后缀；er.md §5.2 的月表是启用分表时的目标形态，
--   启用时只改路由开关、不改本脚本的列定义（§5.2 末条 / §5.3 末条）。
-- 本期不建 rider_profile / delivery_alert（er.md §2 / §6.4 / §6.5 设计保留）。
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- delivery_order 配送单（本期单表 delivery_order；设计按月分表 delivery_order_YYYYMM）
-- er.md §6.1（25 列）+ §7.1（索引逐条）
-- 本期新增两列（v1.3）：
--   trade_order_id  —— 交易单号（TRADE 订单业务号，契约 maxLength 64）；逻辑关联 TRADE.order，非外键；
--                      uk_trade_order 唯一索引 = 建单幂等锚点（同一交易单重复建单返回首次结果）；
--                      NULL 豁免（NULL 不参与唯一判定）：内部建单必传，NULL 只留给未来无交易单号的直下单。
--   rider_account_id —— 骑手账号 ID（ACC bigint 内部账号，逻辑关联非外键）；空 = 待分配；
--                      替代本期不建的 rider_profile，骑手类接口校验 X-User-Id 与本列相等。
-- 金额两列本期占位（父 agent 裁决 R4 / 红线 R-01）：
--   total_amount / delivery_fee 均 NOT NULL DEFAULT 0.00，内部建单契约不含金额字段，
--   DELIVERY 不计算金额、不参与结算，P-02（金额类型 number/字符串小数）待定。
-- created_at 是订单月路由键（event / track / anchor 以本列作为 orderCreatedAt 路由参数）；
--   本期不启用路由，列名与注解已按分表预留（§5.2 / §5.3 / design D5）。
-- 索引（er.md §7.1 逐条）：
--   PRIMARY KEY(order_id)
--   UNIQUE KEY uk_trade_order(trade_order_id)              建单幂等锚点（NULL 豁免）—— D8 / R8
--   KEY idx_consumer_created(consumer_id, created_at)      本人订单分页 + 分片键剪枝
--   KEY idx_merchant_created(merchant_id, created_at)      商户订单列表下推（时间分片内，非跨片）
--   KEY idx_status_created(status, created_at)             运营/商户状态筛选
--   KEY idx_rider_created(rider_id, created_at)            骑手任务列表下推（L-08）
-- ---------------------------------------------------------------------------
CREATE TABLE delivery_order (
    order_id               VARCHAR(32)     NOT NULL COMMENT '配送单号 D- 前缀（号段 id_allocator，连续可读，如 D-2026090801）',
    trade_order_id         VARCHAR(64)     NULL     DEFAULT NULL COMMENT '交易单号（TRADE 订单业务号，如 O-2026090801；逻辑关联 TRADE.order 非外键，契约 maxLength 64）；uk_trade_order 唯一=建单幂等锚点，NULL 豁免（内部建单必传）',
    consumer_id            BIGINT UNSIGNED NOT NULL COMMENT '下单消费者账号（ACC bigint 内部账号 ID，只读引用；对外展示/日志用 acc_ 前缀；本人订单 + 越权 2002）',
    merchant_id            VARCHAR(32)     NOT NULL COMMENT '商户编号（m_ 前缀，TRADE/CRED 域只读引用；商户列表 + 越权 2002）',
    merchant_name          VARCHAR(64)     NULL     DEFAULT NULL COMMENT '商家名称快照（脱敏展示）',
    merchant_pickup_lng    DECIMAL(10,6)   NOT NULL COMMENT '商铺取货点经度（下单快照，L-08 导航到商铺）',
    merchant_pickup_lat    DECIMAL(10,6)   NOT NULL COMMENT '商铺取货点纬度（下单快照）',
    merchant_pickup_detail VARCHAR(200)    NULL     DEFAULT NULL COMMENT '商铺取货地址详情（脱敏存储 R-07）',
    address_lng            DECIMAL(10,6)   NOT NULL COMMENT '收货经度（R-03 位置最小化/分级授权，脱敏输出）',
    address_lat            DECIMAL(10,6)   NOT NULL COMMENT '收货纬度（R-03 位置最小化/分级授权）',
    address_detail         VARCHAR(200)    NOT NULL COMMENT '收货地址详情（脱敏存储 R-07）',
    receiver_name          VARCHAR(50)     NULL     DEFAULT NULL COMMENT '收货人姓名（脱敏存储）',
    receiver_phone         VARCHAR(255)    NULL     DEFAULT NULL COMMENT '收货人电话，密文 IV+Tag+Base64（密钥版本独立记录）；输出脱敏 138****5678',
    items                  JSON            NOT NULL COMMENT '商品清单 [{itemId, qty}]（内部建单必填来源；详情回显关联 PROD 只读取数）',
    total_amount           DECIMAL(18,2)   NOT NULL DEFAULT 0.00 COMMENT '订单总额（含配送费）；本期占位 0.00、不参与结算、P-02 待定（DELIVERY 不计算金额，红线 R-01）',
    delivery_fee           DECIMAL(18,2)   NOT NULL DEFAULT 0.00 COMMENT '配送费快照（非账务，结算复用 SETTLE）；本期占位 0.00、不参与结算、P-02 待定（不计算金额）',
    cargo_type             ENUM('NORMAL','OVERSIZED')     NOT NULL DEFAULT 'NORMAL' COMMENT '货件类型（L-07）：常规/大件；OVERSIZED 时 weight/volume 必填、vehicle_required=CAR',
    cargo_weight_kg        DECIMAL(10,2)   NULL     DEFAULT NULL COMMENT '货件重量 kg（大件必填，车型/载重匹配）',
    cargo_volume_m3        DECIMAL(10,2)   NULL     DEFAULT NULL COMMENT '货件体积 m3（大件必填）',
    vehicle_required       ENUM('E_BIKE','CAR')           NOT NULL DEFAULT 'E_BIKE' COMMENT '车型要求（L-07）：常规=E_BIKE、大件=CAR；派单/骑手接单按此匹配',
    remark                 VARCHAR(200)    NULL     DEFAULT NULL COMMENT '消费者备注',
    status                 ENUM('PENDING_PAYMENT','PENDING_ACCEPT','PREPARING','READY','DELIVERING','DELIVERED','COMPLETED','CANCELLED','ABNORMAL') NOT NULL DEFAULT 'PENDING_PAYMENT' COMMENT '配送订单状态机当前态（同 openapi DeliveryOrderStatus；READY 双语义：rider_id 空=待派单/非空=已派单待取货）',
    rider_id               VARCHAR(32)     NULL     DEFAULT NULL COMMENT '骑手编号 r_ 前缀（派单后回填；空=待派单、非空=已派单；assign 写入后即 DELIVERING）',
    rider_account_id       BIGINT UNSIGNED NULL     DEFAULT NULL COMMENT '骑手账号 ID（ACC bigint 内部账号，逻辑关联非外键）；空=待分配；内部建单必传；骑手类接口校验 X-User-Id 与本列相等（不等 403+2002）',
    estimated_at           DATETIME(3)     NULL     DEFAULT NULL COMMENT '预计送达时间（报价/下单时计算）',
    created_at             DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '下单时间；订单月路由键（event/track/anchor 以本列作为 orderCreatedAt 路由参数）',
    PRIMARY KEY (order_id),
    UNIQUE KEY uk_trade_order (trade_order_id),
    KEY idx_consumer_created (consumer_id, created_at),
    KEY idx_merchant_created (merchant_id, created_at),
    KEY idx_status_created (status, created_at),
    KEY idx_rider_created (rider_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='配送单（本期单表；设计按月分表 delivery_order_YYYYMM，注解已预留）';

-- ---------------------------------------------------------------------------
-- delivery_order_event 订单状态流转 + 处置留痕（本期单表；设计随单同月分表）
-- er.md §6.2（9 列）+ §7.2（索引逐条）
-- 只增不改（P-02 口径）：应用层禁 UPDATE/DELETE，仓储只提供 append（任务 3.3）。
-- created_at 是入账时间、**非路由键**；路由用订单 created_at → orderCreatedAt（§5.3 / design D5）。
-- 索引（er.md §7.2 逐条）：
--   PRIMARY KEY(event_id)
--   KEY idx_order_created(order_id, created_at)        订单时间轴 + 分片键剪枝
--   KEY idx_operator_created(operator_id, created_at)  治理审计检索
-- ---------------------------------------------------------------------------
CREATE TABLE delivery_order_event (
    event_id      BIGINT UNSIGNED NOT NULL COMMENT '事件 ID，雪花 ID（infra-idgen）；接口内嵌时间轴，无独立前缀输出',
    order_id      VARCHAR(32)     NOT NULL COMMENT '所属配送单（随单同月分表；逻辑关联 delivery_order 非外键）',
    action        ENUM('STATUS_CHANGE','ACCEPT','REJECT','PROGRESS','TRANSFER','ASSIGN','REASSIGN','CANCEL','URGE','CONFIRM','RIDER_ACCEPT','RIDER_PICKUP','RIDER_DELIVER','ALERT_RESOLVE','RESTORE') NOT NULL COMMENT '处置动作（STATUS_CHANGE=系统状态流转；RIDER_* 为骑手端动作；ALERT_RESOLVE/RESTORE 见 X-12）',
    from_status   ENUM('PENDING_PAYMENT','PENDING_ACCEPT','PREPARING','READY','DELIVERING','DELIVERED','COMPLETED','CANCELLED','ABNORMAL') NULL DEFAULT NULL COMMENT '变更前状态（初始/催单无状态变更时为空）',
    to_status     ENUM('PENDING_PAYMENT','PENDING_ACCEPT','PREPARING','READY','DELIVERING','DELIVERED','COMPLETED','CANCELLED','ABNORMAL') NULL DEFAULT NULL COMMENT '变更后状态（时间轴 status）',
    operator_type ENUM('CONSUMER','MERCHANT','RIDER','OPS','SYSTEM') NOT NULL DEFAULT 'SYSTEM' COMMENT '操作方（消费者/商户/骑手/运营/系统自动；RIDER 为骑手端动作）',
    operator_id   VARCHAR(64)     NULL     DEFAULT NULL COMMENT '操作人编号（account/merchant/ops，审计留痕，脱敏）',
    reason        VARCHAR(500)    NULL     DEFAULT NULL COMMENT '原因留痕：拒单/取消/改派/异常恢复（拒单计入信用 A-07）',
    occurred_at   DATETIME(3)     NOT NULL COMMENT '事件发生时间（时间轴 at）',
    created_at    DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '入账时间（非路由键；路由用订单 created_at → orderCreatedAt）',
    PRIMARY KEY (event_id),
    KEY idx_order_created (order_id, created_at),
    KEY idx_operator_created (operator_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='订单状态流转 + 处置留痕（本期单表；只增不改，设计随单同月分表）';

-- ---------------------------------------------------------------------------
-- delivery_track 位置轨迹存证（本期单表；设计按月分表）
-- er.md §6.3（7 列）+ §7.3（索引逐条）
-- 只增不改 + SHA-256 哈希链（P-02）：hash = SHA-256(前链 hash + 行数据 + 时间戳)；
--   同一 order_id 串行写，链尾落 delivery_track_anchor.last_hash（design D9：数据库行锁，非 Redis 锁）。
-- created_at 是写入时间、**非路由键**；路由用订单 created_at → orderCreatedAt（§5.3）。
-- 索引（er.md §7.3 逐条）：
--   PRIMARY KEY(track_id)
--   KEY idx_order_at(order_id, at)                    轨迹分段加载 + 分片键剪枝
-- ---------------------------------------------------------------------------
CREATE TABLE delivery_track (
    track_id   BIGINT UNSIGNED NOT NULL COMMENT '轨迹 ID，雪花 ID（infra-idgen）；接口内嵌（points + hash）',
    order_id   VARCHAR(32)     NOT NULL COMMENT '所属配送单（随单同月分表；逻辑关联 delivery_order 非外键）',
    lng        DECIMAL(10,6)   NOT NULL COMMENT '轨迹经度',
    lat        DECIMAL(10,6)   NOT NULL COMMENT '轨迹纬度',
    `at`       DATETIME(3)     NOT NULL COMMENT '定位时间戳（骑手端位置心跳上报，服务端异步入存证链）',
    hash       VARCHAR(128)    NOT NULL COMMENT '存证哈希 SHA-256(前链 hash + 行数据 + 时间戳)，只增不改（P-02）；同 order_id 串行写',
    created_at DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '写入时间（非路由键；路由用订单 created_at → orderCreatedAt，按订单月选表）',
    PRIMARY KEY (track_id),
    KEY idx_order_at (order_id, `at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='位置轨迹存证（本期单表；只增不改 + 哈希链，设计按月分表）';

-- ---------------------------------------------------------------------------
-- delivery_track_anchor 轨迹哈希链锚点（本期单表；设计随 delivery_track 同月分表）
-- er.md §6.7（4 列）+ §7.8（索引与约束）
-- 每 (order_id, month) 一行，保存该订单该月最后一条轨迹的链 hash（X-18）；
--   只更新 last_hash/updated_at，不删除；同一 order_id 串行写入（DB 行锁，design D9）。
-- month = 订单 created_at 的 YYYYMM（与 orderCreatedAt 同源）。
-- 索引（er.md §7.8）：PRIMARY KEY(order_id, month)——按订单定位链尾；无二级索引。
-- ---------------------------------------------------------------------------
CREATE TABLE delivery_track_anchor (
    order_id   VARCHAR(32) NOT NULL COMMENT '所属配送单（与 delivery_track.order_id 一致，同单同月）',
    `month`    CHAR(6)     NOT NULL COMMENT '订单月 YYYYMM（按订单 created_at，作为 orderCreatedAt 的月份值）',
    last_hash  VARCHAR(128) NOT NULL COMMENT '该订单该月最后一条轨迹的链 hash，即下一段哈希的输入（X-18）',
    updated_at DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '链尾最后追加时间',
    PRIMARY KEY (order_id, `month`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='轨迹哈希链锚点（本期单表；每单每月一行，只更新链尾）';