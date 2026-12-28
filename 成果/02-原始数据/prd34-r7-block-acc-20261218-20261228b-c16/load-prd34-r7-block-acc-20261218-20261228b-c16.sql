-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-acc-20261218-20261228b-c16.jtl
-- run_id：prd34-r7-block-acc-20261218-20261228b-c16
-- 场景：PRD34-block-acc-c16；并发：16；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：5341；label 数：3；分钟桶行数（perf_metric）：6
-- 轮次时间（UTC）：2026-12-28 10:04:55.334 ~ 2026-12-28 10:05:54.976；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T10:06:10.499Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-acc-20261218-20261228b-c16', 'PRD34-block-acc-c16', '2026-12-28 10:04:55.334', '2026-12-28 10:05:54.976', 16, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-acc-20261218-20261228b-c16', 'ACC-captcha', '2026-12-28 10:04:00.000', 65, 30.785, 27.000, 39.000, 41.000, 174.000, 17.000, 174.000, 0, 0.0000, 13.892),
  ('prd34-r7-block-acc-20261218-20261228b-c16', 'ACC-captcha', '2026-12-28 10:05:00.000', 1720, 25.269, 23.000, 34.000, 38.000, 59.000, 15.000, 141.000, 0, 0.0000, 31.384),
  ('prd34-r7-block-acc-20261218-20261228b-c16', 'MYSQL-select-1', '2026-12-28 10:04:00.000', 53, 41.623, 7.000, 12.000, 420.000, 672.000, 4.000, 672.000, 0, 0.0000, 12.283),
  ('prd34-r7-block-acc-20261218-20261228b-c16', 'MYSQL-select-1', '2026-12-28 10:05:00.000', 1730, 6.804, 6.000, 9.000, 12.000, 19.000, 2.000, 44.000, 0, 0.0000, 31.490),
  ('prd34-r7-block-acc-20261218-20261228b-c16', 'REDIS-ping', '2026-12-28 10:04:00.000', 50, 234.800, 13.000, 1190.000, 1712.000, 1713.000, 8.000, 1713.000, 0, 0.0000, 14.637),
  ('prd34-r7-block-acc-20261218-20261228b-c16', 'REDIS-ping', '2026-12-28 10:05:00.000', 1723, 11.425, 11.000, 15.000, 17.000, 26.000, 5.000, 61.000, 0, 0.0000, 31.357)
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
