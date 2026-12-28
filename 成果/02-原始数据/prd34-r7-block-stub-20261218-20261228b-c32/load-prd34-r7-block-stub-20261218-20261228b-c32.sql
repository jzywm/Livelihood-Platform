-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-stub-20261218-20261228b-c32.jtl
-- run_id：prd34-r7-block-stub-20261218-20261228b-c32
-- 场景：PRD34-block-stub-c32；并发：32；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：11061；label 数：6；分钟桶行数（perf_metric）：12
-- 轮次时间（UTC）：2026-12-28 11:39:38.484 ~ 2026-12-28 11:40:38.123；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T11:40:53.822Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-stub-20261218-20261228b-c32', 'PRD34-block-stub-c32', '2026-12-28 11:39:38.484', '2026-12-28 11:40:38.123', 32, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-stub-20261218-20261228b-c32', 'MYSQL-select-1', '2026-12-28 11:39:00.000', 595, 13.145, 6.000, 12.000, 17.000, 260.000, 3.000, 709.000, 0, 0.0000, 28.775),
  ('prd34-r7-block-stub-20261218-20261228b-c32', 'MYSQL-select-1', '2026-12-28 11:40:00.000', 1242, 6.065, 6.000, 8.000, 9.000, 14.000, 3.000, 25.000, 0, 0.0000, 32.586),
  ('prd34-r7-block-stub-20261218-20261228b-c32', 'REDIS-ping', '2026-12-28 11:39:00.000', 594, 63.525, 11.000, 38.000, 53.000, 2061.000, 6.000, 2082.000, 0, 0.0000, 29.861),
  ('prd34-r7-block-stub-20261218-20261228b-c32', 'REDIS-ping', '2026-12-28 11:40:00.000', 1240, 10.378, 10.000, 13.000, 15.000, 24.000, 5.000, 40.000, 0, 0.0000, 32.614),
  ('prd34-r7-block-stub-20261218-20261228b-c32', 'STUB-llm', '2026-12-28 11:39:00.000', 599, 10.008, 7.000, 19.000, 20.000, 22.000, 1.000, 25.000, 0, 0.0000, 28.478),
  ('prd34-r7-block-stub-20261218-20261228b-c32', 'STUB-llm', '2026-12-28 11:40:00.000', 1245, 11.382, 15.000, 18.000, 19.000, 21.000, 1.000, 22.000, 0, 0.0000, 32.703),
  ('prd34-r7-block-stub-20261218-20261228b-c32', 'STUB-oss', '2026-12-28 11:39:00.000', 598, 10.411, 8.000, 19.000, 20.000, 22.000, 1.000, 27.000, 0, 0.0000, 28.599),
  ('prd34-r7-block-stub-20261218-20261228b-c32', 'STUB-oss', '2026-12-28 11:40:00.000', 1243, 11.521, 15.000, 18.000, 19.000, 21.000, 1.000, 24.000, 0, 0.0000, 32.777),
  ('prd34-r7-block-stub-20261218-20261228b-c32', 'STUB-pay', '2026-12-28 11:39:00.000', 605, 10.916, 9.000, 19.000, 20.000, 22.000, 1.000, 24.000, 0, 0.0000, 28.465),
  ('prd34-r7-block-stub-20261218-20261228b-c32', 'STUB-pay', '2026-12-28 11:40:00.000', 1241, 11.568, 15.000, 18.000, 19.000, 21.000, 1.000, 33.000, 0, 0.0000, 32.647),
  ('prd34-r7-block-stub-20261218-20261228b-c32', 'STUB-realname', '2026-12-28 11:39:00.000', 620, 11.006, 11.000, 17.000, 18.000, 22.000, 1.000, 103.000, 0, 0.0000, 28.818),
  ('prd34-r7-block-stub-20261218-20261228b-c32', 'STUB-realname', '2026-12-28 11:40:00.000', 1239, 12.245, 14.000, 17.000, 17.000, 18.000, 1.000, 21.000, 0, 0.0000, 32.527)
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
