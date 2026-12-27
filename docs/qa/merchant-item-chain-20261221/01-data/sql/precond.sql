-- add-merchant-item-chain · tasks 1.1 演示数据前置（幂等，仅新增两行）
-- 1005 为演示账号；实名字段密文从 1002 行复制，登录密码/鉴权配置不在本脚本范围。
SET NAMES utf8mb4;
START TRANSACTION;

-- 1) 新增演示账号 1005（MERCHANT / REALNAMED / ACTIVE）；real_name、id_no 同构复制 1002 行密文
INSERT INTO acc.account (account_id, mobile, role, real_name_status, wallet_status, real_name, id_no, mobile_hash, created_at)
SELECT 1005, 'mKy0Cn1s+LzJQlSo:rjo6KMKzSDt6HeNbktx3KAra3iOoYpcdhn8F', 'MERCHANT', 'REALNAMED', 'ACTIVE',
  (SELECT real_name FROM acc.account WHERE account_id = 1002),
  (SELECT id_no FROM acc.account WHERE account_id = 1002),
  '38d722cc2899ae93b7bb95cebb394bebf72801b884ad7403eb5ab52f867d74cf', '2026-12-21 00:00:00.000'
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM acc.account WHERE account_id = 1005)
  AND NOT EXISTS (SELECT 1 FROM acc.account WHERE mobile_hash = '38d722cc2899ae93b7bb95cebb394bebf72801b884ad7403eb5ab52f867d74cf')
  AND EXISTS (SELECT 1 FROM acc.account WHERE account_id = 1002);

-- 2) 补 prod.supplier_binding (1002, s_0001, ACTIVE)；主键 account_id，已存在时不写
INSERT INTO prod.supplier_binding (account_id, supplier_id, status, created_at, updated_at)
SELECT 1002, 's_0001', 'ACTIVE', '2026-12-21 00:00:00.000', '2026-12-21 00:00:00.000'
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM prod.supplier_binding WHERE account_id = 1002);

COMMIT;
