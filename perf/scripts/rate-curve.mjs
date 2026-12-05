#!/usr/bin/env node
/**
 * 实际速率曲线（OpenSpec add-load-test-harness · tasks 4.3）。
 *
 * 从 JMeter JTL 按 10s 桶统计，输出每分钟速率表，用曲线而不是墙钟自证「10,000 次均匀铺满
 * 600 秒、无前密后疏」。同时校验墙钟 600s ±5%（仅在满量 10,000 次时强制）。
 *
 * 用法：
 *   node perf/scripts/rate-curve.mjs --jtl perf/results/acc-load.jtl [--out <dir>] [--check]
 *
 * 输出：rate-curve.md / rate-curve.csv / rate-curve.json（默认写到 JTL 同目录）。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { bucketize, formatNumber, readJtl } from './lib/jtl.mjs';

function parseArgs(argv) {
  const options = {
    jtl: null,
    out: null,
    bucket: 10,
    expectedSeconds: 600,
    expectedJourneys: 10000,
    check: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--jtl') {
      options.jtl = argv[++index];
    } else if (arg === '--out') {
      options.out = argv[++index];
    } else if (arg === '--bucket') {
      options.bucket = Number(argv[++index]);
    } else if (arg === '--expected-seconds') {
      options.expectedSeconds = Number(argv[++index]);
    } else if (arg === '--expected-journeys') {
      options.expectedJourneys = Number(argv[++index]);
    } else if (arg === '--check') {
      options.check = true;
    } else if (arg === '--help' || arg === '-h') {
      console.log('用法：node perf/scripts/rate-curve.mjs --jtl <file> [--out <dir>] [--bucket 10] [--expected-seconds 600] [--check]');
      process.exit(0);
    } else {
      throw new Error(`未知参数：${arg}`);
    }
  }
  if (!options.jtl) {
    throw new Error('缺少 --jtl');
  }
  options.out = options.out ? resolve(options.out) : dirname(resolve(options.jtl));
  return options;
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const { samples } = readJtl(options.jtl);
  const journey = samples.filter((sample) => sample.label.startsWith('JOURNEY-'));
  const registers = samples.filter((sample) => sample.label.startsWith('JOURNEY-01'));
  if (journey.length === 0) {
    console.error('[rate-curve] FAIL JTL 中没有 JOURNEY-* 样本（是否用了错误的 JTL？）');
    process.exit(2);
  }

  const buckets = bucketize(journey, options.bucket);
  const origin = buckets[0].start;
  const wallSeconds = (journey[journey.length - 1].timeStamp - journey[0].timeStamp) / 1000;
  const durationSeconds = Math.max(wallSeconds, 1);

  const bucketRows = buckets.map((bucket) => {
    const offsetSeconds = (bucket.start - origin) / 1000;
    return {
      offsetSeconds,
      requests: bucket.samples.length,
      journeys: bucket.samples.filter((sample) => sample.label.startsWith('JOURNEY-01')).length,
      throttled429: bucket.samples.filter((sample) => sample.responseCode === '429').length,
      failed: bucket.samples.filter((sample) => !sample.success && sample.responseCode !== '429').length,
    };
  });

  // 按分钟聚合（10s 桶 × 6；末尾不足一分钟单独保留）。
  const minutes = new Map();
  for (const row of bucketRows) {
    const minute = Math.floor(row.offsetSeconds / 60);
    if (!minutes.has(minute)) {
      minutes.set(minute, { minute, requests: 0, journeys: 0, throttled429: 0, failed: 0, buckets: 0 });
    }
    const entry = minutes.get(minute);
    entry.requests += row.requests;
    entry.journeys += row.journeys;
    entry.throttled429 += row.throttled429;
    entry.failed += row.failed;
    entry.buckets += 1;
  }
  const minuteRows = [...minutes.values()].sort((a, b) => a.minute - b.minute);
  const fullMinutes = minuteRows.filter((row) => row.buckets === 6);
  const journeyCounts = fullMinutes.map((row) => row.journeys);
  const sortedJourneyCounts = [...journeyCounts].sort((a, b) => a - b);
  const median = sortedJourneyCounts.length > 0
    ? sortedJourneyCounts[Math.floor(sortedJourneyCounts.length / 2)]
    : 0;
  const firstMinute = minuteRows[0]?.journeys ?? 0;
  const lastFullMinute = fullMinutes[fullMinutes.length - 1]?.journeys ?? 0;
  const frontLoaded = median > 0 && firstMinute > median * 1.5;
  const tailStarved = median > 0 && lastFullMinute < median * 0.5;

  const expected = options.expectedSeconds;
  const tolerance = expected * 0.05;
  const wallClockOk = wallSeconds >= expected - tolerance && wallSeconds <= expected + tolerance;
  const fullScale = registers.length >= options.expectedJourneys * 0.9;
  const checks = {
    fullScale,
    expectedSeconds: expected,
    toleranceSeconds: tolerance,
    wallClockSeconds: wallSeconds,
    wallClockOk: fullScale ? wallClockOk : null,
    medianJourneysPerMinute: median,
    firstMinuteJourneys: firstMinute,
    lastFullMinuteJourneys: lastFullMinute,
    frontLoaded,
    tailStarved,
    ok: (fullScale ? wallClockOk : true) && !frontLoaded && !tailStarved,
  };

  mkdirSync(options.out, { recursive: true });
  const json = {
    jtl: resolve(options.jtl),
    generatedAt: new Date().toISOString(),
    totalRequests: journey.length,
    totalJourneys: registers.length,
    wallSeconds: Number(formatNumber(wallSeconds, 3)),
    requestsPerSecond: Number(formatNumber(journey.length / durationSeconds, 3)),
    journeysPerSecond: Number(formatNumber(registers.length / durationSeconds, 3)),
    bucketSeconds: options.bucket,
    checks,
    buckets: bucketRows,
    minutes: minuteRows,
  };
  writeFileSync(join(options.out, 'rate-curve.json'), `${JSON.stringify(json, null, 2)}\n`, 'utf8');

  const csv = ['offsetSeconds,requests,journeys,throttled429,failed'];
  for (const row of bucketRows) {
    csv.push(`${row.offsetSeconds},${row.requests},${row.journeys},${row.throttled429},${row.failed}`);
  }
  writeFileSync(join(options.out, 'rate-curve.csv'), `${csv.join('\n')}\n`, 'utf8');

  const lines = [];
  lines.push('# 实际速率曲线（rate-curve.md）');
  lines.push('');
  lines.push(`> 由 \`perf/scripts/rate-curve.mjs\` 从 JTL 生成；桶宽 ${options.bucket}s；口径：tasks 4.3 / design D4。`);
  lines.push('');
  lines.push('## 1. 墙钟与总量');
  lines.push('');
  lines.push(`- 旅程样本：${journey.length} 请求 / ${registers.length} 次旅程（注册采样器 = 一次旅程的节拍器）。`);
  lines.push(`- 墙钟：**${formatNumber(wallSeconds, 1)} 秒**；期望 ${expected} 秒 ±5%（${formatNumber(expected - tolerance, 1)} ~ ${formatNumber(expected + tolerance, 1)}）。`);
  lines.push(`- 判定：${checks.wallClockOk === null ? '未满量，跳过墙钟判定' : checks.wallClockOk ? 'PASS' : 'FAIL'}；实际速率 ${formatNumber(journey.length / durationSeconds, 2)} 请求/秒、${formatNumber(registers.length / durationSeconds, 2)} 旅程/秒。`);
  lines.push('');
  lines.push('## 2. 每分钟速率');
  lines.push('');
  lines.push('| 分钟 | 请求数 | 旅程数 | 429 | 失败(不含429) | 备注 |');
  lines.push('|---:|---:|---:|---:|---:|---|');
  for (const row of minuteRows) {
    const note = row.buckets < 6 ? '末尾不足一分钟' : row.minute === 0 ? '首分钟' : '';
    lines.push(`| ${row.minute} | ${row.requests} | ${row.journeys} | ${row.throttled429} | ${row.failed} | ${note} |`);
  }
  lines.push('');
  lines.push('## 3. 前密后疏判定');
  lines.push('');
  lines.push(`- 完整分钟旅程数中位数：${median}；首分钟：${firstMinute}；最后完整分钟：${lastFullMinute}。`);
  lines.push(`- 首分钟 > 中位数 ×1.5？**${frontLoaded ? '是（前密）' : '否'}**；最后完整分钟 < 中位数 ×0.5？**${tailStarved ? '是（后疏）' : '否'}**。`);
  lines.push(`- 结论：**${checks.ok ? 'PASS 无前密后疏' : 'FAIL'}**。`);
  lines.push('');
  lines.push('## 4. 10s 桶明细');
  lines.push('');
  lines.push('| 偏移秒 | 请求数 | 旅程数 | 429 | 失败(不含429) |');
  lines.push('|---:|---:|---:|---:|---:|');
  for (const row of bucketRows) {
    lines.push(`| ${row.offsetSeconds} | ${row.requests} | ${row.journeys} | ${row.throttled429} | ${row.failed} |`);
  }
  lines.push('');
  writeFileSync(join(options.out, 'rate-curve.md'), `${lines.join('\n')}\n`, 'utf8');

  console.log(`[rate-curve] ${checks.ok ? 'OK' : 'FAIL'} ${options.jtl}`);
  console.log(`  wall=${formatNumber(wallSeconds, 1)}s (expect ${expected}s ±5%) journeys=${registers.length} requests=${journey.length}`);
  console.log(`  median/min=${median} firstMinute=${firstMinute} lastFullMinute=${lastFullMinute} frontLoaded=${frontLoaded} tailStarved=${tailStarved}`);
  console.log(`  out=${join(options.out, 'rate-curve.md')}`);

  if (options.check && !checks.ok) {
    process.exit(1);
  }
}

try {
  main();
} catch (error) {
  console.error(`[rate-curve] ERROR ${error.message}`);
  process.exit(2);
}