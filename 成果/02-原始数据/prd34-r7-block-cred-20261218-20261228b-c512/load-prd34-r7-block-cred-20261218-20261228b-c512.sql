-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-cred-20261218-20261228b-c512.jtl
-- run_id：prd34-r7-block-cred-20261218-20261228b-c512
-- 场景：PRD34-block-cred-c512；并发：512；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：66276；label 数：3；分钟桶行数（perf_metric）：6
-- 轮次时间（UTC）：2026-12-28 10:26:45.080 ~ 2026-12-28 10:27:45.165；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T10:28:04.408Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-cred-20261218-20261228b-c512', 'PRD34-block-cred-c512', '2026-12-28 10:26:45.080', '2026-12-28 10:27:45.165', 512, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-cred-20261218-20261228b-c512', 'CRED-merchants', '2026-12-28 10:26:00.000', 3002, 249.535, 32.000, 901.000, 1481.000, 2123.000, 6.000, 2587.000, 0, 0.0000, 200.843),
  ('prd34-r7-block-cred-20261218-20261228b-c512', 'CRED-merchants', '2026-12-28 10:27:00.000', 19266, 21.472, 17.000, 39.000, 49.000, 78.000, 4.000, 221.000, 0, 0.0000, 428.963),
  ('prd34-r7-block-cred-20261218-20261228b-c512', 'MYSQL-select-1', '2026-12-28 10:26:00.000', 2972, 996.073, 1100.000, 1585.000, 2401.000, 2927.000, 3.000, 4599.000, 0, 0.0000, 164.009),
  ('prd34-r7-block-cred-20261218-20261228b-c512', 'MYSQL-select-1', '2026-12-28 10:27:00.000', 19221, 677.388, 654.000, 1008.000, 1305.000, 1806.000, 3.000, 3463.000, 0, 0.0000, 425.629),
  ('prd34-r7-block-cred-20261218-20261228b-c512', 'REDIS-ping', '2026-12-28 10:26:00.000', 2544, 737.429, 43.000, 3862.000, 4423.000, 5025.000, 8.000, 5176.000, 0, 0.0000, 191.235),
  ('prd34-r7-block-cred-20261218-20261228b-c512', 'REDIS-ping', '2026-12-28 10:27:00.000', 19271, 15.442, 11.000, 34.000, 43.000, 71.000, 1.000, 221.000, 13717, 71.1795, 429.227)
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
