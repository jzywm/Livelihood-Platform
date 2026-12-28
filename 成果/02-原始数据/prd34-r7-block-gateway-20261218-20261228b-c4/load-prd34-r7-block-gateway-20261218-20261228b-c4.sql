-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-gateway-20261218-20261228b-c4.jtl
-- run_id：prd34-r7-block-gateway-20261218-20261228b-c4
-- 场景：PRD34-block-gateway-c4；并发：4；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：1296；label 数：4；分钟桶行数（perf_metric）：8
-- 轮次时间（UTC）：2026-12-28 11:09:55.629 ~ 2026-12-28 11:10:55.166；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T11:11:10.399Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-gateway-20261218-20261228b-c4', 'PRD34-block-gateway-c4', '2026-12-28 11:09:55.629', '2026-12-28 11:10:55.166', 4, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-gateway-20261218-20261228b-c4', 'GATEWAY-acc-captcha', '2026-12-28 11:09:00.000', 8, 133.125, 47.000, 730.000, 730.000, 730.000, 43.000, 730.000, 0, 0.0000, 1.947),
  ('prd34-r7-block-gateway-20261218-20261228b-c4', 'GATEWAY-acc-captcha', '2026-12-28 11:10:00.000', 316, 33.475, 32.000, 42.000, 45.000, 55.000, 24.000, 84.000, 0, 0.0000, 5.752),
  ('prd34-r7-block-gateway-20261218-20261228b-c4', 'GATEWAY-health', '2026-12-28 11:09:00.000', 8, 34.125, 19.000, 142.000, 142.000, 142.000, 14.000, 142.000, 0, 0.0000, 1.898),
  ('prd34-r7-block-gateway-20261218-20261228b-c4', 'GATEWAY-health', '2026-12-28 11:10:00.000', 318, 11.871, 11.000, 15.000, 17.000, 22.000, 8.000, 49.000, 0, 0.0000, 5.774),
  ('prd34-r7-block-gateway-20261218-20261228b-c4', 'MYSQL-select-1', '2026-12-28 11:09:00.000', 7, 165.857, 9.000, 673.000, 673.000, 673.000, 6.000, 673.000, 0, 0.0000, 2.385),
  ('prd34-r7-block-gateway-20261218-20261228b-c4', 'MYSQL-select-1', '2026-12-28 11:10:00.000', 316, 7.054, 6.000, 9.000, 11.000, 18.000, 4.000, 43.000, 0, 0.0000, 5.771),
  ('prd34-r7-block-gateway-20261218-20261228b-c4', 'REDIS-ping', '2026-12-28 11:09:00.000', 7, 575.000, 13.000, 1582.000, 1582.000, 1582.000, 10.000, 1582.000, 0, 0.0000, 3.077),
  ('prd34-r7-block-gateway-20261218-20261228b-c4', 'REDIS-ping', '2026-12-28 11:10:00.000', 316, 12.104, 11.000, 16.000, 19.000, 27.000, 7.000, 65.000, 0, 0.0000, 5.769)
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
