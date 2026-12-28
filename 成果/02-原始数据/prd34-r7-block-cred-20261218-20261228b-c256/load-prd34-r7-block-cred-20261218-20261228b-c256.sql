-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-cred-20261218-20261228b-c256.jtl
-- run_id：prd34-r7-block-cred-20261218-20261228b-c256
-- 场景：PRD34-block-cred-c256；并发：256；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：66877；label 数：3；分钟桶行数（perf_metric）：6
-- 轮次时间（UTC）：2026-12-28 10:25:16.624 ~ 2026-12-28 10:26:16.325；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T10:26:35.707Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-cred-20261218-20261228b-c256', 'PRD34-block-cred-c256', '2026-12-28 10:25:16.624', '2026-12-28 10:26:16.325', 256, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-cred-20261218-20261228b-c256', 'CRED-merchants', '2026-12-28 10:25:00.000', 15236, 31.190, 18.000, 48.000, 93.000, 291.000, 4.000, 656.000, 0, 0.0000, 351.189),
  ('prd34-r7-block-cred-20261218-20261228b-c256', 'CRED-merchants', '2026-12-28 10:26:00.000', 7147, 19.918, 16.000, 37.000, 49.000, 74.000, 4.000, 127.000, 0, 0.0000, 438.386),
  ('prd34-r7-block-cred-20261218-20261228b-c256', 'MYSQL-select-1', '2026-12-28 10:25:00.000', 15162, 154.026, 91.000, 373.000, 511.000, 800.000, 2.000, 1921.000, 0, 0.0000, 351.143),
  ('prd34-r7-block-cred-20261218-20261228b-c256', 'MYSQL-select-1', '2026-12-28 10:26:00.000', 7129, 81.693, 61.000, 175.000, 245.000, 338.000, 3.000, 593.000, 0, 0.0000, 436.799),
  ('prd34-r7-block-cred-20261218-20261228b-c256', 'REDIS-ping', '2026-12-28 10:25:00.000', 15047, 48.919, 13.000, 45.000, 65.000, 1444.000, 1.000, 3296.000, 9741, 64.7372, 356.894),
  ('prd34-r7-block-cred-20261218-20261228b-c256', 'REDIS-ping', '2026-12-28 10:26:00.000', 7156, 20.101, 18.000, 40.000, 49.000, 70.000, 1.000, 116.000, 3187, 44.5361, 439.180)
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
