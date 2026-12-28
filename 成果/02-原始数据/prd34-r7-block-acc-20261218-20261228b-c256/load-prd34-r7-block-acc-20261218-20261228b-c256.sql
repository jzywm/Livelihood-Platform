-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-acc-20261218-20261228b-c256.jtl
-- run_id：prd34-r7-block-acc-20261218-20261228b-c256
-- 场景：PRD34-block-acc-c256；并发：256；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：28480；label 数：3；分钟桶行数（perf_metric）：6
-- 轮次时间（UTC）：2026-12-28 10:10:33.258 ~ 2026-12-28 10:11:33.220；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T10:11:51.156Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-acc-20261218-20261228b-c256', 'PRD34-block-acc-c256', '2026-12-28 10:10:33.258', '2026-12-28 10:11:33.220', 256, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-acc-20261218-20261228b-c256', 'ACC-captcha', '2026-12-28 10:10:00.000', 3717, 300.151, 153.000, 1045.000, 1273.000, 1469.000, 16.000, 1879.000, 0, 0.0000, 138.462),
  ('prd34-r7-block-acc-20261218-20261228b-c256', 'ACC-captcha', '2026-12-28 10:11:00.000', 5886, 165.415, 125.000, 342.000, 449.000, 626.000, 18.000, 872.000, 0, 0.0000, 177.615),
  ('prd34-r7-block-acc-20261218-20261228b-c256', 'MYSQL-select-1', '2026-12-28 10:10:00.000', 3669, 720.729, 755.000, 1131.000, 1400.000, 2216.000, 4.000, 3996.000, 0, 0.0000, 133.137),
  ('prd34-r7-block-acc-20261218-20261228b-c256', 'MYSQL-select-1', '2026-12-28 10:11:00.000', 5826, 738.132, 737.000, 1105.000, 1354.000, 1979.000, 4.000, 2936.000, 0, 0.0000, 175.392),
  ('prd34-r7-block-acc-20261218-20261228b-c256', 'REDIS-ping', '2026-12-28 10:10:00.000', 3497, 259.220, 84.000, 257.000, 1532.000, 3803.000, 7.000, 4197.000, 0, 0.0000, 136.341),
  ('prd34-r7-block-acc-20261218-20261228b-c256', 'REDIS-ping', '2026-12-28 10:11:00.000', 5885, 70.403, 54.000, 162.000, 207.000, 316.000, 2.000, 550.000, 1637, 27.8165, 178.333)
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
