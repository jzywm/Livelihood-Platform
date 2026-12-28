-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-acc-20261218-20261228b-c4.jtl
-- run_id：prd34-r7-block-acc-20261218-20261228b-c4
-- 场景：PRD34-block-acc-c4；并发：4；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：1314；label 数：3；分钟桶行数（perf_metric）：6
-- 轮次时间（UTC）：2026-12-28 10:02:08.835 ~ 2026-12-28 10:03:08.485；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T10:03:22.848Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-acc-20261218-20261228b-c4', 'PRD34-block-acc-c4', '2026-12-28 10:02:08.835', '2026-12-28 10:03:08.485', 4, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-acc-20261218-20261228b-c4', 'ACC-captcha', '2026-12-28 10:02:00.000', 374, 27.503, 26.000, 34.000, 39.000, 52.000, 19.000, 197.000, 0, 0.0000, 7.332),
  ('prd34-r7-block-acc-20261218-20261228b-c4', 'ACC-captcha', '2026-12-28 10:03:00.000', 65, 22.477, 22.000, 26.000, 26.000, 33.000, 18.000, 33.000, 0, 0.0000, 7.864),
  ('prd34-r7-block-acc-20261218-20261228b-c4', 'MYSQL-select-1', '2026-12-28 10:02:00.000', 374, 8.872, 7.000, 9.000, 10.000, 16.000, 4.000, 685.000, 0, 0.0000, 7.361),
  ('prd34-r7-block-acc-20261218-20261228b-c4', 'MYSQL-select-1', '2026-12-28 10:03:00.000', 64, 6.641, 6.000, 7.000, 10.000, 22.000, 5.000, 22.000, 0, 0.0000, 8.035),
  ('prd34-r7-block-acc-20261218-20261228b-c4', 'REDIS-ping', '2026-12-28 10:02:00.000', 370, 22.716, 12.000, 17.000, 20.000, 29.000, 7.000, 1836.000, 0, 0.0000, 7.456),
  ('prd34-r7-block-acc-20261218-20261228b-c4', 'REDIS-ping', '2026-12-28 10:03:00.000', 67, 10.910, 10.000, 14.000, 16.000, 16.000, 7.000, 16.000, 0, 0.0000, 7.909)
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
