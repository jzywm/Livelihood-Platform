-- V3：wallet_flow 月表窗口前滚 202609 ~ 202612（四张，与既有 14 张同构）
-- 依据：openspec/changes/add-load-test-harness design D7 —— 新增迁移补窗口，不在运行时按需建表。
-- 结构唯一可手改源：services/acc/docs/er.md §6.3 / §7.3 + V1__acc_schema.sql 的 wallet_flow_202507；
-- 本迁移只 CREATE TABLE ... LIKE wallet_flow_202507，不改既有 14 张表、不改列/索引/字符集。
-- 窗口：202507 ~ 202612 共 18 张（V1 的 14 张 + 本迁移 4 张）。
--
-- ---------------------------------------------------------------------------
-- 【季度前滚动作】窗口不会自动增长，必须由人按本清单补表（D7 已知限制）
-- - 覆盖到：202612（2026Q4 末，即当前月）；窗口自 202507 起共 18 张，热表保留 12 个月的口径不变。
-- - 下次前滚：2026Q4 末（2026-12）内补 202701 ~ 202703（或一次补满下季度 4 张），
--   新增 V4__acc_wallet_flow_months.sql；禁止修改本文件（Flyway 校验和已固化）。
-- - 责任人：ACC 域值班开发补迁移，DBA 复核后随当季发布执行；漏补会导致写入落到不存在的月表。
-- - 步骤：
--   ① 对照 er.md §6.3 / §7.3 与 V1 的 wallet_flow_202507 确认结构未漂移；
--   ② 新迁移逐张写 CREATE TABLE wallet_flow_YYYYMM LIKE wallet_flow_202507（本文件写法）；
--   ③ 同文件按 V2 的写法补 GRANT SELECT, INSERT ON acc.wallet_flow_YYYYMM TO 'acc_app'@'%'，
--      否则 acc_app 对月表无权限（库层"只增不改"约束同样适用于新表）；
--   ④ 同步测试基线：AbstractDbTest.WALLET_FLOW_TABLES 清单、FlywayMigrationTest 的版本号与张数；
--   ⑤ 副本/CI 跑 `mvn -q -pl services/acc -am test` 全绿后再上线。
-- ---------------------------------------------------------------------------

CREATE TABLE wallet_flow_202609 LIKE wallet_flow_202507;
CREATE TABLE wallet_flow_202610 LIKE wallet_flow_202507;
CREATE TABLE wallet_flow_202611 LIKE wallet_flow_202507;
CREATE TABLE wallet_flow_202612 LIKE wallet_flow_202507;

-- 最小权限跟齐 V2：新表同样仅 SELECT/INSERT（R-01/R-04 只增不改，库层无 UPDATE/DELETE）。
GRANT SELECT, INSERT ON acc.wallet_flow_202609 TO 'acc_app'@'%';
GRANT SELECT, INSERT ON acc.wallet_flow_202610 TO 'acc_app'@'%';
GRANT SELECT, INSERT ON acc.wallet_flow_202611 TO 'acc_app'@'%';
GRANT SELECT, INSERT ON acc.wallet_flow_202612 TO 'acc_app'@'%';