-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-trade-20261218-20261228b-c128.jtl
-- run_id：prd34-r7-block-trade-20261218-20261228b-c128
-- 场景：PRD34-block-trade-c128；并发：128；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：42497；label 数：3；分钟桶行数（perf_metric）：6
-- 轮次时间（UTC）：2026-12-28 10:58:32.430 ~ 2026-12-28 10:59:32.089；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T10:59:48.254Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-trade-20261218-20261228b-c128', 'PRD34-block-trade-c128', '2026-12-28 10:58:32.430', '2026-12-28 10:59:32.089', 128, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-trade-20261218-20261228b-c128', 'MYSQL-select-1', '2026-12-28 10:58:00.000', 5927, 29.513, 12.000, 67.000, 106.000, 226.000, 2.000, 853.000, 0, 0.0000, 215.692),
  ('prd34-r7-block-trade-20261218-20261228b-c128', 'MYSQL-select-1', '2026-12-28 10:59:00.000', 8238, 15.300, 9.000, 29.000, 51.000, 99.000, 2.000, 175.000, 0, 0.0000, 257.140),
  ('prd34-r7-block-trade-20261218-20261228b-c128', 'REDIS-ping', '2026-12-28 10:58:00.000', 5864, 58.304, 20.000, 58.000, 92.000, 1696.000, 6.000, 2793.000, 0, 0.0000, 222.071),
  ('prd34-r7-block-trade-20261218-20261228b-c128', 'REDIS-ping', '2026-12-28 10:59:00.000', 8259, 15.932, 13.000, 31.000, 41.000, 63.000, 2.000, 187.000, 3694, 44.7270, 257.474),
  ('prd34-r7-block-trade-20261218-20261228b-c128', 'TRADE-health', '2026-12-28 10:58:00.000', 5947, 2.452, 2.000, 4.000, 6.000, 14.000, 0.000, 106.000, 0, 0.0000, 215.612),
  ('prd34-r7-block-trade-20261218-20261228b-c128', 'TRADE-health', '2026-12-28 10:59:00.000', 8262, 1.724, 1.000, 3.000, 4.000, 8.000, 0.000, 22.000, 6, 0.0726, 257.793)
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
