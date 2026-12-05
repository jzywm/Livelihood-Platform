-- ===========================================================================
-- TRADE 交易服务 · 库表结构 V5（配送单号一列：补齐所有已存在的 order_YYYYMM 月表）
-- 依据：openspec/changes/wire-trade-delivery/spec.md「ORDER 详情必须回显配送单号」、
--       design.md D4（`delivery_order_id` 落库并在详情回显，未建单为 null）、
--       口径 C-20（DELIVERY 内部建单出参 `data.orderId` 即配送单号，`D-` 前缀）。
-- 为什么新开 V5、不改既有迁移：
--   V1~V4 已在测试 / 开发库应用，改内容会改 Flyway checksum，validate 直接失败；
--   且月表按月滚动，环境里可能已存在更早 / 更晚的月表，它们是 V1 结构、没有本列，
--   跨月读详情会报 Unknown column 'delivery_order_id'。
-- 口径（design D4 / tasks 3.2）：
--   * 遍历 information_schema.tables 中 table_schema = DATABASE()
--     且 table_name REGEXP '^order_[0-9]{6}$' 的表；
--   * 逐表查 information_schema.columns，**缺哪列补哪列**（幂等、可重复执行）；
--   * 列定义：`delivery_order_id varchar(64) NULL DEFAULT NULL`，位置在 accepted_at 之后；
--   * **只加列、可空、不回填**：历史订单与未建配送单的订单都是 NULL，绝不写占位值、
--     不拿交易单号兜底（P-61 的硬约束）；「未建配送单」与「配送单号为 0」严格区分；
--   * 过程用完立即 DROP PROCEDURE，不在库里留残留对象。
-- 回滚：对每张月表 `ALTER TABLE ... DROP COLUMN delivery_order_id`
--   （该列可空、无数据丢失；但已写入的配送单号会一并丢弃，生产回滚前须先备份）。
-- 后续月份：仍按 er.md §5.2 由运维建表；`CREATE TABLE order_YYYYMM LIKE order_202611`
--   会自动继承本列，独立建表则必须带上本列。
-- ===========================================================================

DROP PROCEDURE IF EXISTS trade_add_delivery_order_id_to_all_months;

CREATE PROCEDURE trade_add_delivery_order_id_to_all_months()
BEGIN
    DECLARE done INT DEFAULT 0;
    DECLARE month_table VARCHAR(64);
    DECLARE column_count INT DEFAULT 0;
    DECLARE month_tables CURSOR FOR
        SELECT table_name
        FROM information_schema.tables
        WHERE table_schema = DATABASE()
          AND table_name REGEXP '^order_[0-9]{6}$';
    DECLARE CONTINUE HANDLER FOR NOT FOUND SET done = 1;

    OPEN month_tables;
    month_loop: LOOP
        FETCH month_tables INTO month_table;
        IF done = 1 THEN
            LEAVE month_loop;
        END IF;

        -- delivery_order_id：缺则补，位置在 accepted_at 之后
        SELECT COUNT(*) INTO column_count
        FROM information_schema.columns
        WHERE table_schema = DATABASE()
          AND table_name = month_table
          AND column_name = 'delivery_order_id';
        IF column_count = 0 THEN
            SET @ddl = CONCAT('ALTER TABLE `', month_table,
                '` ADD COLUMN delivery_order_id VARCHAR(64) NULL DEFAULT NULL ',
                'COMMENT ''配送单号（D4；DELIVERY 内部建单返回的 D- 单号；未建单为 NULL，不得拿交易单号兜底）'' ',
                'AFTER accepted_at');
            PREPARE stmt FROM @ddl;
            EXECUTE stmt;
            DEALLOCATE PREPARE stmt;
        END IF;
    END LOOP month_loop;
    CLOSE month_tables;
END;

CALL trade_add_delivery_order_id_to_all_months();

DROP PROCEDURE trade_add_delivery_order_id_to_all_months;