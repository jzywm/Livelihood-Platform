-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-acc-20261218-20261228b-c32.jtl
-- run_id：prd34-r7-block-acc-20261218-20261228b-c32
-- 场景：PRD34-block-acc-c32；并发：32；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：10644；label 数：3；分钟桶行数（perf_metric）：6
-- 轮次时间（UTC）：2026-12-28 10:06:19.366 ~ 2026-12-28 10:07:19.029；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T10:07:34.631Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-acc-20261218-20261228b-c32', 'PRD34-block-acc-c32', '2026-12-28 10:06:19.366', '2026-12-28 10:07:19.029', 32, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-acc-20261218-20261228b-c32', 'ACC-captcha', '2026-12-28 10:06:00.000', 2366, 26.822, 23.000, 40.000, 49.000, 70.000, 14.000, 130.000, 0, 0.0000, 58.240),
  ('prd34-r7-block-acc-20261218-20261228b-c32', 'ACC-captcha', '2026-12-28 10:07:00.000', 1193, 24.903, 23.000, 35.000, 40.000, 54.000, 14.000, 78.000, 0, 0.0000, 62.809),
  ('prd34-r7-block-acc-20261218-20261228b-c32', 'MYSQL-select-1', '2026-12-28 10:06:00.000', 2360, 8.169, 6.000, 11.000, 13.000, 22.000, 2.000, 688.000, 0, 0.0000, 58.522),
  ('prd34-r7-block-acc-20261218-20261228b-c32', 'MYSQL-select-1', '2026-12-28 10:07:00.000', 1188, 7.801, 6.000, 13.000, 17.000, 31.000, 3.000, 55.000, 0, 0.0000, 62.589),
  ('prd34-r7-block-acc-20261218-20261228b-c32', 'REDIS-ping', '2026-12-28 10:06:00.000', 2349, 24.567, 11.000, 19.000, 25.000, 50.000, 5.000, 2123.000, 0, 0.0000, 59.498),
  ('prd34-r7-block-acc-20261218-20261228b-c32', 'REDIS-ping', '2026-12-28 10:07:00.000', 1188, 13.419, 11.000, 22.000, 28.000, 50.000, 5.000, 64.000, 0, 0.0000, 62.546)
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
