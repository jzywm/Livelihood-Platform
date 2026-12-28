-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-trade-20261218-20261228b-c4.jtl
-- run_id：prd34-r7-block-trade-20261218-20261228b-c4
-- 场景：PRD34-block-trade-c4；并发：4；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：1386；label 数：3；分钟桶行数（perf_metric）：6
-- 轮次时间（UTC）：2026-12-28 10:51:22.898 ~ 2026-12-28 10:52:22.378；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T10:52:36.132Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-trade-20261218-20261228b-c4', 'PRD34-block-trade-c4', '2026-12-28 10:51:22.898', '2026-12-28 10:52:22.378', 4, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-trade-20261218-20261228b-c4', 'MYSQL-select-1', '2026-12-28 10:51:00.000', 278, 9.205, 7.000, 8.000, 12.000, 16.000, 4.000, 653.000, 0, 0.0000, 7.634),
  ('prd34-r7-block-trade-20261218-20261228b-c4', 'MYSQL-select-1', '2026-12-28 10:52:00.000', 184, 6.739, 7.000, 8.000, 8.000, 12.000, 5.000, 12.000, 0, 0.0000, 8.283),
  ('prd34-r7-block-trade-20261218-20261228b-c4', 'REDIS-ping', '2026-12-28 10:51:00.000', 278, 23.658, 11.000, 15.000, 16.000, 203.000, 7.000, 1717.000, 0, 0.0000, 7.772),
  ('prd34-r7-block-trade-20261218-20261228b-c4', 'REDIS-ping', '2026-12-28 10:52:00.000', 184, 12.380, 13.000, 16.000, 16.000, 21.000, 7.000, 21.000, 0, 0.0000, 8.287),
  ('prd34-r7-block-trade-20261218-20261228b-c4', 'TRADE-health', '2026-12-28 10:51:00.000', 282, 4.582, 4.000, 5.000, 6.000, 9.000, 3.000, 103.000, 0, 0.0000, 7.619),
  ('prd34-r7-block-trade-20261218-20261228b-c4', 'TRADE-health', '2026-12-28 10:52:00.000', 180, 3.511, 3.000, 4.000, 5.000, 7.000, 2.000, 10.000, 0, 0.0000, 8.293)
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
