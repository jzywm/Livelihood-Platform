-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-prod-20261218-20261228b-c32.jtl
-- run_id：prd34-r7-block-prod-20261218-20261228b-c32
-- 场景：PRD34-block-prod-c32；并发：32；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：10438；label 数：3；分钟桶行数（perf_metric）：6
-- 轮次时间（UTC）：2026-12-28 10:36:17.893 ~ 2026-12-28 10:37:17.576；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T10:37:32.901Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-prod-20261218-20261228b-c32', 'PRD34-block-prod-c32', '2026-12-28 10:36:17.893', '2026-12-28 10:37:17.576', 32, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-prod-20261218-20261228b-c32', 'MYSQL-select-1', '2026-12-28 10:36:00.000', 2394, 8.181, 6.000, 10.000, 13.000, 22.000, 3.000, 682.000, 0, 0.0000, 57.365),
  ('prd34-r7-block-prod-20261218-20261228b-c32', 'MYSQL-select-1', '2026-12-28 10:37:00.000', 1081, 6.308, 6.000, 9.000, 10.000, 21.000, 2.000, 42.000, 0, 0.0000, 62.052),
  ('prd34-r7-block-prod-20261218-20261228b-c32', 'PROD-items', '2026-12-28 10:36:00.000', 2402, 40.017, 35.000, 60.000, 74.000, 106.000, 21.000, 212.000, 0, 0.0000, 57.005),
  ('prd34-r7-block-prod-20261218-20261228b-c32', 'PROD-items', '2026-12-28 10:37:00.000', 1090, 36.079, 33.000, 49.000, 58.000, 92.000, 21.000, 123.000, 0, 0.0000, 62.027),
  ('prd34-r7-block-prod-20261218-20261228b-c32', 'REDIS-ping', '2026-12-28 10:36:00.000', 2390, 22.874, 10.000, 19.000, 24.000, 48.000, 5.000, 1912.000, 0, 0.0000, 58.424),
  ('prd34-r7-block-prod-20261218-20261228b-c32', 'REDIS-ping', '2026-12-28 10:37:00.000', 1081, 10.954, 10.000, 15.000, 19.000, 30.000, 5.000, 58.000, 0, 0.0000, 62.212)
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
