-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-gateway-20261218-20261228b-c8.jtl
-- run_id：prd34-r7-block-gateway-20261218-20261228b-c8
-- 场景：PRD34-block-gateway-c8；并发：8；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：2654；label 数：4；分钟桶行数（perf_metric）：8
-- 轮次时间（UTC）：2026-12-28 11:11:19.744 ~ 2026-12-28 11:12:19.351；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T11:12:34.244Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-gateway-20261218-20261228b-c8', 'PRD34-block-gateway-c8', '2026-12-28 11:11:19.744', '2026-12-28 11:12:19.351', 8, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-gateway-20261218-20261228b-c8', 'GATEWAY-acc-captcha', '2026-12-28 11:11:00.000', 437, 29.291, 28.000, 35.000, 38.000, 44.000, 21.000, 60.000, 0, 0.0000, 11.041),
  ('prd34-r7-block-gateway-20261218-20261228b-c8', 'GATEWAY-acc-captcha', '2026-12-28 11:12:00.000', 226, 27.000, 26.000, 31.000, 35.000, 61.000, 19.000, 63.000, 0, 0.0000, 11.737),
  ('prd34-r7-block-gateway-20261218-20261228b-c8', 'GATEWAY-health', '2026-12-28 11:11:00.000', 443, 10.831, 10.000, 14.000, 16.000, 21.000, 7.000, 93.000, 0, 0.0000, 11.007),
  ('prd34-r7-block-gateway-20261218-20261228b-c8', 'GATEWAY-health', '2026-12-28 11:12:00.000', 226, 9.389, 9.000, 12.000, 13.000, 16.000, 6.000, 18.000, 0, 0.0000, 11.724),
  ('prd34-r7-block-gateway-20261218-20261228b-c8', 'MYSQL-select-1', '2026-12-28 11:11:00.000', 437, 9.469, 6.000, 9.000, 12.000, 23.000, 3.000, 694.000, 0, 0.0000, 11.049),
  ('prd34-r7-block-gateway-20261218-20261228b-c8', 'MYSQL-select-1', '2026-12-28 11:12:00.000', 224, 6.710, 6.000, 9.000, 12.000, 15.000, 3.000, 25.000, 0, 0.0000, 11.952),
  ('prd34-r7-block-gateway-20261218-20261228b-c8', 'REDIS-ping', '2026-12-28 11:11:00.000', 437, 26.314, 11.000, 15.000, 17.000, 309.000, 7.000, 1837.000, 0, 0.0000, 11.239),
  ('prd34-r7-block-gateway-20261218-20261228b-c8', 'REDIS-ping', '2026-12-28 11:12:00.000', 224, 11.085, 10.000, 15.000, 16.000, 21.000, 7.000, 21.000, 0, 0.0000, 11.942)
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
