-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-stub-20261218-20261228b-c128.jtl
-- run_id：prd34-r7-block-stub-20261218-20261228b-c128
-- 场景：PRD34-block-stub-c128；并发：128；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：43115；label 数：6；分钟桶行数（perf_metric）：12
-- 轮次时间（UTC）：2026-12-28 11:42:27.928 ~ 2026-12-28 11:43:27.635；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T11:43:42.896Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-stub-20261218-20261228b-c128', 'PRD34-block-stub-c128', '2026-12-28 11:42:27.928', '2026-12-28 11:43:27.635', 128, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-stub-20261218-20261228b-c128', 'MYSQL-select-1', '2026-12-28 11:42:00.000', 3548, 28.006, 10.000, 46.000, 83.000, 361.000, 3.000, 865.000, 0, 0.0000, 113.286),
  ('prd34-r7-block-stub-20261218-20261228b-c128', 'MYSQL-select-1', '2026-12-28 11:43:00.000', 3607, 8.793, 7.000, 15.000, 20.000, 38.000, 3.000, 116.000, 0, 0.0000, 130.565),
  ('prd34-r7-block-stub-20261218-20261228b-c128', 'REDIS-ping', '2026-12-28 11:42:00.000', 3520, 87.918, 22.000, 68.000, 112.000, 2786.000, 6.000, 3076.000, 0, 0.0000, 116.049),
  ('prd34-r7-block-stub-20261218-20261228b-c128', 'REDIS-ping', '2026-12-28 11:43:00.000', 3616, 15.255, 12.000, 26.000, 36.000, 52.000, 5.000, 96.000, 0, 0.0000, 130.958),
  ('prd34-r7-block-stub-20261218-20261228b-c128', 'STUB-llm', '2026-12-28 11:42:00.000', 3581, 9.673, 8.000, 17.000, 19.000, 22.000, 1.000, 32.000, 0, 0.0000, 113.402),
  ('prd34-r7-block-stub-20261218-20261228b-c128', 'STUB-llm', '2026-12-28 11:43:00.000', 3615, 9.495, 8.000, 17.000, 18.000, 20.000, 1.000, 26.000, 0, 0.0000, 131.030),
  ('prd34-r7-block-stub-20261218-20261228b-c128', 'STUB-oss', '2026-12-28 11:42:00.000', 3560, 9.637, 8.000, 18.000, 19.000, 21.000, 1.000, 32.000, 0, 0.0000, 113.091),
  ('prd34-r7-block-stub-20261218-20261228b-c128', 'STUB-oss', '2026-12-28 11:43:00.000', 3613, 9.519, 8.000, 17.000, 18.000, 20.000, 1.000, 27.000, 0, 0.0000, 130.925),
  ('prd34-r7-block-stub-20261218-20261228b-c128', 'STUB-pay', '2026-12-28 11:42:00.000', 3611, 10.017, 9.000, 18.000, 19.000, 23.000, 1.000, 37.000, 0, 0.0000, 113.539),
  ('prd34-r7-block-stub-20261218-20261228b-c128', 'STUB-pay', '2026-12-28 11:43:00.000', 3606, 9.940, 9.000, 17.000, 19.000, 21.000, 1.000, 24.000, 0, 0.0000, 130.496),
  ('prd34-r7-block-stub-20261218-20261228b-c128', 'STUB-realname', '2026-12-28 11:42:00.000', 3632, 9.631, 9.000, 16.000, 18.000, 22.000, 1.000, 111.000, 0, 0.0000, 113.242),
  ('prd34-r7-block-stub-20261218-20261228b-c128', 'STUB-realname', '2026-12-28 11:43:00.000', 3606, 9.659, 9.000, 16.000, 17.000, 20.000, 1.000, 29.000, 0, 0.0000, 130.614)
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
