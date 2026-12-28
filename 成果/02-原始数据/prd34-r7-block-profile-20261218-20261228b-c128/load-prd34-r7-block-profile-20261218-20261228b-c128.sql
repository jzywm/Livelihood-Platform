-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-profile-20261218-20261228b-c128.jtl
-- run_id：prd34-r7-block-profile-20261218-20261228b-c128
-- 场景：PRD34-block-profile-c128；并发：128；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：43807；label 数：3；分钟桶行数（perf_metric）：6
-- 轮次时间（UTC）：2026-12-28 10:49:21.387 ~ 2026-12-28 10:50:21.043；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T10:50:35.793Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-profile-20261218-20261228b-c128', 'PRD34-block-profile-c128', '2026-12-28 10:49:21.387', '2026-12-28 10:50:21.043', 128, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-profile-20261218-20261228b-c128', 'MYSQL-select-1', '2026-12-28 10:49:00.000', 9060, 17.045, 10.000, 30.000, 51.000, 114.000, 2.000, 713.000, 0, 0.0000, 236.925),
  ('prd34-r7-block-profile-20261218-20261228b-c128', 'MYSQL-select-1', '2026-12-28 10:50:00.000', 5547, 9.469, 8.000, 17.000, 21.000, 33.000, 2.000, 65.000, 0, 0.0000, 263.741),
  ('prd34-r7-block-profile-20261218-20261228b-c128', 'PROFILE-health', '2026-12-28 10:49:00.000', 9120, 2.025, 1.000, 3.000, 5.000, 9.000, 0.000, 208.000, 0, 0.0000, 236.257),
  ('prd34-r7-block-profile-20261218-20261228b-c128', 'PROFILE-health', '2026-12-28 10:50:00.000', 5518, 1.488, 1.000, 3.000, 4.000, 8.000, 0.000, 17.000, 8, 0.1450, 262.262),
  ('prd34-r7-block-profile-20261218-20261228b-c128', 'REDIS-ping', '2026-12-28 10:49:00.000', 9027, 32.972, 13.000, 32.000, 43.000, 149.000, 2.000, 2469.000, 3109, 34.4411, 241.325),
  ('prd34-r7-block-profile-20261218-20261228b-c128', 'REDIS-ping', '2026-12-28 10:50:00.000', 5535, 12.178, 10.000, 22.000, 27.000, 41.000, 2.000, 110.000, 2757, 49.8103, 263.208)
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
