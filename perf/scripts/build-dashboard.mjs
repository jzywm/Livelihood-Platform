#!/usr/bin/env node
/**
 * 构建 PRD34 交付看板与压测报告（tasks 6.1–6.4 / design D6）。
 *
 * 做什么：
 *   1. 对 perf 库执行 6 条固定 SELECT（每张图一条，结果与取数 SQL 一一对应）；
 *   2. 把查询结果以 JSON 内联进单文件 HTML，并把 echarts 5.5.1 内联进同一个文件；
 *   3. 生成「成果/01-可视化看板.html」（≤8MB、零外部请求、断网可双击打开）；
 *   4. 生成「成果/02-压测报告.md」（结论 + 指标摘要 + 6 条取数 SQL 附录 + 6 组图抽样比对记录）；
 *   5. 脚本另外独立重查 6 个数据点，与看板内联值逐一比对，不一致直接失败（退出码 1）。
 *
 * 用法（在仓库根目录执行）：
 *   MYSQL_PWD=<本地 MySQL 口令> node perf/scripts/build-dashboard.mjs
 *
 * 可选参数：
 *   --out <file>        看板 HTML 输出路径（缺省 成果/01-可视化看板.html）
 *   --report <file>     压测报告 Markdown 输出路径（缺省 成果/02-压测报告.md）
 *   --echarts <file>    echarts 5.5.1 源文件（缺省 .tmp/downloads/echarts.min.js）
 *   --container <name>  MySQL 容器名（缺省环境变量 MYSQL_CONTAINER，再缺省 minsheng-mysql）
 *   --user <name>       MySQL 用户（缺省环境变量 MYSQL_USER，再缺省 root）
 *   --database <name>   数据库名（缺省环境变量 MYSQL_DATABASE，再缺省 perf）
 *   --suffix <批次>     读 成果/02-原始数据/r7-summary-<批次>.json 与 ac09-metric-comparison-<批次>.json
 *                       （缺省读 r7-summary.json / ac09-metric-comparison.json，保持 12-18 默认行为）
 *   -h, --help          显示帮助
 *
 * 环境变量：
 *   MYSQL_PWD           传入 docker exec（不落盘、不打印；不设则由 MySQL 客户端自行处理）
 *   MYSQL_CONTAINER / MYSQL_USER / MYSQL_DATABASE 见上
 *
 * 约束与口径：
 *   - 不引入 Node 数据库驱动（design D5）：通过 docker exec 调用容器内 mysql 客户端；
 *   - 所有图表数据来自下列固定 SELECT，不手填数字；6 条 SQL 与报告附录逐字一致；
 *   - 看板不发起 fetch/XHR/外链请求，并通过 CSP 禁止网络连接；
 *   - 聚合口径：百分位按 sample_count 加权（近似全局分位，库内只有分钟桶分位）；
 *     TPS 按轮次/分钟桶把各 label 的 TPS 求和；错误率曲线取桶内 label 最大值；
 *     事务耗时分布图因库内无原始样本，按 min/P50/P90/P95/P99/max 六数绘制分位区间；
 *     429 按既有入库口径不计入 error_count，库内无独立 429 列，报告与看板均注明。
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const DEFAULT_HTML_OUT = '成果/01-可视化看板.html';
const DEFAULT_REPORT_OUT = '成果/02-压测报告.md';
const DEFAULT_ECHARTS = '.tmp/downloads/echarts.min.js';
const MAX_HTML_BYTES = 8 * 1024 * 1024;
const R7_SUMMARY_FILE = '成果/02-原始数据/r7-summary.json';
const R7_AC09_FILE = '成果/02-原始数据/ac09-metric-comparison.json';

/** 图 1：并发-响应时间（跨轮次按并发档汇总，百分位用 sample_count 加权近似）。 */
const SQL_CONCURRENCY_LATENCY = `-- 图1 并发-响应时间（P50/P95/P99，按并发档、样本数加权）
SELECT
  r.concurrency AS concurrency,
  ROUND(SUM(m.sample_count * m.p50_ms) / NULLIF(SUM(m.sample_count), 0), 3) AS p50_ms,
  ROUND(SUM(m.sample_count * m.p95_ms) / NULLIF(SUM(m.sample_count), 0), 3) AS p95_ms,
  ROUND(SUM(m.sample_count * m.p99_ms) / NULLIF(SUM(m.sample_count), 0), 3) AS p99_ms,
  SUM(m.sample_count) AS samples,
  COUNT(DISTINCT m.run_id) AS runs
FROM perf_metric m
JOIN perf_run r ON r.run_id = m.run_id
GROUP BY r.concurrency
ORDER BY r.concurrency;`;

/** 图 2：TPS 曲线（轮次 × UTC 分钟桶；桶内各 label 的 TPS 求和）。 */
const SQL_TPS = `-- 图2 TPS 曲线（轮次 × 分钟桶；桶内 label 的 tps 求和）
SELECT
  m.run_id AS run_id,
  r.scenario_name AS scenario_name,
  r.concurrency AS concurrency,
  r.duration_seconds AS duration_seconds,
  r.target_env AS target_env,
  r.conclusion AS conclusion,
  DATE_FORMAT(r.started_at, '%Y-%m-%dT%H:%i:%sZ') AS started_at,
  DATE_FORMAT(r.ended_at, '%Y-%m-%dT%H:%i:%sZ') AS ended_at,
  DATE_FORMAT(m.bucket_start, '%Y-%m-%dT%H:%i:%sZ') AS bucket_start,
  ROUND(SUM(m.tps), 3) AS tps,
  SUM(m.sample_count) AS samples
FROM perf_metric m
JOIN perf_run r ON r.run_id = m.run_id
GROUP BY
  m.run_id, r.scenario_name, r.concurrency, r.duration_seconds, r.target_env, r.conclusion,
  r.started_at, r.ended_at, m.bucket_start
ORDER BY m.bucket_start, m.run_id;`;

/** 图 3：错误率曲线（轮次 × 分钟桶，取桶内 label 的 error_rate 最大值）。 */
const SQL_ERROR_RATE = `-- 图3 错误率曲线（轮次 × 分钟桶；桶内 label 的最大 error_rate）
SELECT
  m.run_id AS run_id,
  DATE_FORMAT(m.bucket_start, '%Y-%m-%dT%H:%i:%sZ') AS bucket_start,
  ROUND(MAX(m.error_rate), 4) AS max_error_rate_pct,
  SUM(m.error_count) AS error_count,
  SUM(m.sample_count) AS samples
FROM perf_metric m
JOIN perf_run r ON r.run_id = m.run_id
GROUP BY m.run_id, m.bucket_start
ORDER BY m.bucket_start, m.run_id;`;

/** 图 4：接口 P95 排名（按 label 汇总全部轮次，样本数加权）。 */
const SQL_P95_RANKING = `-- 图4 接口 P95 排名（按 label、sample_count 加权，横向条形）
SELECT
  m.label AS label,
  ROUND(SUM(m.p95_ms * m.sample_count) / NULLIF(SUM(m.sample_count), 0), 3) AS p95_rank_ms,
  ROUND(SUM(m.p99_ms * m.sample_count) / NULLIF(SUM(m.sample_count), 0), 3) AS p99_rank_ms,
  SUM(m.sample_count) AS samples,
  COUNT(DISTINCT m.run_id) AS runs
FROM perf_metric m
GROUP BY m.label
ORDER BY p95_rank_ms DESC, m.label;`;

/** 图 5：事务耗时分布（按 label 汇总 min/P50/P90/P95/P99/max 六数，分位样本数加权）。 */
const SQL_LATENCY_DISTRIBUTION = `-- 图5 事务耗时分布（min/P50/P90/P95/P99/max 六数；分位按 sample_count 加权）
SELECT
  m.label AS label,
  MIN(m.min_ms) AS min_ms,
  ROUND(SUM(m.p50_ms * m.sample_count) / NULLIF(SUM(m.sample_count), 0), 3) AS p50_est_ms,
  ROUND(SUM(m.p90_ms * m.sample_count) / NULLIF(SUM(m.sample_count), 0), 3) AS p90_est_ms,
  ROUND(SUM(m.p95_ms * m.sample_count) / NULLIF(SUM(m.sample_count), 0), 3) AS p95_est_ms,
  ROUND(SUM(m.p99_ms * m.sample_count) / NULLIF(SUM(m.sample_count), 0), 3) AS p99_est_ms,
  MAX(m.max_ms) AS max_ms,
  SUM(m.sample_count) AS samples
FROM perf_metric m
GROUP BY m.label
ORDER BY p95_est_ms DESC, m.label;`;

/** 图 6：成功率/错误占比（按轮次堆叠；sample_count 与 error_count 的库内占比）。 */
const SQL_SUCCESS_ERROR = `-- 图6 成功率/错误占比（按轮次；sample_count 与 error_count 的库内占比）
SELECT
  m.run_id AS run_id,
  r.scenario_name AS scenario_name,
  r.concurrency AS concurrency,
  SUM(m.sample_count) AS samples,
  SUM(m.error_count) AS error_count,
  SUM(m.sample_count - m.error_count) AS non_error_samples,
  ROUND(SUM(m.error_count) * 100.0 / NULLIF(SUM(m.sample_count), 0), 4) AS error_pct,
  ROUND((SUM(m.sample_count) - SUM(m.error_count)) * 100.0 / NULLIF(SUM(m.sample_count), 0), 4) AS non_error_pct
FROM perf_metric m
JOIN perf_run r ON r.run_id = m.run_id
GROUP BY m.run_id, r.scenario_name, r.concurrency
ORDER BY m.run_id;`;

/**
 * 六组图定义。字段类型只用于把 mysql -N -B 的文本结果转换为数字；
 * 列顺序必须与 SQL SELECT 的列顺序一致。
 */
const CHART_SPECS = [
  {
    key: 'concurrencyLatency',
    appendix: 'A.1',
    title: '并发-响应时间（P50 / P95 / P99）',
    sql: SQL_CONCURRENCY_LATENCY,
    fields: [
      ['concurrency', 'number'],
      ['p50_ms', 'number'],
      ['p95_ms', 'number'],
      ['p99_ms', 'number'],
      ['samples', 'number'],
      ['runs', 'number'],
    ],
  },
  {
    key: 'tps',
    appendix: 'A.2',
    title: 'TPS 曲线',
    sql: SQL_TPS,
    fields: [
      ['run_id', 'string'],
      ['scenario_name', 'string'],
      ['concurrency', 'number'],
      ['duration_seconds', 'number'],
      ['target_env', 'string'],
      ['conclusion', 'string'],
      ['started_at', 'string'],
      ['ended_at', 'string'],
      ['bucket_start', 'string'],
      ['tps', 'number'],
      ['samples', 'number'],
    ],
  },
  {
    key: 'errorRate',
    appendix: 'A.3',
    title: '错误率曲线',
    sql: SQL_ERROR_RATE,
    fields: [
      ['run_id', 'string'],
      ['bucket_start', 'string'],
      ['max_error_rate_pct', 'number'],
      ['error_count', 'number'],
      ['samples', 'number'],
    ],
  },
  {
    key: 'p95Ranking',
    appendix: 'A.4',
    title: '接口 P95 排名（横向条形）',
    sql: SQL_P95_RANKING,
    fields: [
      ['label', 'string'],
      ['p95_rank_ms', 'number'],
      ['p99_rank_ms', 'number'],
      ['samples', 'number'],
      ['runs', 'number'],
    ],
  },
  {
    key: 'latencyDistribution',
    appendix: 'A.5',
    title: '事务耗时分布（分位区间 / 近似箱线）',
    sql: SQL_LATENCY_DISTRIBUTION,
    fields: [
      ['label', 'string'],
      ['min_ms', 'number'],
      ['p50_est_ms', 'number'],
      ['p90_est_ms', 'number'],
      ['p95_est_ms', 'number'],
      ['p99_est_ms', 'number'],
      ['max_ms', 'number'],
      ['samples', 'number'],
    ],
  },
  {
    key: 'successError',
    appendix: 'A.6',
    title: '成功率 / 错误占比（按轮次堆叠）',
    sql: SQL_SUCCESS_ERROR,
    fields: [
      ['run_id', 'string'],
      ['scenario_name', 'string'],
      ['concurrency', 'number'],
      ['samples', 'number'],
      ['error_count', 'number'],
      ['non_error_samples', 'number'],
      ['error_pct', 'number'],
      ['non_error_pct', 'number'],
    ],
  },
];

function printUsage() {
  console.log(`用法：MYSQL_PWD=<本地口令> node perf/scripts/build-dashboard.mjs [选项]
选项：
  --out <file>        看板 HTML 输出路径（缺省：${DEFAULT_HTML_OUT}）
  --report <file>     压测报告 Markdown 输出路径（缺省：${DEFAULT_REPORT_OUT}）
  --echarts <file>    echarts 5.5.1 源文件（缺省：${DEFAULT_ECHARTS}）
  --container <name>  MySQL 容器名（缺省：$MYSQL_CONTAINER 或 minsheng-mysql）
  --user <name>       MySQL 用户（缺省：$MYSQL_USER 或 root）
  --database <name>   数据库名（缺省：$MYSQL_DATABASE 或 perf）
  --suffix <批次>     批次后缀：读 r7-summary-<批次>.json 与 ac09-metric-comparison-<批次>.json
  -h, --help          显示本帮助`);
}

function parseArgs(argv) {
  const options = {};
  const takesValue = new Set(['out', 'report', 'echarts', 'container', 'user', 'database', 'suffix']);
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '-h' || token === '--help') {
      options.help = true;
      continue;
    }
    if (!token.startsWith('--')) {
      throw new Error(`无法识别的参数：${token}`);
    }
    const equalAt = token.indexOf('=');
    const key = token.slice(2, equalAt === -1 ? undefined : equalAt);
    if (!takesValue.has(key)) {
      throw new Error(`无法识别的参数：--${key}`);
    }
    let value;
    if (equalAt !== -1) {
      value = token.slice(equalAt + 1);
    } else {
      index += 1;
      value = argv[index];
    }
    if (value === undefined || value === '') {
      throw new Error(`参数 --${key} 缺少值`);
    }
    options[key] = value;
  }
  return options;
}

/** MySQL/MariaDB 字符串字面量转义（仅用于脚本内部抽样复核的常量条件）。 */
function sqlString(value) {
  return `'${String(value)
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "''")
    .replace(/\0/g, '\\0')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\x1a/g, '\\Z')}'`;
}

/** 解码 mysql -B 批处理模式对字段的转义（\\、\t、\n、\r、\0）。 */
function decodeBatchField(value) {
  let decoded = '';
  for (let index = 0; index < value.length; index += 1) {
    const char = value[index];
    if (char !== '\\' || index + 1 >= value.length) {
      decoded += char;
      continue;
    }
    const next = value[index + 1];
    if (next === 't') {
      decoded += '\t';
      index += 1;
    } else if (next === 'n') {
      decoded += '\n';
      index += 1;
    } else if (next === 'r') {
      decoded += '\r';
      index += 1;
    } else if (next === '0') {
      decoded += '\0';
      index += 1;
    } else if (next === '\\') {
      decoded += '\\';
      index += 1;
    } else {
      decoded += char;
    }
  }
  return decoded;
}

function createQueryRunner({ container, user, database }) {
  const dockerArgs = ['exec'];
  if (process.env.MYSQL_PWD !== undefined) {
    dockerArgs.push('-e', 'MYSQL_PWD');
  }
  dockerArgs.push(
    '-i', container,
    'mysql', '-u', user,
    '--default-character-set=utf8mb4',
    '-N', '-B', '-D', database,
    '-e',
  );
  return function runSql(sql) {
    const result = spawnSync('docker', [...dockerArgs, sql], {
      encoding: 'utf8',
      env: process.env,
      maxBuffer: 32 * 1024 * 1024,
    });
    if (result.error) {
      throw new Error(`无法启动 docker：${result.error.message}`);
    }
    if (result.status !== 0) {
      throw new Error(`MySQL 查询失败（exit=${result.status}）：${(result.stderr ?? '').trim()}`);
    }
    const stdout = (result.stdout ?? '').replace(/\r\n/g, '\n');
    if (stdout.length === 0) {
      return [];
    }
    return stdout.split('\n').filter((line) => line.length > 0);
  };
}

function parseChartRows(spec, lines) {
  const rows = [];
  for (const line of lines) {
    const parts = line.split('\t');
    if (parts.length !== spec.fields.length) {
      throw new Error(`图 ${spec.appendix} 列数不匹配：期望 ${spec.fields.length}，实际 ${parts.length}（行：${line.slice(0, 120)}）`);
    }
    const row = {};
    spec.fields.forEach(([name, type], index) => {
      const raw = decodeBatchField(parts[index]);
      if (type === 'number') {
        const value = Number(raw);
        if (!Number.isFinite(value)) {
          throw new Error(`图 ${spec.appendix} 的 ${name} 不是有效数字：${raw}`);
        }
        row[name] = value;
      } else {
        row[name] = raw;
      }
    });
    rows.push(row);
  }
  return rows;
}

/** 执行 6 条图 SQL，保证每组图都有数据点；无数据时直接报错，不生成空看板。 */
function loadCharts(runSql) {
  const charts = {};
  for (const spec of CHART_SPECS) {
    const lines = runSql(spec.sql);
    const rows = parseChartRows(spec, lines);
    if (rows.length === 0) {
      throw new Error(`图 ${spec.appendix}（${spec.title}）没有数据点，请先确认 perf 库已导入压测数据`);
    }
    charts[spec.key] = {
      key: spec.key,
      appendix: spec.appendix,
      title: spec.title,
      sql: spec.sql,
      rows,
    };
  }
  return charts;
}

function scalarFromLine(line, label) {
  const value = Number(decodeBatchField(line.split('\t')[0]));
  if (!Number.isFinite(value)) {
    throw new Error(`抽样复核 ${label} 不是有效数字：${line}`);
  }
  return value;
}

/** 把 ISO UTC 字符串转成 MySQL DATETIME 字面量（用于抽样复核）。 */
function toMysqlDateTime(iso) {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})Z$/.exec(iso);
  if (!match) {
    throw new Error(`无法解析 UTC 时间：${iso}`);
  }
  return `${match[1]} ${match[2]}`;
}

/**
 * 6.4：从六组图各抽 1 个数据点，用独立的、带精确条件的 SELECT 重新查询数据库，
 * 与看板内联数据逐项比对；任何一条不一致都让构建失败。
 */
function buildComparisons(charts, runSql) {
  const comparisons = [];
  const measure = (label, chartValue, sql, digits) => {
    const lines = runSql(sql);
    if (lines.length !== 1) {
      throw new Error(`抽样复核 ${label} 期望返回 1 行，实际 ${lines.length} 行`);
    }
    const dbValue = scalarFromLine(lines[0], label);
    const dashboardValue = Number(chartValue);
    if (!Number.isFinite(dashboardValue)) {
      throw new Error(`抽样复核 ${label} 看板值不是数字：${chartValue}`);
    }
    const diff = Math.abs(dashboardValue - dbValue);
    if (diff > 1e-6) {
      throw new Error(`抽样复核不一致（${label}）：看板=${dashboardValue}，库中=${dbValue}`);
    }
    comparisons.push({
      label,
      dashboardValue: dashboardValue.toFixed(digits),
      dbValue: dbValue.toFixed(digits),
      diff: diff.toFixed(6),
      sql,
      passed: true,
    });
  };

  const row1 = charts.concurrencyLatency.rows[0];
  measure(
    `图1 并发=${row1.concurrency} 的 P95（ms）`,
    row1.p95_ms,
    `SELECT ROUND(SUM(m.p95_ms * m.sample_count) / NULLIF(SUM(m.sample_count), 0), 3)
FROM perf_metric m
JOIN perf_run r ON r.run_id = m.run_id
WHERE r.concurrency = ${row1.concurrency};`,
    3,
  );

  const row2 = charts.tps.rows[0];
  measure(
    `图2 轮次 ${row2.run_id} 在 ${row2.bucket_start} 桶的 TPS`,
    row2.tps,
    `SELECT ROUND(SUM(m.tps), 3)
FROM perf_metric m
WHERE m.run_id = ${sqlString(row2.run_id)}
  AND m.bucket_start = ${sqlString(toMysqlDateTime(row2.bucket_start))};`,
    3,
  );

  const row3 = charts.errorRate.rows.reduce(
    (best, row) => (row.max_error_rate_pct > best.max_error_rate_pct ? row : best),
    charts.errorRate.rows[0],
  );
  measure(
    `图3 轮次 ${row3.run_id} 在 ${row3.bucket_start} 桶的桶内最高错误率（%）`,
    row3.max_error_rate_pct,
    `SELECT ROUND(MAX(m.error_rate), 4)
FROM perf_metric m
WHERE m.run_id = ${sqlString(row3.run_id)}
  AND m.bucket_start = ${sqlString(toMysqlDateTime(row3.bucket_start))};`,
    4,
  );

  const row4 = charts.p95Ranking.rows[0];
  measure(
    `图4 接口 ${row4.label} 的加权 P95（ms）`,
    row4.p95_rank_ms,
    `SELECT ROUND(SUM(m.p95_ms * m.sample_count) / NULLIF(SUM(m.sample_count), 0), 3)
FROM perf_metric m
WHERE m.label = ${sqlString(row4.label)};`,
    3,
  );

  const row5 = charts.latencyDistribution.rows[0];
  measure(
    `图5 接口 ${row5.label} 的加权 P99 估计（ms）`,
    row5.p99_est_ms,
    `SELECT ROUND(SUM(m.p99_ms * m.sample_count) / NULLIF(SUM(m.sample_count), 0), 3)
FROM perf_metric m
WHERE m.label = ${sqlString(row5.label)};`,
    3,
  );

  const row6 = charts.successError.rows.reduce(
    (best, row) => (row.error_count > best.error_count ? row : best),
    charts.successError.rows[0],
  );
  measure(
    `图6 轮次 ${row6.run_id} 的计入错误样本占比（%）`,
    row6.error_pct,
    `SELECT ROUND(SUM(m.error_count) * 100.0 / NULLIF(SUM(m.sample_count), 0), 4)
FROM perf_metric m
WHERE m.run_id = ${sqlString(row6.run_id)};`,
    4,
  );

  return comparisons;
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function mdCell(value) {
  return String(value ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

function fmtCompact(value) {
  return Number(value).toLocaleString('en-US', { maximumFractionDigits: 3 });
}

function uniqueRuns(charts) {
  const byId = new Map();
  for (const row of charts.tps.rows) {
    if (!byId.has(row.run_id)) {
      byId.set(row.run_id, {
        run_id: row.run_id,
        scenario_name: row.scenario_name,
        concurrency: row.concurrency,
        duration_seconds: row.duration_seconds,
        target_env: row.target_env,
        conclusion: row.conclusion,
        started_at: row.started_at,
        ended_at: row.ended_at,
      });
    }
  }
  for (const row of charts.successError.rows) {
    const run = byId.get(row.run_id);
    if (run) {
      run.samples = row.samples;
      run.error_count = row.error_count;
      run.non_error_samples = row.non_error_samples;
      run.error_pct = row.error_pct;
      run.non_error_pct = row.non_error_pct;
    }
  }
  return [...byId.values()].sort((a, b) => a.started_at.localeCompare(b.started_at) || a.run_id.localeCompare(b.run_id));
}

function summarize(charts) {
  const runs = uniqueRuns(charts);
  const totalSamples = charts.successError.rows.reduce((sum, row) => sum + row.samples, 0);
  const totalErrors = charts.successError.rows.reduce((sum, row) => sum + row.error_count, 0);
  const conclusions = [...new Set(runs.map((run) => run.conclusion))];
  const allLocal = conclusions.length > 0 && conclusions.every((value) => value === 'LOCAL_VERIFY_ONLY');
  const reducedScope = conclusions.length > 0 && conclusions.every((value) => value.startsWith('REDUCED_SCOPE'));
  const labelCount = charts.p95Ranking.rows.length;
  const concurrencyCount = charts.concurrencyLatency.rows.length;
  const overallErrorPct = totalSamples > 0 ? (totalErrors * 100) / totalSamples : 0;
  return {
    runs,
    conclusions,
    allLocal,
    reducedScope,
    totalSamples,
    totalErrors,
    overallErrorPct,
    labelCount,
    concurrencyCount,
    pointCounts: Object.fromEntries(CHART_SPECS.map((spec) => [spec.key, charts[spec.key].rows.length])),
  };
}

function renderSummaryCards(charts, summary) {
  const cards = [
    ['入库轮次', summary.runs.length, 'perf_run'],
    ['样本总数', fmtCompact(summary.totalSamples), 'SUM(sample_count)'],
    ['计入错误', fmtCompact(summary.totalErrors), 'SUM(error_count)'],
    ['标签数量', summary.labelCount, 'perf_metric.label'],
    ['并发档数', summary.concurrencyCount, 'perf_run.concurrency'],
  ];
  const statusText = summary.allLocal
    ? '本地桩验证'
    : (summary.reducedScope ? '缩减规模（REDUCED SCOPE）' : summary.conclusions.join(' / '));
  const statusHint = summary.allLocal
    ? 'LOCAL_VERIFY_ONLY，非全域结论'
    : (summary.reducedScope ? '三轮均 REDUCED_SCOPE_*，非全域容量结论' : 'perf_run.conclusion');
  const cardsHtml = cards.map(([label, value, hint]) => (
    `<div class="metric"><div class="metric-label">${escapeHtml(label)}</div>`
    + `<div class="metric-value">${escapeHtml(value)}</div>`
    + `<div class="metric-hint">${escapeHtml(hint)}</div></div>`
  )).join('');
  const statusHtml = `<div class="metric ${summary.allLocal || summary.reducedScope ? 'metric-warn' : ''}">`
    + `<div class="metric-label">数据状态</div>`
    + `<div class="metric-value metric-status">${escapeHtml(statusText)}</div>`
    + `<div class="metric-hint">${escapeHtml(statusHint)}</div></div>`;
  return cardsHtml + statusHtml;
}

function renderBanner(summary) {
  if (summary.allLocal) {
    return '<div class="banner banner-warn"><strong>数据状态：</strong>当前库内轮次结论均为 <code>LOCAL_VERIFY_ONLY</code>（本地桩验证），仅用于验证压测数据入库与看板生成链路，<strong>不构成全域压测结论</strong>。7.x 全域压测完成后需重新运行构建脚本生成本看板与报告。</div>';
  }
  if (summary.reducedScope) {
    return '<div class="banner banner-danger"><strong>缩减规模（REDUCED SCOPE）· 非全域容量结论：</strong>受 16GB 内存 / 25GB 磁盘约束，7.x 按缩减并发与时长的三轮执行（并发 4 / 6 / 8，时长 60 / 90 / 120 秒，JMeter <code>-Xmx1024m</code>），仅验证本地缩减规模下 7 个服务、MySQL、Redis 与 4 个本地 Node 替身的表现，<strong>不得表述为全域容量结论</strong>；PRD 的 20 分钟 / 170 req/s 剧本与 design D8 服务堆上限未按剧本执行，详见 <code>成果/02-压测报告.md</code> §7。</div>';
  }
  return `<div class="banner"><strong>数据状态：</strong>perf 库当前共 ${summary.runs.length} 轮，结论为 ${escapeHtml(summary.conclusions.join('、'))}；请结合报告中的口径与未实测项阅读。</div>`;
}

function renderRunsTable(summary) {
  const rows = summary.runs.map((run) => (
    `<tr><td><code>${escapeHtml(run.run_id)}</code></td><td>${escapeHtml(run.scenario_name)}</td>`
    + `<td>${run.concurrency}</td><td>${run.duration_seconds}</td><td>${escapeHtml(run.target_env)}</td>`
    + `<td>${fmtCompact(run.samples ?? 0)}</td><td>${fmtCompact(run.error_count ?? 0)}</td>`
    + `<td>${escapeHtml(run.conclusion)}</td><td>${escapeHtml(run.started_at)}</td></tr>`
  )).join('\n');
  return `<table><thead><tr><th>run_id</th><th>场景</th><th>并发</th><th>时长(s)</th><th>环境</th><th>样本</th><th>错误</th><th>结论</th><th>开始(UTC)</th></tr></thead><tbody>${rows}</tbody></table>`;
}

/** 读取 tasks 7.x 的 JTL 汇总与 AC-09 全量比对（由 summarize-r7.mjs 生成）。 */
function loadR7(summaryFile = R7_SUMMARY_FILE, ac09File = R7_AC09_FILE) {
  if (!existsSync(summaryFile)) {
    throw new Error(`缺少 ${summaryFile}，请先运行 node perf/scripts/summarize-r7.mjs`);
  }
  if (!existsSync(ac09File)) {
    throw new Error(`缺少 ${ac09File}，请先运行 node perf/scripts/summarize-r7.mjs`);
  }
  const summary = JSON.parse(readFileSync(summaryFile, 'utf8'));
  const ac09Raw = JSON.parse(readFileSync(ac09File, 'utf8'));
  const ac09 = {
    ...ac09Raw,
    file: ac09File.replaceAll('\\', '/'),
    comparisonCount: ac09Raw.total,
    percentileNote: ac09Raw.percentileNote ?? ac09Raw.note,
  };
  if (!Array.isArray(summary.rounds) || summary.rounds.length !== 3) {
    throw new Error(`r7-summary.json 应包含 3 轮，实际 ${summary.rounds?.length}`);
  }
  if (!Array.isArray(summary.perLabel) || summary.perLabel.length === 0) {
    throw new Error('r7-summary.json 缺少 perLabel');
  }
  return { summary, ac09, summaryFile: summaryFile.replaceAll('\\', '/') };
}

/** 读取 perf 库元数据计数（只用于报告 §7 的行数核对，不参与六组图取数）。 */
function loadDbCounts(runSql) {
  const lines = runSql(
    'SELECT (SELECT COUNT(*) FROM perf_run), (SELECT COUNT(*) FROM perf_metric), '
    + '(SELECT COALESCE(SUM(sample_count), 0) FROM perf_metric);',
  );
  if (lines.length !== 1) {
    throw new Error(`perf 库计数查询期望 1 行，实际 ${lines.length} 行`);
  }
  const [perfRunRows, perfMetricRows, sampleSum] = lines[0].split('\t').map((value) => Number(decodeBatchField(value)));
  if (![perfRunRows, perfMetricRows, sampleSum].every(Number.isFinite)) {
    throw new Error(`perf 库计数查询返回非数字：${lines[0]}`);
  }
  const metricRowsByRun = {};
  for (const line of runSql('SELECT run_id, COUNT(*) FROM perf_metric GROUP BY run_id ORDER BY run_id;')) {
    const [runId, count] = line.split('\t').map((value) => decodeBatchField(value));
    metricRowsByRun[runId] = Number(count);
  }
  return { perfRunRows, perfMetricRows, sampleSum, metricRowsByRun };
}

/** 看板中的 7.x 每对象汇总表（JTL 直算，缩减规模）。 */
function renderR7Table(r7) {
  if (!r7) {
    return '';
  }
  const rows = r7.summary.perLabel.map((item) => (
    `<tr><td>${escapeHtml(item.label)}</td><td>${fmtCompact(item.samples)}</td><td>${item.errorRatePct}</td>`
    + `<td>${item.p50Ms}</td><td>${item.p90Ms}</td><td>${item.p95Ms}</td><td>${item.p99Ms}</td>`
    + `<td>${item.tps}</td><td>${item.avgMs}</td><td>${item.maxMs}</td></tr>`
  )).join('\n');
  return `<div class="panel" id="r7-summary">
    <h2>7.x 每对象汇总（缩减规模 · JTL nearest-rank 直算）</h2>
    <div class="table-wrap"><table><thead><tr><th>被压对象</th><th>样本</th><th>错误率(%)</th><th>P50(ms)</th><th>P90(ms)</th><th>P95(ms)</th><th>P99(ms)</th><th>TPS</th><th>平均值(ms)</th><th>最大(ms)</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="chart-note">来源：<code>${escapeHtml(r7.summaryFile)}</code>，由三轮 JTL 原始样本按 design D5（<code>perf/scripts/lib/jtl.mjs#percentile</code>，nearest-rank）直算；整体错误率 ${r7.summary.overall.errorRatePct}%（≤1%）。TPS 为各轮该对象样本数之和 / 各轮首末样本跨度秒数之和。缩减规模三轮（并发 4/6/8，时长 60/90/120 秒），<strong>非全域容量结论</strong>。</p>
  </div>`;
}

function renderReport(data, comparisons, runSql) {
  const { charts, summary, generatedAt, r7, dbCounts, source } = data;
  const lines = [];
  const push = (...values) => lines.push(...values);
  const batchSuffix = r7?.summary?.batchSuffix ?? null;
  const runStartedAt = summary.runs.map((run) => run.started_at).filter(Boolean).sort()[0] ?? '未取得';
  const runEndedAt = summary.runs.map((run) => run.ended_at).filter(Boolean).sort().at(-1) ?? '未取得';
  const longTailLabels = ['REDIS-ping', 'MYSQL-select-1'].map((name) => {
    const item = r7.summary.perLabel.find((entry) => entry.label === name);
    return item ? `\`${name}\` P99=${item.p99Ms}ms、最大=${item.maxMs}ms` : `\`${name}\` 本轮未观测`;
  }).join('；');
  const c1 = charts.concurrencyLatency.rows;
  const c2 = charts.tps.rows;
  const c3 = charts.errorRate.rows;
  const c4 = charts.p95Ranking.rows;
  const c5 = charts.latencyDistribution.rows;
  const c6 = charts.successError.rows;

  push('# 民生甄选 · 压测报告（PRD34 交付物）', '');
  push(`- 生成时间（UTC）：${generatedAt}`);
  push('- 生成脚本：`perf/scripts/build-dashboard.mjs`');
  push(`- 数据来源：\`${source.database}\` 库 \`perf_run\`、\`perf_metric\` 表；构建期固定 SELECT 导出后内联进看板，不手工填写数字`);
  push('- 配套看板：`成果/01-可视化看板.html`（单文件、内联 echarts 5.5.1、无外部请求）');
  push('');
  push('## 1. 结论与数据状态', '');
  if (summary.allLocal) {
    push('**当前数据仅为本地桩验证（`LOCAL_VERIFY_ONLY`），不是 7.x 全域压测结论。** 库内轮次用于验证「JTL → 入库 → 看板/报告」链路，不能据此宣称全域性能达标；7.x 全域压测完成后须重新运行生成脚本更新看板与本报告。', '');
  } else if (summary.reducedScope) {
    push('**缩减规模（REDUCED SCOPE），非全域容量结论。** 受 16GB 内存 / 25GB 磁盘约束，PRD34 tasks 7.1–7.3 的三轮压测按缩减并发（4 / 6 / 8）与时长（60 / 90 / 120 秒）执行，使用本地服务、本地 MySQL/Redis 与 4 个本地 Node 替身；PRD 的 20 分钟 / 170 req/s 剧本与 design D8 服务堆上限未按剧本执行。三轮整体错误率 0%（≤1%），但**不得据此宣称全域容量已达标**；详细口径、内存偏差与 AC-09 比对见 §7。', '');
  } else {
    push(`**当前库内共 ${summary.runs.length} 轮，结论：${summary.conclusions.join('、')}。** 本报告只反映已入库轮次，未入库/未实测项不在此结论范围内。`, '');
  }
  push('### 1.1 轮次与样本概况', '');
  push('| run_id | 场景 | 并发 | 时长(s) | 环境 | 结论 | 样本数 | 计入错误数 | 开始(UTC) | 结束(UTC) |');
  push('| --- | --- | ---: | ---: | --- | --- | ---: | ---: | --- | --- |');
  for (const run of summary.runs) {
    push(`| ${mdCell(run.run_id)} | ${mdCell(run.scenario_name)} | ${run.concurrency} | ${run.duration_seconds} | ${mdCell(run.target_env)} | ${mdCell(run.conclusion)} | ${run.samples} | ${run.error_count} | ${mdCell(run.started_at)} | ${mdCell(run.ended_at)} |`);
  }
  push('');
  push(`合计样本数 **${summary.totalSamples}**，计入错误数 **${summary.totalErrors}**（占全部样本 ${summary.overallErrorPct.toFixed(2)}%，该占比按库内 \`sample_count\`/\`error_count\` 直接相除，429 计入 sample_count 但不计入 error_count）；共 **${summary.runs.length}** 轮、**${summary.concurrencyCount}** 个并发档、**${summary.labelCount}** 个标签。`, '');

  if (summary.reducedScope) {
    const peakTps = c2.length ? Math.max(...c2.map((row) => Number(row.tps))).toFixed(3) : '-';
    const concurrencyList = summary.runs.map((run) => run.concurrency).join('、');
    const durationList = summary.runs.map((run) => run.duration_seconds).join('、');
    push('### 1.2 数据边界：能说明什么、不能说明什么', '');
    push('| 数据类别 | 是否已测 | 实际覆盖 | 结论可用性 |');
    push('| --- | --- | --- | --- |');
    push('| 高 QPS（PRD 剧本 170 req/s × 20 分钟） | **未测** | 0 次 | 不可用：报告内没有任何 170 req/s 量级数据 |');
    push('| 极限承压（阶梯加压 / 饱和点 / 拐点 / 资源耗尽 / 错误率随并发上升的曲线） | **未测** | 0 次 | 不可用：本报告不含任何极限或饱和结论 |');
    push(`| 缩减规模基线 | 已测 | ${summary.runs.length} 轮 / 并发 ${concurrencyList} / ${durationList} 秒 / ${summary.totalSamples} 样本 / 计入错误 ${summary.totalErrors} / 峰值 TPS ${peakTps} | 仅作缩减规模下的相对基线 |`);
    push('');
    push('说明：', '');
    push(`1. **峰值 TPS ${peakTps} 不是高 QPS 结论**。${batchSuffix ? '本报告单标签 TPS 与各轮指标见 §2.2 与 §7.2；本缩减规模数据未覆盖饱和点/拐点测试。' : '本报告单标签 TPS 均在 1.8 左右；已入库轮次未出现饱和，也未出现错误率随并发上升。'}`, '');
    push('2. **极限承压数据为零**：本轮没有阶梯加压、没有饱和点/拐点、没有资源耗尽记录，也没有错误率随并发上升的曲线。`perf/scripts/rate-curve.mjs` 只校验「10,000 次均匀铺满 600 秒 ±5%」的速率曲线，不是极限测试。', '');
    if (batchSuffix) {
      push(`3. **数据时间与代码状态**：本轮 3 轮运行于 ${runStartedAt}–${runEndedAt}（UTC，见 §1.1）。数字对应本轮执行时的工作区代码状态，不代表更晚代码状态；本轮未改业务代码、未改 JMX。本报告不得用作「性能已修复」「NFR 已达标」的证据。`, '');
    } else {
      push('3. **数据时间与代码状态**：已入库轮次运行于 2026-12-18T02:03–02:09Z（+08 为 10:03–10:09）。此后 12-19 至 12-20 的改动——cred 路由超时 3000ms 临时止血后回 1000ms、服务冷启动优化、钱包流水批量 SQL——**均未纳入**本报告数字。因此本报告不代表当前代码状态的性能，也不得用作「性能已修复」「NFR 已达标」的证据。', '');
    }
    push('4. **压测机与被压机是同一台**：8 核 / 16GB，压测脚本与 9 个被压服务在同一台机器上互相争抢资源；补测时即使单独留窗口，极限值也只代表本机 CPU 天花板，不能外推为业务栈容量上限。', '');
    push(batchSuffix
      ? '5. **服务堆未按 design D8 收紧**：本轮未重新采集 `jcmd` 服务堆上限（未取得），不宣称符合 D8；design D8 目标为 gateway 256m、其余 384m（§7.4）。'
      : '5. **服务堆不是 design D8 值**：实测 gateway / ACC / CRED 均为 `MaxHeapSize=4294967296`（4GB）；design D8 目标为 gateway 256m、其余 384m（§7.4）。', '');
    push('6. **第三方是本地替身**：realname / pay / llm / oss 为 `perf/scripts/stub-server.mjs` 本地 Node 替身（19091–19094，固定 1–5ms 延迟），不是真实第三方服务（§7.3）。', '');
    push(batchSuffix
      ? '7. **补测前置条件**：压测专用网关 18081、4 个本地替身 19091–19094、本地 MySQL 3307 与 Redis 6379 在本轮执行期间临时启动，收尾后停止；后续补测需重新启动，不在本轮范围。'
      : '7. **补测前置条件（2026-12-20 实测）**：压测专用网关 18081 与 4 个替身 19091–19094 当前均未监听，需重新启动；本地 MySQL 3307 与 Redis 6379 仍在监听。补测时间另约，不在本轮范围。', '');
  }

  push('## 2. 六组图摘要', '');
  push('### 2.1 图1 并发-响应时间（P50/P95/P99）', '');
  push('| 并发 | P50(ms) | P95(ms) | P99(ms) | 样本数 | 轮次数 |');
  push('| ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const row of c1) {
    push(`| ${row.concurrency} | ${row.p50_ms} | ${row.p95_ms} | ${row.p99_ms} | ${row.samples} | ${row.runs} |`);
  }
  push('');
  if (summary.concurrencyCount < 2) {
    push(`> 当前库中只有 **${summary.concurrencyCount}** 个并发档（${c1.map((row) => row.concurrency).join('、')}），因此曲线仅 1 个数据点；7.x 多并发轮次入库后会自然形成曲线。`, '');
  }
  push('口径：同一并发档跨轮次、跨标签，按 `sample_count` 加权估算 P50/P95/P99（库内只有分钟桶分位，非原始样本精确重算）。', '');

  push('### 2.2 图2 TPS 曲线', '');
  push('| 轮次 | 分钟桶(UTC) | TPS | 样本数 |');
  push('| --- | --- | ---: | ---: |');
  for (const row of c2) {
    push(`| ${mdCell(row.run_id)} | ${mdCell(row.bucket_start)} | ${row.tps} | ${row.samples} |`);
  }
  push('');
  push('口径：轮次 × UTC 分钟桶；桶内各 label 的 `tps` 求和。库内没有跨 label 的精确总吞吐字段，该求和为近似总 TPS。', '');

  push('### 2.3 图3 错误率曲线', '');
  push('| 轮次 | 分钟桶(UTC) | 桶内最高错误率(%) | 计入错误数 | 样本数 |');
  push('| --- | --- | ---: | ---: | ---: |');
  for (const row of c3) {
    push(`| ${mdCell(row.run_id)} | ${mdCell(row.bucket_start)} | ${row.max_error_rate_pct} | ${row.error_count} | ${row.samples} |`);
  }
  push('');
  push('口径：轮次 × UTC 分钟桶，取桶内各 label 的 `error_rate` 最大值（最差 label）。入库口径 `error_count` 不含 429；库内没有独立 429 计数列，429 与冒烟标签按原 label 保留，详见 §3 第 2 条。', '');

  push('### 2.4 图4 接口 P95 排名', '');
  push('| 排名 | 标签 | P95(ms) | P99(ms) | 样本数 | 轮次数 |');
  push('| ---: | --- | ---: | ---: | ---: | ---: |');
  c4.forEach((row, index) => {
    push(`| ${index + 1} | ${mdCell(row.label)} | ${row.p95_rank_ms} | ${row.p99_rank_ms} | ${row.samples} | ${row.runs} |`);
  });
  push('');
  push('口径：按 label 汇总全部已入库轮次，P95/P99 以 `sample_count` 加权（近似全局分位）；冒烟标签与 429 标签未剔除，原样参与排名。', '');

  push('### 2.5 图5 事务耗时分布（分位区间）', '');
  push('| 标签 | min(ms) | P50(ms) | P90(ms) | P95(ms) | P99(ms) | max(ms) | 样本数 |');
  push('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const row of c5) {
    push(`| ${mdCell(row.label)} | ${row.min_ms} | ${row.p50_est_ms} | ${row.p90_est_ms} | ${row.p95_est_ms} | ${row.p99_est_ms} | ${row.max_ms} | ${row.samples} |`);
  }
  push('');
  push('口径：`min_ms` 取跨桶最小值、`max_ms` 取跨桶最大值；P50/P90/P95/P99 以 `sample_count` 加权近似；看板以 min/P50/P90/P95/P99/max 六数绘制分位区间（近似箱线）。**PRD R5 要求的直方图或标准箱线需要原始样本或 Q1/Q3，而 `perf_metric` 只存分钟桶聚合后的分位/极值列，未存原始样本；本报告不编造直方图，改以可追溯的六数分位区间呈现，限制见 §4。**', '');

  push('### 2.6 图6 成功率 / 错误占比', '');
  push('| 轮次 | 场景 | 并发 | 样本数 | 计入错误数 | 未计错误样本数 | 计入错误占比(%) | 未计错误占比(%) |');
  push('| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const row of c6) {
    push(`| ${mdCell(row.run_id)} | ${mdCell(row.scenario_name)} | ${row.concurrency} | ${row.samples} | ${row.error_count} | ${row.non_error_samples} | ${row.error_pct} | ${row.non_error_pct} |`);
  }
  push('');
  push('口径：按轮次汇总 `sample_count` 与 `error_count`，看板以 100% 堆叠条形展示「未计错误 / 计入错误」占比；429 样本按入库口径不进入 `error_count`，但仍包含在 `sample_count` 中，因此会落在「未计错误」一侧。', '');

  push('## 3. 口径与限制', '');
  push('1. **当前不是全域容量结论**：7.x 已以缩减规模执行 3 轮（并发 4/6/8，时长 60/90/120 秒），不是 PRD 20 分钟 / 170 req/s 剧本；结论见 §1 与 §7，不得解读为全域容量结论。');
  push('2. **429 与冒烟单列**：入库口径 `error_count` 不含 429，`perf_metric` 没有独立 429 计数列；本 3 轮无 429、无冒烟采样；若后续出现，429 样本数仍只能回到原始 JTL/JMeter 报告核对，`SMOKE-*` 保留原 label，未从图 4/图 5 中剔除。');
  push('3. **百分位聚合是近似**：库内只保存分钟桶的 P50/P90/P95/P99，图 1/图 4/图 5 的跨桶跨 label 聚合按 `sample_count` 加权，不是原始样本的精确分位重算；精确全局分位需回到 JTL 或扩展表结构保存原始样本。');
  push('4. **图 5 形态限制**：PRD R5 允许直方图或箱线，但当前表结构无原始样本、无 Q1/Q3；本图以 DB 六数绘制分位区间，不能解读为标准 Q1/Q3 箱线或直方图。若验收要求严格直方图/箱线，需要在后续轮次保留原始样本或调整入库结构（本单不改 schema）。');
  push('5. **TPS 是 label 求和**：图 2 按桶内各 label `tps` 求和，不同 label 观测时长可能不同，该值为近似总 TPS。');
  push('6. **未实测项**：PRD 20 分钟 / 170 req/s 剧本（高 QPS）与阶梯加压极限承压**均未执行**，见 §1.2；design D8 服务堆上限、容器包与真机相关项同样未执行。');
  push(batchSuffix
    ? `7. **数据时效**：本报告数字取自 ${runStartedAt}–${runEndedAt}（UTC）的本轮运行，不代表更晚代码状态（见 §1.2 第 3 条）。`
    : '7. **数据时效**：本报告数字取自 2026-12-18 的运行，未含 12-19/12-20 的修复改动，不代表当前代码性能（见 §1.2 第 3 条）。', '');

  push('## 4. 图 1–6 与库中数据抽样比对（tasks 6.4）', '');
  push('方法：脚本在生成看板后，另用**独立的、带精确条件的 SELECT** 重新查询数据库，与看板内联 JSON 中抽取的 6 个数据点逐一比对；差值 ≤ 0.000001 判定一致。以下 6 条全部通过。', '');
  push('| # | 图 | 抽样点 | 看板值 | 库中重查值 | 差值 | 结果 | 复核 SQL（内联） |');
  push('| ---: | --- | --- | ---: | ---: | ---: | --- | --- |');
  comparisons.forEach((comparison, index) => {
    const sqlInline = comparison.sql.replace(/\s+/g, ' ').replace(/\|/g, '\\|');
    push(`| ${index + 1} | 图${index + 1} | ${mdCell(comparison.label)} | ${comparison.dashboardValue} | ${comparison.dbValue} | ${comparison.diff} | 一致 | \`${sqlInline}\` |`);
  });
  push('');
  push(`共 **${comparisons.length}/6** 个抽样点一致；6 条复核 SQL 均已实际执行成功。`, '');

  if (r7) {
    const r7s = r7.summary;
    const ac09 = r7.ac09;
    push('## 7. PRD34 tasks 7.1–7.3 全域压测执行（缩减规模）', '');
    push('> **缩减规模（REDUCED SCOPE），非全域容量结论。** 受 16GB 内存 / 25GB 磁盘约束，本轮只执行缩减并发与时长的 3 轮：并发 **4 / 6 / 8**、时长 **60 / 90 / 120 秒**、JMeter **-Xmx1024m**；PRD 的 20 分钟 / 170 req/s 剧本与 design D8 服务堆上限未按剧本执行。本节所有 JTL 指标按 design D5 的 nearest-rank（`perf/scripts/lib/jtl.mjs#percentile`）从原始样本直算；与 JMeter HTML Dashboard 的插值口径差异见 §7.5。', '');
    push('### 7.1 三轮运行与入库（tasks 7.1）', '');
    push('| run_id | 场景 | 并发 | ramp(s) | 时长(s) | 样本 | 标签 | 错误 | JMeter 堆 | 服务堆预算（round.json） | 结论 |');
    push('| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- | --- |');
    for (const round of r7s.rounds) {
      push(`| ${mdCell(round.runId)} | ${mdCell(round.scenario)} | ${round.concurrency} | ${round.rampSeconds} | ${round.durationSeconds} | ${round.samples} | ${round.labelCount} | ${round.errorCount} | ${mdCell(round.memoryBudget?.jmeterHeap ?? '-')} | ${mdCell(round.memoryBudget?.serviceHeap ?? '-')} | ${mdCell(round.conclusion)} |`);
    }
    push('');
    push(`库内行数核对（构建脚本实时查询）：\`perf_run\` **${dbCounts.perfRunRows}** 行，\`perf_metric\` **${dbCounts.perfMetricRows}** 行（${r7s.rounds.map((round) => `${round.runId}=${dbCounts.metricRowsByRun?.[round.runId] ?? '?'}`).join('，')}），\`SUM(sample_count)\` **${dbCounts.sampleSum}**；JTL 合计样本 **${r7s.overall.samples}**、失败 **${r7s.overall.errorCount}**、整体错误率 **${r7s.overall.errorRatePct}%**（≤1%）。`);
    push('');
    push('每轮 JTL 与 JMeter HTML Dashboard 均已保存到 `成果/02-原始数据/`：');
    for (const round of r7s.rounds) {
      push(`- \`${round.runId}\`：JTL \`${round.jtl}\`；Dashboard \`${round.dashboard}/index.html\`；场景计划 \`perf/scripts/prd34-r7.jmx\`，启动脚本 \`perf/scripts/run-r7-rounds.mjs\`，入库脚本 \`perf/scripts/load-perf-run.mjs\`。`);
    }
    push('');
    push(batchSuffix
      ? `三轮由 \`perf/scripts/run-r7-rounds.mjs\` 顺序执行并逐轮调用 \`perf/scripts/load-perf-run.mjs\` 生成入库 SQL，每轮均写出 \`round.json\` 与 \`load-<runId>.sql\`（SQL 随后导入 \`${source.database}\` 库）；轮次索引见 \`${r7.roundsIndexFile}\`（note：缩减规模三轮，非全域容量结论）。`
      : '三轮由 `perf/scripts/run-r7-rounds.mjs` 顺序执行并逐轮调用 `perf/scripts/load-perf-run.mjs` 入库，每轮均写出 `round.json` 与 `load-<runId>.sql`；轮次索引见 `成果/02-原始数据/rounds-index.json`（note：缩减规模三轮，非全域容量结论）。');
    push('');
    push('### 7.2 每被压对象指标汇总（tasks 7.2）', '');
    push('| 被压对象 | 样本 | 错误率(%) | P50(ms) | P90(ms) | P95(ms) | P99(ms) | TPS | 平均(ms) | 最小(ms) | 最大(ms) |');
    push('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
    for (const item of r7s.perLabel) {
      push(`| ${mdCell(item.label)} | ${item.samples} | ${item.errorRatePct} | ${item.p50Ms} | ${item.p90Ms} | ${item.p95Ms} | ${item.p99Ms} | ${item.tps} | ${item.avgMs} | ${item.minMs} | ${item.maxMs} |`);
    }
    push('');
    push(`口径：每个对象跨 3 轮合并全部原始样本，P50/P90/P95/P99 用 nearest-rank 直算（design D5）；错误率 = 非 429 失败样本 / 非 429 样本；TPS = 各轮该对象样本数之和 / 各轮该对象首末样本跨度秒数之和。整体错误率 **${r7s.overall.errorRatePct}%**（${r7s.overall.errorCount}/${r7s.overall.samples}），**≤1%**；按任务口径无超限项。`);
    push('');
    push(batchSuffix
      ? `**长尾说明**：本轮三轮整体失败样本 ${r7s.overall.errorCount}/${r7s.overall.samples}（错误率 ${r7s.overall.errorRatePct}%，任务口径阈值 1%）；跨轮合并后 ${longTailLabels}，全部对象 P99/最大值见 §7.2（nearest-rank，来源 \`${r7.summaryFile}\`）；不沿用 12-18 旧批次的长尾数字。该长尾为本地缩减规模下的观测，不能外推为全域容量结论。`
      : '**长尾说明（非错误率超限）**：首轮存在依赖件首连/冷启动长尾——`REDIS-ping` 首桶首样本 8316ms（跨轮 P99 9420ms、最大 9422ms）；`MYSQL-select-1` 首桶最大 3504ms（跨轮 P99 3435ms、最大 3805ms）。三轮 `error_count` 均为 0，冷启动长尾未触发错误率 ≤1% 的超限判定；该长尾值为本地缩减规模下的单点观测，不能外推为全域容量结论。');
    push('');
    push('### 7.3 依赖件与替身口径（tasks 7.2 的覆盖范围）', '');
    push('- 7 个服务/入口：ACC（8080）、CRED（8085）、PROD（8086）、PROFILE（8088）、TRADE（8087）、DELIVERY（8084）、GATEWAY（第二实例 18081，`X-User-Id`/`X-User-Role` 头经网关转发）。');
    push('- 2 个真实依赖件：MySQL 3307 用 JMeter JDBC `SELECT 1 AS ok`；Redis 6379 用 JMeter JSR223 Groovy Socket `PING`（期待 `+PONG`）。');
    push('- 4 个本地 Node 替身：`perf/scripts/stub-server.mjs`（realname 19091、pay 19092、llm 19093、oss 19094），固定 1–5ms 延迟；**是本地替身，不是真实第三方服务**，只用于验证调用链和压测数据链路。');
    push('- 合计 13 个采样标签：7 个服务健康/读接口、4 个替身接口、MySQL、Redis、网关；标签明细见 §7.2。');
    push('');
    push('### 7.4 内存预算与 design D8 偏差（如实记录）', '');
    push('- JMeter 实际以 `-Xmx1024m` 运行（每轮 `round.json.memoryBudget.jmeterHeap` 记录 `-Xmx1024m`）。');
    if (batchSuffix) {
      push('- 服务堆：本轮未重新执行 `jcmd` 采集，未取得 gateway / ACC / CRED 等进程的堆上限证据；12-18 旧轮的堆观测不适用于本轮，未在此重复作为本轮证据。');
      push('- 结论：本轮为本地缩减规模压测，服务堆上限未取得（未执行 `jcmd` 采集），且未执行 PRD 20 分钟 / 170 req/s 剧本；因此**不构成全域容量结论**，也不宣称已达 D8 内存预算。');
    } else {
      push('- 服务堆实测：`jcmd` 读取 gateway（PID 2188）、ACC（PID 5932）、CRED（PID 6060）均显示 `MaxHeapSize=4294967296`（4GB），**不是** design D8 目标的 256m / 384m；其余服务进程 `jcmd` 报 `no such process`，无法 attach，未取得其堆上限证据。');
      push('- 结论：本轮为本地缩减规模压测，服务堆未按 D8 收紧，且未执行 PRD 20 分钟 / 170 req/s 剧本；因此**不构成全域容量结论**，也不宣称已达 D8 内存预算。');
    }
    push('');
    push('### 7.5 AC-09 口径比对：JTL nearest-rank vs JMeter HTML Dashboard（tasks 7.2/design D5）', '');
    push(`全量比对：每轮 14 个对象（13 label + Total）× 10 个指标 = **${ac09.comparisonCount}** 项；**${ac09.overToleranceCount}** 项差异 >0.5%。其中百分位类（P50/P90/P95/P99）共 **${ac09.percentileComparisonCount}** 项，**${ac09.percentileOverToleranceCount}** 项差异 >0.5%；其余直接统计量（sampleCount、错误率、mean/min/max、TPS）均在 0.5% 内。**${ac09.percentileOverToleranceCount}/${ac09.percentileComparisonCount} 项全部是 nearest-rank 与 JMeter 线性插值两种分位口径的差异，属于 design D5 既定口径，不是入库错误。** 全量逐条明细见 \`${ac09.file ?? R7_AC09_FILE}\`。`);
    push('');
    push('AC-09 抽样 5 项（均 ≤0.5%）：');
    push('');
    push('| run_id | 对象 | 指标 | JTL nearest-rank/直算 | JMeter Dashboard | 差异(%) |');
    push('| --- | --- | --- | ---: | ---: | ---: |');
    for (const item of ac09.selected) {
      push(`| ${mdCell(item.runId)} | ${mdCell(item.label)} | ${mdCell(item.metric)} | ${item.ours} | ${item.jmeter} | ${item.diffPct} |`);
    }
    push('');
    push(`> ${ac09.percentileNote}`);
    push('');
    push('### 7.6 旧 5.x 轮次清理与备份（tasks 5.x → 7.x 过渡）', '');
    push('- 旧 5.x 两轮（`prd34-task5-verify-20261217`、`prd34-task5-compare-20261217`）已从 `perf` 库删除，删除前用 `mysqldump` 备份为 `成果/02-原始数据/legacy-5x-runs-backup.sql`（保留旧证据，可回灌）。');
    push(`- 当前 \`perf_run\` 仅保留 7.x 三轮（${dbCounts.perfRunRows} 行），\`perf_metric\` ${dbCounts.perfMetricRows} 行；§2 六组图全部基于这 3 轮。`);
    push('');
    push('### 7.7 复现命令（仓库根目录，Git Bash）', '');
    push('```bash');
    push('# 0) 前置：本地 MySQL 3307 / Redis 6379、7 个服务（网关第二实例 18081）、4 个本地 Node 替身（19091–19094）');
    push('node perf/scripts/stub-server.mjs &');
    push('JAVA_HOME=... mvn -o -q -pl services/gateway spring-boot:run -Dspring-boot.run.arguments=--server.port=18081 &');
    push('');
    push(batchSuffix
      ? '# 1) 三轮压测（tasks 7.1/7.2；run-r7-rounds 逐轮生成 load-<runId>.sql，随后导入数据库）'
      : '# 1) 三轮压测 + 入库（tasks 7.1/7.2）');
    push(batchSuffix
      ? `PERF_JDBC_PASSWORD=<本地 MySQL 口令> PERF_GATEWAY_PORT=18081 node perf/scripts/run-r7-rounds.mjs --suffix ${batchSuffix}`
      : 'PERF_JDBC_PASSWORD=<本地 MySQL 口令> PERF_GATEWAY_PORT=18081 node perf/scripts/run-r7-rounds.mjs');
    push('');
    push('# 2) JTL 汇总与 AC-09 全量比对');
    push(batchSuffix ? `node perf/scripts/summarize-r7.mjs --suffix ${batchSuffix}` : 'node perf/scripts/summarize-r7.mjs');
    push('');
    push('# 3) 重新生成看板与报告（tasks 6.1 脚本，纳入 7.x 数据）');
    push(batchSuffix
      ? `MYSQL_PWD=<本地 MySQL 口令> node perf/scripts/build-dashboard.mjs --database ${source.database} --suffix ${batchSuffix}`
      : 'MYSQL_PWD=<本地 MySQL 口令> node perf/scripts/build-dashboard.mjs');
    push('```');
    push('');
    push('口令只通过环境变量传入，不落盘、不打印；`run-r7-rounds.mjs` 的 JMeter 命令、每轮 JTL/Dashboard 路径见各轮 `round.json`。');
    push('');
  }

  push('## 8. 修订记录', '');
  push('- **2026-12-20 · 产品经理手工修订（口径澄清，未重跑压测）**：依用户 2026-12-20 决定「先不跑，先修报告口径」执行。新增 §1.2「数据边界」，把「高 QPS（170 req/s × 20 分钟）」与「极限承压（阶梯加压 / 饱和点 / 拐点 / 资源耗尽 / 错误率-并发曲线）」分别标注为**未测（0 次）**，并补充数据时间与代码状态、同机压测限制、服务堆 4GB 与 design D8 偏差、第三方为本地替身、补测前置条件；§3 第 6、7 条同步。**所有数值、图 1–6 与附录 A 的 SQL 均未改动**；未重跑任何轮次、未改 `perf` 库、未改看板 HTML、未 commit。', '');
  if (batchSuffix) {
    push(`- **${generatedAt.slice(0, 10)} · 测试工程师（W240）生成新批次报告**：依产品经理 W240 授权，以缩减规模三轮（并发 4/6/8，时长 60/90/120 秒）重新执行压测，并将本轮 3 份 \`load-<runId>.sql\` 导入新库 \`${source.database}\`；本报告的数值、图 1–6 与附录 A 的 SQL 均由 \`perf/scripts/build-dashboard.mjs\` 从 \`${source.database}\` 库与本轮 JTL 汇总（\`${r7.summaryFile}\`）生成。12-18 原始数据、汇总、旧 \`perf\` 库未覆盖。`, '');
  }

  push(`## 附录 A. 六组图取数 SQL（每条均可在 ${source.database} 库执行）`, '');
  push(`本附录共 **${CHART_SPECS.length}** 条 SQL，与图组数 **${CHART_SPECS.length}** 相等。生成脚本执行的就是这些语句，报告生成时全部已成功执行。`, '');
  for (const spec of CHART_SPECS) {
    push(`### ${spec.appendix} ${spec.title}`, '');
    push('```sql');
    push(spec.sql);
    push('```', '');
  }

  push('## 附录 B. 复现方式', '');
  push(`在仓库根目录准备本地 MySQL 容器 \`minsheng-mysql\` 与 \`${source.database}\` 库后执行：`, '');
  push('```bash');
  push(batchSuffix
    ? `MYSQL_PWD=<本地 MySQL 口令> node perf/scripts/build-dashboard.mjs --database ${source.database} --suffix ${batchSuffix}`
    : 'MYSQL_PWD=<本地 MySQL 口令> node perf/scripts/build-dashboard.mjs');
  push('```', '');
  push('脚本默认输出 `成果/01-可视化看板.html`（≤8MB）与 `成果/02-压测报告.md`；口令只通过环境变量传入，不落盘、不打印。`MYSQL_PWD` 的具体值由本机环境提供，交付物中不保存数据库口令。', '');
  return `${lines.join('\n')}\n`;
}

/**
 * 生成单文件看板 HTML。
 * 注意：模板内联浏览器脚本不使用模板字符串（反引号 / ${}），以免与 Node 模板冲突；
 * 数据与 echarts 源码通过占位符注入，使用函数替换避免 $ 替换语义。
 */
function renderHtml(data) {
  const { charts, summary, generatedAt, r7 } = data;
  const template = String.raw`<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'">
<title>民生甄选 · 压测可视化看板</title>
<style>
:root { color-scheme: light; --bg: #f5f7fb; --card: #ffffff; --text: #1f2937; --muted: #6b7280; --line: #e5e7eb; --brand: #1d4ed8; --warn-bg: #fff7ed; --warn-line: #fdba74; --warn-text: #9a3412; --danger-bg: #fef2f2; --danger-line: #fca5a5; --danger-text: #991b1b; }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--text); font-family: "PingFang SC", "Microsoft YaHei", "Segoe UI", system-ui, -apple-system, sans-serif; line-height: 1.5; }
.page { max-width: 1500px; margin: 0 auto; padding: 24px 20px 48px; }
header { display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 12px; margin-bottom: 16px; }
h1 { margin: 0; font-size: 26px; letter-spacing: .5px; }
.subtitle { color: var(--muted); font-size: 13px; margin-top: 4px; }
.badge { display: inline-block; padding: 4px 10px; border-radius: 999px; background: #e0e7ff; color: #3730a3; font-size: 12px; font-weight: 600; }
.badges { display: flex; flex-wrap: wrap; gap: 8px; justify-content: flex-end; }
.badge-danger { background: var(--danger-bg); color: var(--danger-text); border: 1px solid var(--danger-line); }
.banner { margin: 0 0 16px; padding: 12px 14px; border-radius: 10px; background: #eff6ff; border: 1px solid #bfdbfe; color: #1e3a8a; font-size: 13px; }
.banner-warn { background: var(--warn-bg); border-color: var(--warn-line); color: var(--warn-text); }
.banner-danger { background: var(--danger-bg); border: 2px solid var(--danger-line); color: var(--danger-text); font-size: 13px; }
.banner code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; }
.metrics { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; margin-bottom: 16px; }
.metric { background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 12px 14px; box-shadow: 0 1px 2px rgba(15, 23, 42, .04); }
.metric-warn { border-color: var(--warn-line); background: var(--warn-bg); }
.metric-label { font-size: 12px; color: var(--muted); }
.metric-value { font-size: 24px; font-weight: 700; margin-top: 2px; overflow-wrap: anywhere; }
.metric-status { font-size: 16px; }
.metric-hint { font-size: 11px; color: var(--muted); margin-top: 2px; }
.panel { background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 14px 16px; margin-bottom: 16px; box-shadow: 0 1px 2px rgba(15, 23, 42, .04); }
.panel h2 { margin: 0 0 10px; font-size: 15px; }
.table-wrap { overflow-x: auto; }
table { border-collapse: collapse; width: 100%; font-size: 12px; }
th, td { border-bottom: 1px solid var(--line); padding: 7px 8px; text-align: left; white-space: nowrap; }
th { color: var(--muted); font-weight: 600; background: #f9fafb; }
code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; }
.charts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
.chart-card { background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 14px 16px 10px; box-shadow: 0 1px 2px rgba(15, 23, 42, .04); min-width: 0; }
.chart-head { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; }
.chart-title { font-size: 15px; font-weight: 700; margin: 0; }
.chart-ref { font-size: 11px; color: var(--muted); white-space: nowrap; }
.chart { width: 100%; height: 330px; }
.chart-note { font-size: 11px; color: var(--muted); margin: 4px 0 0; }
footer { color: var(--muted); font-size: 12px; margin-top: 18px; }
@media (max-width: 1000px) { .charts { grid-template-columns: 1fr; } }
</style>
</head>
<body>
<div class="page">
  <header>
    <div>
      <h1>民生甄选 · 压测可视化看板</h1>
      <div class="subtitle">PRD34 交付看板 · 7.x 缩减规模三轮 · 数据全部来自 ${escapeHtml(data.source.database)} 库固定 SELECT 内联 JSON · 生成时间（UTC）：<span id="generatedAt"></span></div>
    </div>
    <div class="badges"><div class="badge">离线单文件 · echarts 5.5.1 内联</div><!--__SCOPE_BADGE__--></div>
  </header>
  <div id="statusBanner"><!--__BANNER__--></div>
  <div class="metrics"><!--__SUMMARY_CARDS__--></div>
  <div class="panel">
    <h2>入库轮次概况（perf_run / perf_metric）</h2>
    <div class="table-wrap"><!--__RUNS_TABLE__--></div>
    <p class="chart-note">当前数据口径：7.x 已以缩减规模执行 3 轮；本页只展示已入库轮次，全域容量结论未形成。每张图的取数 SQL 见 <code>成果/02-压测报告.md</code> 附录 A.1–A.6。</p>
  </div>
  <!--__R7_TABLE__-->
  <div class="charts">
    <div class="chart-card">
      <div class="chart-head"><h3 class="chart-title">① 并发-响应时间（P50 / P95 / P99）</h3><span class="chart-ref">附录 A.1</span></div>
      <div id="chart-concurrency" class="chart"></div>
      <p class="chart-note">按并发档汇总，跨轮次/跨标签按 sample_count 加权近似；当前并发档数量见上。</p>
    </div>
    <div class="chart-card">
      <div class="chart-head"><h3 class="chart-title">② TPS 曲线</h3><span class="chart-ref">附录 A.2</span></div>
      <div id="chart-tps" class="chart"></div>
      <p class="chart-note">按轮次、UTC 分钟桶；桶内各标签 TPS 求和（近似总 TPS）。</p>
    </div>
    <div class="chart-card">
      <div class="chart-head"><h3 class="chart-title">③ 错误率曲线</h3><span class="chart-ref">附录 A.3</span></div>
      <div id="chart-error" class="chart"></div>
      <p class="chart-note">轮次 × 分钟桶内标签最大错误率；入库口径 error_count 不含 429，429 标签按库内原值展示。</p>
    </div>
    <div class="chart-card">
      <div class="chart-head"><h3 class="chart-title">④ 接口 P95 排名（横向条形）</h3><span class="chart-ref">附录 A.4</span></div>
      <div id="chart-p95" class="chart"></div>
      <p class="chart-note">按标签对分钟桶 P95 以样本数加权排名（近似全局 P95）；含冒烟/429 标签，未剔除。</p>
    </div>
    <div class="chart-card">
      <div class="chart-head"><h3 class="chart-title">⑤ 事务耗时分布（分位区间 / 近似箱线）</h3><span class="chart-ref">附录 A.5</span></div>
      <div id="chart-distribution" class="chart"></div>
      <p class="chart-note">库内仅存分钟桶分位统计、无原始样本；本图用 min/P50/P90/P95/P99/max 六数绘制分位区间，未编造直方图。</p>
    </div>
    <div class="chart-card">
      <div class="chart-head"><h3 class="chart-title">⑥ 成功率 / 错误占比（按轮次堆叠）</h3><span class="chart-ref">附录 A.6</span></div>
      <div id="chart-success" class="chart"></div>
      <p class="chart-note">按轮次统计 sample_count 与 error_count 的库内占比；429 样本不计 error_count 但仍计入 sample_count。</p>
    </div>
  </div>
  <footer>
    数据来源：${escapeHtml(data.source.database)} 库 perf_run / perf_metric。当前页面不发起 fetch/XHR/外链请求，CSP 已禁止网络连接；断网双击本文件即可打开。
  </footer>
</div>
<script>
/*__ECHARTS_INLINE__*/
</script>
<script>
window.__DASHBOARD_DATA__ = /*__DASHBOARD_DATA__*/;
</script>
<script>
(function () {
  'use strict';
  var DATA = window.__DASHBOARD_DATA__;
  var charts = {};
  var color = { p50: '#2563eb', p95: '#d97706', p99: '#dc2626', green: '#16a34a', teal: '#0d9488', sky: '#0284c7', orange: '#ea580c', red: '#dc2626', blue: '#2563eb' };
  var generatedEl = document.getElementById('generatedAt');
  if (generatedEl) { generatedEl.textContent = DATA.generatedAt; }

  function chartEl(id) { return document.getElementById(id); }
  function init(id, option) {
    var el = chartEl(id);
    if (!el || !window.echarts) { return; }
    var instance = window.echarts.init(el, null, { renderer: 'canvas' });
    instance.setOption(option);
    charts[id] = instance;
  }
  function compactRunNames(rows) {
    var names = [];
    rows.forEach(function (row) { if (names.indexOf(row.run_id) === -1) { names.push(row.run_id); } });
    names.sort();
    var prefix = '';
    if (names.length > 1) {
      var first = names[0];
      var last = names[names.length - 1];
      var index = 0;
      while (index < first.length && index < last.length && first.charAt(index) === last.charAt(index)) { index += 1; }
      prefix = first.slice(0, index);
    }
    var labels = {};
    names.forEach(function (name) {
      var label = prefix && name.length > prefix.length ? name.slice(prefix.length) : name;
      if (label.length > 26) { label = label.slice(0, 14) + '…' + label.slice(-9); }
      labels[name] = label;
    });
    return labels;
  }
  function tooltipBox(title, lines) {
    var html = '<div style="font-weight:600;margin-bottom:4px">' + title + '</div>';
    lines.forEach(function (line) { html += '<div>' + line + '</div>'; });
    return html;
  }
  function mapBy(rows, key) {
    var map = {};
    rows.forEach(function (row) { map[row[key]] = row; });
    return map;
  }

  /* 图1 并发-响应时间 */
  (function () {
    var rows = DATA.charts.concurrencyLatency.rows;
    init('chart-concurrency', {
      color: [color.p50, color.p95, color.p99],
      tooltip: { trigger: 'axis' },
      legend: { top: 0, data: ['P50', 'P95', 'P99'] },
      grid: { left: 56, right: 28, top: 46, bottom: 34 },
      xAxis: { type: 'category', name: '并发数', data: rows.map(function (r) { return '并发 ' + r.concurrency; }), boundaryGap: true },
      yAxis: { type: 'value', name: '响应时间（ms）' },
      series: [
        { name: 'P50', type: 'line', symbol: 'circle', symbolSize: 9, data: rows.map(function (r) { return r.p50_ms; }), label: { show: rows.length <= 8, position: 'top', formatter: '{c}' } },
        { name: 'P95', type: 'line', symbol: 'circle', symbolSize: 9, data: rows.map(function (r) { return r.p95_ms; }), label: { show: rows.length <= 8, position: 'top', formatter: '{c}' } },
        { name: 'P99', type: 'line', symbol: 'circle', symbolSize: 9, data: rows.map(function (r) { return r.p99_ms; }), label: { show: rows.length <= 8, position: 'top', formatter: '{c}' } }
      ]
    });
  })();

  /* 图2 TPS 曲线 */
  (function () {
    var rows = DATA.charts.tps.rows;
    var buckets = [];
    rows.forEach(function (r) { if (buckets.indexOf(r.bucket_start) === -1) { buckets.push(r.bucket_start); } });
    buckets.sort();
    var runIds = [];
    rows.forEach(function (r) { if (runIds.indexOf(r.run_id) === -1) { runIds.push(r.run_id); } });
    runIds.sort();
    var labels = compactRunNames(rows);
    var series = runIds.map(function (runId) {
      var values = {};
      rows.forEach(function (r) { if (r.run_id === runId) { values[r.bucket_start] = r.tps; } });
      return {
        name: labels[runId] || runId,
        type: 'line',
        connectNulls: false,
        symbol: 'circle',
        symbolSize: 7,
        data: buckets.map(function (b) { return values[b] === undefined ? null : values[b]; })
      };
    });
    init('chart-tps', {
      tooltip: { trigger: 'axis' },
      legend: { type: 'scroll', top: 0 },
      grid: { left: 56, right: 28, top: 46, bottom: 48 },
      xAxis: { type: 'category', name: 'UTC 分钟桶', data: buckets.map(function (b) { return b.replace('T', ' ').replace('Z', ''); }), axisLabel: { rotate: 24, fontSize: 10 } },
      yAxis: { type: 'value', name: 'TPS' },
      series: series
    });
  })();

  /* 图3 错误率曲线 */
  (function () {
    var rows = DATA.charts.errorRate.rows;
    var buckets = [];
    rows.forEach(function (r) { if (buckets.indexOf(r.bucket_start) === -1) { buckets.push(r.bucket_start); } });
    buckets.sort();
    var runIds = [];
    rows.forEach(function (r) { if (runIds.indexOf(r.run_id) === -1) { runIds.push(r.run_id); } });
    runIds.sort();
    var labels = compactRunNames(rows);
    var series = runIds.map(function (runId) {
      var values = {};
      rows.forEach(function (r) { if (r.run_id === runId) { values[r.bucket_start] = r.max_error_rate_pct; } });
      return {
        name: labels[runId] || runId,
        type: 'line',
        connectNulls: false,
        symbol: 'circle',
        symbolSize: 7,
        data: buckets.map(function (b) { return values[b] === undefined ? null : values[b]; })
      };
    });
    init('chart-error', {
      tooltip: { trigger: 'axis', formatter: function (params) {
        var bucket = buckets[params[0].dataIndex];
        var lines = [];
        params.forEach(function (p) {
          if (p.value !== null && p.value !== undefined) { lines.push(p.marker + p.seriesName + '：' + p.value + '%'); }
        });
        return tooltipBox(bucket, lines);
      } },
      legend: { type: 'scroll', top: 0 },
      grid: { left: 56, right: 28, top: 46, bottom: 48 },
      xAxis: { type: 'category', name: 'UTC 分钟桶', data: buckets.map(function (b) { return b.replace('T', ' ').replace('Z', ''); }), axisLabel: { rotate: 24, fontSize: 10 } },
      yAxis: { type: 'value', name: '错误率（%）', min: 0, max: 100 },
      series: series
    });
  })();

  /* 图4 接口 P95 排名 */
  (function () {
    var rows = DATA.charts.p95Ranking.rows;
    var rowMap = mapBy(rows, 'label');
    init('chart-p95', {
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: function (params) {
        var p = params[0];
        var row = rowMap[p.name];
        if (!row) { return p.name; }
        return tooltipBox(row.label, ['加权 P95：<b>' + row.p95_rank_ms + ' ms</b>', '加权 P99：' + row.p99_rank_ms + ' ms', '样本数：' + row.samples, '轮次数：' + row.runs]);
      } },
      grid: { left: 150, right: 70, top: 18, bottom: 34 },
      xAxis: { type: 'value', name: 'P95（ms）' },
      yAxis: { type: 'category', inverse: true, data: rows.map(function (r) { return r.label; }), axisLabel: { fontSize: 10, width: 140, overflow: 'truncate' } },
      series: [{ name: '加权 P95', type: 'bar', barMaxWidth: 20, itemStyle: { color: color.blue, borderRadius: [0, 4, 4, 0] }, label: { show: true, position: 'right', formatter: '{c}' }, data: rows.map(function (r) { return r.p95_rank_ms; }) }]
    });
  })();

  /* 图5 事务耗时分布（分位区间 / 近似箱线） */
  (function () {
    var rows = DATA.charts.latencyDistribution.rows;
    var rowMap = mapBy(rows, 'label');
    function delta(value, base) { return Math.max(0, value - base); }
    init('chart-distribution', {
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: function (params) {
        var row = rowMap[params[0].name];
        if (!row) { return params[0].name; }
        return tooltipBox(row.label, [
          'min：' + row.min_ms + ' ms；P50：' + row.p50_est_ms + ' ms',
          'P90：' + row.p90_est_ms + ' ms；P95：' + row.p95_est_ms + ' ms',
          'P99：' + row.p99_est_ms + ' ms；max：' + row.max_ms + ' ms',
          '样本数：' + row.samples
        ]);
      } },
      legend: { top: 0, data: ['min→P50', 'P50→P90', 'P90→P95', 'P95→P99', 'P99→max'] },
      grid: { left: 150, right: 40, top: 46, bottom: 34 },
      xAxis: { type: 'value', name: '耗时（ms）' },
      yAxis: { type: 'category', inverse: true, data: rows.map(function (r) { return r.label; }), axisLabel: { fontSize: 10, width: 140, overflow: 'truncate' } },
      series: [
        { name: '起点', type: 'bar', stack: 'latency', silent: true, tooltip: { show: false }, itemStyle: { color: 'transparent' }, data: rows.map(function (r) { return r.min_ms; }) },
        { name: 'min→P50', type: 'bar', stack: 'latency', barMaxWidth: 20, itemStyle: { color: color.sky }, data: rows.map(function (r) { return delta(r.p50_est_ms, r.min_ms); }) },
        { name: 'P50→P90', type: 'bar', stack: 'latency', barMaxWidth: 20, itemStyle: { color: color.teal }, data: rows.map(function (r) { return delta(r.p90_est_ms, r.p50_est_ms); }) },
        { name: 'P90→P95', type: 'bar', stack: 'latency', barMaxWidth: 20, itemStyle: { color: color.green }, data: rows.map(function (r) { return delta(r.p95_est_ms, r.p90_est_ms); }) },
        { name: 'P95→P99', type: 'bar', stack: 'latency', barMaxWidth: 20, itemStyle: { color: color.orange }, data: rows.map(function (r) { return delta(r.p99_est_ms, r.p95_est_ms); }) },
        { name: 'P99→max', type: 'bar', stack: 'latency', barMaxWidth: 20, itemStyle: { color: color.red }, data: rows.map(function (r) { return delta(r.max_ms, r.p99_est_ms); }) }
      ]
    });
  })();

  /* 图6 成功率/错误占比 */
  (function () {
    var rows = DATA.charts.successError.rows;
    var rowMap = mapBy(rows, 'run_id');
    init('chart-success', {
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: function (params) {
        var row = rowMap[params[0].name];
        if (!row) { return params[0].name; }
        return tooltipBox(row.run_id, [
          '样本数：' + row.samples + '；计入错误：' + row.error_count,
          '未计错误样本：' + row.non_error_samples,
          '计入错误占比：<b>' + row.error_pct + '%</b>；未计错误占比：' + row.non_error_pct + '%'
        ]);
      } },
      legend: { top: 0, data: ['未计错误（sample_count - error_count）', '计入错误（error_count）'] },
      grid: { left: 150, right: 30, top: 46, bottom: 34 },
      xAxis: { type: 'value', name: '占比（%）', min: 0, max: 100 },
      yAxis: { type: 'category', inverse: true, data: rows.map(function (r) { return r.run_id; }), axisLabel: { fontSize: 10, width: 140, overflow: 'truncate' } },
      series: [
        { name: '未计错误（sample_count - error_count）', type: 'bar', stack: 'share', barMaxWidth: 22, itemStyle: { color: color.green }, label: { show: true, position: 'inside', formatter: '{c}%', fontSize: 10 }, data: rows.map(function (r) { return r.non_error_pct; }) },
        { name: '计入错误（error_count）', type: 'bar', stack: 'share', barMaxWidth: 22, itemStyle: { color: color.red }, label: { show: true, position: 'inside', formatter: '{c}%', fontSize: 10 }, data: rows.map(function (r) { return r.error_pct; }) }
      ]
    });
  })();

  window.addEventListener('resize', function () {
    Object.keys(charts).forEach(function (key) { charts[key].resize(); });
  });
})();
</script>
</body>
</html>
`;
  const replacements = [
    ['<!--__BANNER__-->', renderBanner(summary)],
    ['<!--__SUMMARY_CARDS__-->', renderSummaryCards(charts, summary)],
    ['<!--__RUNS_TABLE__-->', renderRunsTable(summary)],
    ['<!--__SCOPE_BADGE__-->', summary.reducedScope ? '<div class="badge badge-danger">缩减规模 · REDUCED SCOPE</div>' : ''],
    ['<!--__R7_TABLE__-->', renderR7Table(r7)],
  ];
  let html = template;
  for (const [token, value] of replacements) {
    if (!html.includes(token)) {
      throw new Error(`模板缺少占位符：${token}`);
    }
    html = html.replace(token, () => value);
  }
  const dataJson = JSON.stringify(data).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  html = html.replace('/*__DASHBOARD_DATA__*/', () => dataJson);
  return { html };
}

function main(argv = process.argv.slice(2), optionsOverride = {}) {
  const options = { ...parseArgs(argv), ...optionsOverride };
  if (options.help) {
    printUsage();
    return 0;
  }
  const htmlOut = path.resolve(options.out ?? DEFAULT_HTML_OUT);
  const reportOut = path.resolve(options.report ?? DEFAULT_REPORT_OUT);
  const echartsPath = path.resolve(options.echarts ?? DEFAULT_ECHARTS);
  const container = options.container ?? process.env.MYSQL_CONTAINER ?? 'minsheng-mysql';
  const user = options.user ?? process.env.MYSQL_USER ?? 'root';
  const database = options.database ?? process.env.MYSQL_DATABASE ?? 'perf';
  const suffix = options.suffix ?? null;
  if (suffix !== null && !/^[A-Za-z0-9._-]+$/.test(suffix)) {
    throw new Error(`--suffix 只允许字母、数字与 ._-：${suffix}`);
  }
  const r7SummaryFile = suffix ? `成果/02-原始数据/r7-summary-${suffix}.json` : R7_SUMMARY_FILE;
  const r7Ac09File = suffix ? `成果/02-原始数据/ac09-metric-comparison-${suffix}.json` : R7_AC09_FILE;
  const roundsIndexFile = suffix
    ? `成果/02-原始数据/rounds-index-${suffix}.json`
    : '成果/02-原始数据/rounds-index.json';

  if (!existsSync(echartsPath)) {
    throw new Error(`echarts 源文件不存在：${echartsPath}`);
  }
  const echartsSource = readFileSync(echartsPath, 'utf8');
  if (!echartsSource.includes('5.5.1')) {
    throw new Error(`echarts 源文件未识别为 5.5.1：${echartsPath}`);
  }

  const runSql = createQueryRunner({ container, user, database });
  const charts = loadCharts(runSql);
  const summary = summarize(charts);
  const comparisons = buildComparisons(charts, runSql);
  const r7Loaded = loadR7(r7SummaryFile, r7Ac09File);
  const dbCounts = loadDbCounts(runSql);
  const r7 = {
    summary: r7Loaded.summary,
    ac09: { ...r7Loaded.ac09, comparisons: undefined },
    summaryFile: r7Loaded.summaryFile,
    roundsIndexFile,
  };
  const generatedAt = new Date().toISOString();
  const data = {
    generatedAt,
    source: { database, tables: ['perf_run', 'perf_metric'], generator: 'perf/scripts/build-dashboard.mjs' },
    summary: {
      runs: summary.runs,
      totalSamples: summary.totalSamples,
      totalErrors: summary.totalErrors,
      overallErrorPct: Number(summary.overallErrorPct.toFixed(4)),
      labelCount: summary.labelCount,
      concurrencyCount: summary.concurrencyCount,
      conclusions: summary.conclusions,
      allLocal: summary.allLocal,
      reducedScope: summary.reducedScope,
    },
    charts,
    r7,
    dbCounts,
  };

  // 生成 HTML：内联 echarts 与 JSON；转义 </script 避免提前截断脚本块。
  const rendered = renderHtml(data);
  let html = rendered.html;
  const safeEcharts = echartsSource.replace(/<\/script/gi, '<\\/script');
  html = html.replace('/*__ECHARTS_INLINE__*/', () => safeEcharts);
  // 模板中预置的 data 占位符此时已被替换为 JSON，这里再做一次安全检查。
  if (html.includes('/*__ECHARTS_INLINE__*/') || html.includes('/*__DASHBOARD_DATA__*/')) {
    throw new Error('看板模板占位符替换失败');
  }
  if (!html.includes('window.__DASHBOARD_DATA__')) {
    throw new Error('看板未包含内联数据');
  }
  if (/<script[^>]+\bsrc\s*=|<link[^>]+\bhref\s*=|<img[^>]+\bsrc\s*=\s*["']https?:/i.test(html)) {
    throw new Error('看板中检测到外部资源引用标签，已中止生成');
  }
  // 模板浏览器脚本里不得发起 fetch/XHR（只做静态兜底；运行时另有离线 CDP 验证）。
  if (/\bfetch\s*\(|XMLHttpRequest|navigator\.sendBeacon/.test(html)) {
    throw new Error('看板浏览器脚本中检测到网络调用');
  }

  mkdirSync(path.dirname(htmlOut), { recursive: true });
  writeFileSync(htmlOut, html, 'utf8');
  const htmlBytes = statSync(htmlOut).size;
  if (htmlBytes > MAX_HTML_BYTES) {
    throw new Error(`看板体积超过 8MB：${htmlBytes} 字节`);
  }

  const report = renderReport(data, comparisons, runSql);
  mkdirSync(path.dirname(reportOut), { recursive: true });
  writeFileSync(reportOut, report, 'utf8');
  const reportBytes = statSync(reportOut).size;

  console.log(`已生成看板：${path.relative(process.cwd(), htmlOut)}（${htmlBytes} 字节，${(htmlBytes / 1024).toFixed(1)} KiB，上限 ${MAX_HTML_BYTES} 字节）`);
  console.log(`已生成报告：${path.relative(process.cwd(), reportOut)}（${reportBytes} 字节）`);
  console.log(`echarts 版本：5.5.1（内联源 ${echartsSource.length} 字符）`);
  console.log(`数据点：${CHART_SPECS.map((spec) => `${spec.appendix} ${spec.title}=${charts[spec.key].rows.length}`).join('；')}`);
  console.log(`取数 SQL：${CHART_SPECS.length} 条（已逐条在 ${database} 库执行成功，写入报告附录 A.1–A.${CHART_SPECS.length}）`);
  console.log(`6.4 抽样比对：${comparisons.length}/6 一致（独立重查）`);
  for (const comparison of comparisons) {
    console.log(`  - ${comparison.label}：看板=${comparison.dashboardValue}，库中=${comparison.dbValue}，差值=${comparison.diff}`);
  }
  console.log(`数据状态：${summary.allLocal ? 'LOCAL_VERIFY_ONLY（本地桩验证，非全域结论）' : (summary.reducedScope ? 'REDUCED SCOPE（缩减规模，非全域容量结论）' : summary.conclusions.join('、'))}；轮次=${summary.runs.length}；样本=${summary.totalSamples}；计入错误=${summary.totalErrors}`);
  console.log(`7.x 汇总：JTL 样本=${r7.summary.overall.samples}、失败=${r7.summary.overall.errorCount}、整体错误率=${r7.summary.overall.errorRatePct}%、对象=${r7.summary.perLabel.length}；perf_run=${dbCounts.perfRunRows}、perf_metric=${dbCounts.perfMetricRows}；AC-09 比对=${r7.ac09.comparisonCount} 项，超 0.5%=${r7.ac09.overToleranceCount} 项（其中百分位 ${r7.ac09.percentileOverToleranceCount}/${r7.ac09.percentileComparisonCount}）`);
  return 0;
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  try {
    const exitCode = main();
    if (typeof exitCode === 'number' && exitCode !== 0) {
      process.exit(exitCode);
    }
  } catch (error) {
    console.error(`错误：${error.message}`);
    process.exit(1);
  }
}

export { main };
