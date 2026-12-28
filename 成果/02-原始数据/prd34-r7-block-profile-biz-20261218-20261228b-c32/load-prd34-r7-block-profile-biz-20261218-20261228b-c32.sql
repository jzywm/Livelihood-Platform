-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-profile-biz-20261218-20261228b-c32.jtl
-- run_id：prd34-r7-block-profile-biz-20261218-20261228b-c32
-- 场景：PRD34-block-profile-biz-c32；并发：32；目标环境：local；结论：BLOCK_LIMIT_LOAD_BUSINESS_READ
-- 样本数：9317；label 数：4；分钟桶行数（perf_metric）：8
-- 轮次时间（UTC）：2026-12-28 12:09:43.851 ~ 2026-12-28 12:10:43.518；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T12:10:57.354Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-profile-biz-20261218-20261228b-c32', 'PRD34-block-profile-biz-c32', '2026-12-28 12:09:43.851', '2026-12-28 12:10:43.518', 32, 60, 'local', 'BLOCK_LIMIT_LOAD_BUSINESS_READ')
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
  ('prd34-r7-block-profile-biz-20261218-20261228b-c32', 'MYSQL-select-1', '2026-12-28 12:09:00.000', 487, 23.850, 12.000, 28.000, 41.000, 558.000, 4.000, 824.000, 0, 0.0000, 31.118),
  ('prd34-r7-block-profile-biz-20261218-20261228b-c32', 'MYSQL-select-1', '2026-12-28 12:10:00.000', 1840, 9.623, 8.000, 17.000, 21.000, 37.000, 3.000, 72.000, 0, 0.0000, 42.357),
  ('prd34-r7-block-profile-biz-20261218-20261228b-c32', 'PROFILE-health', '2026-12-28 12:09:00.000', 506, 5.273, 3.000, 8.000, 11.000, 68.000, 1.000, 110.000, 0, 0.0000, 31.337),
  ('prd34-r7-block-profile-biz-20261218-20261228b-c32', 'PROFILE-health', '2026-12-28 12:10:00.000', 1835, 1.963, 2.000, 3.000, 4.000, 7.000, 0.000, 14.000, 0, 0.0000, 42.283),
  ('prd34-r7-block-profile-biz-20261218-20261228b-c32', 'PROFILE-me', '2026-12-28 12:09:00.000', 497, 162.032, 146.000, 238.000, 308.000, 414.000, 61.000, 434.000, 0, 0.0000, 31.140),
  ('prd34-r7-block-profile-biz-20261218-20261228b-c32', 'PROFILE-me', '2026-12-28 12:10:00.000', 1834, 115.600, 107.000, 167.000, 191.000, 259.000, 49.000, 364.000, 0, 0.0000, 42.157),
  ('prd34-r7-block-profile-biz-20261218-20261228b-c32', 'REDIS-ping', '2026-12-28 12:09:00.000', 476, 111.061, 22.000, 53.000, 140.000, 2543.000, 8.000, 2565.000, 0, 0.0000, 32.412),
  ('prd34-r7-block-profile-biz-20261218-20261228b-c32', 'REDIS-ping', '2026-12-28 12:10:00.000', 1842, 17.090, 14.000, 28.000, 37.000, 67.000, 5.000, 95.000, 0, 0.0000, 42.449)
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
