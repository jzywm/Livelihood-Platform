-- ===========================================================================
-- PROD 商品服务 · 库表结构 V2（favorite 按月分表，预建 13 个月）
-- 依据：services/prod/docs/er.md v1.2 §5.2 分片矩阵 / §5.3 分表路由规则 /
--       §6.2 数据字典（favorite）/ §7.2 表设计说明书。
-- 分表口径：按月分表，分片键 account_id + created_at；物理表名 favorite_YYYYMM，
--   **只含月份（^favorite_[0-9]{6}$）、无 account 段**（er.md §5.3 / test-plan UT-B11）。
-- 表数：本脚本编写当月（2026-11）起预建 **13 个月**（202611 ~ 202711），
--   覆盖「当月 + 未来 12 个月」；后续月份由运维按本文件模板追加迁移，
--   运行期不做自动 DDL（design「Risks」：自动建表会丢权限与可审计性）。
-- 逻辑裸表名 favorite 由 MyBatis 月表拦截器按 created_at 的 UTC 月份改写为 favorite_YYYYMM
--   （MonthlyShardingInterceptor，装配见 config/ShardingConfiguration）；
--   因此**不存在**名为 favorite 的物理表，本条不建。
-- 每张月表列 / 索引逐条一致（er.md §6.2 / §7.2）：
--   PRIMARY KEY(favorite_id)
--   KEY idx_account_created(account_id, created_at)          我的收藏列表 + 分片键剪枝
--   UNIQUE KEY uk_account_target(account_id, target_type, target_id) 同月重复收藏 3007
-- ===========================================================================

CREATE TABLE favorite_202611 (
    favorite_id VARCHAR(32)     NOT NULL COMMENT '收藏号（业务号 fav_ 前缀）',
    account_id  BIGINT UNSIGNED NOT NULL COMMENT '收藏采购方（鉴权），分表键（与 created_at 组合）',
    target_type ENUM('ITEM','SUPPLIER') NOT NULL COMMENT '收藏对象类型',
    target_id   VARCHAR(64)     NOT NULL COMMENT '收藏对象编号（item_id / supplier_id）',
    name        VARCHAR(100)    NULL     DEFAULT NULL COMMENT '收藏对象名称快照（脱敏展示）',
    created_at  DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '收藏时间，分表键',
    PRIMARY KEY (favorite_id),
    KEY idx_account_created (account_id, created_at),
    UNIQUE KEY uk_account_target (account_id, target_type, target_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='收藏月表 202611（按月分表）';

CREATE TABLE favorite_202612 (
    favorite_id VARCHAR(32)     NOT NULL COMMENT '收藏号（业务号 fav_ 前缀）',
    account_id  BIGINT UNSIGNED NOT NULL COMMENT '收藏采购方（鉴权），分表键（与 created_at 组合）',
    target_type ENUM('ITEM','SUPPLIER') NOT NULL COMMENT '收藏对象类型',
    target_id   VARCHAR(64)     NOT NULL COMMENT '收藏对象编号（item_id / supplier_id）',
    name        VARCHAR(100)    NULL     DEFAULT NULL COMMENT '收藏对象名称快照（脱敏展示）',
    created_at  DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '收藏时间，分表键',
    PRIMARY KEY (favorite_id),
    KEY idx_account_created (account_id, created_at),
    UNIQUE KEY uk_account_target (account_id, target_type, target_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='收藏月表 202612（按月分表）';

CREATE TABLE favorite_202701 (
    favorite_id VARCHAR(32)     NOT NULL COMMENT '收藏号（业务号 fav_ 前缀）',
    account_id  BIGINT UNSIGNED NOT NULL COMMENT '收藏采购方（鉴权），分表键（与 created_at 组合）',
    target_type ENUM('ITEM','SUPPLIER') NOT NULL COMMENT '收藏对象类型',
    target_id   VARCHAR(64)     NOT NULL COMMENT '收藏对象编号（item_id / supplier_id）',
    name        VARCHAR(100)    NULL     DEFAULT NULL COMMENT '收藏对象名称快照（脱敏展示）',
    created_at  DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '收藏时间，分表键',
    PRIMARY KEY (favorite_id),
    KEY idx_account_created (account_id, created_at),
    UNIQUE KEY uk_account_target (account_id, target_type, target_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='收藏月表 202701（按月分表）';

CREATE TABLE favorite_202702 (
    favorite_id VARCHAR(32)     NOT NULL COMMENT '收藏号（业务号 fav_ 前缀）',
    account_id  BIGINT UNSIGNED NOT NULL COMMENT '收藏采购方（鉴权），分表键（与 created_at 组合）',
    target_type ENUM('ITEM','SUPPLIER') NOT NULL COMMENT '收藏对象类型',
    target_id   VARCHAR(64)     NOT NULL COMMENT '收藏对象编号（item_id / supplier_id）',
    name        VARCHAR(100)    NULL     DEFAULT NULL COMMENT '收藏对象名称快照（脱敏展示）',
    created_at  DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '收藏时间，分表键',
    PRIMARY KEY (favorite_id),
    KEY idx_account_created (account_id, created_at),
    UNIQUE KEY uk_account_target (account_id, target_type, target_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='收藏月表 202702（按月分表）';

CREATE TABLE favorite_202703 (
    favorite_id VARCHAR(32)     NOT NULL COMMENT '收藏号（业务号 fav_ 前缀）',
    account_id  BIGINT UNSIGNED NOT NULL COMMENT '收藏采购方（鉴权），分表键（与 created_at 组合）',
    target_type ENUM('ITEM','SUPPLIER') NOT NULL COMMENT '收藏对象类型',
    target_id   VARCHAR(64)     NOT NULL COMMENT '收藏对象编号（item_id / supplier_id）',
    name        VARCHAR(100)    NULL     DEFAULT NULL COMMENT '收藏对象名称快照（脱敏展示）',
    created_at  DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '收藏时间，分表键',
    PRIMARY KEY (favorite_id),
    KEY idx_account_created (account_id, created_at),
    UNIQUE KEY uk_account_target (account_id, target_type, target_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='收藏月表 202703（按月分表）';

CREATE TABLE favorite_202704 (
    favorite_id VARCHAR(32)     NOT NULL COMMENT '收藏号（业务号 fav_ 前缀）',
    account_id  BIGINT UNSIGNED NOT NULL COMMENT '收藏采购方（鉴权），分表键（与 created_at 组合）',
    target_type ENUM('ITEM','SUPPLIER') NOT NULL COMMENT '收藏对象类型',
    target_id   VARCHAR(64)     NOT NULL COMMENT '收藏对象编号（item_id / supplier_id）',
    name        VARCHAR(100)    NULL     DEFAULT NULL COMMENT '收藏对象名称快照（脱敏展示）',
    created_at  DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '收藏时间，分表键',
    PRIMARY KEY (favorite_id),
    KEY idx_account_created (account_id, created_at),
    UNIQUE KEY uk_account_target (account_id, target_type, target_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='收藏月表 202704（按月分表）';

CREATE TABLE favorite_202705 (
    favorite_id VARCHAR(32)     NOT NULL COMMENT '收藏号（业务号 fav_ 前缀）',
    account_id  BIGINT UNSIGNED NOT NULL COMMENT '收藏采购方（鉴权），分表键（与 created_at 组合）',
    target_type ENUM('ITEM','SUPPLIER') NOT NULL COMMENT '收藏对象类型',
    target_id   VARCHAR(64)     NOT NULL COMMENT '收藏对象编号（item_id / supplier_id）',
    name        VARCHAR(100)    NULL     DEFAULT NULL COMMENT '收藏对象名称快照（脱敏展示）',
    created_at  DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '收藏时间，分表键',
    PRIMARY KEY (favorite_id),
    KEY idx_account_created (account_id, created_at),
    UNIQUE KEY uk_account_target (account_id, target_type, target_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='收藏月表 202705（按月分表）';

CREATE TABLE favorite_202706 (
    favorite_id VARCHAR(32)     NOT NULL COMMENT '收藏号（业务号 fav_ 前缀）',
    account_id  BIGINT UNSIGNED NOT NULL COMMENT '收藏采购方（鉴权），分表键（与 created_at 组合）',
    target_type ENUM('ITEM','SUPPLIER') NOT NULL COMMENT '收藏对象类型',
    target_id   VARCHAR(64)     NOT NULL COMMENT '收藏对象编号（item_id / supplier_id）',
    name        VARCHAR(100)    NULL     DEFAULT NULL COMMENT '收藏对象名称快照（脱敏展示）',
    created_at  DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '收藏时间，分表键',
    PRIMARY KEY (favorite_id),
    KEY idx_account_created (account_id, created_at),
    UNIQUE KEY uk_account_target (account_id, target_type, target_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='收藏月表 202706（按月分表）';

CREATE TABLE favorite_202707 (
    favorite_id VARCHAR(32)     NOT NULL COMMENT '收藏号（业务号 fav_ 前缀）',
    account_id  BIGINT UNSIGNED NOT NULL COMMENT '收藏采购方（鉴权），分表键（与 created_at 组合）',
    target_type ENUM('ITEM','SUPPLIER') NOT NULL COMMENT '收藏对象类型',
    target_id   VARCHAR(64)     NOT NULL COMMENT '收藏对象编号（item_id / supplier_id）',
    name        VARCHAR(100)    NULL     DEFAULT NULL COMMENT '收藏对象名称快照（脱敏展示）',
    created_at  DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '收藏时间，分表键',
    PRIMARY KEY (favorite_id),
    KEY idx_account_created (account_id, created_at),
    UNIQUE KEY uk_account_target (account_id, target_type, target_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='收藏月表 202707（按月分表）';

CREATE TABLE favorite_202708 (
    favorite_id VARCHAR(32)     NOT NULL COMMENT '收藏号（业务号 fav_ 前缀）',
    account_id  BIGINT UNSIGNED NOT NULL COMMENT '收藏采购方（鉴权），分表键（与 created_at 组合）',
    target_type ENUM('ITEM','SUPPLIER') NOT NULL COMMENT '收藏对象类型',
    target_id   VARCHAR(64)     NOT NULL COMMENT '收藏对象编号（item_id / supplier_id）',
    name        VARCHAR(100)    NULL     DEFAULT NULL COMMENT '收藏对象名称快照（脱敏展示）',
    created_at  DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '收藏时间，分表键',
    PRIMARY KEY (favorite_id),
    KEY idx_account_created (account_id, created_at),
    UNIQUE KEY uk_account_target (account_id, target_type, target_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='收藏月表 202708（按月分表）';

CREATE TABLE favorite_202709 (
    favorite_id VARCHAR(32)     NOT NULL COMMENT '收藏号（业务号 fav_ 前缀）',
    account_id  BIGINT UNSIGNED NOT NULL COMMENT '收藏采购方（鉴权），分表键（与 created_at 组合）',
    target_type ENUM('ITEM','SUPPLIER') NOT NULL COMMENT '收藏对象类型',
    target_id   VARCHAR(64)     NOT NULL COMMENT '收藏对象编号（item_id / supplier_id）',
    name        VARCHAR(100)    NULL     DEFAULT NULL COMMENT '收藏对象名称快照（脱敏展示）',
    created_at  DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '收藏时间，分表键',
    PRIMARY KEY (favorite_id),
    KEY idx_account_created (account_id, created_at),
    UNIQUE KEY uk_account_target (account_id, target_type, target_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='收藏月表 202709（按月分表）';

CREATE TABLE favorite_202710 (
    favorite_id VARCHAR(32)     NOT NULL COMMENT '收藏号（业务号 fav_ 前缀）',
    account_id  BIGINT UNSIGNED NOT NULL COMMENT '收藏采购方（鉴权），分表键（与 created_at 组合）',
    target_type ENUM('ITEM','SUPPLIER') NOT NULL COMMENT '收藏对象类型',
    target_id   VARCHAR(64)     NOT NULL COMMENT '收藏对象编号（item_id / supplier_id）',
    name        VARCHAR(100)    NULL     DEFAULT NULL COMMENT '收藏对象名称快照（脱敏展示）',
    created_at  DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '收藏时间，分表键',
    PRIMARY KEY (favorite_id),
    KEY idx_account_created (account_id, created_at),
    UNIQUE KEY uk_account_target (account_id, target_type, target_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='收藏月表 202710（按月分表）';

CREATE TABLE favorite_202711 (
    favorite_id VARCHAR(32)     NOT NULL COMMENT '收藏号（业务号 fav_ 前缀）',
    account_id  BIGINT UNSIGNED NOT NULL COMMENT '收藏采购方（鉴权），分表键（与 created_at 组合）',
    target_type ENUM('ITEM','SUPPLIER') NOT NULL COMMENT '收藏对象类型',
    target_id   VARCHAR(64)     NOT NULL COMMENT '收藏对象编号（item_id / supplier_id）',
    name        VARCHAR(100)    NULL     DEFAULT NULL COMMENT '收藏对象名称快照（脱敏展示）',
    created_at  DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '收藏时间，分表键',
    PRIMARY KEY (favorite_id),
    KEY idx_account_created (account_id, created_at),
    UNIQUE KEY uk_account_target (account_id, target_type, target_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='收藏月表 202711（按月分表）';