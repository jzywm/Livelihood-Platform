-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-stub-20261218-20261228b-c8.jtl
-- run_id：prd34-r7-block-stub-20261218-20261228b-c8
-- 场景：PRD34-block-stub-c8；并发：8；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：2694；label 数：6；分钟桶行数（perf_metric）：12
-- 轮次时间（UTC）：2026-12-28 11:36:51.113 ~ 2026-12-28 11:37:50.743；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T11:38:04.895Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-stub-20261218-20261228b-c8', 'PRD34-block-stub-c8', '2026-12-28 11:36:51.113', '2026-12-28 11:37:50.743', 8, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-stub-20261218-20261228b-c8', 'MYSQL-select-1', '2026-12-28 11:36:00.000', 45, 31.289, 8.000, 16.000, 17.000, 675.000, 6.000, 675.000, 0, 0.0000, 5.714),
  ('prd34-r7-block-stub-20261218-20261228b-c8', 'MYSQL-select-1', '2026-12-28 11:37:00.000', 401, 6.451, 6.000, 8.000, 9.000, 13.000, 4.000, 24.000, 0, 0.0000, 7.926),
  ('prd34-r7-block-stub-20261218-20261228b-c8', 'REDIS-ping', '2026-12-28 11:36:00.000', 45, 143.844, 12.000, 226.000, 1484.000, 1728.000, 9.000, 1728.000, 0, 0.0000, 6.240),
  ('prd34-r7-block-stub-20261218-20261228b-c8', 'REDIS-ping', '2026-12-28 11:37:00.000', 400, 11.310, 11.000, 15.000, 16.000, 20.000, 7.000, 23.000, 0, 0.0000, 7.950),
  ('prd34-r7-block-stub-20261218-20261228b-c8', 'STUB-llm', '2026-12-28 11:36:00.000', 49, 14.653, 16.000, 19.000, 20.000, 22.000, 2.000, 22.000, 0, 0.0000, 5.784),
  ('prd34-r7-block-stub-20261218-20261228b-c8', 'STUB-llm', '2026-12-28 11:37:00.000', 402, 14.664, 16.000, 17.000, 17.000, 21.000, 1.000, 25.000, 0, 0.0000, 7.924),
  ('prd34-r7-block-stub-20261218-20261228b-c8', 'STUB-oss', '2026-12-28 11:36:00.000', 46, 15.217, 17.000, 20.000, 22.000, 23.000, 2.000, 23.000, 0, 0.0000, 5.630),
  ('prd34-r7-block-stub-20261218-20261228b-c8', 'STUB-oss', '2026-12-28 11:37:00.000', 401, 14.496, 16.000, 17.000, 17.000, 21.000, 1.000, 26.000, 0, 0.0000, 7.921),
  ('prd34-r7-block-stub-20261218-20261228b-c8', 'STUB-pay', '2026-12-28 11:36:00.000', 52, 15.058, 16.000, 19.000, 20.000, 21.000, 2.000, 21.000, 0, 0.0000, 6.090),
  ('prd34-r7-block-stub-20261218-20261228b-c8', 'STUB-pay', '2026-12-28 11:37:00.000', 400, 14.492, 16.000, 17.000, 17.000, 20.000, 1.000, 21.000, 0, 0.0000, 7.937),
  ('prd34-r7-block-stub-20261218-20261228b-c8', 'STUB-realname', '2026-12-28 11:36:00.000', 52, 15.673, 16.000, 17.000, 21.000, 91.000, 2.000, 91.000, 0, 0.0000, 6.035),
  ('prd34-r7-block-stub-20261218-20261228b-c8', 'STUB-realname', '2026-12-28 11:37:00.000', 401, 15.050, 16.000, 17.000, 17.000, 19.000, 1.000, 21.000, 0, 0.0000, 7.924)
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
