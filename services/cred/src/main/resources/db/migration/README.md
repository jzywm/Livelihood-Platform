# CRED 数据库迁移目录

本目录只承载 **版本化迁移机制**，本变更（`prepare-cred-dev-env`）**不写任何业务表 DDL**。

- 8 张业务表（`merchant` / `merchant_archive` / `price_list` / `commitment` /
  `person` / `certificate` / `credit_score` / `redblack`）的建表脚本由后续
  `implement-cred-service` 按 `services/cred/docs/er.md` §6 / §7 落地。
- 公共号段兜底表 `id_allocator` 归公共层，直接执行
  `services/_common/src/main/resources/db/id_allocator.sql`，**不要**在本目录复制一份。
- 本地库固定为独立 database `cred`，避免 `flyway_schema_history` 与其他服务冲突。
- 迁移文件命名遵循 Flyway：`V<版本>__<描述>.sql`，例如后续的
  `V1__cred_schema.sql`。