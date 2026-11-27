-- ===========================================================================
-- PROD 商品服务 · 库表结构 V3（supplier_binding 种子行）
-- 依据：services/prod/docs/er.md v1.2 §3「供应商归属（本域唯一解析链）」/ §6.7 / §7.7
--   ——「绑定行由初始化/运维登记提供（Flyway 种子或运维脚本）」，本变更不新增绑定类 operation。
-- 种子语义：
--   * account_id 取自 ACC 账户号（本服务不发号），作 PK 保证「一个账户只对应一个供应商」；
--   * 同一 supplier_id 可对应多个 account_id（多运营/交接），idx_supplier_id 不唯一；
--   * status=ACTIVE 才算绑定，DISABLED 视为未绑定（越权按 2002）——本脚本保留一条 DISABLED
--     样例以证明「解绑置状态、不删行」的留痕口径（er.md §7.7）。
-- 幂等：ON DUPLICATE KEY UPDATE account_id = account_id，重复执行不产生第二行、不改既有行
--   （发布清单可反复跑；account_id 为主键，更新自身即 no-op）。
-- 本脚本只含 DML：不建表、不删行、不含真实姓名/手机号/证件等 L1 敏感字段。
-- ===========================================================================

INSERT INTO supplier_binding (account_id, supplier_id, status)
VALUES (100001, 's_0001', 'ACTIVE'),
       (100002, 's_0001', 'ACTIVE'),
       (100003, 's_0002', 'ACTIVE'),
       (100004, 's_0003', 'DISABLED')
ON DUPLICATE KEY UPDATE account_id = account_id;