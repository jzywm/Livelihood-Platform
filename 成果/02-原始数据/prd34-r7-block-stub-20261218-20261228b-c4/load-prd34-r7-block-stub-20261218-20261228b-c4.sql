-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-stub-20261218-20261228b-c4.jtl
-- run_id：prd34-r7-block-stub-20261218-20261228b-c4
-- 场景：PRD34-block-stub-c4；并发：4；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：1335；label 数：6；分钟桶行数（perf_metric）：12
-- 轮次时间（UTC）：2026-12-28 11:35:29.169 ~ 2026-12-28 11:36:28.681；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T11:36:42.296Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-stub-20261218-20261228b-c4', 'PRD34-block-stub-c4', '2026-12-28 11:35:29.169', '2026-12-28 11:36:28.681', 4, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-stub-20261218-20261228b-c4', 'MYSQL-select-1', '2026-12-28 11:35:00.000', 111, 13.324, 6.000, 8.000, 10.000, 18.000, 4.000, 729.000, 0, 0.0000, 3.708),
  ('prd34-r7-block-stub-20261218-20261228b-c4', 'MYSQL-select-1', '2026-12-28 11:36:00.000', 112, 6.670, 6.000, 9.000, 9.000, 12.000, 5.000, 14.000, 0, 0.0000, 4.022),
  ('prd34-r7-block-stub-20261218-20261228b-c4', 'REDIS-ping', '2026-12-28 11:35:00.000', 108, 47.556, 12.000, 17.000, 37.000, 1628.000, 8.000, 1763.000, 0, 0.0000, 3.710),
  ('prd34-r7-block-stub-20261218-20261228b-c4', 'REDIS-ping', '2026-12-28 11:36:00.000', 112, 11.500, 11.000, 14.000, 15.000, 20.000, 7.000, 23.000, 0, 0.0000, 3.910),
  ('prd34-r7-block-stub-20261218-20261228b-c4', 'STUB-llm', '2026-12-28 11:35:00.000', 111, 14.153, 16.000, 17.000, 17.000, 19.000, 2.000, 20.000, 0, 0.0000, 3.705),
  ('prd34-r7-block-stub-20261218-20261228b-c4', 'STUB-llm', '2026-12-28 11:36:00.000', 112, 15.196, 16.000, 17.000, 17.000, 17.000, 1.000, 17.000, 0, 0.0000, 4.021),
  ('prd34-r7-block-stub-20261218-20261228b-c4', 'STUB-oss', '2026-12-28 11:35:00.000', 111, 13.973, 16.000, 17.000, 19.000, 21.000, 1.000, 21.000, 0, 0.0000, 3.706),
  ('prd34-r7-block-stub-20261218-20261228b-c4', 'STUB-oss', '2026-12-28 11:36:00.000', 112, 15.223, 16.000, 17.000, 17.000, 18.000, 2.000, 22.000, 0, 0.0000, 4.021),
  ('prd34-r7-block-stub-20261218-20261228b-c4', 'STUB-pay', '2026-12-28 11:35:00.000', 111, 13.838, 16.000, 17.000, 17.000, 20.000, 2.000, 23.000, 0, 0.0000, 3.705),
  ('prd34-r7-block-stub-20261218-20261228b-c4', 'STUB-pay', '2026-12-28 11:36:00.000', 112, 15.393, 16.000, 17.000, 17.000, 20.000, 1.000, 22.000, 0, 0.0000, 4.023),
  ('prd34-r7-block-stub-20261218-20261228b-c4', 'STUB-realname', '2026-12-28 11:35:00.000', 111, 16.009, 16.000, 17.000, 18.000, 21.000, 1.000, 158.000, 0, 0.0000, 3.686),
  ('prd34-r7-block-stub-20261218-20261228b-c4', 'STUB-realname', '2026-12-28 11:36:00.000', 112, 15.696, 16.000, 17.000, 17.000, 18.000, 1.000, 23.000, 0, 0.0000, 4.023)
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
