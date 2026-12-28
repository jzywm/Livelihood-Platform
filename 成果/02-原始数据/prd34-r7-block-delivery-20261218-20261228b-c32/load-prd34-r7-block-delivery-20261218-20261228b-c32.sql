-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-delivery-20261218-20261228b-c32.jtl
-- run_id：prd34-r7-block-delivery-20261218-20261228b-c32
-- 场景：PRD34-block-delivery-c32；并发：32；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：11122；label 数：3；分钟桶行数（perf_metric）：6
-- 轮次时间（UTC）：2026-12-28 11:04:43.787 ~ 2026-12-28 11:05:43.438；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T11:05:58.761Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-delivery-20261218-20261228b-c32', 'PRD34-block-delivery-c32', '2026-12-28 11:04:43.787', '2026-12-28 11:05:43.438', 32, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-delivery-20261218-20261228b-c32', 'DELIVERY-health', '2026-12-28 11:04:00.000', 874, 2.653, 2.000, 4.000, 4.000, 11.000, 0.000, 126.000, 0, 0.0000, 54.084),
  ('prd34-r7-block-delivery-20261218-20261228b-c32', 'DELIVERY-health', '2026-12-28 11:05:00.000', 2852, 1.684, 2.000, 2.000, 3.000, 5.000, 0.000, 12.000, 0, 0.0000, 65.855),
  ('prd34-r7-block-delivery-20261218-20261228b-c32', 'MYSQL-select-1', '2026-12-28 11:04:00.000', 870, 10.832, 6.000, 10.000, 12.000, 21.000, 3.000, 689.000, 0, 0.0000, 54.817),
  ('prd34-r7-block-delivery-20261218-20261228b-c32', 'MYSQL-select-1', '2026-12-28 11:05:00.000', 2832, 7.217, 6.000, 12.000, 14.000, 19.000, 3.000, 52.000, 0, 0.0000, 65.342),
  ('prd34-r7-block-delivery-20261218-20261228b-c32', 'REDIS-ping', '2026-12-28 11:04:00.000', 855, 43.087, 11.000, 20.000, 26.000, 1754.000, 6.000, 1976.000, 0, 0.0000, 56.626),
  ('prd34-r7-block-delivery-20261218-20261228b-c32', 'REDIS-ping', '2026-12-28 11:05:00.000', 2839, 12.087, 11.000, 16.000, 20.000, 35.000, 5.000, 82.000, 0, 0.0000, 65.768)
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
