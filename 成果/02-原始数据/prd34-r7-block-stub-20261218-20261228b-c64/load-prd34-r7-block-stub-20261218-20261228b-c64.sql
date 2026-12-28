-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-stub-20261218-20261228b-c64.jtl
-- run_id：prd34-r7-block-stub-20261218-20261228b-c64
-- 场景：PRD34-block-stub-c64；并发：64；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：22124；label 数：6；分钟桶行数（perf_metric）：12
-- 轮次时间（UTC）：2026-12-28 11:41:02.674 ~ 2026-12-28 11:42:02.318；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T11:42:18.790Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-stub-20261218-20261228b-c64', 'PRD34-block-stub-c64', '2026-12-28 11:41:02.674', '2026-12-28 11:42:02.318', 64, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-stub-20261218-20261228b-c64', 'MYSQL-select-1', '2026-12-28 11:41:00.000', 3523, 9.821, 6.000, 11.000, 16.000, 64.000, 2.000, 757.000, 0, 0.0000, 62.271),
  ('prd34-r7-block-stub-20261218-20261228b-c64', 'MYSQL-select-1', '2026-12-28 11:42:00.000', 150, 5.733, 5.000, 8.000, 9.000, 14.000, 3.000, 15.000, 0, 0.0000, 65.934),
  ('prd34-r7-block-stub-20261218-20261228b-c64', 'REDIS-ping', '2026-12-28 11:41:00.000', 3502, 33.707, 11.000, 25.000, 35.000, 687.000, 5.000, 2366.000, 0, 0.0000, 62.897),
  ('prd34-r7-block-stub-20261218-20261228b-c64', 'REDIS-ping', '2026-12-28 11:42:00.000', 158, 10.665, 10.000, 14.000, 16.000, 23.000, 6.000, 32.000, 0, 0.0000, 68.875),
  ('prd34-r7-block-stub-20261218-20261228b-c64', 'STUB-llm', '2026-12-28 11:41:00.000', 3538, 10.076, 8.000, 18.000, 19.000, 21.000, 1.000, 37.000, 0, 0.0000, 62.163),
  ('prd34-r7-block-stub-20261218-20261228b-c64', 'STUB-llm', '2026-12-28 11:42:00.000', 150, 9.007, 7.000, 17.000, 19.000, 20.000, 1.000, 20.000, 0, 0.0000, 66.254),
  ('prd34-r7-block-stub-20261218-20261228b-c64', 'STUB-oss', '2026-12-28 11:41:00.000', 3531, 9.923, 8.000, 18.000, 19.000, 21.000, 1.000, 33.000, 0, 0.0000, 62.225),
  ('prd34-r7-block-stub-20261218-20261228b-c64', 'STUB-oss', '2026-12-28 11:42:00.000', 150, 9.453, 8.000, 18.000, 19.000, 20.000, 1.000, 21.000, 0, 0.0000, 65.331),
  ('prd34-r7-block-stub-20261218-20261228b-c64', 'STUB-pay', '2026-12-28 11:41:00.000', 3551, 10.426, 9.000, 18.000, 19.000, 22.000, 1.000, 30.000, 0, 0.0000, 62.248),
  ('prd34-r7-block-stub-20261218-20261228b-c64', 'STUB-pay', '2026-12-28 11:42:00.000', 153, 9.438, 8.000, 17.000, 18.000, 20.000, 1.000, 24.000, 0, 0.0000, 66.349),
  ('prd34-r7-block-stub-20261218-20261228b-c64', 'STUB-realname', '2026-12-28 11:41:00.000', 3559, 10.476, 11.000, 16.000, 17.000, 20.000, 1.000, 90.000, 0, 0.0000, 62.086),
  ('prd34-r7-block-stub-20261218-20261228b-c64', 'STUB-realname', '2026-12-28 11:42:00.000', 159, 9.013, 9.000, 14.000, 16.000, 20.000, 1.000, 20.000, 0, 0.0000, 69.554)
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
