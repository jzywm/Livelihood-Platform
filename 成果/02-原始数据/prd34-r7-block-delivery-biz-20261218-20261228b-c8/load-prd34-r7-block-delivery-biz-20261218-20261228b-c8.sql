-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-delivery-biz-20261218-20261228b-c8.jtl
-- run_id：prd34-r7-block-delivery-biz-20261218-20261228b-c8
-- 场景：PRD34-block-delivery-biz-c8；并发：8；目标环境：local；结论：BLOCK_LIMIT_LOAD_BUSINESS_READ
-- 样本数：2716；label 数：4；分钟桶行数（perf_metric）：8
-- 轮次时间（UTC）：2026-12-28 11:56:31.188 ~ 2026-12-28 11:57:30.833；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T11:57:45.668Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-delivery-biz-20261218-20261228b-c8', 'PRD34-block-delivery-biz-c8', '2026-12-28 11:56:31.188', '2026-12-28 11:57:30.833', 8, 60, 'local', 'BLOCK_LIMIT_LOAD_BUSINESS_READ')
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
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c8', 'DELIVERY-health', '2026-12-28 11:56:00.000', 317, 3.054, 3.000, 3.000, 4.000, 10.000, 1.000, 114.000, 0, 0.0000, 11.008),
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c8', 'DELIVERY-health', '2026-12-28 11:57:00.000', 368, 2.054, 2.000, 3.000, 3.000, 4.000, 1.000, 5.000, 0, 0.0000, 12.156),
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c8', 'DELIVERY-track', '2026-12-28 11:56:00.000', 309, 25.974, 24.000, 33.000, 36.000, 79.000, 16.000, 105.000, 0, 0.0000, 11.014),
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c8', 'DELIVERY-track', '2026-12-28 11:57:00.000', 368, 28.152, 27.000, 36.000, 38.000, 53.000, 13.000, 59.000, 0, 0.0000, 12.157),
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c8', 'MYSQL-select-1', '2026-12-28 11:56:00.000', 309, 10.573, 7.000, 10.000, 15.000, 29.000, 4.000, 651.000, 0, 0.0000, 11.026),
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c8', 'MYSQL-select-1', '2026-12-28 11:57:00.000', 368, 7.274, 6.000, 9.000, 15.000, 31.000, 3.000, 40.000, 0, 0.0000, 12.162),
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c8', 'REDIS-ping', '2026-12-28 11:56:00.000', 309, 33.754, 11.000, 17.000, 19.000, 987.000, 7.000, 1897.000, 0, 0.0000, 11.284),
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c8', 'REDIS-ping', '2026-12-28 11:57:00.000', 368, 11.736, 11.000, 15.000, 18.000, 24.000, 6.000, 30.000, 0, 0.0000, 12.156)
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
