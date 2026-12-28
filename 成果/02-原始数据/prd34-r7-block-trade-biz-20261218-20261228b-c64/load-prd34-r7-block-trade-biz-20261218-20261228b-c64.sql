-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-trade-biz-20261218-20261228b-c64.jtl
-- run_id：prd34-r7-block-trade-biz-20261218-20261228b-c64
-- 场景：PRD34-block-trade-biz-c64；并发：64；目标环境：local；结论：BLOCK_LIMIT_LOAD_BUSINESS_READ
-- 样本数：19297；label 数：4；分钟桶行数（perf_metric）：8
-- 轮次时间（UTC）：2026-12-28 11:51:40.201 ~ 2026-12-28 11:52:39.866；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T11:52:53.718Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-trade-biz-20261218-20261228b-c64', 'PRD34-block-trade-biz-c64', '2026-12-28 11:51:40.201', '2026-12-28 11:52:39.866', 64, 60, 'local', 'BLOCK_LIMIT_LOAD_BUSINESS_READ')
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
  ('prd34-r7-block-trade-biz-20261218-20261228b-c64', 'MYSQL-select-1', '2026-12-28 11:51:00.000', 1342, 17.825, 9.000, 20.000, 28.000, 136.000, 3.000, 771.000, 0, 0.0000, 69.476),
  ('prd34-r7-block-trade-biz-20261218-20261228b-c64', 'MYSQL-select-1', '2026-12-28 11:52:00.000', 3473, 9.194, 8.000, 16.000, 20.000, 29.000, 2.000, 61.000, 0, 0.0000, 87.198),
  ('prd34-r7-block-trade-biz-20261218-20261228b-c64', 'REDIS-ping', '2026-12-28 11:51:00.000', 1322, 85.149, 19.000, 43.000, 69.000, 2602.000, 6.000, 2664.000, 0, 0.0000, 71.848),
  ('prd34-r7-block-trade-biz-20261218-20261228b-c64', 'REDIS-ping', '2026-12-28 11:52:00.000', 3471, 17.438, 15.000, 28.000, 35.000, 50.000, 5.000, 80.000, 0, 0.0000, 87.286),
  ('prd34-r7-block-trade-biz-20261218-20261228b-c64', 'TRADE-events', '2026-12-28 11:51:00.000', 1364, 123.098, 97.000, 232.000, 297.000, 409.000, 32.000, 521.000, 0, 0.0000, 69.556),
  ('prd34-r7-block-trade-biz-20261218-20261228b-c64', 'TRADE-events', '2026-12-28 11:52:00.000', 3474, 93.584, 77.000, 159.000, 201.000, 318.000, 32.000, 566.000, 0, 0.0000, 87.183),
  ('prd34-r7-block-trade-biz-20261218-20261228b-c64', 'TRADE-health', '2026-12-28 11:51:00.000', 1378, 2.587, 2.000, 4.000, 5.000, 12.000, 0.000, 112.000, 0, 0.0000, 69.607),
  ('prd34-r7-block-trade-biz-20261218-20261228b-c64', 'TRADE-health', '2026-12-28 11:52:00.000', 3473, 1.663, 1.000, 3.000, 4.000, 7.000, 0.000, 12.000, 0, 0.0000, 87.338)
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
