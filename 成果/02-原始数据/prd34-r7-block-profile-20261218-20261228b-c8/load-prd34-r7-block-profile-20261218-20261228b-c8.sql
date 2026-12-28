-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-profile-20261218-20261228b-c8.jtl
-- run_id：prd34-r7-block-profile-20261218-20261228b-c8
-- 场景：PRD34-block-profile-c8；并发：8；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：2787；label 数：3；分钟桶行数（perf_metric）：6
-- 轮次时间（UTC）：2026-12-28 10:43:48.000 ~ 2026-12-28 10:44:47.606；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T10:45:01.376Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-profile-20261218-20261228b-c8', 'PRD34-block-profile-c8', '2026-12-28 10:43:48.000', '2026-12-28 10:44:47.606', 8, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-profile-20261218-20261228b-c8', 'MYSQL-select-1', '2026-12-28 10:43:00.000', 149, 12.899, 7.000, 9.000, 10.000, 320.000, 4.000, 612.000, 0, 0.0000, 12.727),
  ('prd34-r7-block-profile-20261218-20261228b-c8', 'MYSQL-select-1', '2026-12-28 10:44:00.000', 781, 6.266, 6.000, 8.000, 9.000, 13.000, 3.000, 14.000, 0, 0.0000, 16.413),
  ('prd34-r7-block-profile-20261218-20261228b-c8', 'PROFILE-health', '2026-12-28 10:43:00.000', 154, 3.844, 3.000, 4.000, 5.000, 12.000, 1.000, 115.000, 0, 0.0000, 12.968),
  ('prd34-r7-block-profile-20261218-20261228b-c8', 'PROFILE-health', '2026-12-28 10:44:00.000', 777, 2.790, 2.000, 3.000, 4.000, 6.000, 1.000, 64.000, 0, 0.0000, 16.378),
  ('prd34-r7-block-profile-20261218-20261228b-c8', 'REDIS-ping', '2026-12-28 10:43:00.000', 147, 58.830, 12.000, 21.000, 27.000, 1927.000, 8.000, 1930.000, 0, 0.0000, 13.516),
  ('prd34-r7-block-profile-20261218-20261228b-c8', 'REDIS-ping', '2026-12-28 10:44:00.000', 779, 11.427, 11.000, 15.000, 16.000, 19.000, 7.000, 22.000, 0, 0.0000, 16.372)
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
