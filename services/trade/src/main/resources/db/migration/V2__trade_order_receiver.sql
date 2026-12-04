-- ===========================================================================
-- TRADE 交易服务 · 库表结构 V2（订单收货信息三列 + 调度任务数据库租约）
-- 依据：openspec/changes/complete-trade-service/design.md D3 / D4；
--       specs/trade-service/spec.md「下单收货信息」「履约时效自动流转」；
--       services/trade/docs/er.md §5.2 分片矩阵 / §5.3 分表路由规则 / §6.1 order 数据字典。
-- 引擎/字符集与 V1 一致：ENGINE=InnoDB DEFAULT CHARSET=utf8mb4；时间 DATETIME(3) 毫秒精度（UTC 存储）。
--
-- 一、order_YYYYMM 收货信息三列（design D3）
--   收货信息是**订单快照**：随订单落同一个月表，不放独立表（跨月 JOIN 被 er.md §5.3 禁止），
--   也不放 escrow（托管只记钱）。三列一律可空 + DEFAULT NULL，**本脚本不回填既有行**：
--   历史订单没有真实收货信息，回填只能造假地址；读侧对 NULL 如实返回空值（R-03 仅买家本人可见）。
--   为什么「先加列、不直接 NOT NULL」：滚动发布期间旧实例仍在跑不含三列的 INSERT，
--   直接 NOT NULL 会让旧实例整批下单失败；收紧到 NOT NULL 留待「旧实例全部下线 + 历史行可判定」
--   之后的独立变更（design Migration Plan 第 2 步：回滚方式为 DROP COLUMN，三列均可空）。
--   列类型与 V1 命名风格对齐 er.md §6.1：姓名/电话/地址一律 VARCHAR，长度取 64 / 32 / 255。
--
-- 二、未来月表（仓库当前**没有**月表建表模板机制，已登记 DEVIATION）
--   V1 与 er.md §5.2 的月表口径：**只建编写当月** order_202611 / escrow_202611，
--   不预建未来月表、运行期不做自动 DDL；仓库内也没有运维建表脚本或模板文件
--   （已核对 services/trade、scripts、infra，只有 V1 一处 CREATE TABLE order_202611）。
--   后续月表按下面任一方式创建后，**必须**同样带上本文件 §一的收货信息三列，否则新月份下单
--   写收货信息会报 Unknown column：
--     a) CREATE TABLE order_YYYYMM LIKE order_202611;   -- 推荐：自动继承三列与全部索引
--     b) 按 V1 的 CREATE TABLE 建表，再执行本文件 §一的 ALTER TABLE。
--   下面「附：未来月表建表模板（注释形态，非可执行）」是方式 b 的完整列清单快照，供运维复制；
--   模板机制本身待运维 SOP 或调度任务承接（er.md §5.7「月表创建（后续月份）」待标定项）。
--
-- 三、scheduled_task_lease（design D4）
--   单进程 @Scheduled + **数据库租约**，不依赖 Redis（本机与 CI 无 Redis）。
--   租约语义：**行存在且 expires_at > NOW(3) = 被占用**；抢租约走
--   INSERT ... ON DUPLICATE KEY UPDATE（仅当原租约已过期、或持有者就是自己时才覆盖），
--   执行完 DELETE 释放。task_name 作主键即「同一任务全局至多一行」，唯一性由 PRIMARY KEY 承担，
--   不另建 uk（避免同一语义两套约束）。
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- §一 order_202611 加收货信息三列（er.md §6.1 order / design D3）
-- 位置放在 seller_name 之后、created_at 之前，与「买卖方快照 → 收货快照 → 时间」的阅读顺序一致；
-- 三列均可空 + DEFAULT NULL，既有行保持 NULL（不回填、不报错）。
-- ---------------------------------------------------------------------------
ALTER TABLE order_202611
    ADD COLUMN receiver_name    VARCHAR(64)  NULL DEFAULT NULL COMMENT '收货人姓名（下单快照，D3；R-03 仅买家本人可见）' AFTER seller_name,
    ADD COLUMN receiver_phone   VARCHAR(32)  NULL DEFAULT NULL COMMENT '收货人联系电话（下单快照，D3；R-03 仅买家本人可见）' AFTER receiver_name,
    ADD COLUMN receiver_address VARCHAR(255) NULL DEFAULT NULL COMMENT '收货地址（下单快照，D3；R-03 仅买家本人可见，输出脱敏）' AFTER receiver_phone;

-- ---------------------------------------------------------------------------
-- §三 scheduled_task_lease 调度任务数据库租约（design D4）
-- 供「履约时效自动流转」的 15 分钟关单 / 48h 自动确认扫描任务互斥使用；
-- 行存在且未过期 = 被占用；不预置行（首次抢租约 INSERT 成功即独占）。
-- 索引：PRIMARY KEY(task_name) —— 任务名即租约身份，同一任务全局一行。
-- ---------------------------------------------------------------------------
CREATE TABLE scheduled_task_lease (
    task_name  VARCHAR(64) NOT NULL COMMENT '任务名（主键；同一任务全局至多一行租约）',
    holder     VARCHAR(64) NOT NULL COMMENT '持有者（实例标识，多副本互斥依据；对应 trade.instance-id）',
    expires_at DATETIME(3) NOT NULL COMMENT '租约过期时刻（UTC 墙钟）；行存在且未过期 = 被占用',
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '租约最后更新时间',
    PRIMARY KEY (task_name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='调度任务数据库租约（design D4；行存在且未过期 = 被占用）';

-- ===========================================================================
-- 附：未来月表建表模板（注释形态，非可执行，供运维复制；与 order_202611 当前结构等价）
-- 用法：把 order_YYYYMM 换成目标月份（如 order_202612），再执行；全部分片口径同 er.md §5.2。
-- ---------------------------------------------------------------------------
-- CREATE TABLE order_YYYYMM (
--     order_id         BIGINT UNSIGNED NOT NULL COMMENT '订单 ID，雪花 ID；API 输出 O- 前缀业务号',
--     buyer_id         BIGINT UNSIGNED NOT NULL COMMENT '买家账号，分片键（与 created_at 组合）',
--     seller_id        BIGINT UNSIGNED NOT NULL COMMENT '卖家账号（仅卖家本人可发货/审核，越权 2002）',
--     item_id          VARCHAR(64)     NOT NULL COMMENT '商品编号（只读引用 PROD）',
--     item_name        VARCHAR(255)    NULL     DEFAULT NULL COMMENT '商品名称快照（脱敏展示）',
--     qty              INT UNSIGNED    NOT NULL COMMENT '数量（≥1）',
--     total_amount     DECIMAL(18,2)   NOT NULL COMMENT '订单总额（元，含服务费）；Java BigDecimal',
--     fee_rate         DECIMAL(6,4)    NOT NULL COMMENT '服务费率 0.5%~1% 分品类公开（P-01）；Java BigDecimal',
--     remark           VARCHAR(200)    NULL     DEFAULT NULL COMMENT '备注（下单可选）',
--     status           ENUM('PENDING_PAYMENT','PAID','SHIPPED','PENDING_ACCEPTANCE','COMPLETED','REFUNDING','REFUNDED','DISPUTING','CLOSED') NOT NULL DEFAULT 'PENDING_PAYMENT' COMMENT '订单状态机（PDD §5.9.2）',
--     idem_key         VARCHAR(64)     NULL     DEFAULT NULL COMMENT '幂等键 Idempotency-Key；uk_idem(buyer_id, idem_key) NULL 豁免',
--     buyer_name       VARCHAR(64)     NULL     DEFAULT NULL COMMENT '买方名称（脱敏快照，权威实名在 ACC）',
--     seller_name      VARCHAR(64)     NULL     DEFAULT NULL COMMENT '卖方名称（脱敏快照）',
--     receiver_name    VARCHAR(64)     NULL     DEFAULT NULL COMMENT '收货人姓名（下单快照，D3；R-03 仅买家本人可见）',
--     receiver_phone   VARCHAR(32)     NULL     DEFAULT NULL COMMENT '收货人联系电话（下单快照，D3；R-03 仅买家本人可见）',
--     receiver_address VARCHAR(255)    NULL     DEFAULT NULL COMMENT '收货地址（下单快照，D3；R-03 仅买家本人可见，输出脱敏）',
--     created_at       DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '下单时间，分表键（UTC 归月）',
--     shipped_at       DATETIME(3)     NULL     DEFAULT NULL COMMENT '发货时间',
--     accepted_at      DATETIME(3)     NULL     DEFAULT NULL COMMENT '验收时间',
--     PRIMARY KEY (order_id),
--     UNIQUE KEY uk_idem (buyer_id, idem_key),
--     KEY idx_buyer_created (buyer_id, created_at),
--     KEY idx_seller_created (seller_id, created_at),
--     KEY idx_status_created (status, created_at)
-- ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='担保交易订单月表 YYYYMM（按月分表 + buyer_id 分片键）';
-- ===========================================================================