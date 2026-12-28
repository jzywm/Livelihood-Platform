-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-trade-biz-20261218-20261228b-c8.jtl
-- run_id：prd34-r7-block-trade-biz-20261218-20261228b-c8
-- 场景：PRD34-block-trade-biz-c8；并发：8；目标环境：local；结论：BLOCK_LIMIT_LOAD_BUSINESS_READ
-- 样本数：2594；label 数：4；分钟桶行数（perf_metric）：8
-- 轮次时间（UTC）：2026-12-28 11:47:30.757 ~ 2026-12-28 11:48:30.376；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T11:48:45.481Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-trade-biz-20261218-20261228b-c8', 'PRD34-block-trade-biz-c8', '2026-12-28 11:47:30.757', '2026-12-28 11:48:30.376', 8, 60, 'local', 'BLOCK_LIMIT_LOAD_BUSINESS_READ')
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
  ('prd34-r7-block-trade-biz-20261218-20261228b-c8', 'MYSQL-select-1', '2026-12-28 11:47:00.000', 301, 11.219, 7.000, 10.000, 16.000, 28.000, 4.000, 707.000, 0, 0.0000, 10.502),
  ('prd34-r7-block-trade-biz-20261218-20261228b-c8', 'MYSQL-select-1', '2026-12-28 11:48:00.000', 347, 6.210, 6.000, 8.000, 9.000, 11.000, 3.000, 18.000, 0, 0.0000, 11.607),
  ('prd34-r7-block-trade-biz-20261218-20261228b-c8', 'REDIS-ping', '2026-12-28 11:47:00.000', 295, 37.169, 12.000, 19.000, 31.000, 1742.000, 7.000, 1929.000, 0, 0.0000, 10.615),
  ('prd34-r7-block-trade-biz-20261218-20261228b-c8', 'REDIS-ping', '2026-12-28 11:48:00.000', 350, 11.280, 10.000, 16.000, 19.000, 23.000, 7.000, 25.000, 0, 0.0000, 11.578),
  ('prd34-r7-block-trade-biz-20261218-20261228b-c8', 'TRADE-events', '2026-12-28 11:47:00.000', 301, 60.429, 57.000, 85.000, 91.000, 110.000, 38.000, 121.000, 0, 0.0000, 10.482),
  ('prd34-r7-block-trade-biz-20261218-20261228b-c8', 'TRADE-events', '2026-12-28 11:48:00.000', 348, 54.638, 53.000, 67.000, 75.000, 98.000, 38.000, 115.000, 0, 0.0000, 11.583),
  ('prd34-r7-block-trade-biz-20261218-20261228b-c8', 'TRADE-health', '2026-12-28 11:47:00.000', 301, 3.402, 2.000, 4.000, 5.000, 35.000, 1.000, 115.000, 0, 0.0000, 10.455),
  ('prd34-r7-block-trade-biz-20261218-20261228b-c8', 'TRADE-health', '2026-12-28 11:48:00.000', 351, 2.105, 2.000, 3.000, 3.000, 6.000, 1.000, 8.000, 0, 0.0000, 11.580)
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
