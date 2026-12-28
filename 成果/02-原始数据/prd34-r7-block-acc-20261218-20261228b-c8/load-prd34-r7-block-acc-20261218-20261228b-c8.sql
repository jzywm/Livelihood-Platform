-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-acc-20261218-20261228b-c8.jtl
-- run_id：prd34-r7-block-acc-20261218-20261228b-c8
-- 场景：PRD34-block-acc-c8；并发：8；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：2672；label 数：3；分钟桶行数（perf_metric）：6
-- 轮次时间（UTC）：2026-12-28 10:03:31.677 ~ 2026-12-28 10:04:31.316；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T10:04:46.442Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-acc-20261218-20261228b-c8', 'PRD34-block-acc-c8', '2026-12-28 10:03:31.677', '2026-12-28 10:04:31.316', 8, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-acc-20261218-20261228b-c8', 'ACC-captcha', '2026-12-28 10:03:00.000', 402, 23.905, 23.000, 29.000, 32.000, 39.000, 17.000, 127.000, 0, 0.0000, 14.342),
  ('prd34-r7-block-acc-20261218-20261228b-c8', 'ACC-captcha', '2026-12-28 10:04:00.000', 492, 21.801, 21.000, 26.000, 29.000, 35.000, 15.000, 62.000, 0, 0.0000, 15.760),
  ('prd34-r7-block-acc-20261218-20261228b-c8', 'MYSQL-select-1', '2026-12-28 10:03:00.000', 402, 9.286, 6.000, 8.000, 9.000, 16.000, 3.000, 667.000, 0, 0.0000, 14.410),
  ('prd34-r7-block-acc-20261218-20261228b-c8', 'MYSQL-select-1', '2026-12-28 10:04:00.000', 488, 6.297, 6.000, 8.000, 9.000, 15.000, 4.000, 23.000, 0, 0.0000, 15.694),
  ('prd34-r7-block-acc-20261218-20261228b-c8', 'REDIS-ping', '2026-12-28 10:03:00.000', 399, 26.925, 11.000, 16.000, 18.000, 860.000, 7.000, 1757.000, 0, 0.0000, 14.671),
  ('prd34-r7-block-acc-20261218-20261228b-c8', 'REDIS-ping', '2026-12-28 10:04:00.000', 489, 11.382, 10.000, 14.000, 19.000, 28.000, 6.000, 80.000, 0, 0.0000, 15.645)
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
