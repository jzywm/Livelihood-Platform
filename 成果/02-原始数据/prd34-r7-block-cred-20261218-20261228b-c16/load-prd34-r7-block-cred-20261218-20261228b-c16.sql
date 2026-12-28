-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-cred-20261218-20261228b-c16.jtl
-- run_id：prd34-r7-block-cred-20261218-20261228b-c16
-- 场景：PRD34-block-cred-c16；并发：16；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：5477；label 数：3；分钟桶行数（perf_metric）：6
-- 轮次时间（UTC）：2026-12-28 10:19:39.754 ~ 2026-12-28 10:20:39.403；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T10:20:54.420Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-cred-20261218-20261228b-c16', 'PRD34-block-cred-c16', '2026-12-28 10:19:39.754', '2026-12-28 10:20:39.403', 16, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-cred-20261218-20261228b-c16', 'CRED-merchants', '2026-12-28 10:19:00.000', 566, 9.961, 9.000, 13.000, 18.000, 22.000, 6.000, 110.000, 0, 0.0000, 27.971),
  ('prd34-r7-block-cred-20261218-20261228b-c16', 'CRED-merchants', '2026-12-28 10:20:00.000', 1266, 8.739, 8.000, 11.000, 13.000, 19.000, 5.000, 26.000, 0, 0.0000, 32.162),
  ('prd34-r7-block-cred-20261218-20261228b-c16', 'MYSQL-select-1', '2026-12-28 10:19:00.000', 562, 9.881, 6.000, 9.000, 11.000, 18.000, 3.000, 673.000, 0, 0.0000, 28.275),
  ('prd34-r7-block-cred-20261218-20261228b-c16', 'MYSQL-select-1', '2026-12-28 10:20:00.000', 1266, 6.310, 6.000, 8.000, 9.000, 15.000, 3.000, 25.000, 0, 0.0000, 32.164),
  ('prd34-r7-block-cred-20261218-20261228b-c16', 'REDIS-ping', '2026-12-28 10:19:00.000', 554, 33.964, 11.000, 16.000, 21.000, 1293.000, 6.000, 1865.000, 0, 0.0000, 28.960),
  ('prd34-r7-block-cred-20261218-20261228b-c16', 'REDIS-ping', '2026-12-28 10:20:00.000', 1263, 11.150, 10.000, 15.000, 18.000, 29.000, 6.000, 34.000, 0, 0.0000, 32.137)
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
