-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-profile-biz-20261218-20261228b-c128.jtl
-- run_id：prd34-r7-block-profile-biz-20261218-20261228b-c128
-- 场景：PRD34-block-profile-biz-c128；并发：128；目标环境：local；结论：BLOCK_LIMIT_LOAD_BUSINESS_READ
-- 样本数：15993；label 数：4；分钟桶行数（perf_metric）：8
-- 轮次时间（UTC）：2026-12-28 12:12:30.192 ~ 2026-12-28 12:13:30.587；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T12:13:45.632Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-profile-biz-20261218-20261228b-c128', 'PRD34-block-profile-biz-c128', '2026-12-28 12:12:30.192', '2026-12-28 12:13:30.587', 128, 60, 'local', 'BLOCK_LIMIT_LOAD_BUSINESS_READ')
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
  ('prd34-r7-block-profile-biz-20261218-20261228b-c128', 'MYSQL-select-1', '2026-12-28 12:12:00.000', 1695, 28.028, 12.000, 31.000, 44.000, 789.000, 3.000, 1009.000, 0, 0.0000, 57.739),
  ('prd34-r7-block-profile-biz-20261218-20261228b-c128', 'MYSQL-select-1', '2026-12-28 12:13:00.000', 2261, 12.555, 11.000, 22.000, 27.000, 39.000, 3.000, 58.000, 0, 0.0000, 75.819),
  ('prd34-r7-block-profile-biz-20261218-20261228b-c128', 'PROFILE-health', '2026-12-28 12:12:00.000', 1802, 3.354, 2.000, 6.000, 8.000, 22.000, 0.000, 99.000, 0, 0.0000, 60.441),
  ('prd34-r7-block-profile-biz-20261218-20261228b-c128', 'PROFILE-health', '2026-12-28 12:13:00.000', 2252, 1.988, 2.000, 4.000, 5.000, 9.000, 0.000, 15.000, 0, 0.0000, 75.525),
  ('prd34-r7-block-profile-biz-20261218-20261228b-c128', 'PROFILE-me', '2026-12-28 12:12:00.000', 1795, 1139.838, 1209.000, 1563.000, 1659.000, 2083.000, 57.000, 3154.000, 0, 0.0000, 57.786),
  ('prd34-r7-block-profile-biz-20261218-20261228b-c128', 'PROFILE-me', '2026-12-28 12:13:00.000', 2248, 1028.310, 915.000, 1437.000, 1796.000, 2060.000, 91.000, 3485.000, 0, 0.0000, 73.616),
  ('prd34-r7-block-profile-biz-20261218-20261228b-c128', 'REDIS-ping', '2026-12-28 12:12:00.000', 1687, 266.843, 24.000, 64.000, 2643.000, 4544.000, 6.000, 4586.000, 0, 0.0000, 59.823),
  ('prd34-r7-block-profile-biz-20261218-20261228b-c128', 'REDIS-ping', '2026-12-28 12:13:00.000', 2253, 21.539, 19.000, 35.000, 42.000, 60.000, 6.000, 92.000, 0, 0.0000, 75.576)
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
