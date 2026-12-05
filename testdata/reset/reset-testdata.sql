-- =============================================================================
-- testdata/reset/reset-testdata.sql
-- ACC 压测测试数据重置 · 变更 add-load-test-harness 任务 3.4（design D6 / D11）
--
-- 【识别边界 · 父 agent 裁决，MUST】
--   手机号在库里是 HMAC-SHA256 指纹（account.mobile_hash / realname_record.mobile_hash），
--   SQL 无法反算号段，所以禁止 `mobile LIKE '138%'` 这类按明文号段的宽前缀过滤。
--   测试账号的唯一识别标记是实名回调的 openId 前缀 `openid-rz_`
--   （JMeter 用 `openid-rz_<mobile>` 生成，与 13800010000–13800019999 号段一一对应）。
--   本脚本据此定位 realname_record → account_id，再级联清理 wallet_binding 与 18 张
--   wallet_flow_YYYYMM 月表中的对应流水；realname_record 必须一并删除（否则下一轮注册
--   复用同一 openId 会撞 uk_open_id）。
--
-- 【删除顺序 · MUST】流水 → wallet_binding → account → realname_record
--
-- 【安全约束 · MUST】
--   1) 禁止 TRUNCATE；禁止按时间范围或整表删除，只删标记命中的账户及其关联行。
--   2) 可重复执行：第二次执行时临时表为空，所有 DELETE 影响 0 行。
--   3) 以 root/DBA 执行：acc_app 对 wallet_flow_* 只有 SELECT/INSERT（V2 最小权限）。
--   4) 不清理 acc_idempotency_record / reconcile_task：不属于本组清理边界（见 README）。
--   5) 不使用外键级联（V1 没有 FK），级联关系由本文件的显式语句表达。
--
-- 【执行】建议在仓库根目录：
--   mysql --host=127.0.0.1 --port=3307 --user=root --password=*** \
--         --default-character-set=utf8mb4 --database=acc --verbose --verbose \
--         < testdata/reset/reset-testdata.sql
--   （`--verbose --verbose` 会逐条打印 "Query OK, N rows affected"，便于核对第二次全 0）
-- =============================================================================

DROP TEMPORARY TABLE IF EXISTS _reset_test_account;

-- 临时表只存在于当前连接，不落盘、不参与 Flyway/业务 schema。
CREATE TEMPORARY TABLE _reset_test_account (
    account_id BIGINT UNSIGNED NOT NULL,
    PRIMARY KEY (account_id)
) ENGINE = InnoDB;

-- 唯一识别入口：回调 openId 前缀 `openid-rz_`（下划线按字面量匹配，转义符显式声明）。
INSERT INTO _reset_test_account (account_id)
SELECT DISTINCT rr.account_id
FROM realname_record AS rr
WHERE rr.open_id LIKE 'openid-rz!_%' ESCAPE '!'
  AND rr.account_id IS NOT NULL;

-- 执行前先报本次命中的测试账户数：第一次通常 > 0，第二次必为 0。
SELECT COUNT(*) AS test_accounts_selected FROM _reset_test_account;

START TRANSACTION;

-- ---- 1) 流水：18 张月表逐张显式 DELETE，不依赖动态 SQL，便于 grep 与审计 ----
DELETE f FROM wallet_flow_202507 AS f INNER JOIN _reset_test_account AS t ON f.account_id = t.account_id;
DELETE f FROM wallet_flow_202508 AS f INNER JOIN _reset_test_account AS t ON f.account_id = t.account_id;
DELETE f FROM wallet_flow_202509 AS f INNER JOIN _reset_test_account AS t ON f.account_id = t.account_id;
DELETE f FROM wallet_flow_202510 AS f INNER JOIN _reset_test_account AS t ON f.account_id = t.account_id;
DELETE f FROM wallet_flow_202511 AS f INNER JOIN _reset_test_account AS t ON f.account_id = t.account_id;
DELETE f FROM wallet_flow_202512 AS f INNER JOIN _reset_test_account AS t ON f.account_id = t.account_id;
DELETE f FROM wallet_flow_202601 AS f INNER JOIN _reset_test_account AS t ON f.account_id = t.account_id;
DELETE f FROM wallet_flow_202602 AS f INNER JOIN _reset_test_account AS t ON f.account_id = t.account_id;
DELETE f FROM wallet_flow_202603 AS f INNER JOIN _reset_test_account AS t ON f.account_id = t.account_id;
DELETE f FROM wallet_flow_202604 AS f INNER JOIN _reset_test_account AS t ON f.account_id = t.account_id;
DELETE f FROM wallet_flow_202605 AS f INNER JOIN _reset_test_account AS t ON f.account_id = t.account_id;
DELETE f FROM wallet_flow_202606 AS f INNER JOIN _reset_test_account AS t ON f.account_id = t.account_id;
DELETE f FROM wallet_flow_202607 AS f INNER JOIN _reset_test_account AS t ON f.account_id = t.account_id;
DELETE f FROM wallet_flow_202608 AS f INNER JOIN _reset_test_account AS t ON f.account_id = t.account_id;
DELETE f FROM wallet_flow_202609 AS f INNER JOIN _reset_test_account AS t ON f.account_id = t.account_id;
DELETE f FROM wallet_flow_202610 AS f INNER JOIN _reset_test_account AS t ON f.account_id = t.account_id;
DELETE f FROM wallet_flow_202611 AS f INNER JOIN _reset_test_account AS t ON f.account_id = t.account_id;
DELETE f FROM wallet_flow_202612 AS f INNER JOIN _reset_test_account AS t ON f.account_id = t.account_id;

-- ---- 2) 收款绑定 ----
DELETE wb FROM wallet_binding AS wb INNER JOIN _reset_test_account AS t ON wb.account_id = t.account_id;

-- ---- 3) 账户 ----
DELETE a FROM account AS a INNER JOIN _reset_test_account AS t ON a.account_id = t.account_id;

-- ---- 4) 实名业务单：按标记删除，覆盖「已注册、回调尚未建户（account_id 为 NULL）」的行 ----
DELETE FROM realname_record WHERE open_id LIKE 'openid-rz!_%' ESCAPE '!';

COMMIT;

-- 收尾自检：正常应为 0；非 0 说明有删除失败或脚本被中断，可直接重跑本文件。
SELECT 'remaining_openid_rz' AS check_name, COUNT(*) AS remaining
FROM realname_record
WHERE open_id LIKE 'openid-rz!_%' ESCAPE '!';

DROP TEMPORARY TABLE IF EXISTS _reset_test_account;