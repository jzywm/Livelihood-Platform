-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-profile-20261218-20261228b-c16.jtl
-- run_id：prd34-r7-block-profile-20261218-20261228b-c16
-- 场景：PRD34-block-profile-c16；并发：16；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：5558；label 数：3；分钟桶行数（perf_metric）：6
-- 轮次时间（UTC）：2026-12-28 10:45:09.931 ~ 2026-12-28 10:46:09.548；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T10:46:24.621Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-profile-20261218-20261228b-c16', 'PRD34-block-profile-c16', '2026-12-28 10:45:09.931', '2026-12-28 10:46:09.548', 16, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-profile-20261218-20261228b-c16', 'MYSQL-select-1', '2026-12-28 10:45:00.000', 1540, 7.651, 6.000, 8.000, 10.000, 16.000, 3.000, 663.000, 0, 0.0000, 31.108),
  ('prd34-r7-block-profile-20261218-20261228b-c16', 'MYSQL-select-1', '2026-12-28 10:46:00.000', 314, 7.392, 7.000, 12.000, 14.000, 20.000, 4.000, 20.000, 0, 0.0000, 33.115),
  ('prd34-r7-block-profile-20261218-20261228b-c16', 'PROFILE-health', '2026-12-28 10:45:00.000', 1549, 2.236, 2.000, 3.000, 3.000, 6.000, 1.000, 100.000, 0, 0.0000, 30.965),
  ('prd34-r7-block-profile-20261218-20261228b-c16', 'PROFILE-health', '2026-12-28 10:46:00.000', 311, 1.788, 2.000, 3.000, 3.000, 4.000, 1.000, 4.000, 0, 0.0000, 32.910),
  ('prd34-r7-block-profile-20261218-20261228b-c16', 'REDIS-ping', '2026-12-28 10:45:00.000', 1540, 19.367, 11.000, 15.000, 18.000, 28.000, 6.000, 1888.000, 0, 0.0000, 31.512),
  ('prd34-r7-block-profile-20261218-20261228b-c16', 'REDIS-ping', '2026-12-28 10:46:00.000', 304, 12.372, 12.000, 17.000, 18.000, 23.000, 8.000, 27.000, 0, 0.0000, 33.599)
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
