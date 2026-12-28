-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-acc-20261218-20261228b-c64.jtl
-- run_id：prd34-r7-block-acc-20261218-20261228b-c64
-- 场景：PRD34-block-acc-c64；并发：64；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：20169；label 数：3；分钟桶行数（perf_metric）：6
-- 轮次时间（UTC）：2026-12-28 10:07:43.359 ~ 2026-12-28 10:08:43.026；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T10:08:59.010Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-acc-20261218-20261228b-c64', 'PRD34-block-acc-c64', '2026-12-28 10:07:43.359', '2026-12-28 10:08:43.026', 64, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-acc-20261218-20261228b-c64', 'ACC-captcha', '2026-12-28 10:07:00.000', 1554, 52.563, 43.000, 92.000, 113.000, 199.000, 14.000, 326.000, 0, 0.0000, 93.356),
  ('prd34-r7-block-acc-20261218-20261228b-c64', 'ACC-captcha', '2026-12-28 10:08:00.000', 5187, 36.958, 33.000, 58.000, 71.000, 106.000, 14.000, 167.000, 0, 0.0000, 120.577),
  ('prd34-r7-block-acc-20261218-20261228b-c64', 'MYSQL-select-1', '2026-12-28 10:07:00.000', 1542, 20.429, 11.000, 39.000, 53.000, 105.000, 3.000, 688.000, 0, 0.0000, 94.306),
  ('prd34-r7-block-acc-20261218-20261228b-c64', 'MYSQL-select-1', '2026-12-28 10:08:00.000', 5182, 11.204, 8.000, 21.000, 28.000, 52.000, 2.000, 155.000, 0, 0.0000, 120.520),
  ('prd34-r7-block-acc-20261218-20261228b-c64', 'REDIS-ping', '2026-12-28 10:07:00.000', 1522, 69.388, 27.000, 67.000, 102.000, 1946.000, 7.000, 2115.000, 0, 0.0000, 98.232),
  ('prd34-r7-block-acc-20261218-20261228b-c64', 'REDIS-ping', '2026-12-28 10:08:00.000', 5182, 22.711, 18.000, 42.000, 55.000, 84.000, 5.000, 171.000, 0, 0.0000, 120.444)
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
