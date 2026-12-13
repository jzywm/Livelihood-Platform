-- ---------------------------------------------------------------------------
-- sku 商品规格 + 普通库存账本（不分片）· er.md §6.8 / §7.8
-- 一个商品按规格拆行；uk_item_spec(item_id, spec) = 「一商品一规格一行」，
-- 同时作为秒杀按 (item_id, spec) 定位 SKU 的唯一入口（D2）；
-- idx_item_id(item_id) 供商品详情 / PRD-4 规格列表（不分页）取值。
-- 两套账（D22）：本表 stock 是普通库存账本，seckill_sku.stock 是活动库存账本，互不占用。
-- 写入：上架/规格维护成组写入 item + sku；本迁移只建表，不写入业务数据。
-- ---------------------------------------------------------------------------
CREATE TABLE sku (
    sku_id     BIGINT UNSIGNED NOT NULL COMMENT '雪花 ID（API 输出 sku_ 前缀字符串）',
    item_id    BIGINT UNSIGNED NOT NULL COMMENT '所属商品（逻辑关联 item，非 FK；idx_item_id）',
    spec       VARCHAR(100)  NOT NULL DEFAULT '' COMMENT '规格名；无规格取空串，联合唯一键第 2 列',
    price      DECIMAL(18,2) NOT NULL COMMENT '该规格成交价（元），API 输出 string 小数',
    stock      INT UNSIGNED  NOT NULL DEFAULT 0 COMMENT '可售库存（普通库存账本 D22）',
    version    INT UNSIGNED  NOT NULL DEFAULT 0 COMMENT '乐观锁版本号（stock 增减据此 CAS）',
    created_at DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
    updated_at DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '最近更新时间（价格/库存变更留痕）',
    PRIMARY KEY (sku_id),
    UNIQUE KEY uk_item_spec (item_id, spec),
    KEY idx_item_id (item_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='商品规格与普通库存账本（不分片）';