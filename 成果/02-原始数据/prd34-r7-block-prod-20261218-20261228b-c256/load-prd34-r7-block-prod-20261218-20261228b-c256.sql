-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-prod-20261218-20261228b-c256.jtl
-- run_id：prd34-r7-block-prod-20261218-20261228b-c256
-- 场景：PRD34-block-prod-c256；并发：256；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：28672；label 数：3；分钟桶行数（perf_metric）：6
-- 轮次时间（UTC）：2026-12-28 10:40:26.261 ~ 2026-12-28 10:41:26.406；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T10:41:40.883Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-prod-20261218-20261228b-c256', 'PRD34-block-prod-c256', '2026-12-28 10:40:26.261', '2026-12-28 10:41:26.406', 256, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-prod-20261218-20261228b-c256', 'MYSQL-select-1', '2026-12-28 10:40:00.000', 4669, 24.369, 10.000, 20.000, 25.000, 739.000, 3.000, 1173.000, 0, 0.0000, 139.891),
  ('prd34-r7-block-prod-20261218-20261228b-c256', 'MYSQL-select-1', '2026-12-28 10:41:00.000', 4838, 10.379, 9.000, 17.000, 21.000, 30.000, 2.000, 58.000, 0, 0.0000, 186.507),
  ('prd34-r7-block-prod-20261218-20261228b-c256', 'PROD-items', '2026-12-28 10:40:00.000', 4849, 1056.608, 833.000, 2079.000, 2514.000, 3478.000, 25.000, 5019.000, 4, 0.0825, 133.533),
  ('prd34-r7-block-prod-20261218-20261228b-c256', 'PROD-items', '2026-12-28 10:41:00.000', 4840, 876.720, 704.000, 1634.000, 2057.000, 2889.000, 29.000, 5012.000, 1, 0.0207, 183.326),
  ('prd34-r7-block-prod-20261218-20261228b-c256', 'REDIS-ping', '2026-12-28 10:40:00.000', 4627, 164.803, 20.000, 40.000, 770.000, 3812.000, 2.000, 3963.000, 312, 6.7430, 144.022),
  ('prd34-r7-block-prod-20261218-20261228b-c256', 'REDIS-ping', '2026-12-28 10:41:00.000', 4849, 15.014, 14.000, 27.000, 32.000, 41.000, 2.000, 70.000, 1939, 39.9876, 186.881)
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
