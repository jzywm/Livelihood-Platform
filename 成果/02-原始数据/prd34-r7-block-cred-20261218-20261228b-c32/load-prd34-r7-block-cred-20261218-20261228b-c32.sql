-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-cred-20261218-20261228b-c32.jtl
-- run_id：prd34-r7-block-cred-20261218-20261228b-c32
-- 场景：PRD34-block-cred-c32；并发：32；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：10926；label 数：3；分钟桶行数（perf_metric）：6
-- 轮次时间（UTC）：2026-12-28 10:21:03.117 ~ 2026-12-28 10:22:02.768；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T10:22:18.523Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-cred-20261218-20261228b-c32', 'PRD34-block-cred-c32', '2026-12-28 10:21:03.117', '2026-12-28 10:22:02.768', 32, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-cred-20261218-20261228b-c32', 'CRED-merchants', '2026-12-28 10:21:00.000', 3473, 9.543, 9.000, 13.000, 16.000, 27.000, 4.000, 154.000, 0, 0.0000, 61.105),
  ('prd34-r7-block-cred-20261218-20261228b-c32', 'CRED-merchants', '2026-12-28 10:22:00.000', 180, 8.950, 8.000, 12.000, 14.000, 17.000, 5.000, 19.000, 0, 0.0000, 67.746),
  ('prd34-r7-block-cred-20261218-20261228b-c32', 'MYSQL-select-1', '2026-12-28 10:21:00.000', 3470, 8.448, 6.000, 11.000, 14.000, 27.000, 2.000, 686.000, 0, 0.0000, 61.348),
  ('prd34-r7-block-cred-20261218-20261228b-c32', 'MYSQL-select-1', '2026-12-28 10:22:00.000', 170, 6.847, 6.000, 9.000, 13.000, 14.000, 3.000, 16.000, 0, 0.0000, 63.221),
  ('prd34-r7-block-cred-20261218-20261228b-c32', 'REDIS-ping', '2026-12-28 10:21:00.000', 3452, 20.176, 11.000, 18.000, 22.000, 51.000, 6.000, 2033.000, 0, 0.0000, 61.936),
  ('prd34-r7-block-cred-20261218-20261228b-c32', 'REDIS-ping', '2026-12-28 10:22:00.000', 181, 12.436, 11.000, 18.000, 20.000, 24.000, 7.000, 25.000, 0, 0.0000, 65.390)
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
