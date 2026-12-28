-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-trade-biz-20261218-20261228b-c16.jtl
-- run_id：prd34-r7-block-trade-biz-20261218-20261228b-c16
-- 场景：PRD34-block-trade-biz-c16；并发：16；目标环境：local；结论：BLOCK_LIMIT_LOAD_BUSINESS_READ
-- 样本数：5187；label 数：4；分钟桶行数（perf_metric）：8
-- 轮次时间（UTC）：2026-12-28 11:48:54.350 ~ 2026-12-28 11:49:54.060；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T11:50:09.577Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-trade-biz-20261218-20261228b-c16', 'PRD34-block-trade-biz-c16', '2026-12-28 11:48:54.350', '2026-12-28 11:49:54.060', 16, 60, 'local', 'BLOCK_LIMIT_LOAD_BUSINESS_READ')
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
  ('prd34-r7-block-trade-biz-20261218-20261228b-c16', 'MYSQL-select-1', '2026-12-28 11:48:00.000', 58, 37.466, 7.000, 29.000, 374.000, 649.000, 4.000, 649.000, 0, 0.0000, 11.236),
  ('prd34-r7-block-trade-biz-20261218-20261228b-c16', 'MYSQL-select-1', '2026-12-28 11:49:00.000', 1234, 6.432, 6.000, 9.000, 11.000, 17.000, 3.000, 31.000, 0, 0.0000, 22.977),
  ('prd34-r7-block-trade-biz-20261218-20261228b-c16', 'REDIS-ping', '2026-12-28 11:48:00.000', 54, 296.907, 14.000, 1618.000, 2172.000, 2179.000, 7.000, 2179.000, 0, 0.0000, 12.363),
  ('prd34-r7-block-trade-biz-20261218-20261228b-c16', 'REDIS-ping', '2026-12-28 11:49:00.000', 1236, 11.494, 10.000, 17.000, 21.000, 29.000, 5.000, 62.000, 0, 0.0000, 22.907),
  ('prd34-r7-block-trade-biz-20261218-20261228b-c16', 'TRADE-events', '2026-12-28 11:48:00.000', 58, 73.155, 58.000, 125.000, 136.000, 147.000, 38.000, 147.000, 0, 0.0000, 11.105),
  ('prd34-r7-block-trade-biz-20261218-20261228b-c16', 'TRADE-events', '2026-12-28 11:49:00.000', 1243, 57.401, 50.000, 81.000, 107.000, 146.000, 34.000, 179.000, 0, 0.0000, 23.027),
  ('prd34-r7-block-trade-biz-20261218-20261228b-c16', 'TRADE-health', '2026-12-28 11:48:00.000', 60, 6.700, 3.000, 6.000, 19.000, 115.000, 2.000, 115.000, 0, 0.0000, 10.755),
  ('prd34-r7-block-trade-biz-20261218-20261228b-c16', 'TRADE-health', '2026-12-28 11:49:00.000', 1244, 2.052, 2.000, 3.000, 4.000, 6.000, 1.000, 15.000, 0, 0.0000, 23.126)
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
