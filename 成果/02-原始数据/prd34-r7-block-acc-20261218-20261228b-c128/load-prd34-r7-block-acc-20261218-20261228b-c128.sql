-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-acc-20261218-20261228b-c128.jtl
-- run_id：prd34-r7-block-acc-20261218-20261228b-c128
-- 场景：PRD34-block-acc-c128；并发：128；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：29986；label 数：3；分钟桶行数（perf_metric）：6
-- 轮次时间（UTC）：2026-12-28 10:09:07.739 ~ 2026-12-28 10:10:07.535；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T10:10:24.394Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-acc-20261218-20261228b-c128', 'PRD34-block-acc-c128', '2026-12-28 10:09:07.739', '2026-12-28 10:10:07.535', 128, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-acc-20261218-20261228b-c128', 'ACC-captcha', '2026-12-28 10:09:00.000', 8575, 128.306, 100.000, 254.000, 308.000, 470.000, 16.000, 991.000, 0, 0.0000, 163.858),
  ('prd34-r7-block-acc-20261218-20261228b-c128', 'ACC-captcha', '2026-12-28 10:10:00.000', 1464, 88.066, 76.000, 159.000, 200.000, 253.000, 15.000, 303.000, 0, 0.0000, 195.382),
  ('prd34-r7-block-acc-20261218-20261228b-c128', 'MYSQL-select-1', '2026-12-28 10:09:00.000', 8525, 75.837, 52.000, 162.000, 233.000, 411.000, 2.000, 820.000, 0, 0.0000, 163.728),
  ('prd34-r7-block-acc-20261218-20261228b-c128', 'MYSQL-select-1', '2026-12-28 10:10:00.000', 1474, 64.619, 29.000, 190.000, 262.000, 462.000, 2.000, 714.000, 0, 0.0000, 195.802),
  ('prd34-r7-block-acc-20261218-20261228b-c128', 'REDIS-ping', '2026-12-28 10:09:00.000', 8473, 86.859, 59.000, 137.000, 173.000, 462.000, 2.000, 2551.000, 398, 4.6973, 166.004),
  ('prd34-r7-block-acc-20261218-20261228b-c128', 'REDIS-ping', '2026-12-28 10:10:00.000', 1475, 33.948, 19.000, 86.000, 119.000, 137.000, 2.000, 158.000, 614, 41.6271, 199.567)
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
