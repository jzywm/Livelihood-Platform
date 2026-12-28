-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-trade-biz-20261218-20261228b-c4.jtl
-- run_id：prd34-r7-block-trade-biz-20261218-20261228b-c4
-- 场景：PRD34-block-trade-biz-c4；并发：4；目标环境：local；结论：BLOCK_LIMIT_LOAD_BUSINESS_READ
-- 样本数：1260；label 数：4；分钟桶行数（perf_metric）：8
-- 轮次时间（UTC）：2026-12-28 11:46:06.682 ~ 2026-12-28 11:47:06.248；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T11:47:21.739Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-trade-biz-20261218-20261228b-c4', 'PRD34-block-trade-biz-c4', '2026-12-28 11:46:06.682', '2026-12-28 11:47:06.248', 4, 60, 'local', 'BLOCK_LIMIT_LOAD_BUSINESS_READ')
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
  ('prd34-r7-block-trade-biz-20261218-20261228b-c4', 'MYSQL-select-1', '2026-12-28 11:46:00.000', 280, 10.718, 7.000, 9.000, 10.000, 56.000, 5.000, 832.000, 0, 0.0000, 5.322),
  ('prd34-r7-block-trade-biz-20261218-20261228b-c4', 'MYSQL-select-1', '2026-12-28 11:47:00.000', 34, 6.941, 7.000, 9.000, 11.000, 13.000, 5.000, 13.000, 0, 0.0000, 6.006),
  ('prd34-r7-block-trade-biz-20261218-20261228b-c4', 'REDIS-ping', '2026-12-28 11:46:00.000', 278, 30.457, 11.000, 20.000, 29.000, 843.000, 7.000, 1949.000, 0, 0.0000, 5.403),
  ('prd34-r7-block-trade-biz-20261218-20261228b-c4', 'REDIS-ping', '2026-12-28 11:47:00.000', 36, 11.861, 10.000, 16.000, 22.000, 28.000, 8.000, 28.000, 0, 0.0000, 5.870),
  ('prd34-r7-block-trade-biz-20261218-20261228b-c4', 'TRADE-events', '2026-12-28 11:46:00.000', 280, 69.229, 62.000, 85.000, 103.000, 218.000, 45.000, 344.000, 0, 0.0000, 5.299),
  ('prd34-r7-block-trade-biz-20261218-20261228b-c4', 'TRADE-events', '2026-12-28 11:47:00.000', 36, 61.722, 57.000, 77.000, 106.000, 122.000, 46.000, 122.000, 0, 0.0000, 5.882),
  ('prd34-r7-block-trade-biz-20261218-20261228b-c4', 'TRADE-health', '2026-12-28 11:46:00.000', 282, 5.532, 4.000, 6.000, 8.000, 71.000, 2.000, 153.000, 0, 0.0000, 5.292),
  ('prd34-r7-block-trade-biz-20261218-20261228b-c4', 'TRADE-health', '2026-12-28 11:47:00.000', 34, 2.647, 2.000, 4.000, 4.000, 5.000, 2.000, 5.000, 0, 0.0000, 5.912)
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
