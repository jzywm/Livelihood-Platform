-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-cred-20261218-20261228b-c1024.jtl
-- run_id：prd34-r7-block-cred-20261218-20261228b-c1024
-- 场景：PRD34-block-cred-c1024；并发：1024；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：69250；label 数：3；分钟桶行数（perf_metric）：6
-- 轮次时间（UTC）：2026-12-28 10:28:13.574 ~ 2026-12-28 10:29:14.477；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T10:29:34.219Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-cred-20261218-20261228b-c1024', 'PRD34-block-cred-c1024', '2026-12-28 10:28:13.574', '2026-12-28 10:29:14.477', 1024, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-cred-20261218-20261228b-c1024', 'CRED-merchants', '2026-12-28 10:28:00.000', 17378, 107.944, 20.000, 164.000, 695.000, 1639.000, 4.000, 4199.000, 0, 0.0000, 374.074),
  ('prd34-r7-block-cred-20261218-20261228b-c1024', 'CRED-merchants', '2026-12-28 10:29:00.000', 6043, 22.375, 16.000, 41.000, 63.000, 104.000, 4.000, 204.000, 0, 0.0000, 441.966),
  ('prd34-r7-block-cred-20261218-20261228b-c1024', 'MYSQL-select-1', '2026-12-28 10:28:00.000', 17316, 1820.197, 1844.000, 2788.000, 3681.000, 5001.000, 3.000, 5033.000, 173, 0.9991, 341.795),
  ('prd34-r7-block-cred-20261218-20261228b-c1024', 'MYSQL-select-1', '2026-12-28 10:29:00.000', 6033, 1722.777, 1739.000, 2074.000, 3340.000, 3694.000, 3.000, 5018.000, 19, 0.3149, 416.730),
  ('prd34-r7-block-cred-20261218-20261228b-c1024', 'REDIS-ping', '2026-12-28 10:28:00.000', 16450, 298.711, 16.000, 61.000, 3368.000, 5759.000, 0.000, 7258.000, 9398, 57.1307, 370.062),
  ('prd34-r7-block-cred-20261218-20261228b-c1024', 'REDIS-ping', '2026-12-28 10:29:00.000', 6030, 13.872, 7.000, 29.000, 42.000, 117.000, 1.000, 165.000, 4984, 82.6534, 440.725)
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
