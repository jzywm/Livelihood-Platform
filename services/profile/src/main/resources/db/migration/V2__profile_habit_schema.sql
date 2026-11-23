-- ===========================================================================
-- PROFILE 画像服务 · 库表结构 V2（用户长期记忆四表）
-- 依据：services/profile/docs/er.md v1.1 §6.4~§6.7 数据字典 / §7.4~§7.7 表设计说明书
--       （er.md 为库表唯一可手改源）、§3 关键设计约定、§5.2 分片矩阵、§5.3 分表路由规则、
--       §5.4 分布式 ID 与主键策略；design.md D1（分表与唯一键定稿）、D4（hab_/fac_ 业务号
--       由 AICORE 生成、PROFILE 原样落库不重新发号）。
-- 引擎/字符集与 V1__profile_schema.sql 保持一致：ENGINE=InnoDB DEFAULT CHARSET=utf8mb4；
--   时间列一律 DATETIME(3) 毫秒精度（UTC 存储、输出 Asia/Shanghai）。
--
-- 分表策略（design D1 / er.md §5.2）：
--   behavior_event     按月分表，物理表名 behavior_event_YYYYMM，路由键 created_at；
--   behavior_daily_agg 按月分表，物理表名 behavior_daily_agg_YYYYMM，路由键 stat_date；
--   两张分表的分片键均为 account_id + event_type（er.md §5.2 已定，不得改）；
--   路由复用 _common 的 MonthlyShardingInterceptor，表名后缀 = 业务时间字段的 UTC 年月。
--   分表窗口（机器可读，schema 测试据此校验按月后缀规则）：SHARD_WINDOW=202512..202701
--   窗口 = behavior_event 的 12 个热月 + behavior_daily_agg 的 1 个月缓冲 + 预建次月，
--   且覆盖跨年边界 202612 → 202701（er.md §5.2 / §7.4 / §7.5）。
--
-- 设计口径：
--   · profile_habit / profile_habit_factor 不分片（主数据；长期记忆唯一权威存储），
--     唯一键 uk_account_habit(account_id, habit_type, topic_key) /
--     uk_account_factor(account_id, factor_code) 承重算覆盖写（不新增重复行）。
--   · behavior_daily_agg 的唯一键 uk_agg(account_id, stat_date, event_type, category_code)
--     承「同一窗口重复聚合覆盖原行」的幂等 upsert（er.md §6.5 / §7.5）。
--   · hab_ / fac_ 业务号由 AICORE（Python 侧）产出，PROFILE 原样落库、不重新发号（design D4）。
--   · 只存「权重 + 样本量 + 可解释证据」，不建人格推断标签列（er.md §3 / §6.7）。
--   · behavior_event 幂等落点：唯一键 uk_account_source_event(account_id, source_event_id)
--     （source_event_id = 调用方幂等键 eventId / MQ 消息 id，与 PROFILE 自发的雪花 event_id 分离）；
--     重试命中该唯一键即返回、不改计数，故幂等放 DB 层而非 Redis（避免双写不一致）。
--   · behavior_event 只增不改；behavior_daily_agg 是同键覆盖的可重算聚合（er.md §7.5）。
--   · 四表之间、与 profile / ACC 之间均无物理外键（er.md §4 全部为逻辑关联）。
-- 本文件仅含迁移 DDL：不建 database、不建用户/授权、不含 DML。
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- behavior_event 行为事件（按月分表，只增不改）· er.md §6.4 / §7.4
-- 分片键 account_id + event_type；按月路由键 created_at；payload 脱敏、不含对话原文；
-- 保留热表 12 个月（>12 月热转冷 OSS，er.md §5.5）。
-- 调用方幂等键 source_event_id（POST /profile/internal/events 的 eventId，或 MQ 生产方消息 id）
--   与 PROFILE 雪花 event_id 分离：uk_account_source_event 承 DB 级幂等（重试命中即返回、不改计数）。
-- 下列 202512 为窗口首月，其余月份用 CREATE TABLE ... LIKE 克隆（结构/索引/唯一键随模板一致）。
-- ---------------------------------------------------------------------------
CREATE TABLE behavior_event_202512 (
    event_id        BIGINT UNSIGNED NOT NULL,
    account_id      BIGINT UNSIGNED NOT NULL,
    source_event_id VARCHAR(64) NOT NULL,
    event_type      VARCHAR(32) NOT NULL,
    payload         JSON NOT NULL,
    created_at      DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (event_id),
    KEY idx_account_type_created (account_id, event_type, created_at) COMMENT '分片键剪枝与画像标签聚合查询',
    UNIQUE KEY uk_account_source_event (account_id, source_event_id) COMMENT '调用方幂等键唯一，重试命中即返回不改计数'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='行为事件按月分表，脱敏不含对话原文，只增不改';

-- behavior_event 按月克隆：窗口 202512 ~ 202701（14 个月，含跨年边界 202612 → 202701）
CREATE TABLE behavior_event_202601 LIKE behavior_event_202512;
CREATE TABLE behavior_event_202602 LIKE behavior_event_202512;
CREATE TABLE behavior_event_202603 LIKE behavior_event_202512;
CREATE TABLE behavior_event_202604 LIKE behavior_event_202512;
CREATE TABLE behavior_event_202605 LIKE behavior_event_202512;
CREATE TABLE behavior_event_202606 LIKE behavior_event_202512;
CREATE TABLE behavior_event_202607 LIKE behavior_event_202512;
CREATE TABLE behavior_event_202608 LIKE behavior_event_202512;
CREATE TABLE behavior_event_202609 LIKE behavior_event_202512;
CREATE TABLE behavior_event_202610 LIKE behavior_event_202512;
CREATE TABLE behavior_event_202611 LIKE behavior_event_202512;
CREATE TABLE behavior_event_202612 LIKE behavior_event_202512;
CREATE TABLE behavior_event_202701 LIKE behavior_event_202512;

-- ---------------------------------------------------------------------------
-- behavior_daily_agg 行为日聚合（按月分表，同键覆盖的可重算聚合）· er.md §6.5 / §7.5
-- 聚合粒度 = 账户 × 统计日 × 行为类型 × 品类；分片键 account_id + event_type；
-- 按月路由键 stat_date；保留 13 个月（12 + 1 缓冲），冷数据不参与习惯计算（90 天窗口）。
-- uk_agg 是幂等 upsert 的落点：同一窗口重复聚合覆盖原行，不新增重复行。
-- ---------------------------------------------------------------------------
CREATE TABLE behavior_daily_agg_202512 (
    agg_id          BIGINT UNSIGNED NOT NULL,
    account_id      BIGINT UNSIGNED NOT NULL,
    stat_date       DATE NOT NULL,
    event_type      VARCHAR(32) NOT NULL,
    category_code   VARCHAR(32) NULL,
    event_count     INT UNSIGNED NOT NULL DEFAULT 0,
    dwell_seconds   INT UNSIGNED NOT NULL DEFAULT 0,
    price_sum       DECIMAL(18,2) NULL,
    price_band      VARCHAR(16) NULL,
    factor_snapshot JSON NULL,
    aggregated_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (agg_id),
    UNIQUE KEY uk_agg (account_id, stat_date, event_type, category_code) COMMENT '账户×日×类型×品类唯一，同窗口重复聚合覆盖原行',
    KEY idx_account_date (account_id, stat_date) COMMENT '习惯重算按账号取滚动窗口'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='行为日聚合按月分表，按账户×日×类型×品类幂等覆盖';

-- behavior_daily_agg 按月克隆：窗口 202512 ~ 202701（14 个月，含跨年边界 202612 → 202701）
CREATE TABLE behavior_daily_agg_202601 LIKE behavior_daily_agg_202512;
CREATE TABLE behavior_daily_agg_202602 LIKE behavior_daily_agg_202512;
CREATE TABLE behavior_daily_agg_202603 LIKE behavior_daily_agg_202512;
CREATE TABLE behavior_daily_agg_202604 LIKE behavior_daily_agg_202512;
CREATE TABLE behavior_daily_agg_202605 LIKE behavior_daily_agg_202512;
CREATE TABLE behavior_daily_agg_202606 LIKE behavior_daily_agg_202512;
CREATE TABLE behavior_daily_agg_202607 LIKE behavior_daily_agg_202512;
CREATE TABLE behavior_daily_agg_202608 LIKE behavior_daily_agg_202512;
CREATE TABLE behavior_daily_agg_202609 LIKE behavior_daily_agg_202512;
CREATE TABLE behavior_daily_agg_202610 LIKE behavior_daily_agg_202512;
CREATE TABLE behavior_daily_agg_202611 LIKE behavior_daily_agg_202512;
CREATE TABLE behavior_daily_agg_202612 LIKE behavior_daily_agg_202512;
CREATE TABLE behavior_daily_agg_202701 LIKE behavior_daily_agg_202512;

-- ---------------------------------------------------------------------------
-- profile_habit 用户习惯结论（长期记忆唯一权威存储，不分片）· er.md §6.6 / §7.6
-- 主键 habit_id = hab_ 前缀 + UUID，由 AICORE 计算产出，PROFILE 原样落库（不重新发号）。
-- uk_account_habit(account_id, habit_type, topic_key) 承重算覆盖写；
-- 状态机 ACTIVE ↔ DISABLED → DELETED（关闭个性化置 DISABLED，删除画像置 DELETED + 30 天清理）。
-- 只存权重/样本量/可解释证据，不建人格推断标签列。
-- ---------------------------------------------------------------------------
CREATE TABLE profile_habit (
    habit_id         VARCHAR(32) NOT NULL,
    account_id       BIGINT UNSIGNED NOT NULL,
    habit_type       ENUM('CATEGORY_PREF','PRICE_BAND','TIME_WINDOW','FREQUENCY','SUPPLIER_TRUST','CHANNEL') NOT NULL,
    topic_key        VARCHAR(64) NOT NULL,
    weight           DECIMAL(5,4) NOT NULL,
    confidence       DECIMAL(3,2) NOT NULL,
    sample_count     INT UNSIGNED NOT NULL DEFAULT 0,
    sample_source    ENUM('BEHAVIOR','PURCHASE','MIXED') NOT NULL DEFAULT 'BEHAVIOR',
    evidence         JSON NULL,
    status           ENUM('ACTIVE','DISABLED','DELETED') NOT NULL DEFAULT 'ACTIVE',
    first_seen_at    DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    last_seen_at     DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    deleted_at       DATETIME(3) NULL,
    cleanup_deadline DATETIME(3) NULL,
    updated_at       DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (habit_id),
    UNIQUE KEY uk_account_habit (account_id, habit_type, topic_key) COMMENT '账户×习惯类型×主题键唯一，重算覆盖原行',
    KEY idx_account_status (account_id, status) COMMENT '本人可见性过滤与四权查询',
    KEY idx_account_type_weight (account_id, habit_type, weight DESC) COMMENT '推荐排序按权重降序读取'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='用户习惯结论长期记忆，不分片，只存权重样本量与可解释证据';

-- ---------------------------------------------------------------------------
-- profile_habit_factor 购买影响因素权重（长期记忆唯一权威存储，不分片）· er.md §6.7 / §7.7
-- 主键 factor_id = fac_ 前缀 + UUID，由 AICORE 计算产出，PROFILE 原样落库（不重新发号）。
-- uk_account_factor(account_id, factor_code) 承重算覆盖写；十类因素码以画像契约为唯一码表；
-- 状态机同 profile_habit；权重只进推荐排序、不进定价链路（不杀熟）。
-- ---------------------------------------------------------------------------
CREATE TABLE profile_habit_factor (
    factor_id        VARCHAR(32) NOT NULL,
    account_id       BIGINT UNSIGNED NOT NULL,
    factor_code      ENUM('PRICE','CREDIT','TRACE','REVIEW','DELIVERY','BRAND','PROMO','SPEC','FRESHNESS','CERT') NOT NULL,
    weight           DECIMAL(5,4) NOT NULL,
    sample_count     INT UNSIGNED NOT NULL DEFAULT 0,
    confidence       DECIMAL(3,2) NOT NULL,
    evidence         JSON NULL,
    factors_json     JSON NULL,
    status           ENUM('ACTIVE','DISABLED','DELETED') NOT NULL DEFAULT 'ACTIVE',
    last_evidence_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    deleted_at       DATETIME(3) NULL,
    cleanup_deadline DATETIME(3) NULL,
    updated_at       DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (factor_id),
    UNIQUE KEY uk_account_factor (account_id, factor_code) COMMENT '账户×因素码唯一，重算覆盖原行',
    KEY idx_account_weight (account_id, weight DESC) COMMENT '推荐排序按因素权重降序读取'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='购买影响因素权重长期记忆，不分片，只存权重样本量与可解释证据';