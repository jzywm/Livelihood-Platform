-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-profile-biz-20261218-20261228b-c4.jtl
-- run_id：prd34-r7-block-profile-biz-20261218-20261228b-c4
-- 场景：PRD34-block-profile-biz-c4；并发：4；目标环境：local；结论：BLOCK_LIMIT_LOAD_BUSINESS_READ
-- 样本数：1251；label 数：4；分钟桶行数（perf_metric）：8
-- 轮次时间（UTC）：2026-12-28 12:05:34.026 ~ 2026-12-28 12:06:33.711；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T12:06:48.494Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-profile-biz-20261218-20261228b-c4', 'PRD34-block-profile-biz-c4', '2026-12-28 12:05:34.026', '2026-12-28 12:06:33.711', 4, 60, 'local', 'BLOCK_LIMIT_LOAD_BUSINESS_READ')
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
  ('prd34-r7-block-profile-biz-20261218-20261228b-c4', 'MYSQL-select-1', '2026-12-28 12:05:00.000', 125, 12.000, 6.000, 8.000, 8.000, 10.000, 4.000, 711.000, 0, 0.0000, 4.932),
  ('prd34-r7-block-profile-biz-20261218-20261228b-c4', 'MYSQL-select-1', '2026-12-28 12:06:00.000', 186, 6.355, 6.000, 8.000, 9.000, 13.000, 4.000, 23.000, 0, 0.0000, 5.595),
  ('prd34-r7-block-profile-biz-20261218-20261228b-c4', 'PROFILE-health', '2026-12-28 12:05:00.000', 127, 4.921, 4.000, 6.000, 6.000, 8.000, 3.000, 86.000, 0, 0.0000, 4.916),
  ('prd34-r7-block-profile-biz-20261218-20261228b-c4', 'PROFILE-health', '2026-12-28 12:06:00.000', 188, 3.489, 3.000, 4.000, 5.000, 7.000, 2.000, 27.000, 0, 0.0000, 5.622),
  ('prd34-r7-block-profile-biz-20261218-20261228b-c4', 'PROFILE-me', '2026-12-28 12:05:00.000', 126, 85.143, 79.000, 101.000, 123.000, 207.000, 59.000, 212.000, 0, 0.0000, 4.910),
  ('prd34-r7-block-profile-biz-20261218-20261228b-c4', 'PROFILE-me', '2026-12-28 12:06:00.000', 188, 72.904, 70.000, 87.000, 96.000, 133.000, 55.000, 192.000, 0, 0.0000, 5.579),
  ('prd34-r7-block-profile-biz-20261218-20261228b-c4', 'REDIS-ping', '2026-12-28 12:05:00.000', 123, 46.455, 11.000, 14.000, 23.000, 1803.000, 7.000, 1965.000, 0, 0.0000, 5.080),
  ('prd34-r7-block-profile-biz-20261218-20261228b-c4', 'REDIS-ping', '2026-12-28 12:06:00.000', 188, 10.628, 10.000, 13.000, 15.000, 18.000, 7.000, 24.000, 0, 0.0000, 5.621)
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
