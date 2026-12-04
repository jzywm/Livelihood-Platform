-- ===========================================================================
-- TRADE 交易服务 · 库表结构 V4（收货信息三列：补齐所有已存在的 order_YYYYMM 月表）
-- 依据：openspec/changes/complete-trade-service/spec.md「下单收货信息」、design.md D3；
--       验收者 G6：月表按月滚动，V2 只 ALTER 了编写当月的 order_202611。
-- 为什么新开 V4、不改 V2：
--   V2 已在测试 / 开发库应用，改内容会改 Flyway checksum，validate 直接失败；
--   且 V2 之后环境里可能已存在更早 / 更晚的月表（order_202610、order_202612 等），
--   它们是 V1 结构、没有收货三列，跨月读详情会报 Unknown column 'receiver_name'。
-- 编号：Ruling G6-b——同批的 V3 保留给写操作幂等表（trade_write_idempotency，先建表），
--   本支月表补齐排在其后为 V4；两支互不依赖，先 V3 后 V4 顺序无副作用。
-- 口径：
--   * 遍历 information_schema.tables 中 table_schema = DATABASE()
--     且 table_name REGEXP '^order_[0-9]{6}$' 的表；
--   * 逐表查 information_schema.columns，**缺哪列补哪列**（幂等、可重复执行）；
--   * 列定义与 V2 逐字一致：receiver_name varchar(64) / receiver_phone varchar(32) /
--     receiver_address varchar(255)，一律 NULL DEFAULT NULL，中文注释同口径；
--   * 过程用完立即 DROP PROCEDURE，不在库里留残留对象。
-- 回滚：对每张月表 `ALTER TABLE ... DROP COLUMN receiver_name, DROP COLUMN receiver_phone,
--   DROP COLUMN receiver_address`（三列均可空、无数据丢失）。
-- 后续月份：仍按 er.md §5.2 由运维建表；`CREATE TABLE order_YYYYMM LIKE order_202611`
--   会自动继承三列（V2 注释里的模板），独立建表则必须带上三列。
-- ===========================================================================

DROP PROCEDURE IF EXISTS trade_add_receiver_columns_to_all_months;

CREATE PROCEDURE trade_add_receiver_columns_to_all_months()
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

        -- receiver_name：缺则补，位置与 V2 一致（seller_name 之后）
        SELECT COUNT(*) INTO column_count
        FROM information_schema.columns
        WHERE table_schema = DATABASE()
          AND table_name = month_table
          AND column_name = 'receiver_name';
        IF column_count = 0 THEN
            SET @ddl = CONCAT('ALTER TABLE `', month_table,
                '` ADD COLUMN receiver_name VARCHAR(64) NULL DEFAULT NULL ',
                'COMMENT ''收货人姓名（下单快照，D3；R-03 仅买家本人可见）'' AFTER seller_name');
            PREPARE stmt FROM @ddl;
            EXECUTE stmt;
            DEALLOCATE PREPARE stmt;
        END IF;

        -- receiver_phone：缺则补，位置与 V2 一致（receiver_name 之后）
        SELECT COUNT(*) INTO column_count
        FROM information_schema.columns
        WHERE table_schema = DATABASE()
          AND table_name = month_table
          AND column_name = 'receiver_phone';
        IF column_count = 0 THEN
            SET @ddl = CONCAT('ALTER TABLE `', month_table,
                '` ADD COLUMN receiver_phone VARCHAR(32) NULL DEFAULT NULL ',
                'COMMENT ''收货人联系电话（下单快照，D3；R-03 仅买家本人可见）'' AFTER receiver_name');
            PREPARE stmt FROM @ddl;
            EXECUTE stmt;
            DEALLOCATE PREPARE stmt;
        END IF;

        -- receiver_address：缺则补，位置与 V2 一致（receiver_phone 之后）
        SELECT COUNT(*) INTO column_count
        FROM information_schema.columns
        WHERE table_schema = DATABASE()
          AND table_name = month_table
          AND column_name = 'receiver_address';
        IF column_count = 0 THEN
            SET @ddl = CONCAT('ALTER TABLE `', month_table,
                '` ADD COLUMN receiver_address VARCHAR(255) NULL DEFAULT NULL ',
                'COMMENT ''收货地址（下单快照，D3；R-03 仅买家本人可见，输出脱敏）'' AFTER receiver_phone');
            PREPARE stmt FROM @ddl;
            EXECUTE stmt;
            DEALLOCATE PREPARE stmt;
        END IF;
    END LOOP month_loop;
    CLOSE month_tables;
END;

CALL trade_add_receiver_columns_to_all_months();

DROP PROCEDURE trade_add_receiver_columns_to_all_months;