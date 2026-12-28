-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-cred-20261218-20261228b-c128.jtl
-- run_id：prd34-r7-block-cred-20261218-20261228b-c128
-- 场景：PRD34-block-cred-c128；并发：128；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：42342；label 数：3；分钟桶行数（perf_metric）：6
-- 轮次时间（UTC）：2026-12-28 10:23:52.702 ~ 2026-12-28 10:24:52.410；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T10:25:07.798Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-cred-20261218-20261228b-c128', 'PRD34-block-cred-c128', '2026-12-28 10:23:52.702', '2026-12-28 10:24:52.410', 128, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-cred-20261218-20261228b-c128', 'CRED-merchants', '2026-12-28 10:23:00.000', 954, 29.997, 18.000, 67.000, 108.000, 143.000, 6.000, 155.000, 0, 0.0000, 130.757),
  ('prd34-r7-block-cred-20261218-20261228b-c128', 'CRED-merchants', '2026-12-28 10:24:00.000', 13201, 13.962, 11.000, 25.000, 33.000, 53.000, 4.000, 104.000, 2, 0.0152, 252.033),
  ('prd34-r7-block-cred-20261218-20261228b-c128', 'MYSQL-select-1', '2026-12-28 10:23:00.000', 916, 38.513, 17.000, 70.000, 115.000, 683.000, 4.000, 715.000, 0, 0.0000, 130.021),
  ('prd34-r7-block-cred-20261218-20261228b-c128', 'MYSQL-select-1', '2026-12-28 10:24:00.000', 13199, 15.767, 10.000, 33.000, 48.000, 89.000, 2.000, 169.000, 0, 0.0000, 251.880),
  ('prd34-r7-block-cred-20261218-20261228b-c128', 'REDIS-ping', '2026-12-28 10:23:00.000', 885, 189.759, 33.000, 106.000, 1747.000, 2433.000, 6.000, 2456.000, 0, 0.0000, 142.765),
  ('prd34-r7-block-cred-20261218-20261228b-c128', 'REDIS-ping', '2026-12-28 10:24:00.000', 13187, 16.712, 14.000, 32.000, 41.000, 63.000, 2.000, 115.000, 5202, 39.4479, 251.627)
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
