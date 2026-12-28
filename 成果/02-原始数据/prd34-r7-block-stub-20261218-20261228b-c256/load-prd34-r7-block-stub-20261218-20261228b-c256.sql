-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-stub-20261218-20261228b-c256.jtl
-- run_id：prd34-r7-block-stub-20261218-20261228b-c256
-- 场景：PRD34-block-stub-c256；并发：256；目标环境：local；结论：BLOCK_LIMIT_LOAD
-- 样本数：77102；label 数：6；分钟桶行数（perf_metric）：12
-- 轮次时间（UTC）：2026-12-28 11:43:52.038 ~ 2026-12-28 11:44:51.759；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T11:45:12.025Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-stub-20261218-20261228b-c256', 'PRD34-block-stub-c256', '2026-12-28 11:43:52.038', '2026-12-28 11:44:51.759', 256, 60, 'local', 'BLOCK_LIMIT_LOAD')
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
  ('prd34-r7-block-stub-20261218-20261228b-c256', 'MYSQL-select-1', '2026-12-28 11:43:00.000', 512, 455.566, 266.000, 1064.000, 1208.000, 1454.000, 4.000, 1772.000, 0, 0.0000, 61.963),
  ('prd34-r7-block-stub-20261218-20261228b-c256', 'MYSQL-select-1', '2026-12-28 11:44:00.000', 12258, 83.667, 15.000, 233.000, 415.000, 860.000, 2.000, 2282.000, 0, 0.0000, 238.237),
  ('prd34-r7-block-stub-20261218-20261228b-c256', 'REDIS-ping', '2026-12-28 11:43:00.000', 354, 2281.198, 2401.000, 4288.000, 4392.000, 4726.000, 53.000, 4780.000, 0, 0.0000, 58.454),
  ('prd34-r7-block-stub-20261218-20261228b-c256', 'REDIS-ping', '2026-12-28 11:44:00.000', 12378, 27.787, 15.000, 68.000, 101.000, 173.000, 1.000, 240.000, 5222, 42.1878, 239.276),
  ('prd34-r7-block-stub-20261218-20261228b-c256', 'STUB-llm', '2026-12-28 11:43:00.000', 513, 30.037, 18.000, 74.000, 87.000, 138.000, 2.000, 179.000, 0, 0.0000, 69.503),
  ('prd34-r7-block-stub-20261218-20261228b-c256', 'STUB-llm', '2026-12-28 11:44:00.000', 12370, 8.454, 7.000, 16.000, 18.000, 21.000, 1.000, 34.000, 0, 0.0000, 239.131),
  ('prd34-r7-block-stub-20261218-20261228b-c256', 'STUB-oss', '2026-12-28 11:43:00.000', 512, 11.385, 10.000, 20.000, 22.000, 31.000, 1.000, 58.000, 0, 0.0000, 73.914),
  ('prd34-r7-block-stub-20261218-20261228b-c256', 'STUB-oss', '2026-12-28 11:44:00.000', 12311, 8.253, 7.000, 15.000, 17.000, 21.000, 1.000, 74.000, 0, 0.0000, 238.581),
  ('prd34-r7-block-stub-20261218-20261228b-c256', 'STUB-pay', '2026-12-28 11:43:00.000', 536, 29.793, 18.000, 72.000, 104.000, 152.000, 1.000, 160.000, 0, 0.0000, 70.452),
  ('prd34-r7-block-stub-20261218-20261228b-c256', 'STUB-pay', '2026-12-28 11:44:00.000', 12395, 8.642, 8.000, 16.000, 18.000, 21.000, 1.000, 46.000, 0, 0.0000, 239.600),
  ('prd34-r7-block-stub-20261218-20261228b-c256', 'STUB-realname', '2026-12-28 11:43:00.000', 575, 17.212, 9.000, 21.000, 36.000, 200.000, 1.000, 200.000, 0, 0.0000, 72.601),
  ('prd34-r7-block-stub-20261218-20261228b-c256', 'STUB-realname', '2026-12-28 11:44:00.000', 12388, 8.075, 7.000, 15.000, 16.000, 20.000, 1.000, 31.000, 0, 0.0000, 239.924)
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
