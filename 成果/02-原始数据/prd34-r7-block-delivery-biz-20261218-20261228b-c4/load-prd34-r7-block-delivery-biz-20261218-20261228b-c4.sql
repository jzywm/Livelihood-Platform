-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-delivery-biz-20261218-20261228b-c4.jtl
-- run_id：prd34-r7-block-delivery-biz-20261218-20261228b-c4
-- 场景：PRD34-block-delivery-biz-c4；并发：4；目标环境：local；结论：BLOCK_LIMIT_LOAD_BUSINESS_READ
-- 样本数：1332；label 数：4；分钟桶行数（perf_metric）：8
-- 轮次时间（UTC）：2026-12-28 11:55:07.734 ~ 2026-12-28 11:56:07.272；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T11:56:21.860Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-delivery-biz-20261218-20261228b-c4', 'PRD34-block-delivery-biz-c4', '2026-12-28 11:55:07.734', '2026-12-28 11:56:07.272', 4, 60, 'local', 'BLOCK_LIMIT_LOAD_BUSINESS_READ')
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
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c4', 'DELIVERY-health', '2026-12-28 11:55:00.000', 291, 4.474, 4.000, 5.000, 6.000, 14.000, 2.000, 108.000, 0, 0.0000, 5.605),
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c4', 'DELIVERY-health', '2026-12-28 11:56:00.000', 44, 2.386, 2.000, 3.000, 3.000, 3.000, 2.000, 3.000, 0, 0.0000, 6.470),
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c4', 'DELIVERY-track', '2026-12-28 11:55:00.000', 291, 34.478, 33.000, 44.000, 56.000, 65.000, 21.000, 148.000, 0, 0.0000, 5.614),
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c4', 'DELIVERY-track', '2026-12-28 11:56:00.000', 44, 27.000, 27.000, 32.000, 37.000, 49.000, 19.000, 49.000, 0, 0.0000, 6.449),
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c4', 'MYSQL-select-1', '2026-12-28 11:55:00.000', 291, 9.309, 7.000, 9.000, 11.000, 16.000, 5.000, 669.000, 0, 0.0000, 5.630),
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c4', 'MYSQL-select-1', '2026-12-28 11:56:00.000', 40, 6.275, 6.000, 7.000, 8.000, 9.000, 5.000, 9.000, 0, 0.0000, 6.525),
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c4', 'REDIS-ping', '2026-12-28 11:55:00.000', 287, 27.073, 12.000, 18.000, 25.000, 471.000, 7.000, 1879.000, 0, 0.0000, 5.701),
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c4', 'REDIS-ping', '2026-12-28 11:56:00.000', 44, 10.545, 10.000, 13.000, 13.000, 15.000, 6.000, 15.000, 0, 0.0000, 6.463)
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
