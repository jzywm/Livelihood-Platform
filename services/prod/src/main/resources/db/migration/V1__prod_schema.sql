-- ===========================================================================
-- PROD 商品服务 · 库表结构 V1（不分片主数据 5 张）
-- 依据：services/prod/docs/er.md v1.2 §6 数据字典（6.1 / 6.3 / 6.5 / 6.6 / 6.7）
--       与 §7 表设计说明书（7.1 / 7.3 / 7.5 / 7.6 / 7.7）；er.md 为库表唯一可手改源。
-- 引擎/字符集与 acc / cred / profile 的迁移脚本一致：
--   ENGINE=InnoDB DEFAULT CHARSET=utf8mb4；时间为 DATETIME(3) 毫秒精度（UTC 存储）。
-- 本文件只含 5 张「不分片」表：item / inquiry / seckill_activity / seckill_sku / supplier_binding。
--   favorite 按月分表 favorite_YYYYMM（预建 13 个月）见 V2__favorite_monthly_tables.sql；
--   supplier_binding 的种子行见 V3__supplier_binding_seed.sql。
-- 列名 / 类型 / 空值 / 默认值 / 索引名逐条对齐 er.md §6，未新增契约外列与索引。
-- 表间无物理外键（er.md §4 全为逻辑关联）；不建 database、不建用户/授权、不含 DML。
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- item 商品目录主数据（不分片）· er.md §6.1 / §7.1
-- 主键 item_id 为雪花 BIGINT（infra-idgen），API 输出 item_ 前缀字符串；
-- 状态机 DRAFT/REVIEWING/LISTED/DELISTED/FORCE_DELISTED，默认 DRAFT；
-- 审核/下架留痕四列（reviewed_at/reviewed_by/delisted_at/delist_reason）不物理删除。
-- 索引（er.md §7.1 逐条）：
--   PRIMARY KEY(item_id)
--   KEY idx_supplier_status(supplier_id, status, created_at)  我的商品列表
--   KEY idx_category_status(category, status)                选品广场 MySQL 近似检索
--   KEY idx_status_updated(status, updated_at)               审核队列 / 监管列表
-- ---------------------------------------------------------------------------
CREATE TABLE item (
    item_id       BIGINT UNSIGNED NOT NULL COMMENT '雪花 ID；API 输出 item_ 前缀字符串',
    supplier_id   VARCHAR(32)  NOT NULL COMMENT '供应商编号（引用 supplier_binding.supplier_id）',
    category      VARCHAR(50)  NOT NULL COMMENT '品类（首期农资/食材）',
    batch_id      VARCHAR(32)  NOT NULL COMMENT '关联批次号（存量值，不再跨服务校验）',
    name          VARCHAR(100) NOT NULL COMMENT '商品名称',
    spec          VARCHAR(100) NULL     DEFAULT NULL COMMENT '规格（可选）',
    price         DECIMAL(18,2) NOT NULL COMMENT '价格（元），供应商自主定价（R-08）',
    unit          VARCHAR(20)  NOT NULL COMMENT '计价单位',
    image_keys    JSON         NULL     DEFAULT NULL COMMENT '商品图片 OSS 对象键',
    report_keys   JSON         NULL     DEFAULT NULL COMMENT '检测报告 OSS 对象键；过期 3003 拒绝上架',
    status        ENUM('DRAFT','REVIEWING','LISTED','DELISTED','FORCE_DELISTED') NOT NULL DEFAULT 'DRAFT' COMMENT '商品状态机',
    reviewed_at   DATETIME(3)  NULL     DEFAULT NULL COMMENT '审核时间（REVIEWING → LISTED 回填）',
    reviewed_by   VARCHAR(64)  NULL     DEFAULT NULL COMMENT '审核人（脱敏展示）',
    delisted_at   DATETIME(3)  NULL     DEFAULT NULL COMMENT '下架时间（主动/强制下架留痕）',
    delist_reason VARCHAR(255) NULL     DEFAULT NULL COMMENT '下架原因（审核驳回时复用记录驳回理由）',
    created_at    DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间（上架受理）',
    updated_at    DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '最近更新时间（状态机迁移）',
    PRIMARY KEY (item_id),
    KEY idx_supplier_status (supplier_id, status, created_at),
    KEY idx_category_status (category, status),
    KEY idx_status_updated (status, updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='商品目录主数据（不分片）';

-- ---------------------------------------------------------------------------
-- inquiry 询价工作单（不分片）· er.md §6.3 / §7.3
-- 回应状态位 status 与回应时间 responded_at（D2=A2：只做「已回应」位，不做双向往来对话）；
-- 本变更无「改为 RESPONDED」的写入口，status 恒 PENDING、responded_at 恒空。
-- 索引（er.md §7.3 逐条）：
--   PRIMARY KEY(inquiry_id)
--   KEY idx_account_created(account_id, created_at)          本人询价列表
--   KEY idx_supplier_status(supplier_id, status, created_at) 供应商询价收件箱（按 status 筛选）
-- ---------------------------------------------------------------------------
CREATE TABLE inquiry (
    inquiry_id   VARCHAR(32)   NOT NULL COMMENT '询价单号（业务号 inq_ 前缀）',
    account_id   BIGINT UNSIGNED NOT NULL COMMENT '询价采购方（鉴权），越权校验 2002',
    supplier_id  VARCHAR(32)   NULL     DEFAULT NULL COMMENT '询价供应商（引用 supplier_binding.supplier_id）',
    item_id      VARCHAR(32)   NULL     DEFAULT NULL COMMENT '询价商品（可选，存 item_ 前缀字符串）',
    content      VARCHAR(1000) NOT NULL COMMENT '询价内容（只撮合不代定价 R-08）',
    quantity     VARCHAR(100)  NULL     DEFAULT NULL COMMENT '用量（可选）',
    budget       VARCHAR(100)  NULL     DEFAULT NULL COMMENT '预算（可选）',
    status       ENUM('PENDING','RESPONDED') NOT NULL DEFAULT 'PENDING' COMMENT '回应状态位（与 InquiryStatus 逐字一致）',
    responded_at DATETIME(3)   NULL     DEFAULT NULL COMMENT '应答时间（status=RESPONDED 时回填）',
    created_at   DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '询价时间',
    PRIMARY KEY (inquiry_id),
    KEY idx_account_created (account_id, created_at),
    KEY idx_supplier_status (supplier_id, status, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='询价工作单（不分片）';

-- ---------------------------------------------------------------------------
-- seckill_activity 秒杀活动主数据（不分片）· er.md §6.5 / §7.5
-- 不设 total_stock / remaining_stock 冗余列：库存只认 seckill_sku（D22 两套账）；
-- status 与 SeckillActivityStatus 逐字一致，由 start_at / end_at 驱动，无前端改状态接口。
-- 索引（er.md §7.5 逐条）：
--   PRIMARY KEY(activity_id)
--   KEY idx_status_start(status, start_at)   会场列表（进行中在前、同状态按开抢时间升序）
--   KEY idx_item_created(item_id, created_at) 商品维度秒杀历史
-- ---------------------------------------------------------------------------
CREATE TABLE seckill_activity (
    activity_id    VARCHAR(32)   NOT NULL COMMENT '活动编号（业务号 act_ 前缀，API 字段 actId）',
    item_id        VARCHAR(32)   NOT NULL COMMENT '关联商品（item_ 前缀字符串，逻辑关联非 FK）',
    seckill_price  DECIMAL(18,2) NOT NULL COMMENT '秒杀价（元），供应商自主定价（R-08）',
    purchase_limit INT UNSIGNED  NOT NULL DEFAULT 1 COMMENT '每人每活动限购件数（账号维度）',
    status         ENUM('UPCOMING','ONGOING','ENDED') NOT NULL DEFAULT 'UPCOMING' COMMENT '活动状态（与 SeckillActivityStatus 逐字一致）',
    start_at       DATETIME(3)   NOT NULL COMMENT '开抢时间',
    end_at         DATETIME(3)   NOT NULL COMMENT '活动结束时间',
    created_at     DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
    updated_at     DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '最近更新时间（状态/价格/限购变更留痕）',
    PRIMARY KEY (activity_id),
    KEY idx_status_start (status, start_at),
    KEY idx_item_created (item_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='秒杀活动主数据（不分片，库存不在本表）';

-- ---------------------------------------------------------------------------
-- seckill_sku 活动库存独立账本（不分片）· er.md §6.6 / §7.6
-- stock = 活动分配量（初始化后不变）、sold = 已售（含待支付）、version = 乐观锁版本号；
-- 唯一键 uk_activity_spec(activity_id, spec)：「一活动一规格一行」，无规格取空串（非 NULL）。
-- 扣减/回补一律 UPDATE ... WHERE version = ? 且 version = version + 1（冲突重读重算）。
-- 索引（er.md §7.6 逐条）：
--   PRIMARY KEY(seckill_sku_id)
--   UNIQUE KEY uk_activity_spec(activity_id, spec)  「一活动一规格一行」+ 活动维度求和的最左前缀
-- ---------------------------------------------------------------------------
CREATE TABLE seckill_sku (
    seckill_sku_id BIGINT UNSIGNED NOT NULL COMMENT '雪花 ID（仅内部主键，API 不输出）',
    activity_id    VARCHAR(32)   NOT NULL COMMENT '所属活动（逻辑关联 seckill_activity，非 FK）',
    spec           VARCHAR(100)  NOT NULL DEFAULT '' COMMENT '规格；无规格取空串，联合唯一键第 2 列',
    stock          INT UNSIGNED  NOT NULL DEFAULT 0 COMMENT '活动库存总量（D22 独立账本）',
    sold           INT UNSIGNED  NOT NULL DEFAULT 0 COMMENT '已售件数（含待支付），余量 = stock - sold',
    version        BIGINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '乐观锁版本号（sold 增减据此 CAS）',
    created_at     DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
    updated_at     DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '最近更新时间',
    PRIMARY KEY (seckill_sku_id),
    UNIQUE KEY uk_activity_spec (activity_id, spec)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='秒杀活动库存独立账本（不分片）';

-- ---------------------------------------------------------------------------
-- supplier_binding 账户 → 供应商绑定（不分片）· er.md §6.7 / §7.7
-- account_id 直接作 PK（取自 ACC 账户号，本服务不发号）：一个账户只对应一个供应商；
-- supplier_id 普通索引 idx_supplier_id（不唯一）：同一供应商可由多个账户管理；
-- 解绑置 DISABLED、不删行；绑定行只由初始化/运维登记（种子 V3 / 运维脚本）写入。
-- 索引（er.md §7.7 逐条）：
--   PRIMARY KEY(account_id)                按账户取供应商（PK 点查）
--   KEY idx_supplier_id(supplier_id)       按供应商列账户（索引扫描，不唯一）
-- ---------------------------------------------------------------------------
CREATE TABLE supplier_binding (
    account_id  BIGINT UNSIGNED NOT NULL COMMENT 'ACC 账户号（与 favorite/inquiry.account_id 同类型同语义）',
    supplier_id VARCHAR(32)     NOT NULL COMMENT '供应商编号（s_ 前缀，多对一：一供应商可多账户）',
    status      ENUM('ACTIVE','DISABLED') NOT NULL DEFAULT 'ACTIVE' COMMENT '绑定状态；DISABLED 视为未绑定',
    created_at  DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '绑定登记时间',
    updated_at  DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '最近更新时间（状态变更留痕）',
    PRIMARY KEY (account_id),
    KEY idx_supplier_id (supplier_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='账户 → 供应商绑定（不分片，多对一）';