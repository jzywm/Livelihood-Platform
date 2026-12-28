-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-gateway-20261218-20261228b-c32.jtl
-- run_id：prd34-r7-block-gateway-20261218-20261228b-c32
-- 场景：PRD34-block-gateway-c32；并发：32；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：10859；label 数：4；分钟桶行数（perf_metric）：8
-- 轮次时间（UTC）：2026-12-28 11:14:06.907 ~ 2026-12-28 11:15:06.523；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T11:15:21.998Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-gateway-20261218-20261228b-c32', 'PRD34-block-gateway-c32', '2026-12-28 11:14:06.907', '2026-12-28 11:15:06.523', 32, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-gateway-20261218-20261228b-c32', 'GATEWAY-acc-captcha', '2026-12-28 11:14:00.000', 2409, 25.148, 23.000, 34.000, 42.000, 59.000, 15.000, 101.000, 0, 0.0000, 45.611),
  ('prd34-r7-block-gateway-20261218-20261228b-c32', 'GATEWAY-acc-captcha', '2026-12-28 11:15:00.000', 309, 24.612, 22.000, 37.000, 45.000, 56.000, 15.000, 62.000, 0, 0.0000, 47.436),
  ('prd34-r7-block-gateway-20261218-20261228b-c32', 'GATEWAY-health', '2026-12-28 11:14:00.000', 2415, 8.605, 8.000, 12.000, 15.000, 22.000, 4.000, 122.000, 0, 0.0000, 45.491),
  ('prd34-r7-block-gateway-20261218-20261228b-c32', 'GATEWAY-health', '2026-12-28 11:15:00.000', 314, 8.338, 7.000, 11.000, 18.000, 25.000, 5.000, 27.000, 0, 0.0000, 48.780),
  ('prd34-r7-block-gateway-20261218-20261228b-c32', 'MYSQL-select-1', '2026-12-28 11:14:00.000', 2394, 8.321, 6.000, 10.000, 13.000, 21.000, 3.000, 706.000, 0, 0.0000, 45.510),
  ('prd34-r7-block-gateway-20261218-20261228b-c32', 'MYSQL-select-1', '2026-12-28 11:15:00.000', 315, 7.337, 6.000, 12.000, 21.000, 24.000, 3.000, 29.000, 0, 0.0000, 48.432),
  ('prd34-r7-block-gateway-20261218-20261228b-c32', 'REDIS-ping', '2026-12-28 11:14:00.000', 2389, 22.768, 11.000, 18.000, 22.000, 37.000, 6.000, 1908.000, 0, 0.0000, 46.141),
  ('prd34-r7-block-gateway-20261218-20261228b-c32', 'REDIS-ping', '2026-12-28 11:15:00.000', 314, 13.462, 11.000, 23.000, 33.000, 43.000, 5.000, 52.000, 0, 0.0000, 48.682)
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
