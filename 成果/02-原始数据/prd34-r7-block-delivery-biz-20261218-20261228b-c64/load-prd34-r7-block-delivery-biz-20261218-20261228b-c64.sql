-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-delivery-biz-20261218-20261228b-c64.jtl
-- run_id：prd34-r7-block-delivery-biz-20261218-20261228b-c64
-- 场景：PRD34-block-delivery-biz-c64；并发：64；目标环境：local；结论：BLOCK_LIMIT_LOAD_BUSINESS_READ
-- 样本数：21450；label 数：4；分钟桶行数（perf_metric）：8
-- 轮次时间（UTC）：2026-12-28 12:00:41.794 ~ 2026-12-28 12:01:41.479；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T12:01:54.740Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-delivery-biz-20261218-20261228b-c64', 'PRD34-block-delivery-biz-c64', '2026-12-28 12:00:41.794', '2026-12-28 12:01:41.479', 64, 60, 'local', 'BLOCK_LIMIT_LOAD_BUSINESS_READ')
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
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c64', 'DELIVERY-health', '2026-12-28 12:00:00.000', 1424, 2.606, 2.000, 4.000, 6.000, 11.000, 0.000, 129.000, 0, 0.0000, 78.259),
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c64', 'DELIVERY-health', '2026-12-28 12:01:00.000', 3968, 1.578, 1.000, 3.000, 4.000, 7.000, 0.000, 14.000, 0, 0.0000, 95.739),
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c64', 'DELIVERY-track', '2026-12-28 12:00:00.000', 1405, 38.609, 31.000, 69.000, 89.000, 130.000, 11.000, 174.000, 0, 0.0000, 78.413),
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c64', 'DELIVERY-track', '2026-12-28 12:01:00.000', 3957, 29.274, 23.000, 45.000, 59.000, 140.000, 11.000, 295.000, 0, 0.0000, 95.405),
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c64', 'MYSQL-select-1', '2026-12-28 12:00:00.000', 1392, 15.659, 8.000, 22.000, 27.000, 62.000, 3.000, 710.000, 0, 0.0000, 78.609),
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c64', 'MYSQL-select-1', '2026-12-28 12:01:00.000', 3960, 8.403, 7.000, 14.000, 18.000, 34.000, 2.000, 127.000, 0, 0.0000, 95.500),
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c64', 'REDIS-ping', '2026-12-28 12:00:00.000', 1366, 65.723, 17.000, 44.000, 74.000, 2101.000, 6.000, 2156.000, 0, 0.0000, 80.881),
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c64', 'REDIS-ping', '2026-12-28 12:01:00.000', 3978, 16.260, 13.000, 27.000, 34.000, 72.000, 5.000, 119.000, 0, 0.0000, 95.925)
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
