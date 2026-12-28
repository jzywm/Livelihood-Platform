-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-profile-biz-20261218-20261228b-c64.jtl
-- run_id：prd34-r7-block-profile-biz-20261218-20261228b-c64
-- 场景：PRD34-block-profile-biz-c64；并发：64；目标环境：local；结论：BLOCK_LIMIT_LOAD_BUSINESS_READ
-- 样本数：15826；label 数：4；分钟桶行数（perf_metric）：8
-- 轮次时间（UTC）：2026-12-28 12:11:06.385 ~ 2026-12-28 12:12:06.116；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T12:12:20.964Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-profile-biz-20261218-20261228b-c64', 'PRD34-block-profile-biz-c64', '2026-12-28 12:11:06.385', '2026-12-28 12:12:06.116', 64, 60, 'local', 'BLOCK_LIMIT_LOAD_BUSINESS_READ')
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
  ('prd34-r7-block-profile-biz-20261218-20261228b-c64', 'MYSQL-select-1', '2026-12-28 12:11:00.000', 3455, 17.331, 11.000, 26.000, 34.000, 67.000, 2.000, 997.000, 0, 0.0000, 65.043),
  ('prd34-r7-block-profile-biz-20261218-20261228b-c64', 'MYSQL-select-1', '2026-12-28 12:12:00.000', 491, 10.303, 9.000, 17.000, 20.000, 32.000, 3.000, 40.000, 0, 0.0000, 81.970),
  ('prd34-r7-block-profile-biz-20261218-20261228b-c64', 'PROFILE-health', '2026-12-28 12:11:00.000', 3498, 2.408, 2.000, 4.000, 6.000, 12.000, 0.000, 102.000, 0, 0.0000, 65.388),
  ('prd34-r7-block-profile-biz-20261218-20261228b-c64', 'PROFILE-health', '2026-12-28 12:12:00.000', 481, 1.830, 1.000, 3.000, 4.000, 8.000, 0.000, 11.000, 0, 0.0000, 81.622),
  ('prd34-r7-block-profile-biz-20261218-20261228b-c64', 'PROFILE-me', '2026-12-28 12:11:00.000', 3495, 258.108, 234.000, 444.000, 503.000, 655.000, 62.000, 960.000, 0, 0.0000, 65.119),
  ('prd34-r7-block-profile-biz-20261218-20261228b-c64', 'PROFILE-me', '2026-12-28 12:12:00.000', 473, 144.205, 134.000, 205.000, 225.000, 282.000, 67.000, 335.000, 0, 0.0000, 77.376),
  ('prd34-r7-block-profile-biz-20261218-20261228b-c64', 'REDIS-ping', '2026-12-28 12:11:00.000', 3435, 59.010, 20.000, 42.000, 54.000, 1903.000, 6.000, 3300.000, 0, 0.0000, 66.067),
  ('prd34-r7-block-profile-biz-20261218-20261228b-c64', 'REDIS-ping', '2026-12-28 12:12:00.000', 498, 17.795, 16.000, 27.000, 33.000, 45.000, 6.000, 54.000, 0, 0.0000, 82.423)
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
