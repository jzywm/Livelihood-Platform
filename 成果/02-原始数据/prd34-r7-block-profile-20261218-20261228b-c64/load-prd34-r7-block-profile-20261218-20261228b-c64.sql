-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-profile-20261218-20261228b-c64.jtl
-- run_id：prd34-r7-block-profile-20261218-20261228b-c64
-- 场景：PRD34-block-profile-c64；并发：64；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：22328；label 数：3；分钟桶行数（perf_metric）：6
-- 轮次时间（UTC）：2026-12-28 10:47:56.805 ~ 2026-12-28 10:48:56.483；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T10:49:12.649Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-profile-20261218-20261228b-c64', 'PRD34-block-profile-c64', '2026-12-28 10:47:56.805', '2026-12-28 10:48:56.483', 64, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-profile-20261218-20261228b-c64', 'MYSQL-select-1', '2026-12-28 10:47:00.000', 42, 135.238, 7.000, 626.000, 633.000, 638.000, 5.000, 638.000, 0, 0.0000, 14.548),
  ('prd34-r7-block-profile-20261218-20261228b-c64', 'MYSQL-select-1', '2026-12-28 10:48:00.000', 7406, 8.452, 7.000, 13.000, 17.000, 41.000, 2.000, 140.000, 0, 0.0000, 131.152),
  ('prd34-r7-block-profile-20261218-20261228b-c64', 'PROFILE-health', '2026-12-28 10:47:00.000', 44, 12.023, 4.000, 8.000, 93.000, 93.000, 3.000, 93.000, 0, 0.0000, 14.026),
  ('prd34-r7-block-profile-20261218-20261228b-c64', 'PROFILE-health', '2026-12-28 10:48:00.000', 7421, 1.491, 1.000, 2.000, 3.000, 5.000, 0.000, 30.000, 0, 0.0000, 131.527),
  ('prd34-r7-block-profile-20261218-20261228b-c64', 'REDIS-ping', '2026-12-28 10:47:00.000', 40, 1370.400, 1496.000, 2108.000, 2112.000, 2119.000, 26.000, 2119.000, 0, 0.0000, 18.841),
  ('prd34-r7-block-profile-20261218-20261228b-c64', 'REDIS-ping', '2026-12-28 10:48:00.000', 7375, 13.669, 11.000, 22.000, 27.000, 42.000, 5.000, 87.000, 0, 0.0000, 130.593)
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
