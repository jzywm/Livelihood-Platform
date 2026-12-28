-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-delivery-biz-20261218-20261228b-c16.jtl
-- run_id：prd34-r7-block-delivery-biz-20261218-20261228b-c16
-- 场景：PRD34-block-delivery-biz-c16；并发：16；目标环境：local；结论：BLOCK_LIMIT_LOAD_BUSINESS_READ
-- 样本数：5466；label 数：4；分钟桶行数（perf_metric）：8
-- 轮次时间（UTC）：2026-12-28 11:57:54.306 ~ 2026-12-28 11:58:53.945；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T11:59:09.124Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-delivery-biz-20261218-20261228b-c16', 'PRD34-block-delivery-biz-c16', '2026-12-28 11:57:54.306', '2026-12-28 11:58:53.945', 16, 60, 'local', 'BLOCK_LIMIT_LOAD_BUSINESS_READ')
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
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c16', 'DELIVERY-health', '2026-12-28 11:57:00.000', 71, 5.634, 2.000, 4.000, 7.000, 156.000, 1.000, 156.000, 0, 0.0000, 12.841),
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c16', 'DELIVERY-health', '2026-12-28 11:58:00.000', 1301, 1.853, 2.000, 3.000, 3.000, 7.000, 0.000, 10.000, 0, 0.0000, 24.161),
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c16', 'DELIVERY-track', '2026-12-28 11:57:00.000', 70, 27.414, 27.000, 36.000, 46.000, 47.000, 16.000, 47.000, 0, 0.0000, 13.018),
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c16', 'DELIVERY-track', '2026-12-28 11:58:00.000', 1301, 24.158, 22.000, 34.000, 40.000, 56.000, 13.000, 78.000, 0, 0.0000, 24.119),
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c16', 'MYSQL-select-1', '2026-12-28 11:57:00.000', 58, 34.448, 6.000, 10.000, 365.000, 605.000, 4.000, 605.000, 0, 0.0000, 11.535),
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c16', 'MYSQL-select-1', '2026-12-28 11:58:00.000', 1306, 6.679, 6.000, 9.000, 12.000, 19.000, 3.000, 51.000, 0, 0.0000, 24.253),
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c16', 'REDIS-ping', '2026-12-28 11:57:00.000', 56, 266.893, 15.000, 1470.000, 2055.000, 2061.000, 8.000, 2061.000, 0, 0.0000, 12.791),
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c16', 'REDIS-ping', '2026-12-28 11:58:00.000', 1303, 11.717, 10.000, 17.000, 23.000, 30.000, 5.000, 41.000, 0, 0.0000, 24.160)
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
