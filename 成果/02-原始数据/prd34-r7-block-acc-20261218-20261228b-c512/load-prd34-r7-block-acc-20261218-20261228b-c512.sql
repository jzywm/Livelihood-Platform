-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-acc-20261218-20261228b-c512.jtl
-- run_id：prd34-r7-block-acc-20261218-20261228b-c512
-- 场景：PRD34-block-acc-c512；并发：512；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：30336；label 数：3；分钟桶行数（perf_metric）：6
-- 轮次时间（UTC）：2026-12-28 10:12:00.796 ~ 2026-12-28 10:13:01.145；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T10:13:16.369Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-acc-20261218-20261228b-c512', 'PRD34-block-acc-c512', '2026-12-28 10:12:00.796', '2026-12-28 10:13:01.145', 512, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-acc-20261218-20261228b-c512', 'ACC-captcha', '2026-12-28 10:12:00.000', 10180, 241.038, 147.000, 455.000, 872.000, 1754.000, 16.000, 2214.000, 0, 0.0000, 171.933),
  ('prd34-r7-block-acc-20261218-20261228b-c512', 'ACC-captcha', '2026-12-28 10:13:00.000', 123, 300.878, 336.000, 474.000, 482.000, 495.000, 43.000, 498.000, 0, 0.0000, 123.000),
  ('prd34-r7-block-acc-20261218-20261228b-c512', 'MYSQL-select-1', '2026-12-28 10:12:00.000', 10126, 1895.263, 1922.000, 2478.000, 3592.000, 4715.000, 3.000, 5183.000, 48, 0.4740, 168.953),
  ('prd34-r7-block-acc-20261218-20261228b-c512', 'MYSQL-select-1', '2026-12-28 10:13:00.000', 66, 921.530, 1030.000, 1047.000, 1048.000, 1051.000, 33.000, 1051.000, 0, 0.0000, 58.771),
  ('prd34-r7-block-acc-20261218-20261228b-c512', 'REDIS-ping', '2026-12-28 10:12:00.000', 9769, 327.234, 78.000, 239.000, 2618.000, 5385.000, 1.000, 6280.000, 1153, 11.8026, 170.319),
  ('prd34-r7-block-acc-20261218-20261228b-c512', 'REDIS-ping', '2026-12-28 10:13:00.000', 72, 131.319, 150.000, 228.000, 235.000, 242.000, 14.000, 242.000, 0, 0.0000, 72.000)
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
