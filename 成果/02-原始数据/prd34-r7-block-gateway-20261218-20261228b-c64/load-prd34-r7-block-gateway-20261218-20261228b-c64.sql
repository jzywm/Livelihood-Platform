-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-gateway-20261218-20261228b-c64.jtl
-- run_id：prd34-r7-block-gateway-20261218-20261228b-c64
-- 场景：PRD34-block-gateway-c64；并发：64；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：20982；label 数：4；分钟桶行数（perf_metric）：8
-- 轮次时间（UTC）：2026-12-28 11:15:30.738 ~ 2026-12-28 11:16:30.390；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T11:16:45.710Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-gateway-20261218-20261228b-c64', 'PRD34-block-gateway-c64', '2026-12-28 11:15:30.738', '2026-12-28 11:16:30.390', 64, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-gateway-20261218-20261228b-c64', 'GATEWAY-acc-captcha', '2026-12-28 11:15:00.000', 2363, 41.297, 31.000, 77.000, 95.000, 179.000, 14.000, 231.000, 7, 0.2962, 81.446),
  ('prd34-r7-block-gateway-20261218-20261228b-c64', 'GATEWAY-acc-captcha', '2026-12-28 11:16:00.000', 2890, 26.748, 24.000, 41.000, 48.000, 61.000, 12.000, 82.000, 0, 0.0000, 95.241),
  ('prd34-r7-block-gateway-20261218-20261228b-c64', 'GATEWAY-health', '2026-12-28 11:15:00.000', 2381, 15.041, 10.000, 29.000, 39.000, 62.000, 4.000, 180.000, 0, 0.0000, 81.366),
  ('prd34-r7-block-gateway-20261218-20261228b-c64', 'GATEWAY-health', '2026-12-28 11:16:00.000', 2885, 9.170, 8.000, 14.000, 17.000, 29.000, 4.000, 42.000, 0, 0.0000, 95.051),
  ('prd34-r7-block-gateway-20261218-20261228b-c64', 'MYSQL-select-1', '2026-12-28 11:15:00.000', 2349, 17.340, 9.000, 32.000, 49.000, 92.000, 2.000, 751.000, 0, 0.0000, 81.563),
  ('prd34-r7-block-gateway-20261218-20261228b-c64', 'MYSQL-select-1', '2026-12-28 11:16:00.000', 2894, 8.004, 7.000, 13.000, 18.000, 30.000, 2.000, 51.000, 0, 0.0000, 95.288),
  ('prd34-r7-block-gateway-20261218-20261228b-c64', 'REDIS-ping', '2026-12-28 11:15:00.000', 2339, 50.431, 16.000, 55.000, 78.000, 1441.000, 5.000, 2214.000, 0, 0.0000, 83.766),
  ('prd34-r7-block-gateway-20261218-20261228b-c64', 'REDIS-ping', '2026-12-28 11:16:00.000', 2881, 14.217, 12.000, 23.000, 29.000, 47.000, 4.000, 86.000, 0, 0.0000, 94.848)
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
