-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-gateway-20261218-20261228b-c16.jtl
-- run_id：prd34-r7-block-gateway-20261218-20261228b-c16
-- 场景：PRD34-block-gateway-c16；并发：16；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：5376；label 数：4；分钟桶行数（perf_metric）：8
-- 轮次时间（UTC）：2026-12-28 11:12:42.980 ~ 2026-12-28 11:13:42.527；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T11:13:57.918Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-gateway-20261218-20261228b-c16', 'PRD34-block-gateway-c16', '2026-12-28 11:12:42.980', '2026-12-28 11:13:42.527', 16, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-gateway-20261218-20261228b-c16', 'GATEWAY-acc-captcha', '2026-12-28 11:12:00.000', 340, 26.665, 25.000, 34.000, 37.000, 42.000, 18.000, 50.000, 0, 0.0000, 20.401),
  ('prd34-r7-block-gateway-20261218-20261228b-c16', 'GATEWAY-acc-captcha', '2026-12-28 11:13:00.000', 1009, 24.773, 23.000, 31.000, 37.000, 50.000, 16.000, 69.000, 0, 0.0000, 23.753),
  ('prd34-r7-block-gateway-20261218-20261228b-c16', 'GATEWAY-health', '2026-12-28 11:12:00.000', 343, 10.047, 9.000, 13.000, 16.000, 23.000, 6.000, 111.000, 0, 0.0000, 20.269),
  ('prd34-r7-block-gateway-20261218-20261228b-c16', 'GATEWAY-health', '2026-12-28 11:13:00.000', 1008, 9.153, 8.000, 12.000, 15.000, 28.000, 5.000, 48.000, 0, 0.0000, 23.760),
  ('prd34-r7-block-gateway-20261218-20261228b-c16', 'MYSQL-select-1', '2026-12-28 11:12:00.000', 334, 11.835, 6.000, 9.000, 11.000, 59.000, 3.000, 644.000, 0, 0.0000, 20.229),
  ('prd34-r7-block-gateway-20261218-20261228b-c16', 'MYSQL-select-1', '2026-12-28 11:13:00.000', 1006, 6.706, 6.000, 10.000, 12.000, 19.000, 3.000, 28.000, 0, 0.0000, 23.692),
  ('prd34-r7-block-gateway-20261218-20261228b-c16', 'REDIS-ping', '2026-12-28 11:12:00.000', 329, 48.954, 11.000, 19.000, 28.000, 1837.000, 8.000, 1843.000, 0, 0.0000, 20.969),
  ('prd34-r7-block-gateway-20261218-20261228b-c16', 'REDIS-ping', '2026-12-28 11:13:00.000', 1007, 11.814, 10.000, 16.000, 20.000, 41.000, 6.000, 68.000, 0, 0.0000, 23.730)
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
