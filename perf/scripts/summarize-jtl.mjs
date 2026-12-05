#!/usr/bin/env node
/**
 * 压测结果摘要（OpenSpec add-load-test-harness · tasks 4.5）。
 *
 * 从 JTL 重算三块口径，并写入 HTML Dashboard：
 *   ① 失败率（**不含 429**）：journey 失败数 / (journey 总数 − 429 数)；
 *   ② 429 计数（限流单列，不并入失败率）；
 *   ③ JDBC 断言结果（含 SETUP/TEARDOWN 的账户基线/增量，从 jmeter.log 读取）。
 *
 * 同时输出 summary.json / summary.md，并把三块注入 reportDir/index.html（Dashboard）与
 * reportDir/summary.html（片段），便于归档。
 *
 * 用法：
 *   node perf/scripts/summarize-jtl.mjs --jtl <file> --html <dashboard/index.html> [--log <jmeter.log>]
 *        [--out <dir>] [--expected-journeys 10000] [--expected-seconds 600] [--check]
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { formatNumber, percentile, readJtl } from './lib/jtl.mjs';

function parseArgs(argv) {
  const options = {
    jtl: null,
    html: null,
    log: null,
    out: null,
    expectedJourneys: 10000,
    expectedSeconds: 600,
    maxFailureRate: 1.0,
    coverage: 'perf/COVERAGE.md',
    check: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--jtl') {
      options.jtl = argv[++index];
    } else if (arg === '--html') {
      options.html = argv[++index];
    } else if (arg === '--log') {
      options.log = argv[++index];
    } else if (arg === '--out') {
      options.out = argv[++index];
    } else if (arg === '--expected-journeys') {
      options.expectedJourneys = Number(argv[++index]);
    } else if (arg === '--expected-seconds') {
      options.expectedSeconds = Number(argv[++index]);
    } else if (arg === '--max-failure-rate') {
      options.maxFailureRate = Number(argv[++index]);
    } else if (arg === '--coverage') {
      options.coverage = argv[++index];
    } else if (arg === '--check') {
      options.check = true;
    } else if (arg === '--help' || arg === '-h') {
      console.log('用法：node perf/scripts/summarize-jtl.mjs --jtl <file> [--html <index.html>] [--log <jmeter.log>] [--out <dir>] [--check]');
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

function group(samples, prefix) {
  return samples.filter((sample) => sample.label.startsWith(prefix));
}

function stats(samples) {
  const elapsed = samples.map((sample) => sample.elapsed);
  const throttled = samples.filter((sample) => sample.responseCode === '429');
  const errors = samples.filter((sample) => !sample.success && sample.responseCode !== '429');
  return {
    total: samples.length,
    errors: errors.length,
    throttled: throttled.length,
    p50: percentile(elapsed, 50),
    p95: percentile(elapsed, 95),
    p99: percentile(elapsed, 99),
    avg: elapsed.length > 0 ? elapsed.reduce((sum, value) => sum + value, 0) / elapsed.length : 0,
  };
}

function parseLog(logFile) {
  if (!logFile || !existsSync(logFile)) {
    return {};
  }
  const text = readFileSync(logFile, 'utf8');
  const baseline = /PERF-BASELINE accountCount=(\d+)/.exec(text);
  const delta = /PERF-ACCOUNT-DELTA delta=(-?\d+) expected=(\d+)/.exec(text);
  const summary = /PERF-SUMMARY ([^\n]*?) \| ([^\n]*?) \| ([^\n]*?) \| samples=(\d+)/.exec(text);
  return {
    baselineAccountCount: baseline ? Number(baseline[1]) : null,
    accountDelta: delta ? Number(delta[1]) : null,
    expectedAccountDelta: delta ? Number(delta[2]) : null,
    jmxSummaryLine: summary ? summary[0] : null,
  };
}

function readStaticCoverage(file) {
  if (!file || !existsSync(file)) {
    return null;
  }
  const rows = [];
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (!line.startsWith('|')) {
      continue;
    }
    const cells = line.split('|').map((cell) => cell.trim());
    if (cells.length < 10 || !/^\d+$/.test(cells[1])) {
      continue;
    }
    rows.push({
      operationId: cells[5].replace(/`/g, '').trim(),
      category: cells[6],
      status: cells[7].replace(/\*/g, '').includes('已覆盖') ? 'covered' : 'uncovered',
    });
  }
  return {
    file: resolve(file),
    total: rows.length,
    covered: rows.filter((row) => row.status === 'covered').length,
    uncovered: rows.filter((row) => row.status === 'uncovered').length,
    fixture: rows.filter((row) => row.category.includes('fixture') || row.category.includes('需 fixture')).length,
  };
}

/** 运行期覆盖：按 label + responseCode 聚合；404/401/5xx/传输失败均记未覆盖，不记通过。 */
function buildRuntimeCoverage(smokeSamples, staticCoverage) {
  const byLabel = new Map();
  for (const sample of smokeSamples) {
    if (!byLabel.has(sample.label)) {
      byLabel.set(sample.label, []);
    }
    byLabel.get(sample.label).push(sample);
  }
  const rows = [];
  for (const [label, samples] of byLabel.entries()) {
    const codes = [...new Set(samples.map((sample) => sample.responseCode))].sort();
    let status = 'covered';
    let reason = `HTTP ${codes.join('/')}`;
    if (codes.some((code) => code === '404')) {
      status = 'uncovered';
      reason = '404 资源/路由不存在';
    } else if (codes.some((code) => code === '401')) {
      status = 'uncovered';
      reason = '401 未认证/缺 fixture';
    } else if (codes.some((code) => code.startsWith('5'))) {
      status = 'uncovered';
      reason = '5xx';
    } else if (codes.some((code) => !/^\d{3}$/.test(code))) {
      status = 'uncovered';
      reason = '传输层失败';
    }
    rows.push({
      label,
      staticKind: label.startsWith('SMOKE-FIXTURE-') ? 'fixture' : 'strict',
      responseCode: codes.join('/'),
      status,
      reason,
    });
  }
  rows.sort((a, b) => a.label.localeCompare(b.label));
  const counts = {
    total: rows.length,
    covered: rows.filter((row) => row.status === 'covered').length,
    uncovered: rows.filter((row) => row.status === 'uncovered').length,
    code404: rows.filter((row) => row.responseCode.split('/').includes('404')).length,
    code401: rows.filter((row) => row.responseCode.split('/').includes('401')).length,
    code5xx: rows.filter((row) => row.responseCode.split('/').some((code) => code.startsWith('5'))).length,
    transport: rows.filter((row) => row.responseCode.split('/').some((code) => !/^\d{3}$/.test(code))).length,
    fixtureLabels: rows.filter((row) => row.staticKind === 'fixture').length,
    strictLabels: rows.filter((row) => row.staticKind === 'strict').length,
    fixtureUncovered: rows.filter((row) => row.staticKind === 'fixture' && row.status === 'uncovered').length,
    strictUncovered: rows.filter((row) => row.staticKind === 'strict' && row.status === 'uncovered').length,
  };
  const alignment = staticCoverage
    ? {
        staticUncovered: staticCoverage.uncovered,
        runtimeFixtureLabels: counts.fixtureLabels,
        fixtureLabelGap: counts.fixtureLabels - staticCoverage.uncovered,
        fixtureUncoveredMatches:
          counts.fixtureUncovered === staticCoverage.uncovered,
      }
    : null;
  return { rows, counts, alignment };
}

function buildDashboardSection(summary) {
  const escape = (value) => String(value).replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[char]));
  return `<section id="perf-summary" style="margin:16px;padding:14px 18px;border:1px solid #d0d7de;border-radius:8px;background:#fafbfc;font-family:system-ui,-apple-system,'Segoe UI',sans-serif">
<h2 style="margin:0 0 10px;font-size:18px">压测口径摘要（run-load 生成）</h2>
<div class="perf-block" id="perf-block-failure-rate" style="margin:6px 0"><strong>① 失败率（不含 429）</strong>：${escape(formatNumber(summary.failureRateExcluding429, 4))}% （${summary.journey.errors} 失败 / ${summary.failureRateDenominator} 非 429 旅程请求）</div>
<div class="perf-block" id="perf-block-throttled" style="margin:6px 0"><strong>② 429 计数</strong>：${summary.throttled429}（限流单列，不计入失败率）</div>
<div class="perf-block" id="perf-block-jdbc" style="margin:6px 0"><strong>③ JDBC 断言结果</strong>：采样 ${summary.jdbc.total}，失败 ${summary.jdbc.errors}；账户增量 ${summary.accountDelta ?? '未从 jmeter.log 读取'} / 期望 ${summary.expectedAccountDelta ?? summary.expectedJourneys}</div>
<p style="margin:10px 0 0;font-size:13px;color:#57606a">明细：<a href="../summary.json">summary.json</a> · <a href="../summary.md">summary.md</a> · <a href="../rate-curve.md">rate-curve.md</a> · <a href="../coverage-runtime.md">coverage-runtime.md</a> · 墙钟 ${formatNumber(summary.wallSeconds, 1)}s（期望 ${summary.expectedSeconds}s ±5%，${summary.checks.wallClockOk === null ? '未满量跳过' : summary.checks.wallClockOk ? 'PASS' : 'FAIL'}）</p>
</section>`;
}

function injectDashboard(htmlFile, section) {
  if (!htmlFile || !existsSync(htmlFile)) {
    return false;
  }
  const html = readFileSync(htmlFile, 'utf8');
  const existing = /<section id="perf-summary"[\s\S]*?<\/section>/.exec(html);
  let updated;
  if (existing) {
    updated = html.replace(existing[0], section);
  } else if (html.includes('</body>')) {
    updated = html.replace('</body>', `${section}\n</body>`);
  } else {
    updated = `${html}\n${section}\n`;
  }
  writeFileSync(htmlFile, updated, 'utf8');
  return true;
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const { samples } = readJtl(options.jtl);
  const journey = group(samples, 'JOURNEY-');
  const smoke = group(samples, 'SMOKE-');
  const jdbc = group(samples, 'JDBC-');
  const logInfo = parseLog(options.log);
  const staticCoverage = readStaticCoverage(options.coverage);
  const runtimeCoverage = buildRuntimeCoverage(smoke, staticCoverage);

  const journeyStats = stats(journey);
  const smokeStats = stats(smoke);
  const jdbcStats = stats(jdbc);
  const throttled429 = samples.filter((sample) => sample.responseCode === '429').length;
  const denominator = journeyStats.total - journeyStats.throttled;
  const failureRate = denominator > 0 ? (journeyStats.errors * 100) / denominator : 0;

  const journeyTimes = journey.map((sample) => sample.timeStamp);
  const wallSeconds = journeyTimes.length > 1 ? (Math.max(...journeyTimes) - Math.min(...journeyTimes)) / 1000 : 0;
  const fullScale = journeyStats.total > 0 && options.expectedJourneys >= 9000;
  const wallOk = wallSeconds >= options.expectedSeconds * 0.95 && wallSeconds <= options.expectedSeconds * 1.05;

  const perLabel = new Map();
  for (const sample of journey) {
    if (!perLabel.has(sample.label)) {
      perLabel.set(sample.label, []);
    }
    perLabel.get(sample.label).push(sample.elapsed);
  }
  const hopLatency = [...perLabel.entries()]
    .map(([label, values]) => ({
      label,
      count: values.length,
      p50: percentile(values, 50),
      p95: percentile(values, 95),
      p99: percentile(values, 99),
    }))
    .sort((a, b) => a.label.localeCompare(b.label));

  const coverageAligned =
    runtimeCoverage.alignment === null
      ? null
      : runtimeCoverage.alignment.fixtureLabelGap === 0;
  const checks = {
    failureRateOk: failureRate <= options.maxFailureRate,
    jdbcOk: jdbcStats.errors === 0,
    accountDeltaOk:
      logInfo.accountDelta === null || logInfo.expectedAccountDelta === null
        ? null
        : logInfo.accountDelta === logInfo.expectedAccountDelta,
    wallClockOk: fullScale ? wallOk : null,
    fullScale,
    maxFailureRate: options.maxFailureRate,
    coverageAligned,
    ok:
      failureRate <= options.maxFailureRate &&
      jdbcStats.errors === 0 &&
      (!fullScale || wallOk) &&
      coverageAligned !== false,
  };

  const summary = {
    generatedAt: new Date().toISOString(),
    jtl: resolve(options.jtl),
    expectedSeconds: options.expectedSeconds,
    expectedJourneys: options.expectedJourneys,
    wallSeconds: Number(formatNumber(wallSeconds, 3)),
    totalSamples: samples.length,
    journey: journeyStats,
    smoke: smokeStats,
    jdbc: jdbcStats,
    throttled429,
    failureRateDenominator: denominator,
    failureRateExcluding429: Number(formatNumber(failureRate, 4)),
    baselineAccountCount: logInfo.baselineAccountCount,
    accountDelta: logInfo.accountDelta,
    expectedAccountDelta: logInfo.expectedAccountDelta,
    jmxSummaryLine: logInfo.jmxSummaryLine,
    staticCoverage,
    runtimeCoverage,
    hopLatency,
    checks,
  };

  mkdirSync(options.out, { recursive: true });
  writeFileSync(join(options.out, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`, 'utf8');

  // 运行期覆盖表：404/401/5xx/传输失败记「未覆盖」，不记通过；与静态 perf/COVERAGE.md 的 61 项对齐。
  const coverageLines = [];
  coverageLines.push('# 运行期冒烟覆盖表（coverage-runtime.md）');
  coverageLines.push('');
  coverageLines.push('> 由 perf/scripts/summarize-jtl.mjs 从 JTL 聚合（label + responseCode）；口径：tasks 4.4 / design D10。');
  coverageLines.push(`> 静态覆盖表：${staticCoverage ? `${staticCoverage.file}（total=${staticCoverage.total}, covered=${staticCoverage.covered}, uncovered=${staticCoverage.uncovered}）` : '未找到 perf/COVERAGE.md'}`);
  coverageLines.push('');
  coverageLines.push('## 统计');
  coverageLines.push('');
  coverageLines.push(`- 运行期冒烟样本 label 数：${runtimeCoverage.counts.total}（fixture=${runtimeCoverage.counts.fixtureLabels}, strict=${runtimeCoverage.counts.strictLabels}）。`);
  coverageLines.push(`- 运行期已覆盖：${runtimeCoverage.counts.covered}；未覆盖：${runtimeCoverage.counts.uncovered}（404=${runtimeCoverage.counts.code404}, 401=${runtimeCoverage.counts.code401}, 5xx=${runtimeCoverage.counts.code5xx}, 传输=${runtimeCoverage.counts.transport}）。`);
  coverageLines.push(`- fixture 项运行期未覆盖：${runtimeCoverage.counts.fixtureUncovered}；严格项运行期未覆盖：${runtimeCoverage.counts.strictUncovered}。`);
  if (runtimeCoverage.alignment) {
    coverageLines.push(`- 与静态未覆盖对齐：静态 ${runtimeCoverage.alignment.staticUncovered} / 运行期 fixture label ${runtimeCoverage.alignment.runtimeFixtureLabels}（gap=${runtimeCoverage.alignment.fixtureLabelGap}）。`);
  }
  coverageLines.push('');
  coverageLines.push('## 逐 label 明细');
  coverageLines.push('');
  coverageLines.push('| label | 静态分类 | responseCode | 运行期状态 | 原因 |');
  coverageLines.push('|---|---|---|---|---|');
  for (const row of runtimeCoverage.rows) {
    coverageLines.push(`| ${row.label} | ${row.staticKind} | ${row.responseCode} | ${row.status === 'covered' ? '已覆盖' : '未覆盖'} | ${row.reason} |`);
  }
  coverageLines.push('');
  writeFileSync(join(options.out, 'coverage-runtime.md'), `${coverageLines.join('\n')}\n`, 'utf8');
  const coverageCsv = ['label,staticKind,responseCode,status,reason'];
  for (const row of runtimeCoverage.rows) {
    coverageCsv.push(
      [row.label, row.staticKind, row.responseCode, row.status, row.reason]
        .map((cell) => `"${String(cell).replace(/"/g, '""')}"`)
        .join(','),
    );
  }
  writeFileSync(join(options.out, 'coverage-runtime.csv'), `${coverageCsv.join('\n')}\n`, 'utf8');

  const lines = [];
  lines.push('# 压测结果摘要（summary.md）');
  lines.push('');
  lines.push('> 口径：tasks 4.5 / design D8/D9。**本机冒烟，非 AC-NFR-7 容量结论。**');
  lines.push('');
  lines.push('## 1. 三块口径');
  lines.push('');
  lines.push(`- **失败率（不含 429）**：${formatNumber(failureRate, 4)}% （${journeyStats.errors} 失败 / ${denominator} 非 429 旅程请求；上限 ${options.maxFailureRate}%）`);
  lines.push(`- **429 计数**：${throttled429}（限流单列，不计入失败率）`);
  lines.push(`- **JDBC 断言结果**：采样 ${jdbcStats.total}，失败 ${jdbcStats.errors}；账户增量 ${logInfo.accountDelta ?? '未读取'} / 期望 ${logInfo.expectedAccountDelta ?? options.expectedJourneys}`);
  lines.push('');
  lines.push('## 2. 墙钟与规模');
  lines.push('');
  lines.push(`- 旅程 HTTP 请求 ${journeyStats.total}；冒烟 ${smokeStats.total}；墙钟 **${formatNumber(wallSeconds, 1)} 秒**；期望 ${options.expectedSeconds} 秒 ±5%（${formatNumber(options.expectedSeconds * 0.95, 1)} ~ ${formatNumber(options.expectedSeconds * 1.05, 1)}）。`);
  lines.push(`- 判定：${checks.wallClockOk === null ? '未满量，跳过' : checks.wallClockOk ? 'PASS' : 'FAIL'}；失败率判定：${checks.failureRateOk ? 'PASS' : 'FAIL'}；JDBC：${checks.jdbcOk ? 'PASS' : 'FAIL'}。`);
  lines.push('');
  lines.push('## 3. 分跳时延');
  lines.push('');
  lines.push('| 采样器 | 次数 | P50(ms) | P95(ms) | P99(ms) |');
  lines.push('|---|---:|---:|---:|---:|');
  for (const hop of hopLatency) {
    lines.push(`| ${hop.label} | ${hop.count} | ${hop.p50} | ${hop.p95} | ${hop.p99} |`);
  }
  lines.push('');
  lines.push('## 4. 冒烟组（单独成表，不进入 P95）');
  lines.push('');
  lines.push(`- 冒烟请求 ${smokeStats.total}，失败 ${smokeStats.errors}，429 ${smokeStats.throttled}。`);
  lines.push('  需 fixture 的 404 在 JMX 中不判失败、覆盖表记为「未覆盖」；严格项 404/5xx 会判失败。');
  lines.push(`- 运行期覆盖：label ${runtimeCoverage.counts.total}，已覆盖 ${runtimeCoverage.counts.covered}，未覆盖 ${runtimeCoverage.counts.uncovered}（404=${runtimeCoverage.counts.code404}, 401=${runtimeCoverage.counts.code401}, 5xx=${runtimeCoverage.counts.code5xx}, 传输=${runtimeCoverage.counts.transport}）；明细见 \`coverage-runtime.md\`。`);
  if (runtimeCoverage.alignment) {
    lines.push(`- 静态 \`perf/COVERAGE.md\`：total=${staticCoverage.total}, covered=${staticCoverage.covered}, uncovered=${staticCoverage.uncovered}；运行期 fixture label=${runtimeCoverage.alignment.runtimeFixtureLabels}，gap=${runtimeCoverage.alignment.fixtureLabelGap}。`);
  }
  lines.push('');
  lines.push('## 5. 运行期覆盖判定');
  lines.push('');
  lines.push('- 404（资源/路由不存在）、401（未认证/缺 fixture）、5xx、传输失败一律记「未覆盖」，不记通过；其余 3 位 HTTP 码记「已覆盖」。');
  lines.push('- 静态 61 项 fixture 与运行期 `SMOKE-FIXTURE-*` label 对齐；若 gap≠0，说明计划与覆盖表版本不一致，需重跑 generate-smoke。');
  lines.push('');
  lines.push('## 6. 已知限制与判定条件');
  lines.push('');
  lines.push('- D12 已修复：V4 增加 `realname_record.mobile_hash`、注册写指纹、回调建户回填 `account.mobile_hash`；登录按真实 `mobile_hash` 匹配。');
  lines.push('- 若运行结果仍出现 401+2001，才按以下条件逐项排查：① V4 迁移是否应用；② `realname_record.mobile_hash` 是否有值；③ 回调是否回填 `account.mobile_hash`。本摘要不预设失败结论。');
  lines.push('- 本摘要由 JTL 重算，Dashboard 原始统计仍包含 429 与冒烟样本；以本摘要口径为准。');
  lines.push('');
  writeFileSync(join(options.out, 'summary.md'), `${lines.join('\n')}\n`, 'utf8');

  const section = buildDashboardSection(summary);
  writeFileSync(join(options.out, 'summary.html'), `${section}\n`, 'utf8');
  const injected = injectDashboard(options.html ? resolve(options.html) : null, section);

  console.log(`[summarize-jtl] ${checks.ok ? 'OK' : 'WARN'} ${options.jtl}`);
  console.log(`  failureRate(excl429)=${formatNumber(failureRate, 4)}% (${journeyStats.errors}/${denominator}) throttled429=${throttled429}`);
  console.log(`  jdbc=${jdbcStats.total} failures=${jdbcStats.errors} accountDelta=${logInfo.accountDelta ?? 'n/a'} expected=${logInfo.expectedAccountDelta ?? options.expectedJourneys}`);
  console.log(`  wall=${formatNumber(wallSeconds, 1)}s expected=${options.expectedSeconds}s±5% (${checks.wallClockOk === null ? 'skipped' : checks.wallClockOk})`);
  console.log(`  coverage: labels=${runtimeCoverage.counts.total} covered=${runtimeCoverage.counts.covered} uncovered=${runtimeCoverage.counts.uncovered} (404=${runtimeCoverage.counts.code404} 401=${runtimeCoverage.counts.code401}) alignmentGap=${runtimeCoverage.alignment?.fixtureLabelGap ?? 'n/a'}`);
  console.log(`  out=${join(options.out, 'summary.json')} dashboardInjected=${injected}`);

  if (options.check && !checks.ok) {
    process.exit(1);
  }
}

try {
  main();
} catch (error) {
  console.error(`[summarize-jtl] ERROR ${error.message}`);
  process.exit(2);
}