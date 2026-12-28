-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-prod-20261218-20261228b-c8.jtl
-- run_id：prd34-r7-block-prod-20261218-20261228b-c8
-- 场景：PRD34-block-prod-c8；并发：8；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：2600；label 数：3；分钟桶行数（perf_metric）：6
-- 轮次时间（UTC）：2026-12-28 10:33:29.066 ~ 2026-12-28 10:34:28.736；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T10:34:44.334Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-prod-20261218-20261228b-c8', 'PRD34-block-prod-c8', '2026-12-28 10:33:29.066', '2026-12-28 10:34:28.736', 8, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-prod-20261218-20261228b-c8', 'MYSQL-select-1', '2026-12-28 10:33:00.000', 432, 8.586, 6.000, 8.000, 9.000, 14.000, 4.000, 650.000, 0, 0.0000, 14.116),
  ('prd34-r7-block-prod-20261218-20261228b-c8', 'MYSQL-select-1', '2026-12-28 10:34:00.000', 434, 6.198, 6.000, 8.000, 9.000, 13.000, 3.000, 38.000, 0, 0.0000, 15.238),
  ('prd34-r7-block-prod-20261218-20261228b-c8', 'PROD-items', '2026-12-28 10:33:00.000', 434, 37.309, 36.000, 45.000, 49.000, 58.000, 26.000, 125.000, 0, 0.0000, 14.063),
  ('prd34-r7-block-prod-20261218-20261228b-c8', 'PROD-items', '2026-12-28 10:34:00.000', 435, 37.014, 35.000, 44.000, 47.000, 96.000, 25.000, 167.000, 0, 0.0000, 15.184),
  ('prd34-r7-block-prod-20261218-20261228b-c8', 'REDIS-ping', '2026-12-28 10:33:00.000', 427, 24.934, 11.000, 15.000, 18.000, 175.000, 7.000, 1737.000, 0, 0.0000, 14.340),
  ('prd34-r7-block-prod-20261218-20261228b-c8', 'REDIS-ping', '2026-12-28 10:34:00.000', 438, 11.388, 10.000, 15.000, 18.000, 58.000, 5.000, 87.000, 0, 0.0000, 15.344)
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
