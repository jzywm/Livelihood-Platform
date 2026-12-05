-- V4：realname_record 增列 mobile_hash（design D12，2026-12-04 用户批准的范围扩展）
-- 依据：openspec/changes/add-load-test-harness design D12 —— 注册已知手机号、回调报文契约不含 mobile，
-- 回调建户时无法回填 account.mobile_hash，导致「注册 → 回调 → 同手机号登录」按 mobile_hash 查不到账户。
-- 口径：注册发起写入 realname_record.mobile_hash；回调建户回填 account.mobile_hash；account.mobile 仍为空串。
-- 列类型/字符集与 account.mobile_hash 完全一致（varchar(64) NULL，utf8mb4）；普通索引，不建唯一键
-- （唯一语义只在 account.uk_mobile_hash；同一手机号可有多条实名业务单，重复回调不得产生第二行账户）。
-- 影响面：只 ALTER 既有 realname_record，14 张既有 wallet_flow 月表 + V3 新增 4 张零影响；
-- 回滚：DROP INDEX idx_mobile_hash ON realname_record; ALTER TABLE realname_record DROP COLUMN mobile_hash;
--
-- 注：V3 注释中「下次前滚新增 V4__acc_wallet_flow_months.sql」是当时的占位建议；
-- 本 V4 已被 D12 占用，wallet_flow 下一轮季度前滚请使用 V5。

ALTER TABLE realname_record
    ADD COLUMN mobile_hash varchar(64) NULL AFTER id_no;

CREATE INDEX idx_mobile_hash ON realname_record (mobile_hash);

-- 权限：acc.realname_record 的 SELECT/INSERT/UPDATE 已由 V2 授予；ALTER TABLE 不改变表级权限，
-- 此处按 V3 的写法复述最小权限（幂等），确保新增列在 acc_app 视角同样可读写。
GRANT SELECT, INSERT, UPDATE ON acc.realname_record TO 'acc_app'@'%';