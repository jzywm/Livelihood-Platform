-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-profile-biz-20261218-20261228b-c16.jtl
-- run_id：prd34-r7-block-profile-biz-20261218-20261228b-c16
-- 场景：PRD34-block-profile-biz-c16；并发：16；目标环境：local；结论：BLOCK_LIMIT_LOAD_BUSINESS_READ
-- 样本数：4906；label 数：4；分钟桶行数（perf_metric）：8
-- 轮次时间（UTC）：2026-12-28 12:08:20.854 ~ 2026-12-28 12:09:20.512；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T12:09:34.040Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-profile-biz-20261218-20261228b-c16', 'PRD34-block-profile-biz-c16', '2026-12-28 12:08:20.854', '2026-12-28 12:09:20.512', 16, 60, 'local', 'BLOCK_LIMIT_LOAD_BUSINESS_READ')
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
  ('prd34-r7-block-profile-biz-20261218-20261228b-c16', 'MYSQL-select-1', '2026-12-28 12:08:00.000', 780, 11.095, 7.000, 13.000, 20.000, 57.000, 3.000, 654.000, 0, 0.0000, 20.191),
  ('prd34-r7-block-profile-biz-20261218-20261228b-c16', 'MYSQL-select-1', '2026-12-28 12:09:00.000', 443, 7.600, 6.000, 11.000, 15.000, 28.000, 4.000, 55.000, 0, 0.0000, 21.812),
  ('prd34-r7-block-profile-biz-20261218-20261228b-c16', 'PROFILE-health', '2026-12-28 12:08:00.000', 788, 2.911, 2.000, 4.000, 5.000, 13.000, 1.000, 84.000, 0, 0.0000, 20.129),
  ('prd34-r7-block-profile-biz-20261218-20261228b-c16', 'PROFILE-health', '2026-12-28 12:09:00.000', 446, 2.202, 2.000, 3.000, 4.000, 6.000, 1.000, 12.000, 0, 0.0000, 21.882),
  ('prd34-r7-block-profile-biz-20261218-20261228b-c16', 'PROFILE-me', '2026-12-28 12:08:00.000', 785, 99.927, 91.000, 144.000, 166.000, 240.000, 52.000, 378.000, 0, 0.0000, 20.116),
  ('prd34-r7-block-profile-biz-20261218-20261228b-c16', 'PROFILE-me', '2026-12-28 12:09:00.000', 442, 97.776, 87.000, 134.000, 170.000, 295.000, 52.000, 385.000, 0, 0.0000, 21.607),
  ('prd34-r7-block-profile-biz-20261218-20261228b-c16', 'REDIS-ping', '2026-12-28 12:08:00.000', 776, 31.372, 12.000, 28.000, 40.000, 662.000, 6.000, 1848.000, 0, 0.0000, 20.525),
  ('prd34-r7-block-profile-biz-20261218-20261228b-c16', 'REDIS-ping', '2026-12-28 12:09:00.000', 446, 14.303, 12.000, 22.000, 28.000, 61.000, 6.000, 120.000, 0, 0.0000, 21.918)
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
