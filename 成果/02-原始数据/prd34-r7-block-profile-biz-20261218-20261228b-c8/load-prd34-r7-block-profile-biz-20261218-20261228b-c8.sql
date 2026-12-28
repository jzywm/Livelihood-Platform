-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-profile-biz-20261218-20261228b-c8.jtl
-- run_id：prd34-r7-block-profile-biz-20261218-20261228b-c8
-- 场景：PRD34-block-profile-biz-c8；并发：8；目标环境：local；结论：BLOCK_LIMIT_LOAD_BUSINESS_READ
-- 样本数：2521；label 数：4；分钟桶行数（perf_metric）：8
-- 轮次时间（UTC）：2026-12-28 12:06:57.157 ~ 2026-12-28 12:07:56.812；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T12:08:12.010Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-profile-biz-20261218-20261228b-c8', 'PRD34-block-profile-biz-c8', '2026-12-28 12:06:57.157', '2026-12-28 12:07:56.812', 8, 60, 'local', 'BLOCK_LIMIT_LOAD_BUSINESS_READ')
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
  ('prd34-r7-block-profile-biz-20261218-20261228b-c8', 'MYSQL-select-1', '2026-12-28 12:06:00.000', 5, 242.000, 7.000, 755.000, 755.000, 755.000, 6.000, 755.000, 0, 0.0000, 2.275),
  ('prd34-r7-block-profile-biz-20261218-20261228b-c8', 'MYSQL-select-1', '2026-12-28 12:07:00.000', 624, 6.596, 6.000, 9.000, 11.000, 19.000, 4.000, 24.000, 0, 0.0000, 11.084),
  ('prd34-r7-block-profile-biz-20261218-20261228b-c8', 'PROFILE-health', '2026-12-28 12:06:00.000', 5, 23.800, 6.000, 95.000, 95.000, 95.000, 4.000, 95.000, 0, 0.0000, 2.212),
  ('prd34-r7-block-profile-biz-20261218-20261228b-c8', 'PROFILE-health', '2026-12-28 12:07:00.000', 629, 2.665, 2.000, 4.000, 5.000, 8.000, 1.000, 16.000, 0, 0.0000, 11.092),
  ('prd34-r7-block-profile-biz-20261218-20261228b-c8', 'PROFILE-me', '2026-12-28 12:06:00.000', 5, 92.600, 87.000, 118.000, 118.000, 118.000, 66.000, 118.000, 0, 0.0000, 2.211),
  ('prd34-r7-block-profile-biz-20261218-20261228b-c8', 'PROFILE-me', '2026-12-28 12:07:00.000', 626, 78.196, 75.000, 101.000, 114.000, 127.000, 52.000, 178.000, 0, 0.0000, 11.057),
  ('prd34-r7-block-profile-biz-20261218-20261228b-c8', 'REDIS-ping', '2026-12-28 12:06:00.000', 5, 1530.400, 1874.000, 2009.000, 2009.000, 2009.000, 566.000, 2009.000, 0, 0.0000, 2.486),
  ('prd34-r7-block-profile-biz-20261218-20261228b-c8', 'REDIS-ping', '2026-12-28 12:07:00.000', 622, 11.137, 10.000, 14.000, 18.000, 26.000, 6.000, 38.000, 0, 0.0000, 11.085)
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
