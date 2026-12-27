#!/usr/bin/env node
/**
 * 把一份 JMeter JTL 聚合成 perf 库的轮次与采样点，并生成幂等 SQL（PRD 34 §9.1 / design D5）。
 *
 * 用法：
 *   node perf/scripts/load-perf-run.mjs --jtl <file.jtl> --run-id <id> [选项]
 *
 * 必填：
 *   --jtl <file>           JMeter CSV 格式 JTL
 *   --run-id <id>          轮次唯一标识；1~64 位，只允许字母、数字、点、下划线和连字符
 * 可选：
 *   --out <file|dir>       输出 SQL 文件或目录；缺省为 JTL 同目录下的 load-<run-id>.sql
 *   --scenario <name>      场景名；缺省为 JTL 文件名（去掉 .jtl），最长 128 字符
 *   --concurrency <n>      并发数；缺省 1，必须为正整数
 *   --duration-seconds <n> 持续秒数；缺省按 JTL 首样本开始到末样本结束向上取整
 *   --target-env <name>    目标环境；缺省 local，最长 64 字符
 *   --conclusion <text>    结论；缺省 UNKNOWN，最长 64 字符
 *
 * 聚合口径（与 perf/scripts/summarize-jtl.mjs、rate-curve.mjs 及 JMeter HTML Dashboard 对齐）：
 *   - 时间桶：按 UTC 整分钟对齐，bucket_start = floor(timeStamp / 60000) * 60000；
 *     只输出有样本的桶，行数 = label × 有样本的分钟桶数。
 *   - 样本数、平均值、P50/P90/P95/P99、最小值、最大值均基于桶内样本；
 *     百分位复用 lib/jtl.mjs 的 nearest-rank 实现。
 *   - 错误数：!success 且 responseCode != '429'；429 单列，不计入错误数。
 *   - 错误率（百分比 0~100）：error_count / (sample_count - 429 样本数) * 100；
 *     分母为 0 时记 0。429 与冒烟标签保留原始 label，由报告单列说明。
 *   - TPS：sample_count / max(末样本(timeStamp + elapsed) - 首样本 timeStamp, 1 秒)；
 *     即桶内该 label 实际观测时长上的吞吐量，和 JMeter 报告单标签 throughput 口径一致。
 *   - 开始时间：全部样本的最小 timeStamp；结束时间：全部样本的最大 timeStamp + elapsed；
 *     时间一律按 UTC 写入 DATETIME(3) 字面量。
 *   - SQL 用唯一键 + ON DUPLICATE KEY UPDATE 保证重复导入不增行；同一 run_id 重新导入
 *     应使用同一份 JTL，否则残留的旧 label/旧分钟桶行不会被自动删除。
 */
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { readJtl, percentile } from './lib/jtl.mjs';

const BUCKET_MS = 60_000;
const METRIC_BATCH_SIZE = 200;
const RUN_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

function printUsage() {
  console.log(`用法：node perf/scripts/load-perf-run.mjs --jtl <file.jtl> --run-id <id> [选项]
选项：
  --out <file|dir>        SQL 输出路径或目录（缺省：JTL 同目录/load-<run-id>.sql）
  --scenario <name>       场景名（缺省：JTL 文件名，最长 128 字符）
  --concurrency <n>       并发数（缺省：1）
  --duration-seconds <n>  持续秒数（缺省：JTL 首末样本跨度向上取整）
  --target-env <name>     目标环境（缺省：local，最长 64 字符）
  --conclusion <text>     结论（缺省：UNKNOWN，最长 64 字符）
  -h, --help              显示本帮助`);
}

function parseArgs(argv) {
  const options = {};
  const takesValue = new Set([
    'jtl', 'run-id', 'out', 'scenario', 'concurrency',
    'duration-seconds', 'target-env', 'conclusion',
  ]);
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

function requireString(value, name, maxLength) {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`${name} 不能为空`);
  }
  if (value.length > maxLength) {
    throw new Error(`${name} 超过 ${maxLength} 个字符：当前 ${value.length}`);
  }
  return value;
}

function parsePositiveInt(raw, name, fallback) {
  if (raw === undefined) {
    return fallback;
  }
  if (!/^[1-9][0-9]*$/.test(raw)) {
    throw new Error(`${name} 必须为正整数：${raw}`);
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value)) {
    throw new Error(`${name} 超出安全整数范围：${raw}`);
  }
  return value;
}

/** 长度校验（JS length 对 BMP 外字符按 2 计，只会更严格）。 */
function checkLength(value, name, maxLength) {
  if (value.length > maxLength) {
    throw new Error(`${name} 超过 ${maxLength} 个字符：${value.length}`);
  }
  return value;
}

/** MySQL/MariaDB 字符串字面量转义（保留反斜杠与单引号，不拼接未转义标识符）。 */
function sqlString(value) {
  const escaped = String(value)
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "''")
    .replace(/\0/g, '\\0')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\x1a/g, '\\Z');
  return `'${escaped}'`;
}

function pad(value, width = 2) {
  return String(value).padStart(width, '0');
}

/** 毫秒时间戳转为 UTC 的 DATETIME(3) 字面量（不带时区后缀）。 */
function formatUtcDateTime(ms) {
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`非法时间戳：${ms}`);
  }
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} `
    + `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`
    + `.${pad(date.getUTCMilliseconds(), 3)}`;
}

function fixed(value, digits) {
  const number = Number(value);
  if (!Number.isFinite(number)) {
    throw new Error(`非法数值：${value}`);
  }
  return number.toFixed(digits);
}

/** 注释行内不能出现换行，避免元数据破坏 SQL 注释结构。 */
function commentSafe(value) {
  return String(value).replace(/[\r\n]+/g, ' ');
}

/** 按 label × UTC 整分钟桶聚合；返回按 label、bucket 升序排列的聚合行。 */
export function aggregateSamples(samples) {
  if (!Array.isArray(samples) || samples.length === 0) {
    throw new Error('JTL 中没有样本，无法生成压测入库数据');
  }
  const byLabel = new Map();
  for (const sample of samples) {
    if (!sample.label) {
      throw new Error('JTL 样本缺少 label');
    }
    checkLength(sample.label, 'label', 255);
    if (!Number.isFinite(sample.timeStamp) || sample.timeStamp <= 0) {
      throw new Error(`样本 timeStamp 非法：${sample.timeStamp}`);
    }
    if (!Number.isFinite(sample.elapsed) || sample.elapsed < 0) {
      throw new Error(`样本 elapsed 非法：${sample.elapsed}（label=${sample.label}）`);
    }
    const bucketStart = Math.floor(sample.timeStamp / BUCKET_MS) * BUCKET_MS;
    if (!byLabel.has(sample.label)) {
      byLabel.set(sample.label, new Map());
    }
    const buckets = byLabel.get(sample.label);
    if (!buckets.has(bucketStart)) {
      buckets.set(bucketStart, []);
    }
    buckets.get(bucketStart).push(sample);
  }

  const rows = [];
  const labels = [...byLabel.keys()].sort();
  for (const label of labels) {
    const buckets = byLabel.get(label);
    for (const bucketStart of [...buckets.keys()].sort((a, b) => a - b)) {
      const group = buckets.get(bucketStart);
      const elapsedValues = group.map((sample) => sample.elapsed);
      const sampleCount = group.length;
      const sumElapsed = elapsedValues.reduce((total, value) => total + value, 0);
      let minMs = Infinity;
      let maxMs = -Infinity;
      for (const value of elapsedValues) {
        if (value < minMs) {
          minMs = value;
        }
        if (value > maxMs) {
          maxMs = value;
        }
      }
      const throttledCount = group.filter((sample) => sample.responseCode === '429').length;
      const errorCount = group.filter(
        (sample) => !sample.success && sample.responseCode !== '429',
      ).length;
      const denominator = sampleCount - throttledCount;
      const errorRate = denominator > 0 ? (errorCount / denominator) * 100 : 0;
      let firstStart = Infinity;
      let lastEnd = -Infinity;
      for (const sample of group) {
        if (sample.timeStamp < firstStart) {
          firstStart = sample.timeStamp;
        }
        const end = sample.timeStamp + sample.elapsed;
        if (end > lastEnd) {
          lastEnd = end;
        }
      }
      const observedSeconds = Math.max((lastEnd - firstStart) / 1000, 1);
      rows.push({
        label,
        bucketStart,
        sampleCount,
        avgMs: sumElapsed / sampleCount,
        p50Ms: percentile(elapsedValues, 50),
        p90Ms: percentile(elapsedValues, 90),
        p95Ms: percentile(elapsedValues, 95),
        p99Ms: percentile(elapsedValues, 99),
        minMs,
        maxMs,
        errorCount,
        throttledCount,
        errorRate,
        tps: sampleCount / observedSeconds,
      });
    }
  }
  return rows;
}

function buildInsertRunSql(run) {
  const columns = [
    'run_id', 'scenario_name', 'started_at', 'ended_at', 'concurrency',
    'duration_seconds', 'target_env', 'conclusion',
  ];
  const values = [
    sqlString(run.runId),
    sqlString(run.scenarioName),
    sqlString(formatUtcDateTime(run.startedAt)),
    sqlString(formatUtcDateTime(run.endedAt)),
    String(run.concurrency),
    String(run.durationSeconds),
    sqlString(run.targetEnv),
    sqlString(run.conclusion),
  ];
  const updates = columns.slice(1).map((column) => `${column} = VALUES(${column})`).join(',\n  ');
  return `INSERT INTO perf_run (${columns.join(', ')})\n`
    + `VALUES (${values.join(', ')})\n`
    + `ON DUPLICATE KEY UPDATE\n  ${updates};`;
}

function buildInsertMetricSql(runId, rows) {
  const columns = [
    'run_id', 'label', 'bucket_start', 'sample_count', 'avg_ms', 'p50_ms', 'p90_ms',
    'p95_ms', 'p99_ms', 'min_ms', 'max_ms', 'error_count', 'error_rate', 'tps',
  ];
  const updateColumns = columns.slice(3);
  const statements = [];
  for (let offset = 0; offset < rows.length; offset += METRIC_BATCH_SIZE) {
    const batch = rows.slice(offset, offset + METRIC_BATCH_SIZE);
    const tuples = batch.map((row) => `(${[
      sqlString(runId),
      sqlString(row.label),
      sqlString(formatUtcDateTime(row.bucketStart)),
      String(row.sampleCount),
      fixed(row.avgMs, 3),
      fixed(row.p50Ms, 3),
      fixed(row.p90Ms, 3),
      fixed(row.p95Ms, 3),
      fixed(row.p99Ms, 3),
      fixed(row.minMs, 3),
      fixed(row.maxMs, 3),
      String(row.errorCount),
      fixed(row.errorRate, 4),
      fixed(row.tps, 3),
    ].join(', ')})`);
    const updates = updateColumns.map((column) => `${column} = VALUES(${column})`).join(',\n  ');
    statements.push(
      `INSERT INTO perf_metric (${columns.join(', ')})\n`
      + `VALUES\n  ${tuples.join(',\n  ')}\n`
      + `ON DUPLICATE KEY UPDATE\n  ${updates};`,
    );
  }
  return statements.join('\n\n');
}

export function buildSql({ jtlFile, samples, runId, scenarioName, concurrency, durationSeconds, targetEnv, conclusion, rows }) {
  if (!Array.isArray(samples) || samples.length === 0) {
    throw new Error('缺少 JTL 样本，无法生成 SQL');
  }
  let startedAt = Infinity;
  let endedAt = -Infinity;
  for (const sample of samples) {
    if (sample.timeStamp < startedAt) {
      startedAt = sample.timeStamp;
    }
    const end = sample.timeStamp + sample.elapsed;
    if (end > endedAt) {
      endedAt = end;
    }
  }
  const actualSpanMs = endedAt - startedAt;
  const effectiveDuration = durationSeconds ?? Math.max(1, Math.ceil(actualSpanMs / 1000));
  if (!Number.isSafeInteger(effectiveDuration) || effectiveDuration <= 0) {
    throw new Error(`duration_seconds 必须为正整数：${durationSeconds}`);
  }
  const run = { runId, scenarioName, startedAt, endedAt, concurrency, durationSeconds: effectiveDuration, targetEnv, conclusion };
  const labelCount = new Set(rows.map((row) => row.label)).size;
  const header = [
    '-- 压测数据入库 SQL（由 perf/scripts/load-perf-run.mjs 生成，请勿手工编辑）',
    `-- 源 JTL：${commentSafe(path.basename(jtlFile))}`,
    `-- run_id：${commentSafe(runId)}`,
    `-- 场景：${commentSafe(scenarioName)}；并发：${concurrency}；目标环境：${commentSafe(targetEnv)}；结论：${commentSafe(conclusion)}`,
    `-- 样本数：${samples.length}；label 数：${labelCount}；分钟桶行数（perf_metric）：${rows.length}`,
    `-- 轮次时间（UTC）：${formatUtcDateTime(startedAt)} ~ ${formatUtcDateTime(endedAt)}；持续 ${effectiveDuration} 秒`,
    '-- 口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429 样本数)*100；',
    '--       TPS=sample_count/max(末样本结束-首样本开始, 1 秒)；429 与冒烟 label 保留原值、由报告单列。',
    `-- 生成时间（UTC）：${new Date().toISOString()}`,
  ].join('\n');
  return `${header}\nSTART TRANSACTION;\n\n${buildInsertRunSql(run)}\n\n${buildInsertMetricSql(runId, rows)}\n\nCOMMIT;\n`;
}

function readJtlSamples(jtlFile) {
  const { samples } = readJtl(jtlFile);
  if (samples.length === 0) {
    throw new Error(`JTL 中没有样本：${jtlFile}`);
  }
  return samples;
}

function resolveOutPath(out, jtlFile, runId) {
  if (!out) {
    return path.join(path.dirname(jtlFile), `load-${runId}.sql`);
  }
  const isDirectory = out.endsWith('/') || out.endsWith('\\')
    || (existsSync(out) && statSync(out).isDirectory());
  return isDirectory ? path.join(out, `load-${runId}.sql`) : out;
}

export function main(argv = process.argv.slice(2)) {
  const options = parseArgs(argv);
  if (options.help) {
    printUsage();
    return 0;
  }
  if (!options.jtl) {
    throw new Error('缺少必填参数 --jtl');
  }
  if (!options['run-id']) {
    throw new Error('缺少必填参数 --run-id');
  }
  const runId = options['run-id'];
  if (!RUN_ID_PATTERN.test(runId)) {
    throw new Error(`run_id 不合法（1~64 位，仅字母、数字、点、下划线、连字符）：${runId}`);
  }
  const jtlFile = path.resolve(options.jtl);
  if (!existsSync(jtlFile)) {
    throw new Error(`JTL 不存在：${jtlFile}`);
  }
  const defaultScenario = path.basename(jtlFile).replace(/\.jtl$/i, '');
  const scenarioName = checkLength(
    requireString(options.scenario ?? defaultScenario, 'scenario', 128), 'scenario_name', 128,
  );
  const targetEnv = checkLength(
    requireString(options['target-env'] ?? 'local', 'target_env', 64), 'target_env', 64,
  );
  const conclusion = checkLength(
    requireString(options.conclusion ?? 'UNKNOWN', 'conclusion', 64), 'conclusion', 64,
  );
  const concurrency = parsePositiveInt(options.concurrency, 'concurrency', 1);
  const durationSeconds = options['duration-seconds'] === undefined
    ? undefined
    : parsePositiveInt(options['duration-seconds'], 'duration-seconds', undefined);

  const samples = readJtlSamples(jtlFile);
  const rows = aggregateSamples(samples);
  const sql = buildSql({
    jtlFile, samples, runId, scenarioName, concurrency, durationSeconds, targetEnv, conclusion, rows,
  });
  const outFile = path.resolve(resolveOutPath(options.out, jtlFile, runId));
  mkdirSync(path.dirname(outFile), { recursive: true });
  writeFileSync(outFile, sql, 'utf8');

  const labelCount = new Set(rows.map((row) => row.label)).size;
  console.log(`已生成 SQL：${outFile}`);
  console.log(`run_id=${runId} 样本数=${samples.length} label数=${labelCount} 分钟桶行数=${rows.length}`);
  console.log('口径：UTC 整分钟桶；错误数不含 429；错误率=error_count/(sample_count-429样本数)*100；TPS=sample_count/max(末样本结束-首样本开始,1秒)；429 与冒烟 label 保留原值、报告中单列。');
  for (const label of [...new Set(rows.map((row) => row.label))].sort()) {
    const labelRows = rows.filter((row) => row.label === label);
    const buckets = labelRows.map((row) => formatUtcDateTime(row.bucketStart)).join(', ');
    console.log(`label=${label} 桶数=${labelRows.length} 桶=[${buckets}]`);
  }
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
    printUsage();
    process.exit(1);
  }
}
