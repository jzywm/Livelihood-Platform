-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-trade-20261218-20261228b-c8.jtl
-- run_id：prd34-r7-block-trade-20261218-20261228b-c8
-- 场景：PRD34-block-trade-c8；并发：8；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：2784；label 数：3；分钟桶行数（perf_metric）：6
-- 轮次时间（UTC）：2026-12-28 10:52:44.952 ~ 2026-12-28 10:53:44.602；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T10:53:58.359Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-trade-20261218-20261228b-c8', 'PRD34-block-trade-c8', '2026-12-28 10:52:44.952', '2026-12-28 10:53:44.602', 8, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-trade-20261218-20261228b-c8', 'MYSQL-select-1', '2026-12-28 10:52:00.000', 201, 11.403, 6.000, 8.000, 8.000, 18.000, 4.000, 623.000, 0, 0.0000, 13.700),
  ('prd34-r7-block-trade-20261218-20261228b-c8', 'MYSQL-select-1', '2026-12-28 10:53:00.000', 729, 6.698, 6.000, 8.000, 10.000, 13.000, 3.000, 20.000, 0, 0.0000, 16.377),
  ('prd34-r7-block-trade-20261218-20261228b-c8', 'REDIS-ping', '2026-12-28 10:52:00.000', 196, 43.526, 11.000, 14.000, 17.000, 1813.000, 8.000, 1813.000, 0, 0.0000, 14.015),
  ('prd34-r7-block-trade-20261218-20261228b-c8', 'REDIS-ping', '2026-12-28 10:53:00.000', 728, 12.231, 11.000, 16.000, 20.000, 28.000, 7.000, 45.000, 0, 0.0000, 16.337),
  ('prd34-r7-block-trade-20261218-20261228b-c8', 'TRADE-health', '2026-12-28 10:52:00.000', 202, 3.807, 3.000, 4.000, 4.000, 6.000, 2.000, 139.000, 0, 0.0000, 13.553),
  ('prd34-r7-block-trade-20261218-20261228b-c8', 'TRADE-health', '2026-12-28 10:53:00.000', 728, 2.353, 2.000, 3.000, 3.000, 5.000, 1.000, 11.000, 0, 0.0000, 16.471)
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
