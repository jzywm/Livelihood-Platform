-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-prod-20261218-20261228b-c64.jtl
-- run_id：prd34-r7-block-prod-20261218-20261228b-c64
-- 场景：PRD34-block-prod-c64；并发：64；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：19728；label 数：3；分钟桶行数（perf_metric）：6
-- 轮次时间（UTC）：2026-12-28 10:37:41.479 ~ 2026-12-28 10:38:41.096；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T10:38:54.486Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-prod-20261218-20261228b-c64', 'PRD34-block-prod-c64', '2026-12-28 10:37:41.479', '2026-12-28 10:38:41.096', 64, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-prod-20261218-20261228b-c64', 'MYSQL-select-1', '2026-12-28 10:37:00.000', 1691, 15.824, 10.000, 22.000, 28.000, 51.000, 2.000, 676.000, 0, 0.0000, 92.897),
  ('prd34-r7-block-prod-20261218-20261228b-c64', 'MYSQL-select-1', '2026-12-28 10:38:00.000', 4884, 8.640, 7.000, 15.000, 18.000, 27.000, 2.000, 54.000, 0, 0.0000, 119.067),
  ('prd34-r7-block-prod-20261218-20261228b-c64', 'PROD-items', '2026-12-28 10:37:00.000', 1722, 86.233, 61.000, 177.000, 241.000, 367.000, 23.000, 552.000, 0, 0.0000, 92.945),
  ('prd34-r7-block-prod-20261218-20261228b-c64', 'PROD-items', '2026-12-28 10:38:00.000', 4877, 52.021, 45.000, 83.000, 100.000, 148.000, 20.000, 224.000, 0, 0.0000, 118.725),
  ('prd34-r7-block-prod-20261218-20261228b-c64', 'REDIS-ping', '2026-12-28 10:37:00.000', 1670, 58.747, 18.000, 41.000, 56.000, 2083.000, 6.000, 2221.000, 0, 0.0000, 95.994),
  ('prd34-r7-block-prod-20261218-20261228b-c64', 'REDIS-ping', '2026-12-28 10:38:00.000', 4884, 15.227, 13.000, 25.000, 30.000, 41.000, 5.000, 76.000, 0, 0.0000, 118.991)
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
