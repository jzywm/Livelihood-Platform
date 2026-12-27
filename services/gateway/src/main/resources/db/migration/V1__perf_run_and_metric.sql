-- 压测数据独立库 perf（PRD 34 §9.1 / design D4）：轮次表与采样点表。
-- 由网关启动时的 Flyway 迁移自动执行，不依赖任何手工 SQL。
-- 时间统一按 UTC 存储（JDBC 连接串 serverTimezone=UTC，MySQL 容器 default-time-zone=+00:00）。

CREATE TABLE IF NOT EXISTS perf_run (
    id BIGINT NOT NULL AUTO_INCREMENT COMMENT '自增主键',
    run_id VARCHAR(64) NOT NULL COMMENT '压测轮次唯一标识（幂等键）',
    scenario_name VARCHAR(128) NOT NULL COMMENT '场景名',
    started_at DATETIME(3) NOT NULL COMMENT '开始时间（UTC）',
    ended_at DATETIME(3) NULL COMMENT '结束时间（UTC）',
    concurrency INT NOT NULL COMMENT '并发数',
    duration_seconds INT NOT NULL COMMENT '持续时长（秒）',
    target_env VARCHAR(64) NOT NULL COMMENT '目标环境',
    conclusion VARCHAR(64) NOT NULL COMMENT '结论',
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '更新时间',
    PRIMARY KEY (id),
    UNIQUE KEY uk_perf_run_run_id (run_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='压测轮次';

CREATE TABLE IF NOT EXISTS perf_metric (
    id BIGINT NOT NULL AUTO_INCREMENT COMMENT '自增主键',
    run_id VARCHAR(64) NOT NULL COMMENT '轮次外键，指向 perf_run.run_id',
    label VARCHAR(255) NOT NULL COMMENT '事务/接口名',
    bucket_start DATETIME(3) NOT NULL COMMENT '分钟桶起点（UTC，整分钟对齐）',
    sample_count BIGINT NOT NULL COMMENT '样本数',
    avg_ms DECIMAL(14,3) NOT NULL COMMENT '平均响应时间（毫秒）',
    p50_ms DECIMAL(14,3) NOT NULL COMMENT 'P50（毫秒）',
    p90_ms DECIMAL(14,3) NOT NULL COMMENT 'P90（毫秒）',
    p95_ms DECIMAL(14,3) NOT NULL COMMENT 'P95（毫秒）',
    p99_ms DECIMAL(14,3) NOT NULL COMMENT 'P99（毫秒）',
    min_ms DECIMAL(14,3) NOT NULL COMMENT '最小响应时间（毫秒）',
    max_ms DECIMAL(14,3) NOT NULL COMMENT '最大响应时间（毫秒）',
    error_count BIGINT NOT NULL COMMENT '错误数（不含 429，429 单列口径见 perf 报告）',
    error_rate DECIMAL(8,4) NOT NULL COMMENT '错误率（百分比，0-100）',
    tps DECIMAL(14,3) NOT NULL COMMENT '吞吐量（样本数/秒）',
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '更新时间',
    PRIMARY KEY (id),
    UNIQUE KEY uk_perf_metric_run_label_bucket (run_id, label, bucket_start),
    KEY idx_perf_metric_run_bucket (run_id, bucket_start),
    CONSTRAINT fk_perf_metric_run FOREIGN KEY (run_id) REFERENCES perf_run (run_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='压测采样点（label × 1分钟聚合）';
