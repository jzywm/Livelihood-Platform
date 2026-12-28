-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-prod-20261218-20261228b-c128.jtl
-- run_id：prd34-r7-block-prod-20261218-20261228b-c128
-- 场景：PRD34-block-prod-c128；并发：128；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：26810；label 数：3；分钟桶行数（perf_metric）：6
-- 轮次时间（UTC）：2026-12-28 10:39:03.427 ~ 2026-12-28 10:40:03.150；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T10:40:17.558Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-prod-20261218-20261228b-c128', 'PRD34-block-prod-c128', '2026-12-28 10:39:03.427', '2026-12-28 10:40:03.150', 128, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-prod-20261218-20261228b-c128', 'MYSQL-select-1', '2026-12-28 10:39:00.000', 8307, 14.482, 10.000, 20.000, 25.000, 45.000, 2.000, 923.000, 0, 0.0000, 147.656),
  ('prd34-r7-block-prod-20261218-20261228b-c128', 'MYSQL-select-1', '2026-12-28 10:40:00.000', 625, 8.941, 8.000, 14.000, 17.000, 23.000, 2.000, 29.000, 0, 0.0000, 204.115),
  ('prd34-r7-block-prod-20261218-20261228b-c128', 'PROD-items', '2026-12-28 10:39:00.000', 8361, 314.768, 238.000, 640.000, 812.000, 1237.000, 27.000, 2794.000, 0, 0.0000, 147.424),
  ('prd34-r7-block-prod-20261218-20261228b-c128', 'PROD-items', '2026-12-28 10:40:00.000', 622, 142.664, 118.000, 257.000, 349.000, 522.000, 31.000, 810.000, 0, 0.0000, 198.342),
  ('prd34-r7-block-prod-20261218-20261228b-c128', 'REDIS-ping', '2026-12-28 10:39:00.000', 8269, 48.165, 20.000, 37.000, 47.000, 1086.000, 6.000, 3064.000, 0, 0.0000, 149.627),
  ('prd34-r7-block-prod-20261218-20261228b-c128', 'REDIS-ping', '2026-12-28 10:40:00.000', 626, 14.299, 13.000, 26.000, 29.000, 39.000, 2.000, 47.000, 202, 32.2684, 204.843)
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
