-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-delivery-biz-20261218-20261228b-c128.jtl
-- run_id：prd34-r7-block-delivery-biz-20261218-20261228b-c128
-- 场景：PRD34-block-delivery-biz-c128；并发：128；目标环境：local；结论：BLOCK_LIMIT_LOAD_BUSINESS_READ
-- 样本数：38714；label 数：4；分钟桶行数（perf_metric）：8
-- 轮次时间（UTC）：2026-12-28 12:02:03.762 ~ 2026-12-28 12:03:03.465；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T12:03:21.198Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-delivery-biz-20261218-20261228b-c128', 'PRD34-block-delivery-biz-c128', '2026-12-28 12:02:03.762', '2026-12-28 12:03:03.465', 128, 60, 'local', 'BLOCK_LIMIT_LOAD_BUSINESS_READ')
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
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c128', 'DELIVERY-health', '2026-12-28 12:02:00.000', 9119, 2.353, 2.000, 4.000, 6.000, 11.000, 0.000, 127.000, 0, 0.0000, 162.188),
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c128', 'DELIVERY-health', '2026-12-28 12:03:00.000', 609, 2.138, 2.000, 4.000, 6.000, 11.000, 0.000, 17.000, 0, 0.0000, 178.435),
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c128', 'DELIVERY-track', '2026-12-28 12:02:00.000', 9081, 76.837, 53.000, 156.000, 218.000, 381.000, 12.000, 766.000, 0, 0.0000, 162.224),
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c128', 'DELIVERY-track', '2026-12-28 12:03:00.000', 612, 58.373, 51.000, 98.000, 120.000, 160.000, 12.000, 222.000, 0, 0.0000, 176.828),
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c128', 'MYSQL-select-1', '2026-12-28 12:02:00.000', 9041, 19.493, 14.000, 34.000, 44.000, 88.000, 2.000, 732.000, 0, 0.0000, 162.237),
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c128', 'MYSQL-select-1', '2026-12-28 12:03:00.000', 618, 17.115, 14.000, 31.000, 37.000, 55.000, 3.000, 102.000, 0, 0.0000, 180.860),
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c128', 'REDIS-ping', '2026-12-28 12:02:00.000', 9026, 52.573, 26.000, 53.000, 68.000, 661.000, 5.000, 3151.000, 0, 0.0000, 164.366),
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c128', 'REDIS-ping', '2026-12-28 12:03:00.000', 608, 24.720, 22.000, 42.000, 49.000, 59.000, 2.000, 63.000, 61, 10.0329, 177.674)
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
