-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-cred-20261218-20261228b-c2048.jtl
-- run_id：prd34-r7-block-cred-20261218-20261228b-c2048
-- 场景：PRD34-block-cred-c2048；并发：2048；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：68965；label 数：3；分钟桶行数（perf_metric）：6
-- 轮次时间（UTC）：2026-12-28 10:29:43.686 ~ 2026-12-28 10:30:46.803；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T10:31:06.462Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-cred-20261218-20261228b-c2048', 'PRD34-block-cred-c2048', '2026-12-28 10:29:43.686', '2026-12-28 10:30:46.803', 2048, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-cred-20261218-20261228b-c2048', 'CRED-merchants', '2026-12-28 10:29:00.000', 4626, 2699.763, 2718.000, 4850.000, 5004.000, 5017.000, 244.000, 5031.000, 386, 8.3441, 221.054),
  ('prd34-r7-block-cred-20261218-20261228b-c2048', 'CRED-merchants', '2026-12-28 10:30:00.000', 19048, 129.812, 23.000, 105.000, 585.000, 2687.000, 4.000, 5006.000, 5, 0.0262, 413.108),
  ('prd34-r7-block-cred-20261218-20261228b-c2048', 'MYSQL-select-1', '2026-12-28 10:29:00.000', 3228, 2702.708, 2819.000, 4731.000, 5007.000, 5652.000, 5.000, 6456.000, 103, 3.1908, 160.917),
  ('prd34-r7-block-cred-20261218-20261228b-c2048', 'MYSQL-select-1', '2026-12-28 10:30:00.000', 20345, 3816.030, 4075.000, 5001.000, 5006.000, 5024.000, 3.000, 5156.000, 2020, 9.9287, 434.834),
  ('prd34-r7-block-cred-20261218-20261228b-c2048', 'REDIS-ping', '2026-12-28 10:29:00.000', 2618, 4083.212, 4639.000, 7292.000, 7827.000, 8452.000, 1.000, 9263.000, 942, 35.9817, 211.248),
  ('prd34-r7-block-cred-20261218-20261228b-c2048', 'REDIS-ping', '2026-12-28 10:30:00.000', 19100, 20.129, 13.000, 42.000, 57.000, 155.000, 1.000, 273.000, 12677, 66.3717, 414.074)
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
