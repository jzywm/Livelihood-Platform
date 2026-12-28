-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-trade-20261218-20261228b-c64.jtl
-- run_id：prd34-r7-block-trade-20261218-20261228b-c64
-- 场景：PRD34-block-trade-c64；并发：64；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：22241；label 数：3；分钟桶行数（perf_metric）：6
-- 轮次时间（UTC）：2026-12-28 10:56:54.704 ~ 2026-12-28 10:57:54.329；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T10:58:22.889Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-trade-20261218-20261228b-c64', 'PRD34-block-trade-c64', '2026-12-28 10:56:54.704', '2026-12-28 10:57:54.329', 64, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-trade-20261218-20261228b-c64', 'MYSQL-select-1', '2026-12-28 10:56:00.000', 281, 32.278, 8.000, 20.000, 30.000, 679.000, 4.000, 679.000, 0, 0.0000, 56.010),
  ('prd34-r7-block-trade-20261218-20261228b-c64', 'MYSQL-select-1', '2026-12-28 10:57:00.000', 7136, 7.922, 7.000, 12.000, 16.000, 29.000, 2.000, 64.000, 0, 0.0000, 131.425),
  ('prd34-r7-block-trade-20261218-20261228b-c64', 'REDIS-ping', '2026-12-28 10:56:00.000', 246, 276.650, 25.000, 1400.000, 2221.000, 2257.000, 7.000, 2269.000, 0, 0.0000, 58.516),
  ('prd34-r7-block-trade-20261218-20261228b-c64', 'REDIS-ping', '2026-12-28 10:57:00.000', 7148, 13.685, 11.000, 21.000, 27.000, 44.000, 5.000, 64.000, 0, 0.0000, 131.610),
  ('prd34-r7-block-trade-20261218-20261228b-c64', 'TRADE-health', '2026-12-28 10:56:00.000', 290, 4.466, 2.000, 5.000, 7.000, 109.000, 0.000, 109.000, 0, 0.0000, 54.779),
  ('prd34-r7-block-trade-20261218-20261228b-c64', 'TRADE-health', '2026-12-28 10:57:00.000', 7140, 1.583, 1.000, 3.000, 3.000, 6.000, 0.000, 26.000, 0, 0.0000, 131.829)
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
