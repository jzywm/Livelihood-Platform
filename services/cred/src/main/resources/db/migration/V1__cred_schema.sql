-- ===========================================================================
-- CRED 信用档案服务 · 库表结构 V1
-- 依据：services/cred/docs/er.md v1.0 §6 数据字典（6.1~6.8）/ §7 表设计说明书（7.1~7.8）
--       / §3 关键设计约定 / §5.4 分布式 ID 与主键策略（er.md 为库表唯一可手改源）
-- 引擎/字符集与 acc V1__acc_schema.sql、civic V1__civic_schema.sql 保持一致：
--   ENGINE=InnoDB DEFAULT CHARSET=utf8mb4；时间为 DATETIME(3) 毫秒精度。
-- 主键：BIGINT UNSIGNED 雪花 ID（infra-idgen，DB 存 bigint，API 输出 m_/p_ 前缀字符串）；
--       merchant_archive / commitment 复用 merchant_id（1:1 物理外键）；
--       credit_score 为 (subject_type, subject_id) 联合主键（引用源域 ID，不重新发号）。
-- 8 张表同属②档案域，全部不分片（er.md §5.2：无按月分表），按 design D1 单文件一次建出；
--   merchant_archive / commitment 引用 merchant，故 merchant 先建。
-- 公共号段兜底表（号段模式兜底）由公共层脚本-services/_common/src/main/resources/db/-
--   统一创建，本文件禁止重复定义该表（spec：公共号段表不被重复定义）。
-- 本文件仅含迁移 DDL：不建 database、不建用户/授权、不含 DML。
-- 逐字对齐：表名 / 列名 / 枚举取值取自 er.md §6，未改动既有命名、未新增契约外列。
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- merchant 商户主数据（不分片）· er.md §6.1 / §7.1
-- 幂等键 uk_license_no(license_no_hash)：HMAC-SHA256 指纹，防重复入驻，接口不暴露；
-- uk_account(account_id)：一账户一商户（account_id 只读引用 ACC，非外键）。
-- ---------------------------------------------------------------------------
CREATE TABLE merchant (
    merchant_id         BIGINT UNSIGNED NOT NULL,
    account_id          BIGINT UNSIGNED NOT NULL,
    name                VARCHAR(128) NOT NULL,
    category            VARCHAR(50) NOT NULL,
    license_no          VARCHAR(255) NOT NULL,
    license_no_hash     VARCHAR(64) NOT NULL,
    legal_person        VARCHAR(64) NOT NULL,
    scope               VARCHAR(2000) NULL,
    contact             VARCHAR(100) NULL,
    audit_status        ENUM('PENDING','APPROVED','REJECTED') NOT NULL DEFAULT 'PENDING',
    age_gate_restricted TINYINT(1) NOT NULL DEFAULT 0,
    age_gate_updated_at DATETIME(3) NULL,
    created_at          DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at          DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (merchant_id),
    UNIQUE KEY uk_account (account_id),
    UNIQUE KEY uk_license_no (license_no_hash),
    KEY idx_category (category),
    KEY idx_audit (audit_status, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------------
-- merchant_archive 一店一档档案聚合（不分片，1:1，物理外键）· er.md §6.2 / §7.2
-- 主键复用 merchant_id；credit_score / price_version 为读模型快照（权威在 credit_score
-- 与 price_list，最终一致）。外键不写级联删除子句：merchant 注销走软关闭（§7.1），
-- 物理删除被外键挡下是有意保护（design 风险项）。
-- ---------------------------------------------------------------------------
CREATE TABLE merchant_archive (
    merchant_id    BIGINT UNSIGNED NOT NULL,
    name           VARCHAR(128) NOT NULL,
    category       VARCHAR(50) NOT NULL,
    license_json   JSON NULL,
    punishments    JSON NULL,
    inspections    JSON NULL,
    complaint_rate DECIMAL(3,2) NOT NULL DEFAULT 0.00,
    review_rate    DECIMAL(3,2) NOT NULL DEFAULT 0.00,
    credit_score   DECIMAL(5,2) NOT NULL DEFAULT 0.00,
    anomaly_tags   JSON NULL,
    price_version  INT UNSIGNED NOT NULL DEFAULT 0,
    updated_at     DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (merchant_id),
    KEY idx_credit (credit_score),
    KEY idx_complaint (complaint_rate),
    CONSTRAINT fk_merchant_archive_merchant FOREIGN KEY (merchant_id) REFERENCES merchant (merchant_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------------
-- price_list 价目表版本留痕（不分片）· er.md §6.3 / §7.3
-- 每次更新插入新版本行（只增不改）；uk_merchant_version 既是幂等键（同商户版本唯一）
-- 也是当前/历史版本的定位索引；status 为预留列（openapi 未暴露，design D15 只写 PUBLISHED）。
-- ---------------------------------------------------------------------------
CREATE TABLE price_list (
    price_list_id BIGINT UNSIGNED NOT NULL,
    merchant_id   BIGINT UNSIGNED NOT NULL,
    version       INT UNSIGNED NOT NULL,
    items         JSON NOT NULL,
    status        ENUM('DRAFT','PUBLISHED','DISPUTED') NOT NULL DEFAULT 'DRAFT',
    updated_by    BIGINT UNSIGNED NOT NULL,
    created_at    DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at    DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (price_list_id),
    UNIQUE KEY uk_merchant_version (merchant_id, version),
    KEY idx_merchant_created (merchant_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------------
-- commitment 未成年人禁入承诺标注（不分片，1:1，物理外键）· er.md §6.4 / §7.4
-- 主键复用 merchant_id（er.md §4：uk(merchant_id) 已由主键满足，不另建冗余唯一键）；
-- 状态机 COMMITTED ⇄ REVOKED，撤销必填 reason 留痕。
-- ---------------------------------------------------------------------------
CREATE TABLE commitment (
    merchant_id  BIGINT UNSIGNED NOT NULL,
    commit_type  VARCHAR(32) NOT NULL,
    status       ENUM('COMMITTED','REVOKED') NOT NULL,
    reason       VARCHAR(200) NULL,
    committed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (merchant_id),
    KEY idx_status (status),
    CONSTRAINT fk_commitment_merchant FOREIGN KEY (merchant_id) REFERENCES merchant (merchant_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------------
-- person 从业人员一人一档（不分片）· er.md §6.5 / §7.5
-- name / id_no 为 L1 密文（AES-256-GCM）；履历权威在 EMP employment，本表不落库。
-- ---------------------------------------------------------------------------
CREATE TABLE person (
    person_id    BIGINT UNSIGNED NOT NULL,
    account_id   BIGINT UNSIGNED NOT NULL,
    name         VARCHAR(64) NOT NULL,
    id_no        VARCHAR(255) NOT NULL,
    occupation   VARCHAR(50) NOT NULL,
    audit_status ENUM('PENDING','APPROVED','REJECTED') NOT NULL DEFAULT 'PENDING',
    created_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (person_id),
    UNIQUE KEY uk_account (account_id),
    KEY idx_audit (audit_status, created_at),
    KEY idx_occupation (occupation)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------------
-- certificate 证照上传与核验记录（不分片）· er.md §6.6 / §7.6
-- 证照图像仅存 OSS 对象键（file_url），不落媒体原文；ocr_result 为 AICORE OCR 预审结果。
-- 主体为逻辑关联（subject_type + subject_id），不建外键：MERCHANT/PERSON 多态指向。
-- ---------------------------------------------------------------------------
CREATE TABLE certificate (
    certificate_id BIGINT UNSIGNED NOT NULL,
    subject_type   ENUM('MERCHANT','PERSON') NOT NULL,
    subject_id     BIGINT UNSIGNED NOT NULL,
    cert_type      ENUM('LICENSE','PERMIT','HEALTH_CERT','SKILL_CERT') NOT NULL,
    cert_name      VARCHAR(128) NULL,
    file_url       VARCHAR(255) NOT NULL,
    ocr_result     JSON NULL,
    audit_status   ENUM('PENDING','APPROVED','REJECTED','EXPIRED') NOT NULL DEFAULT 'PENDING',
    cert_status    ENUM('VALID','EXPIRING','EXPIRED','UNDER_REVIEW') NOT NULL DEFAULT 'VALID',
    valid_to       DATE NULL,
    created_at     DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at     DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (certificate_id),
    KEY idx_subject (subject_type, subject_id),
    KEY idx_expire (cert_status, valid_to),
    KEY idx_type (cert_type)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------------
-- credit_score 信用分唯一权威存储（不分片）· er.md §6.7 / §7.7
-- 联合主键 (subject_type, subject_id) 即 §6.7 的 uk(subject_type, subject_id)，不另建冗余唯一键；
-- SUPPLIER 引用 TRACE supplier_id（只读引用，不重新发号）；version 为乐观锁版本号；
-- 评分事件与供应商回写只经本服务两个内部接口写入，禁跨服务直写。
-- ---------------------------------------------------------------------------
CREATE TABLE credit_score (
    subject_type   ENUM('MERCHANT','PERSON','SUPPLIER') NOT NULL,
    subject_id     BIGINT UNSIGNED NOT NULL,
    score          DECIMAL(5,2) NOT NULL DEFAULT 0.00,
    dims           JSON NULL,
    deductions     JSON NULL,
    trusted        TINYINT(1) NOT NULL DEFAULT 0,
    version        INT UNSIGNED NOT NULL DEFAULT 0,
    updated_source VARCHAR(16) NULL,
    updated_at     DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (subject_type, subject_id),
    KEY idx_score (score),
    KEY idx_updated (updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------------
-- redblack 红黑榜脱敏公示（不分片）· er.md §6.8 / §7.8
-- uk_subject 保证同一主体至多一条榜单记录（RED/BLACK 互斥）；idx_list 支撑红/黑榜分页。
-- ---------------------------------------------------------------------------
CREATE TABLE redblack (
    redblack_id  BIGINT UNSIGNED NOT NULL,
    subject_type ENUM('MERCHANT','PERSON','SUPPLIER') NOT NULL,
    subject_id   BIGINT UNSIGNED NOT NULL,
    name         VARCHAR(128) NOT NULL,
    list_type    ENUM('RED','BLACK') NOT NULL,
    score        DECIMAL(5,2) NOT NULL DEFAULT 0.00,
    reason       VARCHAR(255) NULL,
    category     VARCHAR(50) NULL,
    effective_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (redblack_id),
    UNIQUE KEY uk_subject (subject_type, subject_id),
    KEY idx_list (list_type, effective_at),
    KEY idx_category (category)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;