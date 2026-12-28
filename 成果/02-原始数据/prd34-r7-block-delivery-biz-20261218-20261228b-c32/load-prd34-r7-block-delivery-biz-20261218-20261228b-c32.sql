-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-delivery-biz-20261218-20261228b-c32.jtl
-- run_id：prd34-r7-block-delivery-biz-20261218-20261228b-c32
-- 场景：PRD34-block-delivery-biz-c32；并发：32；目标环境：local；结论：BLOCK_LIMIT_LOAD_BUSINESS_READ
-- 样本数：11005；label 数：4；分钟桶行数（perf_metric）：8
-- 轮次时间（UTC）：2026-12-28 11:59:17.870 ~ 2026-12-28 12:00:17.526；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T12:00:33.054Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-delivery-biz-20261218-20261228b-c32', 'PRD34-block-delivery-biz-c32', '2026-12-28 11:59:17.870', '2026-12-28 12:00:17.526', 32, 60, 'local', 'BLOCK_LIMIT_LOAD_BUSINESS_READ')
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
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c32', 'DELIVERY-health', '2026-12-28 11:59:00.000', 1907, 2.008, 1.000, 3.000, 4.000, 10.000, 0.000, 102.000, 0, 0.0000, 45.282),
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c32', 'DELIVERY-health', '2026-12-28 12:00:00.000', 862, 1.328, 1.000, 2.000, 2.000, 4.000, 0.000, 8.000, 0, 0.0000, 49.478),
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c32', 'DELIVERY-track', '2026-12-28 11:59:00.000', 1904, 23.107, 19.000, 35.000, 44.000, 71.000, 11.000, 95.000, 0, 0.0000, 45.477),
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c32', 'DELIVERY-track', '2026-12-28 12:00:00.000', 846, 20.091, 19.000, 27.000, 30.000, 47.000, 11.000, 59.000, 0, 0.0000, 48.343),
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c32', 'MYSQL-select-1', '2026-12-28 11:59:00.000', 1894, 8.915, 6.000, 12.000, 16.000, 28.000, 3.000, 668.000, 0, 0.0000, 45.455),
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c32', 'MYSQL-select-1', '2026-12-28 12:00:00.000', 853, 6.057, 6.000, 8.000, 10.000, 15.000, 2.000, 19.000, 0, 0.0000, 48.782),
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c32', 'REDIS-ping', '2026-12-28 11:59:00.000', 1882, 26.676, 11.000, 21.000, 28.000, 134.000, 5.000, 1945.000, 0, 0.0000, 46.026),
  ('prd34-r7-block-delivery-biz-20261218-20261228b-c32', 'REDIS-ping', '2026-12-28 12:00:00.000', 857, 11.417, 10.000, 16.000, 21.000, 33.000, 6.000, 48.000, 0, 0.0000, 49.072)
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
