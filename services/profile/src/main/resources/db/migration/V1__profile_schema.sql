-- ===========================================================================
-- PROFILE 画像服务 · 库表结构 V1
-- 依据：services/profile/docs/er.md v1.1 §6 数据字典（6.1~6.3）/ §7 表设计说明书
--       （7.1~7.3）/ §3 关键设计约定 / §5.4 分布式 ID 与主键策略
--       （er.md 为库表唯一可手改源）
-- 引擎/字符集与 acc V1__acc_schema.sql、cred V1__cred_schema.sql 保持一致：
--   ENGINE=InnoDB DEFAULT CHARSET=utf8mb4；时间为 DATETIME(3) 毫秒精度。
-- 主键：profile.account_id 只读引用 ACC（不重新发号）；profile_auth.auth_id 与
--       profile_audit.audit_id 为 BIGINT UNSIGNED 雪花 ID（infra-idgen）。
-- 3 张表同属画像主数据，全部不分片（er.md §5.2：无按月分表），按 design D2 单文件一次建出；
--   三表之间无物理外键（er.md §4：与 ACCOUNT 及各表均为逻辑关联）。
-- 加密：profile.tags 为 L1 高敏感密文（AES-256-GCM，er.md §6.1 / §7.1）；tags/sources 的
--   JSON 列以「JSON 字符串」承载密文，应用层经 EncryptedStringTypeHandler 加解密，不做密文检索。
-- 审计：profile_audit 只增不改（er.md §3 / §7.3），本文件不建 UPDATE/DELETE 触发器，
--   应用层不提供 UPDATE/DELETE 语句。
-- 本文件仅含迁移 DDL：不建 database、不建用户/授权、不含 DML。
-- 逐字对齐：表名 / 列名 / 枚举取值 / 索引名取自 er.md §6、§7，未新增契约外列。
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- profile 画像档案（主数据，不分片，1:1 账户）· er.md §6.1 / §7.1
-- 主键 account_id 引用 ACC account_id，只读引用不重新发号；删除 = 软关闭
-- （status=DELETED + deleted_at + cleanup_deadline），不物理删除。
-- tags / sources 为 JSON 列：标签快照与来源授权快照（应用层加密/脱敏，不做密文检索）。
-- ---------------------------------------------------------------------------
CREATE TABLE profile (
    account_id       BIGINT UNSIGNED NOT NULL,
    tags             JSON NULL,
    sources          JSON NULL,
    auth_status      ENUM('ENABLED','DISABLED') NOT NULL DEFAULT 'ENABLED',
    interests        JSON NULL,
    occupation       VARCHAR(50) NULL,
    city             VARCHAR(50) NULL,
    status           ENUM('ACTIVE','DELETED') NOT NULL DEFAULT 'ACTIVE',
    deleted_at       DATETIME(3) NULL,
    cleanup_deadline DATETIME(3) NULL,
    created_at       DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at       DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (account_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------------
-- profile_auth 数据源授权记录（可撤回，不分片）· er.md §6.2 / §7.2
-- 一行一（账户 × 数据源）：UNIQUE KEY uk_account_source(account_id, source_type) 幂等复用，
-- 授权/撤回复用原行（撤回置 authorized=0 + revoked_at），不新增、不删行。
-- source_type 六类对齐 ProfileSourceType；可切换授权仅 RESUME/BEHAVIOR/REVIEW（应用层拦截）。
-- ---------------------------------------------------------------------------
CREATE TABLE profile_auth (
    auth_id     BIGINT UNSIGNED NOT NULL,
    account_id  BIGINT UNSIGNED NOT NULL,
    source_type ENUM('REALNAME','RESUME','BEHAVIOR','REVIEW','PURCHASE','MANUAL') NOT NULL,
    authorized  TINYINT(1) NOT NULL DEFAULT 0,
    revoked_at  DATETIME(3) NULL,
    created_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (auth_id),
    UNIQUE KEY uk_account_source (account_id, source_type)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------------
-- profile_audit 画像操作审计日志（不分片，只增不改）· er.md §6.3 / §7.3
-- 五类操作 action 对齐 AuditItem.action（VIEW/UPDATE/AUTH/OPT_OUT/DELETE）；
-- snapshot 为脱敏后的操作前后快照（JSON）。审计 ≥6 个月（WORM/哈希链），
-- 仅本人可见（越权 2002），按 idx_account_created(account_id, created_at) 分页倒序查询。
-- ---------------------------------------------------------------------------
CREATE TABLE profile_audit (
    audit_id   BIGINT UNSIGNED NOT NULL,
    account_id BIGINT UNSIGNED NOT NULL,
    action     ENUM('VIEW','UPDATE','AUTH','OPT_OUT','DELETE') NOT NULL,
    detail     VARCHAR(500) NULL,
    snapshot   JSON NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (audit_id),
    KEY idx_account_created (account_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;