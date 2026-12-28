-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）
-- 源 JTL：prd34-r7-block-trade-biz-20261218-20261228b-c128.jtl
-- run_id：prd34-r7-block-trade-biz-20261218-20261228b-c128
-- 场景：PRD34-block-trade-biz-c128；并发：128；目标环境：local；结论：BLOCK_LIMIT_LOAD_BUSINESS_READ
-- 样本数：23677；label 数：4；分钟桶行数（perf_metric）：8
-- 轮次时间（UTC）：2026-12-28 11:53:03.027 ~ 2026-12-28 11:54:02.931；持续 60 秒
-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；
--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。
-- 生成时间（UTC）：2026-12-28T11:54:19.378Z
START TRANSACTION;

INSERT INTO perf_run (run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, target_env, conclusion)
VALUES ('prd34-r7-block-trade-biz-20261218-20261228b-c128', 'PRD34-block-trade-biz-c128', '2026-12-28 11:53:03.027', '2026-12-28 11:54:02.931', 128, 60, 'local', 'BLOCK_LIMIT_LOAD_BUSINESS_READ')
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
  ('prd34-r7-block-trade-biz-20261218-20261228b-c128', 'MYSQL-select-1', '2026-12-28 11:53:00.000', 5549, 15.405, 10.000, 20.000, 25.000, 48.000, 2.000, 918.000, 0, 0.0000, 98.209),
  ('prd34-r7-block-trade-biz-20261218-20261228b-c128', 'MYSQL-select-1', '2026-12-28 11:54:00.000', 338, 10.343, 9.000, 17.000, 21.000, 26.000, 3.000, 30.000, 0, 0.0000, 127.788),
  ('prd34-r7-block-trade-biz-20261218-20261228b-c128', 'REDIS-ping', '2026-12-28 11:53:00.000', 5522, 65.687, 20.000, 39.000, 52.000, 2314.000, 6.000, 3334.000, 0, 0.0000, 99.528),
  ('prd34-r7-block-trade-biz-20261218-20261228b-c128', 'REDIS-ping', '2026-12-28 11:54:00.000', 344, 18.436, 17.000, 29.000, 32.000, 37.000, 7.000, 44.000, 0, 0.0000, 127.313),
  ('prd34-r7-block-trade-biz-20261218-20261228b-c128', 'TRADE-events', '2026-12-28 11:53:00.000', 5615, 565.101, 447.000, 1116.000, 1395.000, 2062.000, 38.000, 4158.000, 0, 0.0000, 97.589),
  ('prd34-r7-block-trade-biz-20261218-20261228b-c128', 'TRADE-events', '2026-12-28 11:54:00.000', 341, 348.733, 302.000, 606.000, 746.000, 934.000, 104.000, 1247.000, 0, 0.0000, 116.462),
  ('prd34-r7-block-trade-biz-20261218-20261228b-c128', 'TRADE-health', '2026-12-28 11:53:00.000', 5630, 2.140, 1.000, 4.000, 5.000, 10.000, 0.000, 97.000, 0, 0.0000, 98.827),
  ('prd34-r7-block-trade-biz-20261218-20261228b-c128', 'TRADE-health', '2026-12-28 11:54:00.000', 338, 1.654, 1.000, 3.000, 3.000, 8.000, 0.000, 11.000, 0, 0.0000, 126.166)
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
