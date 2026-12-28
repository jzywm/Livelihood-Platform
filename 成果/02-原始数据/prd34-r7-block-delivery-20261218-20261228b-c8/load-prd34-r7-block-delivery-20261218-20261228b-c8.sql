-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-delivery-20261218-20261228b-c8.jtl
-- run_id：prd34-r7-block-delivery-20261218-20261228b-c8
-- 场景：PRD34-block-delivery-c8；并发：8；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：2784；label 数：3；分钟桶行数（perf_metric）：6
-- 轮次时间（UTC）：2026-12-28 11:01:58.611 ~ 2026-12-28 11:02:58.152；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T11:03:11.874Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-delivery-20261218-20261228b-c8', 'PRD34-block-delivery-c8', '2026-12-28 11:01:58.611', '2026-12-28 11:02:58.152', 8, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-delivery-20261218-20261228b-c8', 'DELIVERY-health', '2026-12-28 11:01:00.000', 3, 36.000, 5.000, 99.000, 99.000, 99.000, 4.000, 99.000, 0, 0.0000, 2.924),
  ('prd34-r7-block-delivery-20261218-20261228b-c8', 'DELIVERY-health', '2026-12-28 11:02:00.000', 928, 2.444, 2.000, 3.000, 4.000, 5.000, 1.000, 12.000, 0, 0.0000, 16.030),
  ('prd34-r7-block-delivery-20261218-20261228b-c8', 'MYSQL-select-1', '2026-12-28 11:01:00.000', 3, 315.000, 307.000, 633.000, 633.000, 633.000, 5.000, 633.000, 0, 0.0000, 3.000),
  ('prd34-r7-block-delivery-20261218-20261228b-c8', 'MYSQL-select-1', '2026-12-28 11:02:00.000', 925, 6.192, 6.000, 7.000, 8.000, 11.000, 3.000, 23.000, 0, 0.0000, 16.039),
  ('prd34-r7-block-delivery-20261218-20261228b-c8', 'REDIS-ping', '2026-12-28 11:01:00.000', 3, 1675.333, 1772.000, 1775.000, 1775.000, 1775.000, 1479.000, 1775.000, 0, 0.0000, 1.690),
  ('prd34-r7-block-delivery-20261218-20261228b-c8', 'REDIS-ping', '2026-12-28 11:02:00.000', 922, 12.215, 11.000, 14.000, 16.000, 20.000, 6.000, 845.000, 0, 0.0000, 16.020)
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
