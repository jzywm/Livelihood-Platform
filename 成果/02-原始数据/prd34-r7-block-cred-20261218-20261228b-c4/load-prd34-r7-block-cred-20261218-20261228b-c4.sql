-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-cred-20261218-20261228b-c4.jtl
-- run_id：prd34-r7-block-cred-20261218-20261228b-c4
-- 场景：PRD34-block-cred-c4；并发：4；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：1350；label 数：3；分钟桶行数（perf_metric）：6
-- 轮次时间（UTC）：2026-12-28 10:16:53.367 ~ 2026-12-28 10:17:52.974；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T10:18:07.420Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-cred-20261218-20261228b-c4', 'PRD34-block-cred-c4', '2026-12-28 10:16:53.367', '2026-12-28 10:17:52.974', 4, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-cred-20261218-20261228b-c4', 'CRED-merchants', '2026-12-28 10:16:00.000', 31, 21.742, 18.000, 24.000, 25.000, 121.000, 13.000, 121.000, 0, 0.0000, 4.740),
  ('prd34-r7-block-cred-20261218-20261228b-c4', 'CRED-merchants', '2026-12-28 10:17:00.000', 420, 13.993, 13.000, 19.000, 21.000, 26.000, 7.000, 56.000, 0, 0.0000, 7.933),
  ('prd34-r7-block-cred-20261218-20261228b-c4', 'MYSQL-select-1', '2026-12-28 10:16:00.000', 30, 28.433, 7.000, 10.000, 12.000, 646.000, 5.000, 646.000, 0, 0.0000, 4.942),
  ('prd34-r7-block-cred-20261218-20261228b-c4', 'MYSQL-select-1', '2026-12-28 10:17:00.000', 420, 6.748, 6.000, 8.000, 9.000, 15.000, 4.000, 19.000, 0, 0.0000, 7.960),
  ('prd34-r7-block-cred-20261218-20261228b-c4', 'REDIS-ping', '2026-12-28 10:16:00.000', 30, 142.800, 12.000, 17.000, 1640.000, 1909.000, 10.000, 1909.000, 0, 0.0000, 5.526),
  ('prd34-r7-block-cred-20261218-20261228b-c4', 'REDIS-ping', '2026-12-28 10:17:00.000', 419, 11.955, 11.000, 16.000, 18.000, 22.000, 7.000, 36.000, 0, 0.0000, 7.945)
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
