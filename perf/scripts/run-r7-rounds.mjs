#!/usr/bin/env node
/**
 * PRD34 tasks 7.x 缩减规模压测轮次驱动。
 *
 * 每轮以 JMeter CLI 执行 `perf/scripts/prd34-r7.jmx`，输出：
 *   成果/02-原始数据/<runId>/<runId>.jtl
 *   成果/02-原始数据/<runId>/dashboard/            （JMeter HTML Dashboard）
 *   成果/02-原始数据/<runId>/jmeter.log
 *   成果/02-原始数据/<runId>/round.json             （场景、并发、时长、内存预算）
 *   成果/02-原始数据/<runId>/load-<runId>.sql       （perf 库幂等入库 SQL）
 *
 * 前置条件（不负责启动）：7 个服务、MySQL 3307、Redis 6379、4 个替身已运行。
 * 全程只做本地压测，不访问外网；结论仅代表缩减规模，不是全域容量结论。
 *
 * 用法：node perf/scripts/run-r7-rounds.mjs [--only r1,r2,r3] [--suffix 20261225] [--overwrite]
 *
 * 证据保护（2026-12-23 加）：轮次 runId 默认沿用 20261218 批次；重跑时必须用
 * `--suffix <批次号>` 生成新 runId（如 prd34-r7-r1-core-20261218-20261225），
 * 否则目标目录已存在会直接拒绝执行。`--overwrite` 只在本批次就是要重跑同一
 * runId 时才用，会删除该 runId 目录下的历史文件。
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const JMETER_JAR = path.join(REPO_ROOT, '.tmp/tools/jmeter/apache-jmeter-5.6/bin/ApacheJMeter.jar');
const PLAN = path.join(REPO_ROOT, 'perf/scripts/prd34-r7.jmx');
const RAW_ROOT = path.join(REPO_ROOT, '成果/02-原始数据');
const JDBC_PASSWORD = process.env.PERF_JDBC_PASSWORD || 'changeme';
const GATEWAY_PORT = process.env.PERF_GATEWAY_PORT || '18081';

/** 三轮共用同一份 JMX；仅并发、爬坡、时长不同，均为缩减规模。 */
const ROUNDS = [
  {
    key: 'r1',
    baseRunId: 'prd34-r7-r1-core-20261218',
    scenario: 'PRD34-tasks7-reduced-r1-core',
    threads: 4,
    ramp: 5,
    duration: 60,
    conclusion: 'REDUCED_SCOPE_R1_CORE',
    jmeterHeap: '1024m',
    serviceHeapBudget: 'gateway 256m / acc、cred、prod、trade、delivery、profile 各 384m（design D8 目标值）',
  },
  {
    key: 'r2',
    baseRunId: 'prd34-r7-r2-read-20261218',
    scenario: 'PRD34-tasks7-reduced-r2-read',
    threads: 6,
    ramp: 5,
    duration: 90,
    conclusion: 'REDUCED_SCOPE_R2_READ',
    jmeterHeap: '1024m',
    serviceHeapBudget: '同 r1（design D8 目标值；实际进程堆上限见报告实测说明）',
  },
  {
    key: 'r3',
    baseRunId: 'prd34-r7-r3-mixed-20261218',
    scenario: 'PRD34-tasks7-reduced-r3-mixed',
    threads: 8,
    ramp: 8,
    duration: 120,
    conclusion: 'REDUCED_SCOPE_R3_MIXED',
    jmeterHeap: '1024m',
    serviceHeapBudget: '同 r1（design D8 目标值；实际进程堆上限见报告实测说明）',
  },
];

function parseOnly(argv) {
  const index = argv.indexOf('--only');
  if (index === -1) {
    return null;
  }
  const value = argv[index + 1];
  if (!value) {
    throw new Error('--only 缺少轮次，例如 --only r1,r2');
  }
  return new Set(value.split(',').map((item) => item.trim()).filter(Boolean));
}

/**
 * 批次后缀。用于把新一轮压测写成独立 runId，避免与 20261218 批次混在一起或被覆盖。
 */
function parseSuffix(argv) {
  const index = argv.indexOf('--suffix');
  if (index === -1) {
    return null;
  }
  const value = argv[index + 1];
  if (!value || value.startsWith('--')) {
    throw new Error('--suffix 缺少值，例如 --suffix 20261225');
  }
  if (!/^[0-9A-Za-z][0-9A-Za-z._-]*$/.test(value)) {
    throw new Error(`--suffix 只允许字母、数字与 ._-：${value}`);
  }
  return value;
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { stdio: 'inherit', ...options });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(`${command} 退出码 ${result.status}`);
  }
}

function countJtlSamples(jtlFile) {
  const lines = readFileSync(jtlFile, 'utf8').split(/\r?\n/).filter(Boolean);
  const labels = new Set();
  let success = 0;
  let failed = 0;
  for (let i = 1; i < lines.length; i += 1) {
    const columns = lines[i].split(',');
    labels.add(columns[2]);
    if (columns[7] === 'true') {
      success += 1;
    } else {
      failed += 1;
    }
  }
  return { samples: lines.length - 1, labels: labels.size, success, failed };
}

function runRound(round, suffix, allowOverwrite) {
  const runId = suffix ? `${round.baseRunId}-${suffix}` : round.baseRunId;
  const roundDir = path.join(RAW_ROOT, runId);
  const jtl = path.join(roundDir, `${runId}.jtl`);
  const log = path.join(roundDir, 'jmeter.log');
  const dashboard = path.join(roundDir, 'dashboard');
  const sql = path.join(roundDir, `load-${runId}.sql`);

  if (existsSync(roundDir) && readdirSync(roundDir).length > 0 && !allowOverwrite) {
    throw new Error(
      `目标目录已存在且非空：${path.relative(REPO_ROOT, roundDir).replaceAll('\\', '/')}。` +
        '历史证据不允许被覆盖；请加 --suffix <新批次> 生成新 runId，或确认要重跑同一 runId 时显式加 --overwrite。',
    );
  }
  rmSync(roundDir, { recursive: true, force: true });
  mkdirSync(roundDir, { recursive: true });

  const jmeterArgs = [
    '-Xmx' + round.jmeterHeap,
    '-Djava.awt.headless=true',
    '-jar', JMETER_JAR,
    '-n', '-t', PLAN,
    `-Jthreads=${round.threads}`,
    `-Jramp=${round.ramp}`,
    `-Jduration=${round.duration}`,
    `-JjdbcPassword=${JDBC_PASSWORD}`,
    `-JgatewayPort=${GATEWAY_PORT}`,
    '-l', jtl,
    '-j', log,
    '-e', '-o', dashboard,
  ];
  const jmeterCommand = ['java', ...jmeterArgs].join(' ');
  console.log(`[r7] 开始 ${runId}：${round.threads} 并发 / ${round.duration}s / JMeter -Xmx${round.jmeterHeap}`);
  const startedAt = new Date().toISOString();
  run('java', jmeterArgs, { cwd: REPO_ROOT });
  const endedAt = new Date().toISOString();

  if (!existsSync(jtl) || !existsSync(path.join(dashboard, 'index.html'))) {
    throw new Error(`轮次 ${runId} 缺少 JTL 或 HTML Dashboard`);
  }

  const loadArgs = [
    path.join(REPO_ROOT, 'perf/scripts/load-perf-run.mjs'),
    '--jtl', jtl,
    '--run-id', runId,
    '--out', sql,
    '--scenario', round.scenario,
    '--concurrency', String(round.threads),
    '--duration-seconds', String(round.duration),
    '--target-env', 'local',
    '--conclusion', round.conclusion,
  ];
  run(process.execPath, loadArgs, { cwd: REPO_ROOT });

  const stats = countJtlSamples(jtl);
  const meta = {
    runId,
    scenario: round.scenario,
    conclusion: round.conclusion,
    rounds: 'PRD34 tasks 7.x（缩减规模，非全域容量结论）',
    concurrency: round.threads,
    rampSeconds: round.ramp,
    durationSeconds: round.duration,
    targetEnv: 'local',
    memoryBudget: {
      jmeterHeap: `-Xmx${round.jmeterHeap}`,
      serviceHeap: round.serviceHeapBudget,
    },
    startedAt,
    endedAt,
    jmeter: {
      version: '5.6',
      command: jmeterCommand.replace(/-JjdbcPassword=\S+/, '-JjdbcPassword=***'),
      plan: 'perf/scripts/prd34-r7.jmx',
    },
    files: {
      jtl: path.relative(REPO_ROOT, jtl).replaceAll('\\', '/'),
      jmeterLog: path.relative(REPO_ROOT, log).replaceAll('\\', '/'),
      dashboard: path.relative(REPO_ROOT, dashboard).replaceAll('\\', '/'),
      loadSql: path.relative(REPO_ROOT, sql).replaceAll('\\', '/'),
    },
    jtlSummary: stats,
    tags: ['reduced_scope'],
  };
  writeFileSync(path.join(roundDir, 'round.json'), `${JSON.stringify(meta, null, 2)}\n`, 'utf8');
  console.log(`[r7] 完成 ${runId}：样本 ${stats.samples}，label ${stats.labels}，失败 ${stats.failed}`);
  return meta;
}

function main() {
  if (!existsSync(JMETER_JAR)) {
    throw new Error(`未找到 JMeter：${JMETER_JAR}`);
  }
  if (!existsSync(PLAN)) {
    throw new Error(`未找到压测计划：${PLAN}`);
  }
  const argv = process.argv.slice(2);
  const only = parseOnly(argv);
  const suffix = parseSuffix(argv);
  const allowOverwrite = argv.includes('--overwrite');
  mkdirSync(RAW_ROOT, { recursive: true });
  const results = [];
  for (const round of ROUNDS) {
    if (only && !only.has(round.key)) {
      continue;
    }
    results.push(runRound(round, suffix, allowOverwrite));
  }
  const indexPath = suffix
    ? path.join(RAW_ROOT, `rounds-index-${suffix}.json`)
    : path.join(RAW_ROOT, 'rounds-index.json');
  writeFileSync(
    indexPath,
    `${JSON.stringify({ generatedAt: new Date().toISOString(), note: '缩减规模三轮，非全域容量结论', batchSuffix: suffix, rounds: results }, null, 2)}\n`,
    'utf8',
  );
  console.log(`[r7] 全部完成 ${results.length} 轮，索引 ${path.relative(REPO_ROOT, indexPath).replaceAll('\\', '/')}`);
}

try {
  main();
} catch (error) {
  console.error(`[r7] 失败：${error.message}`);
  process.exit(1);
}
