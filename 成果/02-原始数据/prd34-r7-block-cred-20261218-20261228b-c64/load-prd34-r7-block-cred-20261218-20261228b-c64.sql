-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-cred-20261218-20261228b-c64.jtl
-- run_id：prd34-r7-block-cred-20261218-20261228b-c64
-- 场景：PRD34-block-cred-c64；并发：64；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：21818；label 数：3；分钟桶行数（perf_metric）：6
-- 轮次时间（UTC）：2026-12-28 10:22:27.345 ~ 2026-12-28 10:23:27.016；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T10:23:43.818Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-cred-20261218-20261228b-c64', 'PRD34-block-cred-c64', '2026-12-28 10:22:27.345', '2026-12-28 10:23:27.016', 64, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-cred-20261218-20261228b-c64', 'CRED-merchants', '2026-12-28 10:22:00.000', 3815, 10.715, 9.000, 17.000, 21.000, 32.000, 4.000, 125.000, 0, 0.0000, 116.870),
  ('prd34-r7-block-cred-20261218-20261228b-c64', 'CRED-merchants', '2026-12-28 10:23:00.000', 3471, 9.331, 8.000, 14.000, 17.000, 23.000, 4.000, 40.000, 0, 0.0000, 128.527),
  ('prd34-r7-block-cred-20261218-20261228b-c64', 'MYSQL-select-1', '2026-12-28 10:22:00.000', 3792, 10.676, 7.000, 16.000, 21.000, 40.000, 2.000, 677.000, 0, 0.0000, 117.138),
  ('prd34-r7-block-cred-20261218-20261228b-c64', 'MYSQL-select-1', '2026-12-28 10:23:00.000', 3483, 7.798, 6.000, 12.000, 16.000, 25.000, 2.000, 41.000, 0, 0.0000, 129.053),
  ('prd34-r7-block-cred-20261218-20261228b-c64', 'REDIS-ping', '2026-12-28 10:22:00.000', 3769, 29.905, 13.000, 25.000, 31.000, 221.000, 5.000, 2140.000, 0, 0.0000, 119.469),
  ('prd34-r7-block-cred-20261218-20261228b-c64', 'REDIS-ping', '2026-12-28 10:23:00.000', 3488, 13.243, 11.000, 22.000, 27.000, 37.000, 5.000, 56.000, 0, 0.0000, 129.262)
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
