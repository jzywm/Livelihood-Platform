-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-delivery-20261218-20261228b-c128.jtl
-- run_id：prd34-r7-block-delivery-20261218-20261228b-c128
-- 场景：PRD34-block-delivery-c128；并发：128；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：43644；label 数：3；分钟桶行数（perf_metric）：6
-- 轮次时间（UTC）：2026-12-28 11:07:31.926 ~ 2026-12-28 11:08:31.602；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T11:08:46.282Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-delivery-20261218-20261228b-c128', 'PRD34-block-delivery-c128', '2026-12-28 11:07:31.926', '2026-12-28 11:08:31.602', 128, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-delivery-20261218-20261228b-c128', 'DELIVERY-health', '2026-12-28 11:07:00.000', 6340, 2.186, 2.000, 4.000, 5.000, 11.000, 0.000, 134.000, 0, 0.0000, 225.856),
  ('prd34-r7-block-delivery-20261218-20261228b-c128', 'DELIVERY-health', '2026-12-28 11:08:00.000', 8244, 1.461, 1.000, 3.000, 4.000, 7.000, 0.000, 21.000, 3, 0.0364, 261.250),
  ('prd34-r7-block-delivery-20261218-20261228b-c128', 'MYSQL-select-1', '2026-12-28 11:07:00.000', 6277, 20.176, 9.000, 44.000, 68.000, 148.000, 2.000, 710.000, 0, 0.0000, 225.921),
  ('prd34-r7-block-delivery-20261218-20261228b-c128', 'MYSQL-select-1', '2026-12-28 11:08:00.000', 8274, 12.766, 8.000, 23.000, 35.000, 95.000, 2.000, 400.000, 0, 0.0000, 261.860),
  ('prd34-r7-block-delivery-20261218-20261228b-c128', 'REDIS-ping', '2026-12-28 11:07:00.000', 6238, 44.086, 15.000, 41.000, 54.000, 1149.000, 2.000, 2517.000, 399, 6.3963, 231.457),
  ('prd34-r7-block-delivery-20261218-20261228b-c128', 'REDIS-ping', '2026-12-28 11:08:00.000', 8271, 10.729, 9.000, 20.000, 26.000, 38.000, 1.000, 94.000, 5485, 66.3160, 261.881)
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
