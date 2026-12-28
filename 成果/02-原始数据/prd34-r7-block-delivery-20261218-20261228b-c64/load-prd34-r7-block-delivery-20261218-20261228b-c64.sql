-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-delivery-20261218-20261228b-c64.jtl
-- run_id：prd34-r7-block-delivery-20261218-20261228b-c64
-- 场景：PRD34-block-delivery-c64；并发：64；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：22292；label 数：3；分钟桶行数（perf_metric）：6
-- 轮次时间（UTC）：2026-12-28 11:06:07.371 ~ 2026-12-28 11:07:07.048；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T11:07:23.205Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-delivery-20261218-20261228b-c64', 'PRD34-block-delivery-c64', '2026-12-28 11:06:07.371', '2026-12-28 11:07:07.048', 64, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-delivery-20261218-20261228b-c64', 'DELIVERY-health', '2026-12-28 11:06:00.000', 6529, 1.566, 1.000, 2.000, 3.000, 5.000, 0.000, 103.000, 0, 0.0000, 124.083),
  ('prd34-r7-block-delivery-20261218-20261228b-c64', 'DELIVERY-health', '2026-12-28 11:07:00.000', 919, 1.484, 1.000, 3.000, 3.000, 6.000, 0.000, 15.000, 0, 0.0000, 130.725),
  ('prd34-r7-block-delivery-20261218-20261228b-c64', 'MYSQL-select-1', '2026-12-28 11:06:00.000', 6514, 8.933, 6.000, 12.000, 16.000, 35.000, 2.000, 667.000, 0, 0.0000, 124.475),
  ('prd34-r7-block-delivery-20261218-20261228b-c64', 'MYSQL-select-1', '2026-12-28 11:07:00.000', 916, 9.585, 7.000, 15.000, 25.000, 56.000, 3.000, 84.000, 0, 0.0000, 130.058),
  ('prd34-r7-block-delivery-20261218-20261228b-c64', 'REDIS-ping', '2026-12-28 11:06:00.000', 6477, 21.483, 11.000, 21.000, 27.000, 54.000, 5.000, 2070.000, 0, 0.0000, 125.708),
  ('prd34-r7-block-delivery-20261218-20261228b-c64', 'REDIS-ping', '2026-12-28 11:07:00.000', 937, 15.212, 12.000, 24.000, 34.000, 70.000, 6.000, 83.000, 0, 0.0000, 132.983)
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
