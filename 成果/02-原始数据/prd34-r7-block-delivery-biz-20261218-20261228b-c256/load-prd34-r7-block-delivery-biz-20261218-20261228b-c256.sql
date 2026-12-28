-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-delivery-biz-20261218-20261228b-c256.jtl
-- run_id：prd34-r7-block-delivery-biz-20261218-20261228b-c256
-- 场景：PRD34-block-delivery-biz-c256；并发：256；目标环境：local；结论：BLOCK_LIMIT_LOAD_BUSINESS_READ
-- 样本数：45520；label 数：4；分钟桶行数（perf_metric）：8
-- 轮次时间（UTC）：2026-12-28 12:03:30.158 ~ 2026-12-28 12:04:30.219；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T12:04:48.639Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-delivery-biz-20261218-20261228b-c256', 'PRD34-block-delivery-biz-c256', '2026-12-28 12:03:30.158', '2026-12-28 12:04:30.219', 256, 60, 'local', 'BLOCK_LIMIT_LOAD_BUSINESS_READ')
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
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c256', 'DELIVERY-health', '2026-12-28 12:03:00.000', 4767, 5.940, 2.000, 7.000, 12.000, 129.000, 0.000, 255.000, 0, 0.0000, 159.736),
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c256', 'DELIVERY-health', '2026-12-28 12:04:00.000', 6716, 1.903, 1.000, 4.000, 5.000, 9.000, 0.000, 21.000, 0, 0.0000, 224.458),
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c256', 'DELIVERY-track', '2026-12-28 12:03:00.000', 4731, 668.627, 484.000, 1435.000, 1906.000, 2992.000, 14.000, 4824.000, 0, 0.0000, 151.165),
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c256', 'DELIVERY-track', '2026-12-28 12:04:00.000', 6728, 478.060, 352.000, 1004.000, 1283.000, 1970.000, 20.000, 3952.000, 0, 0.0000, 222.678),
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c256', 'MYSQL-select-1', '2026-12-28 12:03:00.000', 4596, 37.074, 20.000, 65.000, 93.000, 417.000, 3.000, 963.000, 0, 0.0000, 156.438),
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c256', 'MYSQL-select-1', '2026-12-28 12:04:00.000', 6722, 23.364, 17.000, 44.000, 62.000, 112.000, 3.000, 202.000, 0, 0.0000, 224.726),
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c256', 'REDIS-ping', '2026-12-28 12:03:00.000', 4544, 192.554, 31.000, 84.000, 1007.000, 4232.000, 2.000, 4446.000, 992, 21.8310, 160.361),
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c256', 'REDIS-ping', '2026-12-28 12:04:00.000', 6716, 21.462, 19.000, 42.000, 53.000, 76.000, 2.000, 119.000, 2979, 44.3568, 224.503)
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
