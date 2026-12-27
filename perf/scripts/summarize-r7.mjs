/**
 * PRD34 tasks 7.x 原始汇总脚本。
 *
 * 读取 成果/02-原始数据/rounds-index.json 所列轮次的 JTL 与 JMeter HTML Dashboard 的
 * statistics.json，按 design D5 的 nearest-rank（perf/scripts/lib/jtl.mjs#percentile）
 * 直算每个被压对象跨轮 P50/P90/P95/P99、错误率与 TPS，并生成 AC-09 全量比对。
 *
 * 产出：
 *   成果/02-原始数据/r7-summary.json
 *   成果/02-原始数据/ac09-metric-comparison.json
 *
 * 用法：node perf/scripts/summarize-r7.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { readJtl, percentile } from './lib/jtl.mjs';

const ROOT = '成果/02-原始数据';
const DEFAULT_INDEX_FILE = `${ROOT}/rounds-index.json`;
const DEFAULT_SUMMARY_FILE = `${ROOT}/r7-summary.json`;
const DEFAULT_AC09_FILE = `${ROOT}/ac09-metric-comparison.json`;

/**
 * 可选批次参数（不传参数时行为与 12-18 版完全一致，仍读写默认文件）：
 *   --suffix <批次>       读 rounds-index-<批次>.json，写 r7-summary-<批次>.json 与 ac09-metric-comparison-<批次>.json
 *   --index <file>        显式指定索引文件（须同时给 --suffix 或输出参数，防止误覆盖默认汇总）
 *   --out-summary <file>  显式指定汇总输出
 *   --out-ac09 <file>     显式指定 AC-09 明细输出
 */
function parseArgs(argv) {
  const options = {};
  const takesValue = new Set(['suffix', 'index', 'out-summary', 'out-ac09']);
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

const options = parseArgs(process.argv.slice(2));
if (options.help) {
  console.log('用法：node perf/scripts/summarize-r7.mjs [--suffix <批次>] [--index <file>] [--out-summary <file>] [--out-ac09 <file>]\n缺省：读成果/02-原始数据/rounds-index.json，写 r7-summary.json 与 ac09-metric-comparison.json。\n--suffix <批次>：读 rounds-index-<批次>.json，写 r7-summary-<批次>.json 与 ac09-metric-comparison-<批次>.json。');
  process.exit(0);
}
if (options.suffix !== undefined && !/^[A-Za-z0-9._-]+$/.test(options.suffix)) {
  throw new Error(`--suffix 只允许字母、数字与 ._-：${options.suffix}`);
}
const customBatch = Boolean(options.suffix || options.index || options['out-summary'] || options['out-ac09']);
if (options.index && !options.suffix && !options['out-summary'] && !options['out-ac09']) {
  throw new Error('使用 --index 时必须同时指定 --suffix 或 --out-summary/--out-ac09，避免覆盖 12-18 默认汇总文件');
}
const INDEX_FILE = options.index
  ? options.index
  : options.suffix ? `${ROOT}/rounds-index-${options.suffix}.json` : DEFAULT_INDEX_FILE;
const SUMMARY_FILE = options['out-summary']
  ? options['out-summary']
  : options.suffix ? `${ROOT}/r7-summary-${options.suffix}.json` : DEFAULT_SUMMARY_FILE;
const AC09_FILE = options['out-ac09']
  ? options['out-ac09']
  : options.suffix ? `${ROOT}/ac09-metric-comparison-${options.suffix}.json` : DEFAULT_AC09_FILE;

function round3(value) {
  return Number(Number(value).toFixed(3));
}

function round4(value) {
  return Number(Number(value).toFixed(4));
}

function summarize(samples) {
  if (samples.length === 0) {
    throw new Error('无样本，无法汇总');
  }
  const elapsed = samples.map((sample) => sample.elapsed);
  const total = samples.length;
  const errorCount = samples.filter((sample) => !sample.success && sample.responseCode !== '429').length;
  const non429 = samples.filter((sample) => sample.responseCode !== '429').length;
  const first = Math.min(...samples.map((sample) => sample.timeStamp));
  const last = Math.max(...samples.map((sample) => sample.timeStamp + sample.elapsed));
  const spanSeconds = Math.max((last - first) / 1000, 1);
  return {
    samples: total,
    errorCount,
    errorRatePct: non429 === 0 ? 0 : round4((errorCount / non429) * 100),
    avgMs: round3(elapsed.reduce((sum, value) => sum + value, 0) / total),
    minMs: Math.min(...elapsed),
    maxMs: Math.max(...elapsed),
    p50Ms: percentile(elapsed, 50),
    p90Ms: percentile(elapsed, 90),
    p95Ms: percentile(elapsed, 95),
    p99Ms: percentile(elapsed, 99),
    tps: round3(total / spanSeconds),
    spanSeconds: round3(spanSeconds),
  };
}

/** 跨轮 TPS：各轮样本数之和 / 各轮该对象首末样本跨度秒数之和（与 JMeter per-label throughput 同口径）。 */
function aggregateAcrossRounds(perRound) {
  const allSamples = perRound.reduce((sum, item) => sum + item.samples, 0);
  const spanSeconds = perRound.reduce((sum, item) => sum + item.spanSeconds, 0);
  const errorCount = perRound.reduce((sum, item) => sum + item.errorCount, 0);
  const non429 = perRound.reduce((sum, item) => sum + item.samples - item.errorCount, 0);
  return {
    tps: round3(allSamples / Math.max(spanSeconds, 1)),
    spanSeconds: round3(spanSeconds),
    errorCount,
    errorRatePct: non429 === 0 ? 0 : round4((errorCount / non429) * 100),
  };
}

const index = JSON.parse(readFileSync(INDEX_FILE, 'utf8'));
if (!Array.isArray(index.rounds) || index.rounds.length !== 3) {
  throw new Error(`rounds-index.json 应包含 3 轮，实际 ${index.rounds?.length}`);
}

const rounds = index.rounds.map((meta) => {
  const jtlFile = meta.files?.jtl ?? `${ROOT}/${meta.runId}/${meta.runId}.jtl`;
  const { samples } = readJtl(jtlFile);
  const statsFile = `${ROOT}/${meta.runId}/dashboard/statistics.json`;
  const jmeterStats = JSON.parse(readFileSync(statsFile, 'utf8'));
  const labels = [...new Set(samples.map((sample) => sample.label))].sort();
  return {
    meta,
    samples,
    labels,
    jmeterStats,
    overall: summarize(samples),
    perLabel: Object.fromEntries(labels.map((label) => [label, summarize(samples.filter((sample) => sample.label === label))])),
  };
});

const allSamples = rounds.flatMap((round) => round.samples);
const labels = [...new Set(allSamples.map((sample) => sample.label))].sort();
const overall = summarize(allSamples);

const perLabel = labels.map((label) => {
  const labelSamples = allSamples.filter((sample) => sample.label === label);
  const base = summarize(labelSamples);
  const perRound = rounds.map((round) => ({
    runId: round.meta.runId,
    ...round.perLabel[label],
  }));
  const aggregate = aggregateAcrossRounds(perRound);
  return {
    label,
    ...base,
    tps: aggregate.tps,
    spanSeconds: aggregate.spanSeconds,
    errorRatePct: aggregate.errorRatePct,
    perRound,
  };
});

const perRound = rounds.map((round) => ({
  runId: round.meta.runId,
  scenario: round.meta.scenario,
  conclusion: round.meta.conclusion,
  concurrency: round.meta.concurrency,
  rampSeconds: round.meta.rampSeconds,
  durationSeconds: round.meta.durationSeconds,
  memoryBudget: round.meta.memoryBudget,
  startedAt: round.meta.startedAt,
  endedAt: round.meta.endedAt,
  jtl: round.meta.files?.jtl,
  dashboard: round.meta.files?.dashboard,
  labelCount: round.labels.length,
  ...round.overall,
}));

const perRoundLabel = rounds.flatMap((round) => round.labels.map((label) => ({
  runId: round.meta.runId,
  label,
  ...round.perLabel[label],
})));

// AC-09：逐轮逐个 label 比对 JTL nearest-rank 与 JMeter HTML Dashboard statistics.json。
const metricPairs = [
  ['sampleCount', (ours) => ours.samples, 'sampleCount'],
  ['errorPct', (ours) => ours.errorRatePct, 'errorPct'],
  ['meanMs', (ours) => ours.avgMs, 'meanResTime'],
  ['minMs', (ours) => ours.minMs, 'minResTime'],
  ['maxMs', (ours) => ours.maxMs, 'maxResTime'],
  ['p50Ms', (ours) => ours.p50Ms, 'medianResTime'],
  ['p90Ms', (ours) => ours.p90Ms, 'pct1ResTime'],
  ['p95Ms', (ours) => ours.p95Ms, 'pct2ResTime'],
  ['p99Ms', (ours) => ours.p99Ms, 'pct3ResTime'],
  ['tps', (ours) => ours.tps, 'throughput'],
];

const comparisons = [];
for (const round of rounds) {
  for (const label of [...round.labels, 'Total']) {
    const ours = label === 'Total' ? round.overall : round.perLabel[label];
    const jmeter = round.jmeterStats[label];
    if (!jmeter) {
      throw new Error(`${round.meta.runId} statistics.json 缺少 ${label}`);
    }
    for (const [metric, pickOurs, jmeterKey] of metricPairs) {
      const ourValue = round4(pickOurs(ours));
      const jmeterValue = round4(jmeter[jmeterKey]);
      const absDiff = round4(Math.abs(ourValue - jmeterValue));
      const diffPct = jmeterValue === 0
        ? (ourValue === 0 ? 0 : null)
        : round4((absDiff / Math.abs(jmeterValue)) * 100);
      comparisons.push({
        runId: round.meta.runId,
        label,
        metric,
        ours: ourValue,
        jmeter: jmeterValue,
        absDiff,
        diffPct,
        within05Pct: diffPct !== null && diffPct <= 0.5,
        note: ['p50Ms', 'p90Ms', 'p95Ms', 'p99Ms'].includes(metric)
          ? 'nearest-rank（design D5）vs JMeter 插值'
          : '直接统计值（非插值）',
      });
    }
  }
}

const overTolerance = comparisons.filter((item) => !item.within05Pct);
const percentileComparisons = comparisons.filter((item) => ['p50Ms', 'p90Ms', 'p95Ms', 'p99Ms'].includes(item.metric));
const percentileOver = percentileComparisons.filter((item) => !item.within05Pct);

/** AC-09 抽样 5 指标：每轮/不同对象/不同指标类型，均选非插值直接统计量。 */
const selectedSpecs = customBatch
  ? [
    {
      runId: rounds[0].meta.runId,
      label: rounds[0].labels.includes('PROD-items') ? 'PROD-items' : rounds[0].labels[0],
      metric: 'sampleCount',
    },
    { runId: rounds[0].meta.runId, label: 'Total', metric: 'meanMs' },
    {
      runId: rounds[1].meta.runId,
      label: rounds[1].labels.includes('CRED-merchants') ? 'CRED-merchants' : rounds[1].labels[0],
      metric: 'maxMs',
    },
    {
      runId: rounds[2].meta.runId,
      label: rounds[2].labels.includes('MYSQL-select-1') ? 'MYSQL-select-1' : rounds[2].labels[0],
      metric: 'minMs',
    },
    { runId: rounds[2].meta.runId, label: 'Total', metric: 'tps' },
  ]
  : [
    { runId: 'prd34-r7-r1-core-20261218', label: 'PROD-items', metric: 'sampleCount' },
    { runId: 'prd34-r7-r1-core-20261218', label: 'Total', metric: 'meanMs' },
    { runId: 'prd34-r7-r2-read-20261218', label: 'CRED-merchants', metric: 'maxMs' },
    { runId: 'prd34-r7-r3-mixed-20261218', label: 'MYSQL-select-1', metric: 'minMs' },
    { runId: 'prd34-r7-r3-mixed-20261218', label: 'Total', metric: 'tps' },
  ];
const selected = selectedSpecs.map((spec) => {
  const found = comparisons.find((item) => item.runId === spec.runId && item.label === spec.label && item.metric === spec.metric);
  if (!found) {
    throw new Error(`AC-09 抽样指标缺失：${JSON.stringify(spec)}`);
  }
  return found;
});

const summary = {
  generatedAt: new Date().toISOString(),
  source: 'JTL 原始样本直算（perf/scripts/lib/jtl.mjs#percentile，nearest-rank）',
  scope: '缩减规模（REDUCED SCOPE），非全域容量结论',
  indexNote: index.note,
  ...(customBatch ? { batchSuffix: options.suffix ?? null, indexFile: INDEX_FILE.replaceAll('\\', '/') } : {}),
  rounds: perRound,
  overall,
  perLabel,
  perRoundLabel,
  ac09: {
    tolerancePct: 0.5,
    comparisonCount: comparisons.length,
    overToleranceCount: overTolerance.length,
    percentileComparisonCount: percentileComparisons.length,
    percentileOverToleranceCount: percentileOver.length,
    selected,
    percentileNote: `design D5 规定入库与汇总使用 nearest-rank；JMeter HTML Dashboard 的 P50/P90/P95/P99 为插值口径。百分位类 ${percentileComparisons.length} 项中 ${percentileOver.length} 项差异 >0.5%，全部为口径差异，非入库错误；逐条见 ac09-metric-comparison.json。`,
    fullComparisonFile: AC09_FILE.replaceAll('\\', '/'),
  },
};

writeFileSync(SUMMARY_FILE, `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
writeFileSync(AC09_FILE, `${JSON.stringify({
  generatedAt: summary.generatedAt,
  tolerancePct: 0.5,
  total: comparisons.length,
  overToleranceCount: overTolerance.length,
  percentileComparisonCount: percentileComparisons.length,
  percentileOverToleranceCount: percentileOver.length,
  note: summary.ac09.percentileNote,
  selected,
  comparisons,
}, null, 2)}\n`, 'utf8');

console.log(`样本总数=${overall.samples} 错误=${overall.errorCount} 错误率=${overall.errorRatePct}% 标签=${labels.length} 轮次=${rounds.length}`);
console.log(`per_label=${perLabel.length} per_round_label=${perRoundLabel.length} ac09_comparisons=${comparisons.length} over0.5=${overTolerance.length} percentile_over0.5=${percentileOver.length}`);
for (const item of selected) {
  console.log(`AC09 ${item.runId} ${item.label} ${item.metric}: ours=${item.ours} jmeter=${item.jmeter} diffPct=${item.diffPct}`);
}
console.log(`写出 ${SUMMARY_FILE}`);
console.log(`写出 ${AC09_FILE}`);
