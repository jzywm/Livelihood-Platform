-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-trade-biz-20261218-20261228b-c32.jtl
-- run_id：prd34-r7-block-trade-biz-20261218-20261228b-c32
-- 场景：PRD34-block-trade-biz-c32；并发：32；目标环境：local；结论：BLOCK_LIMIT_LOAD_BUSINESS_READ
-- 样本数：10350；label 数：4；分钟桶行数（perf_metric）：8
-- 轮次时间（UTC）：2026-12-28 11:50:18.416 ~ 2026-12-28 11:51:18.141；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T11:51:30.968Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-trade-biz-20261218-20261228b-c32', 'PRD34-block-trade-biz-c32', '2026-12-28 11:50:18.416', '2026-12-28 11:51:18.141', 32, 60, 'local', 'BLOCK_LIMIT_LOAD_BUSINESS_READ')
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
  ('prd34-r7-block-trade-biz-20261218-20261228b-c32', 'MYSQL-select-1', '2026-12-28 11:50:00.000', 1752, 9.586, 6.000, 12.000, 16.000, 40.000, 2.000, 700.000, 0, 0.0000, 42.678),
  ('prd34-r7-block-trade-biz-20261218-20261228b-c32', 'MYSQL-select-1', '2026-12-28 11:51:00.000', 827, 7.053, 6.000, 11.000, 15.000, 26.000, 3.000, 51.000, 0, 0.0000, 46.021),
  ('prd34-r7-block-trade-biz-20261218-20261228b-c32', 'REDIS-ping', '2026-12-28 11:50:00.000', 1743, 27.954, 12.000, 23.000, 31.000, 273.000, 5.000, 1913.000, 0, 0.0000, 43.315),
  ('prd34-r7-block-trade-biz-20261218-20261228b-c32', 'REDIS-ping', '2026-12-28 11:51:00.000', 834, 12.910, 11.000, 20.000, 26.000, 39.000, 5.000, 64.000, 0, 0.0000, 46.151),
  ('prd34-r7-block-trade-biz-20261218-20261228b-c32', 'TRADE-events', '2026-12-28 11:50:00.000', 1762, 65.048, 56.000, 102.000, 124.000, 177.000, 29.000, 236.000, 0, 0.0000, 42.601),
  ('prd34-r7-block-trade-biz-20261218-20261228b-c32', 'TRADE-events', '2026-12-28 11:51:00.000', 831, 58.937, 52.000, 90.000, 112.000, 158.000, 32.000, 194.000, 0, 0.0000, 45.937),
  ('prd34-r7-block-trade-biz-20261218-20261228b-c32', 'TRADE-health', '2026-12-28 11:50:00.000', 1766, 2.063, 2.000, 3.000, 4.000, 8.000, 0.000, 129.000, 0, 0.0000, 42.495),
  ('prd34-r7-block-trade-biz-20261218-20261228b-c32', 'TRADE-health', '2026-12-28 11:51:00.000', 835, 1.416, 1.000, 2.000, 3.000, 5.000, 0.000, 10.000, 0, 0.0000, 46.464)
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
