-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-profile-20261218-20261228b-c32.jtl
-- run_id：prd34-r7-block-profile-20261218-20261228b-c32
-- 场景：PRD34-block-profile-c32；并发：32；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：11145；label 数：3；分钟桶行数（perf_metric）：6
-- 轮次时间（UTC）：2026-12-28 10:46:33.211 ~ 2026-12-28 10:47:32.827；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T10:47:48.227Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-profile-20261218-20261228b-c32', 'PRD34-block-profile-c32', '2026-12-28 10:46:33.211', '2026-12-28 10:47:32.827', 32, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-profile-20261218-20261228b-c32', 'MYSQL-select-1', '2026-12-28 10:46:00.000', 1563, 9.190, 6.000, 11.000, 14.000, 23.000, 3.000, 648.000, 0, 0.0000, 58.990),
  ('prd34-r7-block-profile-20261218-20261228b-c32', 'MYSQL-select-1', '2026-12-28 10:47:00.000', 2159, 7.983, 6.000, 11.000, 13.000, 42.000, 3.000, 153.000, 0, 0.0000, 65.954),
  ('prd34-r7-block-profile-20261218-20261228b-c32', 'PROFILE-health', '2026-12-28 10:46:00.000', 1578, 2.161, 2.000, 3.000, 4.000, 6.000, 0.000, 100.000, 0, 0.0000, 58.927),
  ('prd34-r7-block-profile-20261218-20261228b-c32', 'PROFILE-health', '2026-12-28 10:47:00.000', 2147, 1.574, 1.000, 2.000, 3.000, 5.000, 0.000, 29.000, 0, 0.0000, 65.798),
  ('prd34-r7-block-profile-20261218-20261228b-c32', 'REDIS-ping', '2026-12-28 10:46:00.000', 1547, 28.702, 11.000, 19.000, 24.000, 582.000, 6.000, 1932.000, 0, 0.0000, 60.141),
  ('prd34-r7-block-profile-20261218-20261228b-c32', 'REDIS-ping', '2026-12-28 10:47:00.000', 2151, 11.651, 11.000, 15.000, 19.000, 26.000, 5.000, 206.000, 0, 0.0000, 65.533)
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
