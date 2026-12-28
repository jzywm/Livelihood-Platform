-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-delivery-20261218-20261228b-c16.jtl
-- run_id：prd34-r7-block-delivery-20261218-20261228b-c16
-- 场景：PRD34-block-delivery-c16；并发：16；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：5587；label 数：3；分钟桶行数（perf_metric）：6
-- 轮次时间（UTC）：2026-12-28 11:03:20.623 ~ 2026-12-28 11:04:20.284；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T11:04:34.964Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-delivery-20261218-20261228b-c16', 'PRD34-block-delivery-c16', '2026-12-28 11:03:20.623', '2026-12-28 11:04:20.284', 16, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-delivery-20261218-20261228b-c16', 'DELIVERY-health', '2026-12-28 11:03:00.000', 1203, 2.326, 2.000, 3.000, 3.000, 5.000, 0.000, 112.000, 0, 0.0000, 30.629),
  ('prd34-r7-block-delivery-20261218-20261228b-c16', 'DELIVERY-health', '2026-12-28 11:04:00.000', 663, 1.851, 2.000, 2.000, 3.000, 4.000, 1.000, 4.000, 0, 0.0000, 32.817),
  ('prd34-r7-block-delivery-20261218-20261228b-c16', 'MYSQL-select-1', '2026-12-28 11:03:00.000', 1194, 8.106, 6.000, 10.000, 12.000, 18.000, 3.000, 660.000, 0, 0.0000, 30.563),
  ('prd34-r7-block-delivery-20261218-20261228b-c16', 'MYSQL-select-1', '2026-12-28 11:04:00.000', 669, 5.867, 6.000, 7.000, 8.000, 10.000, 2.000, 14.000, 0, 0.0000, 33.084),
  ('prd34-r7-block-delivery-20261218-20261228b-c16', 'REDIS-ping', '2026-12-28 11:03:00.000', 1190, 21.464, 11.000, 15.000, 17.000, 31.000, 6.000, 1870.000, 0, 0.0000, 31.149),
  ('prd34-r7-block-delivery-20261218-20261228b-c16', 'REDIS-ping', '2026-12-28 11:04:00.000', 668, 10.648, 10.000, 14.000, 15.000, 19.000, 4.000, 21.000, 0, 0.0000, 33.045)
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
