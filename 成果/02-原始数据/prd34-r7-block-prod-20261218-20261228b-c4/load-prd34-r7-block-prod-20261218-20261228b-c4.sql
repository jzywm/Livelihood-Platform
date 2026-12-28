-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-prod-20261218-20261228b-c4.jtl
-- run_id：prd34-r7-block-prod-20261218-20261228b-c4
-- 场景：PRD34-block-prod-c4；并发：4；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：1278；label 数：3；分钟桶行数（perf_metric）：6
-- 轮次时间（UTC）：2026-12-28 10:32:06.699 ~ 2026-12-28 10:33:06.292；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T10:33:20.298Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-prod-20261218-20261228b-c4', 'PRD34-block-prod-c4', '2026-12-28 10:32:06.699', '2026-12-28 10:33:06.292', 4, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-prod-20261218-20261228b-c4', 'MYSQL-select-1', '2026-12-28 10:32:00.000', 378, 8.489, 6.000, 8.000, 9.000, 12.000, 4.000, 725.000, 0, 0.0000, 7.187),
  ('prd34-r7-block-prod-20261218-20261228b-c4', 'MYSQL-select-1', '2026-12-28 10:33:00.000', 48, 6.271, 6.000, 7.000, 8.000, 10.000, 5.000, 10.000, 0, 0.0000, 7.865),
  ('prd34-r7-block-prod-20261218-20261228b-c4', 'PROD-items', '2026-12-28 10:32:00.000', 379, 44.602, 42.000, 52.000, 59.000, 118.000, 27.000, 297.000, 0, 0.0000, 7.129),
  ('prd34-r7-block-prod-20261218-20261228b-c4', 'PROD-items', '2026-12-28 10:33:00.000', 48, 38.458, 38.000, 44.000, 44.000, 46.000, 30.000, 46.000, 0, 0.0000, 7.799),
  ('prd34-r7-block-prod-20261218-20261228b-c4', 'REDIS-ping', '2026-12-28 10:32:00.000', 378, 21.074, 11.000, 15.000, 17.000, 28.000, 7.000, 1679.000, 0, 0.0000, 7.287),
  ('prd34-r7-block-prod-20261218-20261228b-c4', 'REDIS-ping', '2026-12-28 10:33:00.000', 47, 11.191, 12.000, 14.000, 15.000, 15.000, 7.000, 15.000, 0, 0.0000, 7.714)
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
