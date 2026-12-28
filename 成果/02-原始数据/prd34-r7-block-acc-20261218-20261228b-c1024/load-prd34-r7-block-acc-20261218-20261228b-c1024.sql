-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-acc-20261218-20261228b-c1024.jtl
-- run_id：prd34-r7-block-acc-20261218-20261228b-c1024
-- 场景：PRD34-block-acc-c1024；并发：1024；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：31056；label 数：3；分钟桶行数（perf_metric）：6
-- 轮次时间（UTC）：2026-12-28 10:13:25.487 ~ 2026-12-28 10:14:26.480；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T10:14:43.980Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-acc-20261218-20261228b-c1024', 'PRD34-block-acc-c1024', '2026-12-28 10:13:25.487', '2026-12-28 10:14:26.480', 1024, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-acc-20261218-20261228b-c1024', 'ACC-captcha', '2026-12-28 10:13:00.000', 5851, 1083.915, 442.000, 3679.000, 4091.000, 4477.000, 20.000, 5019.000, 7, 0.1196, 167.497),
  ('prd34-r7-block-acc-20261218-20261228b-c1024', 'ACC-captcha', '2026-12-28 10:14:00.000', 4845, 260.021, 200.000, 530.000, 731.000, 991.000, 23.000, 1245.000, 0, 0.0000, 190.134),
  ('prd34-r7-block-acc-20261218-20261228b-c1024', 'MYSQL-select-1', '2026-12-28 10:13:00.000', 5710, 3793.443, 4287.000, 5014.000, 5054.000, 5640.000, 4.000, 6562.000, 574, 10.0525, 146.373),
  ('prd34-r7-block-acc-20261218-20261228b-c1024', 'MYSQL-select-1', '2026-12-28 10:14:00.000', 4899, 4189.718, 4897.000, 5053.000, 5080.000, 5150.000, 4.000, 5224.000, 1184, 24.1682, 185.015),
  ('prd34-r7-block-acc-20261218-20261228b-c1024', 'REDIS-ping', '2026-12-28 10:13:00.000', 4863, 905.907, 134.000, 3784.000, 4867.000, 6869.000, 1.000, 8017.000, 1377, 28.3159, 156.336),
  ('prd34-r7-block-acc-20261218-20261228b-c1024', 'REDIS-ping', '2026-12-28 10:14:00.000', 4888, 90.359, 67.000, 209.000, 294.000, 381.000, 1.000, 468.000, 1642, 33.5925, 192.078)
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
