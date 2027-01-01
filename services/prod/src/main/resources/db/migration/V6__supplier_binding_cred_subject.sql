-- ===========================================================================
-- PROD 商品服务 · 库表结构 V6（supplier_binding 追加信用主体号权威映射列）
-- 依据：services/prod/docs/er.md §6.7 数据字典；口径 P-66 定档方案②
--       「supplier_binding 增列 cred_subject_id，由登记方写入」。
-- 口径：
--   * cred_subject_id varchar(64) NULL 是「供应商号 s_* → CRED 主体号」的**唯一权威映射**；
--   * 登记方（初始化/运维/Flyway 种子）写入，本服务不得由账户号推断拼接主体号；
--   * 可空、无默认值：无映射保持 NULL，解析点 fail-closed 按无信用分降级；
--   * 演示种子：account_id=1002 ↔ s_0001 ↔ cred.merchant 2004（m_2004），仅回填该目标行，
--     且仅在当前为空时写入（幂等；不改其他行、不覆盖已有映射）。
-- 实施注意：V1 已建 supplier_binding，本脚本只做前向追加；重复执行由 Flyway 版本表去重。
-- ===========================================================================

ALTER TABLE supplier_binding
    ADD COLUMN cred_subject_id VARCHAR(64) NULL
        COMMENT 'CRED 信用主体号（权威映射，登记方写入；无映射为 NULL，按无信用分降级）';

UPDATE supplier_binding
SET cred_subject_id = 'm_2004'
WHERE account_id = 1002
  AND supplier_id = 's_0001'
  AND status = 'ACTIVE'
  AND cred_subject_id IS NULL;
