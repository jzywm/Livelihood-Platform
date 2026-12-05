-- ===========================================================================
-- PROD 商品服务 · 库表结构 V4（supplier_binding 追加取货点三列）
-- 依据：services/prod/docs/er.md v1.4 §6.7 数据字典 / §7.7 表设计说明书；
--       变更 wire-trade-delivery 的 design D1（取货点坐标归 PROD，三列可空、先加列不回填）。
-- 三列：
--   pickup_detail varchar(200) NULL   取货点详址（经营地址）
--   pickup_lng    decimal(10,6) NULL  取货点经度
--   pickup_lat    decimal(10,6) NULL  取货点纬度
-- 口径：
--   * 三列全部可空、**不设默认值、不回填历史行**——未登记即空；
--   * MUST NOT 用 0 或任何默认坐标占位（空值与「坐标为 0」严格区分）；
--   * 部分登记（任一项为空或空白）按「未登记」处理，由应用层判定，不在 DDL 里兜底；
--   * 登记只由初始化/运维提供（运维脚本），本服务不自动生成、不推断坐标；
--   * 只加列：不改既有列、不加索引（内部读按已有 idx_supplier_id 走）、不含数据订正。
-- 实施注意：V1 已建 supplier_binding，本脚本只做前向追加；重复执行由 Flyway 版本表去重。
-- ===========================================================================

ALTER TABLE supplier_binding
    ADD COLUMN pickup_detail VARCHAR(200)  NULL COMMENT '取货点详址（经营地址；未登记即空，不得用占位文本）',
    ADD COLUMN pickup_lng    DECIMAL(10,6) NULL COMMENT '取货点经度（未登记即空，不得用 0 占位）',
    ADD COLUMN pickup_lat    DECIMAL(10,6) NULL COMMENT '取货点纬度（未登记即空，不得用 0 占位）';