-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-gateway-20261218-20261228b-c128.jtl
-- run_id：prd34-r7-block-gateway-20261218-20261228b-c128
-- 场景：PRD34-block-gateway-c128；并发：128；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：38246；label 数：4；分钟桶行数（perf_metric）：8
-- 轮次时间（UTC）：2026-12-28 11:16:54.954 ~ 2026-12-28 11:17:54.657；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T11:18:09.204Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-gateway-20261218-20261228b-c128', 'PRD34-block-gateway-c128', '2026-12-28 11:16:54.954', '2026-12-28 11:17:54.657', 128, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-gateway-20261218-20261228b-c128', 'GATEWAY-acc-captcha', '2026-12-28 11:16:00.000', 222, 50.959, 25.000, 217.000, 244.000, 265.000, 1.000, 325.000, 62, 27.9279, 46.298),
  ('prd34-r7-block-gateway-20261218-20261228b-c128', 'GATEWAY-acc-captcha', '2026-12-28 11:17:00.000', 9353, 52.268, 45.000, 89.000, 110.000, 167.000, 1.000, 379.000, 329, 3.5202, 171.250),
  ('prd34-r7-block-gateway-20261218-20261228b-c128', 'GATEWAY-health', '2026-12-28 11:16:00.000', 238, 46.559, 23.000, 117.000, 120.000, 131.000, 8.000, 172.000, 0, 0.0000, 48.091),
  ('prd34-r7-block-gateway-20261218-20261228b-c128', 'GATEWAY-health', '2026-12-28 11:17:00.000', 9368, 19.179, 15.000, 35.000, 43.000, 63.000, 4.000, 199.000, 0, 0.0000, 171.569),
  ('prd34-r7-block-gateway-20261218-20261228b-c128', 'MYSQL-select-1', '2026-12-28 11:16:00.000', 170, 136.988, 22.000, 653.000, 918.000, 951.000, 5.000, 959.000, 0, 0.0000, 36.426),
  ('prd34-r7-block-gateway-20261218-20261228b-c128', 'MYSQL-select-1', '2026-12-28 11:17:00.000', 9380, 27.688, 15.000, 62.000, 98.000, 196.000, 2.000, 429.000, 0, 0.0000, 171.719),
  ('prd34-r7-block-gateway-20261218-20261228b-c128', 'REDIS-ping', '2026-12-28 11:16:00.000', 119, 1738.176, 1883.000, 2927.000, 2952.000, 2987.000, 17.000, 2995.000, 0, 0.0000, 33.971),
  ('prd34-r7-block-gateway-20261218-20261228b-c128', 'REDIS-ping', '2026-12-28 11:17:00.000', 9396, 33.781, 27.000, 64.000, 77.000, 124.000, 6.000, 643.000, 0, 0.0000, 172.094)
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
