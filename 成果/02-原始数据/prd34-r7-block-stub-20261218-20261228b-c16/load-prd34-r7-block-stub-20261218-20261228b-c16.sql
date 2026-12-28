-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-stub-20261218-20261228b-c16.jtl
-- run_id：prd34-r7-block-stub-20261218-20261228b-c16
-- 场景：PRD34-block-stub-c16；并发：16；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：5434；label 数：6；分钟桶行数（perf_metric）：12
-- 轮次时间（UTC）：2026-12-28 11:38:13.833 ~ 2026-12-28 11:39:13.489；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T11:39:29.314Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-stub-20261218-20261228b-c16', 'PRD34-block-stub-c16', '2026-12-28 11:38:13.833', '2026-12-28 11:39:13.489', 16, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-stub-20261218-20261228b-c16', 'MYSQL-select-1', '2026-12-28 11:38:00.000', 684, 10.341, 6.000, 11.000, 15.000, 49.000, 4.000, 698.000, 0, 0.0000, 15.105),
  ('prd34-r7-block-stub-20261218-20261228b-c16', 'MYSQL-select-1', '2026-12-28 11:39:00.000', 222, 6.685, 6.000, 9.000, 11.000, 16.000, 4.000, 18.000, 0, 0.0000, 16.628),
  ('prd34-r7-block-stub-20261218-20261228b-c16', 'REDIS-ping', '2026-12-28 11:38:00.000', 682, 38.789, 11.000, 22.000, 29.000, 1535.000, 6.000, 2399.000, 0, 0.0000, 15.417),
  ('prd34-r7-block-stub-20261218-20261228b-c16', 'REDIS-ping', '2026-12-28 11:39:00.000', 217, 11.415, 10.000, 17.000, 19.000, 30.000, 7.000, 32.000, 0, 0.0000, 16.215),
  ('prd34-r7-block-stub-20261218-20261228b-c16', 'STUB-llm', '2026-12-28 11:38:00.000', 693, 12.092, 15.000, 18.000, 20.000, 22.000, 1.000, 30.000, 0, 0.0000, 15.157),
  ('prd34-r7-block-stub-20261218-20261228b-c16', 'STUB-llm', '2026-12-28 11:39:00.000', 213, 13.249, 16.000, 18.000, 19.000, 20.000, 1.000, 23.000, 0, 0.0000, 16.209),
  ('prd34-r7-block-stub-20261218-20261228b-c16', 'STUB-oss', '2026-12-28 11:38:00.000', 685, 12.702, 15.000, 18.000, 20.000, 22.000, 1.000, 55.000, 0, 0.0000, 15.048),
  ('prd34-r7-block-stub-20261218-20261228b-c16', 'STUB-oss', '2026-12-28 11:39:00.000', 221, 13.154, 16.000, 17.000, 19.000, 20.000, 1.000, 21.000, 0, 0.0000, 16.713),
  ('prd34-r7-block-stub-20261218-20261228b-c16', 'STUB-pay', '2026-12-28 11:38:00.000', 697, 11.687, 15.000, 18.000, 19.000, 22.000, 1.000, 26.000, 0, 0.0000, 15.195),
  ('prd34-r7-block-stub-20261218-20261228b-c16', 'STUB-pay', '2026-12-28 11:39:00.000', 211, 13.071, 15.000, 17.000, 19.000, 21.000, 1.000, 28.000, 0, 0.0000, 15.722),
  ('prd34-r7-block-stub-20261218-20261228b-c16', 'STUB-realname', '2026-12-28 11:38:00.000', 698, 12.573, 14.000, 17.000, 17.000, 21.000, 1.000, 125.000, 0, 0.0000, 15.159),
  ('prd34-r7-block-stub-20261218-20261228b-c16', 'STUB-realname', '2026-12-28 11:39:00.000', 211, 13.009, 15.000, 17.000, 17.000, 20.000, 1.000, 26.000, 0, 0.0000, 15.913)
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
