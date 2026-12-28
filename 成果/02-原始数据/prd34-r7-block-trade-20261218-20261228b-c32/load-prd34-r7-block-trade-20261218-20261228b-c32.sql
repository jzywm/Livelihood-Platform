-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-trade-20261218-20261228b-c32.jtl
-- run_id：prd34-r7-block-trade-20261218-20261228b-c32
-- 场景：PRD34-block-trade-c32；并发：32；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：11190；label 数：3；分钟桶行数（perf_metric）：6
-- 轮次时间（UTC）：2026-12-28 10:55:30.582 ~ 2026-12-28 10:56:30.235；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T10:56:45.688Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-trade-20261218-20261228b-c32', 'PRD34-block-trade-c32', '2026-12-28 10:55:30.582', '2026-12-28 10:56:30.235', 32, 60, 'local', 'BLOCK_LIMIT_LOAD')
ON DUPLICATE KEY UPDATE
  scenario_name = VALUES(scenario_name),
  started_at = VALUES(started_at),
  ended_at = VALUES(ended_at),
  concurrency = VALUES(concurrency),
  duration_seconds = VALUES(duration_seconds),
  target_env = VALUES(target_env),
  conclusion = VALUES(conclusion);

INSERT INTO perf_metric (run_id, label, bucket_start, sample_count, avg_ms, p50_ms, p90_ms, p95_ms, p99_ms, min_ms, max_ms, error_count, error_rate, tps)
VALUES
  ('prd34-r7-block-trade-20261218-20261228b-c32', 'MYSQL-select-1', '2026-12-28 10:55:00.000', 1743, 8.939, 6.000, 11.000, 13.000, 24.000, 3.000, 634.000, 0, 0.0000, 59.778),
  ('prd34-r7-block-trade-20261218-20261228b-c32', 'MYSQL-select-1', '2026-12-28 10:56:00.000', 1989, 6.985, 6.000, 10.000, 13.000, 19.000, 3.000, 55.000, 0, 0.0000, 65.811),
  ('prd34-r7-block-trade-20261218-20261228b-c32', 'REDIS-ping', '2026-12-28 10:55:00.000', 1735, 25.980, 11.000, 18.000, 22.000, 178.000, 6.000, 1880.000, 0, 0.0000, 61.130),
  ('prd34-r7-block-trade-20261218-20261228b-c32', 'REDIS-ping', '2026-12-28 10:56:00.000', 1984, 12.147, 11.000, 18.000, 23.000, 36.000, 5.000, 44.000, 0, 0.0000, 66.074),
  ('prd34-r7-block-trade-20261218-20261228b-c32', 'TRADE-health', '2026-12-28 10:55:00.000', 1754, 2.252, 2.000, 3.000, 4.000, 8.000, 0.000, 107.000, 0, 0.0000, 59.625),
  ('prd34-r7-block-trade-20261218-20261228b-c32', 'TRADE-health', '2026-12-28 10:56:00.000', 1985, 1.696, 1.000, 2.000, 3.000, 5.000, 0.000, 43.000, 0, 0.0000, 65.755)
ON DUPLICATE KEY UPDATE
  sample_count = VALUES(sample_count),
  avg_ms = VALUES(avg_ms),
  p50_ms = VALUES(p50_ms),
  p90_ms = VALUES(p90_ms),
  p95_ms = VALUES(p95_ms),
  p99_ms = VALUES(p99_ms),
  min_ms = VALUES(min_ms),
  max_ms = VALUES(max_ms),
  error_count = VALUES(error_count),
  error_rate = VALUES(error_rate),
  tps = VALUES(tps);

COMMIT;
