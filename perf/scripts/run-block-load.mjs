#!/usr/bin/env node
/**
 * PRD34 分块极限承压运行器（W282 / 2026-12-28）。
 *
 * 与 perf/scripts/run-r7-rounds.mjs 并列的新脚本（不改旧脚本、旧 JMX、旧 runId）。
 * 每块只启动/停止本块目标（网关块启动 ACC + 网关；替身块启动 4 个 Node 替身），
 * 复用已经运行的 MySQL(3307)/Redis(6379)，按 4/8/16/... 阶梯逐档跑 JMX，
 * 每档输出 JTL、JMeter HTML Dashboard、round.json、入库 SQL。
 *
 * 口径（design.md D3/D4/D5/D8）：
 * - 主采样项：ACC-captcha / CRED-merchants / PROD-items / PROFILE-health / TRADE-health /
 *   DELIVERY-health / GATEWAY-acc-captcha / 替身 4 标签聚合；第二阶段为 PROFILE-me /
 *   TRADE-events / DELIVERY-track（/health 只作探活）。
 * - 极限判据：主采样项计入错误率 > 1% 或 P95 > 1000ms 或健康检查失败/超时。
 * - 服务堆：acc/cred/prod/profile/trade/delivery 384m，gateway 256m；JMeter -Xmx1024m。
 * - 内存硬停线：任一采样 FREE < 1.0 GiB 立即终止 JMeter，不重试、不调低；不写「达标/全绿」。
 *
 * 用法：
 *   node perf/scripts/run-block-load.mjs --block acc [--biz] [--dry-run]
 *   node perf/scripts/run-block-load.mjs --prepare-db
 *   node perf/scripts/run-block-load.mjs --block trade --probe --probe-paths "/trade/orders?page=1&pageSize=2"
 * 前置：MySQL/Redis 已运行（docker compose -f infra/docker-compose.yml up -d mysql redis）；
 *       本脚本只负责目标服务与替身。
 */
import { execFile, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { readJtl, percentile } from './lib/jtl.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const JMETER_JAR = path.join(REPO_ROOT, '.tmp/tools/jmeter/apache-jmeter-5.6/bin/ApacheJMeter.jar');
const MEM_SCRIPT = path.join(REPO_ROOT, '.tmp/memprobe/mem.ps1');
const ENV_LOCAL = path.join(REPO_ROOT, '.tmp/handover-launch/env.local.json');
const SECRETS = path.join(REPO_ROOT, '.tmp/handover-launch/secrets.json');
const LAUNCH_TMP = path.join(REPO_ROOT, '.tmp/handover-launch/tmp');
const DEFAULT_RAW_ROOT = path.join(REPO_ROOT, '成果/02-原始数据');
const NEW_DB = 'perf_block_20261228';
const FREE_HARD_LINE = 1.0;
const MIN_START_FREE = 4.0;
const SERVICE_HEAP = { gateway: '256m', acc: '384m', cred: '384m', prod: '384m', profile: '384m', trade: '384m', delivery: '384m' };
const HEALTH_PATH = {
  acc: '/acc/captcha',
  cred: '/cred/merchants?page=1&size=1',
  prod: '/health',
  profile: '/health',
  trade: '/health',
  delivery: '/health',
  gateway: '/gateway/health',
};
const HEALTH_STATUSES = { cred: [200, 401] };
const SERVICE_PORT = { acc: 8080, cred: 8085, prod: 8086, profile: 8088, trade: 8087, delivery: 8084, gateway: 18081 };

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function readJson(file) {
  if (!fs.existsSync(file)) throw new Error(`缺少文件：${path.relative(REPO_ROOT, file)}`);
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function argValue(argv, name, fallback) {
  const index = argv.indexOf(name);
  if (index === -1) return fallback;
  const value = argv[index + 1];
  if (value === undefined || value.startsWith('--')) {
    throw new Error(`${name} 缺少参数值`);
  }
  return value;
}

function parseLevels(text) {
  const levels = text.split(',').map((v) => Number(v.trim())).filter((v) => Number.isFinite(v));
  if (levels.length === 0 || levels.some((v) => !Number.isInteger(v) || v < 1)) {
    throw new Error(`--levels 非法：${text}`);
  }
  return levels;
}

function parseSuffix(value) {
  if (!/^[0-9A-Za-z][0-9A-Za-z._-]*$/.test(value)) {
    throw new Error(`--suffix 只允许字母、数字与 ._-：${value}`);
  }
  return value;
}

function isPortOpen(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host });
    const done = (value) => {
      socket.destroy();
      resolve(value);
    };
    socket.setTimeout(800);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
  });
}

async function waitPort(port, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await isPortOpen(port)) return true;
    await sleep(500);
  }
  return false;
}

function sanitize(text, sensitiveValues) {
  let out = String(text ?? '');
  for (const value of sensitiveValues) {
    if (value) out = out.split(String(value)).join('***');
  }
  return out;
}

function jmeterAvailable() {
  if (!fs.existsSync(JMETER_JAR)) throw new Error(`未找到 JMeter：${JMETER_JAR}`);
  if (!fs.existsSync(MEM_SCRIPT)) throw new Error(`未找到内存采样脚本：${MEM_SCRIPT}`);
}

function runMemRaw() {
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', MEM_SCRIPT],
      { cwd: REPO_ROOT, encoding: 'utf8', timeout: 60000, maxBuffer: 16 * 1024 * 1024, windowsHide: true },
      (error, stdout, stderr) => {
        if (error) reject(new Error(`mem.ps1 执行失败：${error.message}\n${stderr || ''}`));
        else resolve(stdout);
      },
    );
  });
}

function parseFreeGiB(raw) {
  const match = /FREE_GiB=([0-9.]+)/.exec(raw);
  if (!match) throw new Error('mem.ps1 输出缺少 FREE_GiB');
  return Number(match[1]);
}

function memSampleWithAbort(signal) {
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', MEM_SCRIPT],
      { cwd: REPO_ROOT, encoding: 'utf8', timeout: 60000, maxBuffer: 16 * 1024 * 1024, windowsHide: true, signal },
      (error, stdout) => {
        if (error) {
          if (error.name === 'AbortError') resolve(null);
          else reject(new Error(`mem.ps1 执行失败：${error.message}`));
        } else {
          try {
            resolve(parseFreeGiB(stdout));
          } catch (parseError) {
            reject(parseError);
          }
        }
      },
    );
  });
}

async function sampleFree() {
  const raw = await runMemRaw();
  return { raw, freeGiB: parseFreeGiB(raw) };
}

function makeEnvBuilders(envLocal, secrets) {
  const mysqlUrl = (db) =>
    `jdbc:mysql://127.0.0.1:3307/${db}?useUnicode=true&characterEncoding=utf8&serverTimezone=UTC&useSSL=false&allowPublicKeyRetrieval=true`;
  const setIfEmpty = (env, key, value) => {
    if (env[key] === undefined || env[key] === '') env[key] = value;
  };
  const internalToken = secrets.internalToken;
  const jwtSecret = secrets.jwtSecret;
  // 本机历史数据密钥（不打印值）：
  // - CRED_CRYPTO_KEY：沿用 seed-demo-data 的本地测试密钥（32 字节 01..20 的 Base64），既有商户密文可解密；
  // - CRED_HMAC_KEY：沿用 W190/2026-12-19 恢复时使用的 secrets.profileCryptoKey，既有 license 哈希可复算；
  // - PROFILE_CRYPTO_KEY：沿用本机演示 secrets.profileCryptoKey，既有画像标签密文可解密。
  // env.local.json 中的同名占位值不是合法 32 字节 Base64，不能用于启动服务。
  const credCryptoKey = Buffer.from(Array.from({ length: 32 }, (_, i) => i + 1)).toString('base64');
  const credHmacKey = secrets.profileCryptoKey;
  const profileCryptoKey = secrets.profileCryptoKey;
  return {
    acc(env) {
      setIfEmpty(env, 'SERVER_PORT', '8080');
      setIfEmpty(env, 'ACC_DB_URL', `jdbc:mariadb://127.0.0.1:3307/acc?useUnicode=true&characterEncoding=utf8&serverTimezone=UTC&useSSL=false&allowPublicKeyRetrieval=true`);
      setIfEmpty(env, 'ACC_DB_USER', 'root');
      setIfEmpty(env, 'ACC_DB_PASSWORD', envLocal.MYSQL_PWD);
      setIfEmpty(env, 'ACC_SESSION_STORE', 'redis');
      setIfEmpty(env, 'ACC_REDIS_HOST', '127.0.0.1');
      setIfEmpty(env, 'ACC_REDIS_PORT', '6379');
      env.ACC_REDIS_PASSWORD = env.ACC_REDIS_PASSWORD ?? '';
      setIfEmpty(env, 'ACC_CAPTCHA_TEST_MODE', 'true');
      setIfEmpty(env, 'ACC_JWT_SECRET', jwtSecret);
      setIfEmpty(env, 'ACC_INTERNAL_TOKEN', internalToken);
      setIfEmpty(env, 'ACC_CALLBACK_SECRET', secrets.callbackSecret);
      return env;
    },
    cred(env) {
      setIfEmpty(env, 'SERVER_PORT', '8085');
      setIfEmpty(env, 'SPRING_PROFILES_ACTIVE', 'dev');
      setIfEmpty(env, 'CRED_DB_URL', mysqlUrl('cred'));
      setIfEmpty(env, 'CRED_DB_USER', 'root');
      setIfEmpty(env, 'CRED_DB_PASSWORD', envLocal.MYSQL_PWD);
      setIfEmpty(env, 'CRED_REDIS_URI', 'redis://127.0.0.1:6379/0');
      setIfEmpty(env, 'CRED_ACC_BASE_URL', 'http://127.0.0.1:8080');
      setIfEmpty(env, 'CRED_AICORE_BASE_URL', 'http://127.0.0.1:8083');
      setIfEmpty(env, 'CRED_INTERNAL_TOKEN', internalToken);
      env.CRED_HMAC_KEY = credHmacKey;
      env.CRED_CRYPTO_KEY = credCryptoKey;
      return env;
    },
    prod(env) {
      setIfEmpty(env, 'SERVER_PORT', '8086');
      setIfEmpty(env, 'PROD_DB_URL', mysqlUrl('prod'));
      setIfEmpty(env, 'PROD_DB_USER', 'root');
      setIfEmpty(env, 'PROD_DB_PASSWORD', envLocal.MYSQL_PWD);
      setIfEmpty(env, 'PROD_REDIS_URI', 'redis://127.0.0.1:6379/0');
      setIfEmpty(env, 'PROD_CRED_BASE_URL', 'http://127.0.0.1:8085');
      setIfEmpty(env, 'PROD_AICORE_BASE_URL', 'http://127.0.0.1:8083');
      setIfEmpty(env, 'PROD_TRADE_BASE_URL', 'http://127.0.0.1:8087');
      setIfEmpty(env, 'PROD_CRED_INTERNAL_TOKEN', internalToken);
      setIfEmpty(env, 'PROD_AICORE_INTERNAL_TOKEN', internalToken);
      setIfEmpty(env, 'PROD_INTERNAL_TOKEN', internalToken);
      setIfEmpty(env, 'PROD_DEP_STUB', 'false');
      return env;
    },
    profile(env) {
      setIfEmpty(env, 'SERVER_PORT', '8088');
      setIfEmpty(env, 'PROFILE_DB_URL', mysqlUrl('profile'));
      setIfEmpty(env, 'PROFILE_DB_USER', 'root');
      setIfEmpty(env, 'PROFILE_DB_PASSWORD', envLocal.MYSQL_PWD);
      setIfEmpty(env, 'PROFILE_INTERNAL_TOKEN', internalToken);
      env.PROFILE_CRYPTO_KEY = profileCryptoKey;
      setIfEmpty(env, 'PROFILE_CRED_BASE_URL', 'http://127.0.0.1:8085');
      setIfEmpty(env, 'PROFILE_AICORE_BASE_URL', 'http://127.0.0.1:8083');
      setIfEmpty(env, 'PROFILE_REDIS_URI', 'redis://127.0.0.1:6379/0');
      setIfEmpty(env, 'PROFILE_INSTANCE_ID', 'profile-local');
      return env;
    },
    trade(env) {
      setIfEmpty(env, 'SERVER_PORT', '8087');
      setIfEmpty(env, 'TRADE_DB_URL', mysqlUrl('trade'));
      setIfEmpty(env, 'TRADE_DB_USER', 'root');
      setIfEmpty(env, 'TRADE_DB_PASSWORD', envLocal.MYSQL_PWD);
      setIfEmpty(env, 'TRADE_REDIS_URI', 'redis://127.0.0.1:6379/0');
      setIfEmpty(env, 'TRADE_INTERNAL_TOKEN', internalToken);
      setIfEmpty(env, 'TRADE_PROD_BASE_URL', 'http://127.0.0.1:8086');
      setIfEmpty(env, 'TRADE_CRED_BASE_URL', 'http://127.0.0.1:8085');
      setIfEmpty(env, 'TRADE_PROFILE_BASE_URL', 'http://127.0.0.1:8088');
      setIfEmpty(env, 'TRADE_DELIVERY_BASE_URL', 'http://127.0.0.1:8084');
      return env;
    },
    delivery(env) {
      setIfEmpty(env, 'SERVER_PORT', '8084');
      setIfEmpty(env, 'DELIVERY_DB_URL', mysqlUrl('delivery'));
      setIfEmpty(env, 'DELIVERY_DB_USER', 'root');
      setIfEmpty(env, 'DELIVERY_DB_PASSWORD', envLocal.MYSQL_PWD);
      setIfEmpty(env, 'DELIVERY_REDIS_URI', 'redis://127.0.0.1:6379/0');
      setIfEmpty(env, 'DELIVERY_INTERNAL_TOKEN', internalToken);
      return env;
    },
    gateway(env) {
      setIfEmpty(env, 'SERVER_PORT', '18081');
      setIfEmpty(env, 'GATEWAY_STORE', 'redis');
      setIfEmpty(env, 'GATEWAY_REDIS_HOST', '127.0.0.1');
      setIfEmpty(env, 'GATEWAY_REDIS_PORT', '6379');
      env.GATEWAY_REDIS_PASSWORD = env.GATEWAY_REDIS_PASSWORD ?? '';
      setIfEmpty(env, 'GATEWAY_JWT_SECRET', jwtSecret);
      setIfEmpty(env, 'GATEWAY_PERF_ENABLED', 'true');
      setIfEmpty(env, 'GATEWAY_PERF_DB_URL', mysqlUrl(NEW_DB));
      setIfEmpty(env, 'GATEWAY_PERF_DB_USERNAME', 'root');
      setIfEmpty(env, 'GATEWAY_PERF_DB_PASSWORD', envLocal.MYSQL_PWD);
      setIfEmpty(env, 'GATEWAY_ACC_URI', 'http://127.0.0.1:8080');
      setIfEmpty(env, 'GATEWAY_ASSIST_URI', 'http://127.0.0.1:8082');
      setIfEmpty(env, 'GATEWAY_AICORE_URI', 'http://127.0.0.1:8083');
      setIfEmpty(env, 'GATEWAY_CRED_URI', 'http://127.0.0.1:8085');
      setIfEmpty(env, 'GATEWAY_DELIVERY_URI', 'http://127.0.0.1:8084');
      setIfEmpty(env, 'GATEWAY_PROD_URI', 'http://127.0.0.1:8086');
      setIfEmpty(env, 'GATEWAY_TRADE_URI', 'http://127.0.0.1:8087');
      setIfEmpty(env, 'GATEWAY_PROFILE_URI', 'http://127.0.0.1:8088');
      return env;
    },
  };
}

function javaHeapOptions(service) {
  const heap = SERVICE_HEAP[service];
  return `-Xmx${heap} -Xss512k -XX:+UseSerialGC -XX:MaxMetaspaceSize=160m -XX:ReservedCodeCacheSize=64m`;
}

function spawnJavaService(name, envBuilders, logDir, sensitiveValues) {
  fs.mkdirSync(logDir, { recursive: true });
  fs.mkdirSync(LAUNCH_TMP, { recursive: true });
  const port = SERVICE_PORT[name];
  const env = envBuilders[name]({ ...process.env, ...readJson(ENV_LOCAL) });
  env.TMP = LAUNCH_TMP;
  env.TEMP = LAUNCH_TMP;
  env.TMPDIR = LAUNCH_TMP;
  env.JAVA_TOOL_OPTIONS = javaHeapOptions(name);
  const logFile = path.join(logDir, `${name}-${port}.log`);
  const fd = fs.openSync(logFile, 'a');
  fs.writeSync(fd, `\n--- ${new Date().toISOString()} start ${name} :${port} heap=${SERVICE_HEAP[name]} ---\n`);
  const child = spawn(
    'java',
    ['-Dfile.encoding=UTF-8', '-jar', path.join(REPO_ROOT, 'services', name, 'target', `${name}-0.1.0-SNAPSHOT.jar`)],
    { cwd: REPO_ROOT, env, stdio: ['ignore', fd, fd], windowsHide: true },
  );
  fs.closeSync(fd);
  child.__blockLoad = { name, port, logFile, heap: SERVICE_HEAP[name], sensitiveValues };
  return child;
}

async function probeHealthUrl(port, pathName, statuses = [200], timeoutMs = 2500) {
  try {
    const response = await fetch(`http://127.0.0.1:${port}${pathName}`, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { Accept: 'application/json', 'X-User-Id': '1001', 'X-User-Role': 'CONSUMER' },
    });
    if (!statuses.includes(response.status)) return { ok: false, detail: `HTTP ${response.status}` };
    const text = await response.text();
    try {
      const body = JSON.parse(text);
      if (body && typeof body === 'object' && 'code' in body && Number(body.code) !== 0) {
        return { ok: false, detail: `body.code=${body.code}` };
      }
    } catch {
      // non-JSON health bodies are accepted by HTTP status
    }
    return { ok: true, status: response.status };
  } catch (error) {
    return { ok: false, detail: error.name === 'TimeoutError' ? 'timeout' : String(error.message || error) };
  }
}

async function waitHealthy(name, child, timeoutMs = 200000) {
  const port = SERVICE_PORT[name];
  const pathName = HEALTH_PATH[name];
  const statuses = HEALTH_STATUSES[name] || [200];
  const deadline = Date.now() + timeoutMs;
  let last = 'not probed';
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`${name} 启动后退出，见日志 ${path.relative(REPO_ROOT, child.__blockLoad.logFile)}`);
    const result = await probeHealthUrl(port, pathName, statuses);
    last = result.ok ? `HTTP ${result.status}` : result.detail;
    if (result.ok) {
      console.log(`[block] ${name} :${port} 已健康（${pathName} -> ${last}）`);
      return;
    }
    await sleep(1000);
  }
  throw new Error(`${name} 健康检查超时（${last}），见日志 ${path.relative(REPO_ROOT, child.__blockLoad.logFile)}`);
}

function spawnStub(kind, port, logDir) {
  fs.mkdirSync(logDir, { recursive: true });
  const logFile = path.join(logDir, `stub-${kind}-${port}.log`);
  const fd = fs.openSync(logFile, 'a');
  fs.writeSync(fd, `\n--- ${new Date().toISOString()} start stub ${kind} :${port} ---\n`);
  const child = spawn(process.execPath, [path.join(REPO_ROOT, 'perf/scripts/stub-server.mjs'), kind, String(port)], {
    cwd: REPO_ROOT,
    stdio: ['ignore', fd, fd],
    windowsHide: true,
  });
  fs.closeSync(fd);
  child.__blockLoad = { name: `stub-${kind}`, port, logFile };
  return child;
}

function killTree(child) {
  if (!child || child.exitCode !== null || !child.pid) return Promise.resolve();
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };
    child.once('exit', finish);
    try {
      if (process.platform === 'win32') {
        spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
      } else {
        child.kill('SIGTERM');
        setTimeout(() => {
          try {
            child.kill('SIGKILL');
          } catch {
            // ignore
          }
        }, 3000).unref();
      }
    } catch {
      // ignore
    }
    setTimeout(finish, 8000).unref();
  });
}

async function stopChildren(children) {
  for (const child of children) {
    await killTree(child);
  }
}

async function runJmeter(runId, jmx, threads, ramp, duration, jdbcPassword, roundDir, blockDir, sensitiveValues) {
  const jtl = path.join(roundDir, `${runId}.jtl`);
  const log = path.join(roundDir, 'jmeter.log');
  const startedAt = new Date().toISOString();
  const args = [
    '-Xmx1024m',
    '-Djava.awt.headless=true',
    '-jar', JMETER_JAR,
    '-n', '-t', jmx,
    `-Jthreads=${threads}`,
    `-Jramp=${ramp}`,
    `-Jduration=${duration}`,
    `-JjdbcPassword=${jdbcPassword}`,
    '-l', jtl,
    '-j', log,
  ];
  const command = sanitize(['java', ...args].join(' '), sensitiveValues);
  console.log(`[block] 开始 ${runId}：${threads} 并发 / ramp ${ramp}s / ${duration}s / JMeter -Xmx1024m`);
  const child = spawn('java', args, { cwd: REPO_ROOT, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (chunk) => {
    stdout += chunk.toString();
  });
  child.stderr.on('data', (chunk) => {
    stderr += chunk.toString();
  });
  const exitPromise = new Promise((resolve) => {
    child.once('exit', (code) => resolve(code));
    child.once('error', (error) => {
      stderr += `\nspawn error: ${error.message}`;
      resolve(-1);
    });
  });

  const samples = [];
  let memoryStop = false;
  let stopMonitor = false;
  const controller = new AbortController();
  const monitorPromise = (async () => {
    while (!stopMonitor) {
      await sleep(10000);
      if (stopMonitor) break;
      let free;
      try {
        free = await memSampleWithAbort(controller.signal);
        if (free === null) break;
      } catch (error) {
        samples.push({ at: new Date().toISOString(), freeGiB: null, error: String(error.message || error) });
        continue;
      }
      samples.push({ at: new Date().toISOString(), freeGiB: free });
      if (free < FREE_HARD_LINE) {
        memoryStop = true;
        console.error(`[block] 内存硬停线触发：FREE ${free} GiB < ${FREE_HARD_LINE} GiB，立即终止 ${runId}`);
        try {
          await killTree(child);
        } catch {
          // ignore
        }
        break;
      }
    }
  })();

  const exitCode = await exitPromise;
  stopMonitor = true;
  controller.abort();
  await Promise.race([monitorPromise, sleep(3000)]);
  const endedAt = new Date().toISOString();

  const outFile = path.join(roundDir, 'jmeter-console.log');
  fs.writeFileSync(outFile, sanitize(`exitCode=${exitCode}\n${stdout}\n${stderr}\n`, sensitiveValues), 'utf8');

  // 为每一档（含极限点档）生成 JMeter HTML 图形化报告；若 JTL 不可解析则如实记录失败。
  let dashboardOk = false;
  let dashboardError = '';
  const dashboard = path.join(roundDir, 'dashboard');
  if (fs.existsSync(jtl) && fs.statSync(jtl).size > 0) {
    const dbArgs = [
      '-Xmx1024m', '-Djava.awt.headless=true', '-jar', JMETER_JAR,
      '-g', jtl, '-o', dashboard, '-j', path.join(roundDir, 'dashboard-jmeter.log'),
    ];
    const dbResult = spawnSync('java', dbArgs, { cwd: REPO_ROOT, encoding: 'utf8', timeout: 300000, windowsHide: true });
    dashboardOk = dbResult.status === 0 && fs.existsSync(path.join(dashboard, 'index.html'));
    if (!dashboardOk) {
      dashboardError = sanitize(`${dbResult.stdout || ''}\n${dbResult.stderr || ''}`.trim().split(/\r?\n/).slice(-8).join('\n'), sensitiveValues);
    }
  } else {
    dashboardError = 'JTL 不存在或为空，无法生成 dashboard';
  }

  let parsed = { samples: [] };
  if (fs.existsSync(jtl)) {
    try {
      parsed = readJtl(jtl);
    } catch (error) {
      dashboardError = dashboardError || `JTL 解析失败：${error.message}`;
    }
  }
  return {
    runId, jtl, log, dashboard, dashboardOk, dashboardError, startedAt, endedAt,
    exitCode, memoryStop, memorySamples: samples,
    jmeterCommand: command, jmeterPlan: path.relative(REPO_ROOT, jmx).replaceAll('\\', '/'),
    samples: parsed.samples, jtlDir: roundDir, consoleLog: outFile,
  };
}

function buildLabelStats(samples) {
  const sorted = samples.map((s) => s.elapsed).sort((a, b) => a - b);
  const total = samples.length;
  const errors = samples.filter((s) => !s.success && s.responseCode !== '429').length;
  const throttled = samples.filter((s) => s.responseCode === '429').length;
  let minTs = Infinity;
  let maxTs = -Infinity;
  for (const sample of samples) {
    if (sample.timeStamp < minTs) minTs = sample.timeStamp;
    const end = sample.timeStamp + sample.elapsed;
    if (end > maxTs) maxTs = end;
  }
  const observedMs = total === 0 ? 0 : Math.max(maxTs - minTs, 1000);
  return {
    samples: total,
    errors,
    throttled,
    errorRatePct: total > 0 ? (errors / total) * 100 : 0,
    loaderErrorRatePct: total - throttled > 0 ? (errors / (total - throttled)) * 100 : 0,
    p50: percentile(sorted, 50),
    p90: percentile(sorted, 90),
    p95: percentile(sorted, 95),
    p99: percentile(sorted, 99),
    tps: total / (observedMs / 1000),
    observedSeconds: observedMs / 1000,
  };
}

function summarizeByLabel(samples) {
  const grouped = new Map();
  for (const sample of samples) {
    if (!grouped.has(sample.label)) grouped.set(sample.label, []);
    grouped.get(sample.label).push(sample);
  }
  const out = {};
  for (const [label, list] of grouped.entries()) {
    out[label] = buildLabelStats(list);
  }
  return out;
}

function mainLabelsFor(block, mainLabel) {
  if (block === 'stub') return ['STUB-realname', 'STUB-pay', 'STUB-llm', 'STUB-oss'];
  return [mainLabel];
}

function selectMainSamples(samples, labels) {
  const set = new Set(labels);
  return samples.filter((sample) => set.has(sample.label));
}

async function generateLevelResult(levelRun, { block, biz, mainLabel, mainLabels, level, ramp, duration, preFree, postFree, healthMonitor }) {
  const mainSamples = selectMainSamples(levelRun.samples, mainLabels);
  const mainStats = buildLabelStats(mainSamples);
  const labelStats = summarizeByLabel(levelRun.samples);
  const healthLabels = Object.entries(labelStats).filter(([label]) => label.endsWith('-health'));
  const healthLabelFailures = healthLabels.reduce((total, [, stats]) => total + Math.max(stats.errors, 0), 0);
  const healthProbeFailures = healthMonitor ? healthMonitor.failures.length : 0;
  const allSorted = mainSamples.map((s) => s.elapsed).sort((a, b) => a - b);
  const allSamples = levelRun.samples;
  const allFailed = allSamples.filter((s) => !s.success).length;
  const reasons = [];
  if (mainSamples.length === 0) reasons.push('主采样项无样本（无法取得有效测量）');
  if (mainStats.errorRatePct > 1) reasons.push(`主采样项计入错误率 ${mainStats.errorRatePct.toFixed(4)}% > 1%`);
  if (mainStats.p95 > 1000) reasons.push(`主采样项 P95 ${mainStats.p95} ms > 1000 ms`);
  if (healthLabelFailures > 0) reasons.push(`健康检查标签失败 ${healthLabelFailures} 次`);
  if (healthProbeFailures > 0) reasons.push(`健康探测失败/超时 ${healthProbeFailures} 次`);
  if (levelRun.memoryStop) reasons.push(`内存硬停线触发（采样 FREE < ${FREE_HARD_LINE} GiB，已立即停止 JMeter，不重试、不调低）`);
  if (levelRun.exitCode !== 0) reasons.push(`JMeter 退出码 ${levelRun.exitCode}`);
  if (!levelRun.dashboardOk) reasons.push(`JMeter HTML dashboard 未生成（${levelRun.dashboardError || '未知原因'}）`);

  const memoryValues = [preFree, postFree, ...levelRun.memorySamples.filter((s) => typeof s.freeGiB === 'number').map((s) => s.freeGiB)].filter((v) => typeof v === 'number');
  const minFree = memoryValues.length > 0 ? Math.min(...memoryValues) : null;
  const limit = reasons.length > 0;
  return {
    runId: levelRun.runId,
    block,
    phase: biz ? 'phase2-business-read' : 'phase1',
    mainLabel,
    mainLabels,
    concurrency: level,
    rampSeconds: ramp,
    durationSeconds: duration,
    startedAt: levelRun.startedAt,
    endedAt: levelRun.endedAt,
    samples: mainStats.samples,
    errors: mainStats.errors,
    throttled: mainStats.throttled,
    errorRate: mainStats.errorRatePct,
    p95: mainStats.p95,
    p99: mainStats.p99,
    tps: mainStats.tps,
    mainStats,
    allStats: {
      samples: allSamples.length,
      labels: Object.keys(labelStats).length,
      failed: allFailed,
      failedRatePct: allSamples.length > 0 ? (allFailed / allSamples.length) * 100 : 0,
      labelsDetail: labelStats,
      p50: allSorted.length > 0 ? percentile(allSorted, 50) : 0,
      p95: allSorted.length > 0 ? percentile(allSorted, 95) : 0,
      p99: allSorted.length > 0 ? percentile(allSorted, 99) : 0,
      tps: allSamples.length === 0 ? 0 : buildLabelStats(allSamples).tps,
    },
    health: {
      labelFailures: healthLabelFailures,
      probeFailures: healthProbeFailures,
      probes: healthMonitor ? healthMonitor.probes.length : 0,
      failures: healthMonitor ? healthMonitor.failures : [],
      healthLabels: healthLabels.map(([label, stats]) => ({ label, samples: stats.samples, errors: stats.errors, errorRate: stats.errorRatePct, p95: stats.p95 })),
    },
    memory: {
      preFreeGiB: preFree,
      postFreeGiB: postFree,
      minFreeGiB: minFree,
      samples: levelRun.memorySamples,
    },
    limit,
    limitReasons: reasons,
    pass: !limit,
    JMeter: {
      exitCode: levelRun.exitCode,
      memoryStop: levelRun.memoryStop,
      command: levelRun.jmeterCommand,
      plan: levelRun.jmeterPlan,
      dashboardOk: levelRun.dashboardOk,
      dashboardError: levelRun.dashboardError,
      consoleLog: path.relative(REPO_ROOT, levelRun.consoleLog).replaceAll('\\', '/'),
    },
    files: {
      jtl: path.relative(REPO_ROOT, levelRun.jtl).replaceAll('\\', '/'),
      jmeterLog: path.relative(REPO_ROOT, levelRun.log).replaceAll('\\', '/'),
      dashboard: path.relative(REPO_ROOT, levelRun.dashboard).replaceAll('\\', '/') + '/index.html',
      roundJson: path.relative(REPO_ROOT, path.join(levelRun.jtlDir, 'round.json')).replaceAll('\\', '/'),
      loadSql: path.relative(REPO_ROOT, path.join(levelRun.jtlDir, `load-${levelRun.runId}.sql`)).replaceAll('\\', '/'),
    },
    test: { rampSeconds: Number(levelRun.rampSeconds || 0), durationSeconds: Number(levelRun.durationSeconds || 0) },
  };
}

async function monitorHealth(block, biz) {
  const probes = [];
  const failures = [];
  let stopped = false;
  const targets = [];
  if (block === 'stub') {
    for (const kind of ['realname', 'pay', 'llm', 'oss']) {
      targets.push({ name: `stub-${kind}`, port: { realname: 19091, pay: 19092, llm: 19093, oss: 19094 }[kind], path: `/${kind}/health`, statuses: [200] });
    }
  } else if (block === 'gateway') {
    targets.push({ name: 'gateway', port: 18081, path: '/gateway/health', statuses: [200] });
    targets.push({ name: 'acc', port: 8080, path: '/acc/captcha', statuses: [200] });
  } else {
    targets.push({ name: block, port: SERVICE_PORT[block], path: HEALTH_PATH[block], statuses: HEALTH_STATUSES[block] || [200] });
  }
  const loop = (async () => {
    while (!stopped) {
      await sleep(5000);
      if (stopped) break;
      for (const target of targets) {
        const at = new Date().toISOString();
        const result = await probeHealthUrl(target.port, target.path, target.statuses);
        probes.push({ at, target: target.name, ok: result.ok, detail: result.ok ? `HTTP ${result.status}` : result.detail });
        if (!result.ok) failures.push({ at, target: target.name, detail: result.detail });
        if (stopped) break;
      }
    }
  })();
  return {
    probes,
    failures,
    stop: async () => {
      stopped = true;
      await Promise.race([loop, sleep(2000)]);
    },
  };
}

function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}

async function runBlock(options) {
  const { block, biz, levels, ramp, duration, suffix, rawRoot, overwrite, probeOnly, probePaths } = options;
  const envLocal = readJson(ENV_LOCAL);
  const secrets = readJson(SECRETS);
  const sensitiveValues = Object.values(envLocal).concat(Object.values(secrets)).filter((v) => typeof v === 'string' && v.length > 0);
  sensitiveValues.push(Buffer.from(Array.from({ length: 32 }, (_, i) => i + 1)).toString('base64'));
  const envBuilders = makeEnvBuilders(envLocal, secrets);
  const baseName = biz ? `prd34-r7-block-${block}-biz` : `prd34-r7-block-${block}`;
  const jmxName = biz ? `prd34-r7-block-${block}-biz.jmx` : `prd34-r7-block-${block}.jmx`;
  const jmx = path.join(REPO_ROOT, 'perf/scripts', jmxName);
  if (!fs.existsSync(jmx)) throw new Error(`缺少 JMX：${path.relative(REPO_ROOT, jmx)}`);
  if (biz && !['trade', 'delivery', 'profile'].includes(block)) throw new Error('--biz 仅适用于 TRADE/DELIVERY/PROFILE');
  const mainLabel = {
    acc: 'ACC-captcha', cred: 'CRED-merchants', prod: 'PROD-items',
    profile: biz ? 'PROFILE-me' : 'PROFILE-health',
    trade: biz ? 'TRADE-events' : 'TRADE-health',
    delivery: biz ? 'DELIVERY-track' : 'DELIVERY-health',
    gateway: 'GATEWAY-acc-captcha',
    stub: '4 标签聚合（STUB-realname/pay/llm/oss）',
  }[block];
  const phaseSuffix = suffix;
  const blockDirName = biz ? `block-${block}-biz-${suffix}` : `block-${block}-${suffix}`;
  const blockDir = path.join(rawRoot, blockDirName);
  const logsDir = path.join(blockDir, 'logs');

  if (options.dryRun) {
    console.log(`[block] DRY-RUN block=${block} biz=${biz} main=${mainLabel}`);
    console.log(`[block] JMX=${path.relative(REPO_ROOT, jmx)} levels=${levels.join(',')} ramp=${ramp} duration=${duration} suffix=${phaseSuffix}`);
    console.log(`[block] services=${block === 'gateway' ? 'acc(8080)+gateway(18081)' : block === 'stub' ? '4 个 Node 替身' : block}`);
    console.log(`[block] rawRoot=${path.relative(REPO_ROOT, rawRoot)} blockDir=${path.relative(REPO_ROOT, blockDir)}`);
    return;
  }

  jmeterAvailable();
  fs.mkdirSync(blockDir, { recursive: true });
  fs.mkdirSync(logsDir, { recursive: true });
  if (!probeOnly) {
    if (fs.existsSync(path.join(blockDir, 'block-result.json')) && !overwrite) {
      throw new Error(`块结果已存在（拒绝覆盖）：${path.relative(REPO_ROOT, blockDir)}/block-result.json`);
    }
    fs.rmSync(path.join(blockDir, 'levels'), { recursive: true, force: true });
  }

  const children = [];
  let blockStartedAt = null;
  try {
    if (!(await isPortOpen(3307))) throw new Error('MySQL 3307 未监听：请先启动 Docker Desktop 与 docker compose mysql');
    if (!(await isPortOpen(6379))) throw new Error('Redis 6379 未监听：请先启动 docker compose redis');

    const memStart = await sampleFree();
    blockStartedAt = new Date().toISOString();
    if (!probeOnly) fs.writeFileSync(path.join(blockDir, 'mem-start.txt'), memStart.raw, 'utf8');
    console.log(`[block] ${block} 开工内存：FREE ${memStart.freeGiB} GiB（${new Date().toISOString()}）`);
    if (memStart.freeGiB < MIN_START_FREE) {
      throw new Error(`开工可用内存 ${memStart.freeGiB} GiB < ${MIN_START_FREE} GiB，按纪律不得起栈`);
    }

    const startup = async () => {
      if (block === 'stub') {
        const stubs = [['realname', 19091], ['pay', 19092], ['llm', 19093], ['oss', 19094]];
        for (const [kind, port] of stubs) {
          if (await isPortOpen(port)) throw new Error(`端口 ${port} 已被占用，拒绝重复起替身`);
          const child = spawnStub(kind, port, logsDir);
          children.push(child);
        }
        for (const [kind, port] of stubs) {
          if (!(await waitPort(port, 30000))) throw new Error(`替身 ${kind} :${port} 启动超时`);
          const h = await probeHealthUrl(port, `/${kind}/health`);
          if (!h.ok) throw new Error(`替身 ${kind} 健康检查失败：${h.detail}`);
          console.log(`[block] stub-${kind} :${port} 已健康`);
        }
        return;
      }
      const needed = block === 'gateway' ? ['acc', 'gateway'] : [block];
      for (const name of needed) {
        if (await isPortOpen(SERVICE_PORT[name])) throw new Error(`${name} 端口 ${SERVICE_PORT[name]} 已被占用，拒绝重复起服务`);
        const child = spawnJavaService(name, envBuilders, logsDir, sensitiveValues);
        children.push(child);
        await waitHealthy(name, child);
      }
    };

    await startup();

    if (probeOnly) {
      console.log(`[block] probe block=${block} 服务已启动，开始端点探测`);
      for (const p of probePaths.length > 0 ? probePaths : [block === 'stub' ? '/realname/verify' : HEALTH_PATH[block]]) {
        const port = block === 'gateway' ? (p.startsWith('/gateway/') ? 18081 : 18081) : block === 'stub' ? 19091 : SERVICE_PORT[block];
        const url = `http://127.0.0.1:${port}${p}`;
        try {
          const response = await fetch(url, {
            signal: AbortSignal.timeout(8000),
            headers: { 'X-User-Id': '1001', 'X-User-Role': 'CONSUMER', Accept: 'application/json' },
          });
          const body = await response.text();
          console.log(`[probe] GET ${url} -> HTTP ${response.status} body=${sanitize(body.slice(0, 600), sensitiveValues)}`);
        } catch (error) {
          console.log(`[probe] GET ${url} -> 失败 ${error.name === 'TimeoutError' ? 'timeout' : error.message}`);
        }
      }
      return;
    }

    // 阶梯
    const levelResults = [];
    let highest = null;
    let limit = null;
    let highestKey = '';
    const ladder = levels.slice();
    while (true) {
      const threads = ladder.shift();
      if (threads === undefined) {
        if (!highest) break;
        if (highest.concurrency >= 128) {
          ladder.push(highest.concurrency * 2);
          console.log(`[block] ${block} 到 ${highest.concurrency} 并发仍全过，继续倍增到 ${ladder[0]}`);
        } else {
          break;
        }
        continue;
      }
      const runId = `${baseName}-20261218-${phaseSuffix}-c${threads}`;
      const roundDir = path.join(rawRoot, runId);
      if (fs.existsSync(roundDir) && fs.readdirSync(roundDir).length > 0) {
        if (!overwrite) {
          throw new Error(`目标目录已存在且非空（拒绝覆盖）：${path.relative(REPO_ROOT, roundDir)}；请换 --suffix 或确认后加 --overwrite`);
        }
        fs.rmSync(roundDir, { recursive: true, force: true });
      }
      fs.mkdirSync(roundDir, { recursive: true });

      const preMem = await sampleFree();
      if (preMem.freeGiB < FREE_HARD_LINE) {
        console.error(`[block] 档前采样 FREE ${preMem.freeGiB} GiB < 1.0 GiB，按硬停线不启动该档`);
        break;
      }
      const healthMonitor = await monitorHealth(block, biz);
      let levelRun;
      try {
        levelRun = await runJmeter(runId, jmx, threads, ramp, duration, envLocal.MYSQL_PWD, roundDir, blockDir, sensitiveValues);
        levelRun.rampSeconds = ramp;
        levelRun.durationSeconds = duration;
      } finally {
        await healthMonitor.stop();
      }
      // monitorHealth 在 level 结束后才 stop；其 probes 在 level 运行期间持续记录。
      const postMem = await sampleFree();

      const loadArgs = [
        path.join(REPO_ROOT, 'perf/scripts/load-perf-run.mjs'),
        '--jtl', levelRun.jtl,
        '--run-id', runId,
        '--out', path.join(roundDir, `load-${runId}.sql`),
        '--scenario', `PRD34-block-${block}${biz ? '-biz' : ''}-c${threads}`,
        '--concurrency', String(threads),
        '--duration-seconds', String(duration),
        '--target-env', 'local',
        '--conclusion', biz ? 'BLOCK_LIMIT_LOAD_BUSINESS_READ' : 'BLOCK_LIMIT_LOAD',
      ];
      const loadRes = spawnSync(process.execPath, loadArgs, { cwd: REPO_ROOT, encoding: 'utf8', timeout: 180000, windowsHide: true });
      if (loadRes.status !== 0) {
        throw new Error(`load-perf-run 失败（exit ${loadRes.status}）：${sanitize((loadRes.stderr || loadRes.stdout || '').slice(-800), sensitiveValues)}`);
      }
      console.log(sanitize(loadRes.stdout.trim().split(/\r?\n/).slice(0, 2).join(' | '), sensitiveValues));

      const levelResult = await generateLevelResult(levelRun, {
        block, biz, mainLabel, mainLabels: mainLabelsFor(block, mainLabel), level: threads, ramp, duration,
        preFree: preMem.freeGiB, postFree: postMem.freeGiB, healthMonitor,
      });
      levelResult.test = { rampSeconds: ramp, durationSeconds: duration };
      const roundJson = {
        runId,
        block,
        phase: biz ? 'phase2-business-read' : 'phase1',
        scenario: `PRD34-block-${block}${biz ? '-biz' : ''}-c${threads}`,
        conclusion: biz ? 'BLOCK_LIMIT_LOAD_BUSINESS_READ' : 'BLOCK_LIMIT_LOAD',
        rounds: 'PRD34 分块极限承压（单服务块，同机施压，非生产容量结论）',
        concurrency: threads,
        rampSeconds: ramp,
        durationSeconds: duration,
        targetEnv: 'local',
        mainLabel,
        mainLabels: mainLabelsFor(block, mainLabel),
        samples: levelResult.samples,
        errors: levelResult.errors,
        errorRate: levelResult.errorRate,
        p95: levelResult.p95,
        p99: levelResult.p99,
        tps: levelResult.tps,
        memoryFreeGiB: levelResult.memory.minFreeGiB,
        memoryFreeBeforeGiB: preMem.freeGiB,
        memoryFreeAfterGiB: postMem.freeGiB,
        minFreeGiB: levelResult.memory.minFreeGiB,
        memoryBudget: {
          jmeterHeap: '-Xmx1024m',
          serviceHeap: block === 'gateway' ? 'gateway 256m / acc 384m（design D8 目标值）' : block === 'stub' ? '无 JVM 目标（Node 替身）' : `${block} 384m（design D8 目标值）`,
        },
        startedAt: levelRun.startedAt,
        endedAt: levelRun.endedAt,
        jmeter: {
          version: '5.6',
          command: levelRun.jmeterCommand,
          plan: levelRun.jmeterPlan,
          exitCode: levelRun.exitCode,
          memoryStop: levelRun.memoryStop,
        },
        files: {
          jtl: levelResult.files.jtl,
          jmeterLog: levelResult.files.jmeterLog,
          dashboard: levelResult.files.dashboard,
          loadSql: levelResult.files.loadSql,
          jmeterConsoleLog: levelResult.JMeter.consoleLog,
        },
        jtlSummary: {
          samples: levelResult.allStats.samples,
          labels: levelResult.allStats.labels,
          success: levelResult.allStats.samples - levelResult.allStats.failed,
          failed: levelResult.allStats.failed,
        },
        health: levelResult.health,
        memory: levelResult.memory,
        limit: levelResult.limit,
        limitReasons: levelResult.limitReasons,
        pass: levelResult.pass,
        tags: ['block_limit', `block_${block}`, biz ? 'business_read' : 'phase1'],
      };
      writeJson(path.join(roundDir, 'round.json'), roundJson);
      levelResult.roundJsonWritten = true;
      levelResults.push(levelResult);
      writeJson(path.join(blockDir, 'levels.json'), { block, biz, suffix: phaseSuffix, levels: levelResults });

      console.log(`[block] ${runId} 完成：主样本 ${levelResult.samples}，错误率 ${levelResult.errorRate.toFixed(4)}%，P95 ${levelResult.p95}ms，P99 ${levelResult.p99}ms，TPS ${levelResult.tps.toFixed(2)}，内存最小 ${levelResult.memory.minFreeGiB} GiB，${levelResult.pass ? 'PASS' : 'LIMIT'}`);
      if (levelResult.limitReasons.length > 0) console.log(`[block] 判极限原因：${levelResult.limitReasons.join('；')}`);

      if (levelResult.pass) {
        highest = levelResult;
        highestKey = runId;
      } else {
        limit = levelResult;
        break;
      }
      if (levelResult.memoryStop) break;
    }

    // 清理 levels.json 中旧的（本次重跑前已删除，这里仅追加最终结果）
    const highestOut = highest
      ? { runId: highest.runId, concurrency: highest.concurrency, tps: highest.tps, p95: highest.p95, p99: highest.p99, errorRate: highest.errorRate, samples: highest.samples, mainLabel: highest.mainLabel, memoryMinFreeGiB: highest.memory.minFreeGiB, dashboard: highest.files.dashboard }
      : null;
    const limitOut = limit
      ? { runId: limit.runId, concurrency: limit.concurrency, reasons: limit.limitReasons, p95: limit.p95, errorRate: limit.errorRate, samples: limit.samples, mainLabel: limit.mainLabel, memoryMinFreeGiB: limit.memory.minFreeGiB, dashboard: limit.files.dashboard }
      : null;
    const blockResult = {
      block,
      biz,
      phase: biz ? 'phase2-business-read' : 'phase1',
      suffix: phaseSuffix,
      mainLabel,
      mainLabels: mainLabelsFor(block, mainLabel),
      jmx: path.relative(REPO_ROOT, jmx).replaceAll('\\', '/'),
      services: block === 'gateway' ? ['acc', 'gateway'] : block === 'stub' ? ['stub-realname', 'stub-pay', 'stub-llm', 'stub-oss'] : [block],
      serviceHeap: block === 'gateway' ? { acc: '384m', gateway: '256m' } : block === 'stub' ? {} : { [block]: '384m' },
      jmeterHeap: '1024m',
      startedAt: blockStartedAt,
      levels: levelResults,
      highest: highestOut,
      limit: limitOut,
      limitReason: limit ? limit.limitReasons.join('；') : (highest ? `到 ${highest.concurrency} 并发仍全过（未判出极限）` : '未取得（4 并发即不达标）'),
      memoryMinFreeGiB: levelResults.reduce((min, item) => (item.memory.minFreeGiB !== null && (min === null || item.memory.minFreeGiB < min) ? item.memory.minFreeGiB : min), null),
      files: {
        memStart: path.relative(REPO_ROOT, path.join(blockDir, 'mem-start.txt')).replaceAll('\\', '/'),
        memEnd: path.relative(REPO_ROOT, path.join(blockDir, 'mem-end.txt')).replaceAll('\\', '/'),
        levels: path.relative(REPO_ROOT, path.join(blockDir, 'levels.json')).replaceAll('\\', '/'),
        result: path.relative(REPO_ROOT, path.join(blockDir, 'block-result.json')).replaceAll('\\', '/'),
      },
      note: '分块极限承压实测；同机 JMeter 与被测服务竞争 CPU；D8 堆与 A 轮 256m 不可直接比较；不构成生产容量结论。',
    };
    writeJson(path.join(blockDir, 'block-result.json'), blockResult);
    console.log(`[block] RESULT ${block}${biz ? '-biz' : ''}: highest=${highestOut ? highestOut.runId + '（' + highestOut.concurrency + ' 并发）' : '未取得（4 并发即不达标）'} limit=${limitOut ? limitOut.runId + '（' + limitOut.concurrency + ' 并发）：' + limitOut.reasons.join('；') : '未判出'}`);
    console.log(`[block] 结果文件：${path.relative(REPO_ROOT, path.join(blockDir, 'block-result.json')).replaceAll('\\', '/')}`);
  } finally {
    await stopChildren(children);
    if (fs.existsSync(path.join(blockDir, 'mem-start.txt'))) {
      try {
        const memEnd = await sampleFree();
        fs.writeFileSync(path.join(blockDir, 'mem-end.txt'), memEnd.raw, 'utf8');
        console.log(`[block] ${block} 收尾内存：FREE ${memEnd.freeGiB} GiB（${new Date().toISOString()}）`);
      } catch (error) {
        console.error(`[block] 收尾内存采样失败：${error.message}`);
      }
    }
  }
}

async function prepareDb() {
  if (!(await isPortOpen(3307))) throw new Error('MySQL 3307 未监听：请先启动 Docker Desktop 与 docker compose mysql');
  const sqlFile = path.join(REPO_ROOT, 'services/gateway/src/main/resources/db/migration/V1__perf_run_and_metric.sql');
  if (!fs.existsSync(sqlFile)) throw new Error('缺少 gateway perf 表结构 SQL');
  const create = spawnSync(
    'docker',
    ['exec', '-i', 'minsheng-mysql', 'sh', '-c', `MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot -e "CREATE DATABASE IF NOT EXISTS ${NEW_DB} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"`],
    { cwd: REPO_ROOT, encoding: 'utf8', timeout: 30000 },
  );
  if (create.status !== 0) throw new Error(`创建 ${NEW_DB} 失败：${create.stderr || create.stdout}`);
  const apply = spawnSync(
    'docker',
    ['exec', '-i', 'minsheng-mysql', 'sh', '-c', `MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot ${NEW_DB}`],
    { cwd: REPO_ROOT, input: fs.readFileSync(sqlFile), encoding: 'utf8', timeout: 60000 },
  );
  if (apply.status !== 0) throw new Error(`导入 ${sqlFile} 失败：${apply.stderr || apply.stdout}`);
  const verify = spawnSync(
    'docker',
    ['exec', '-i', 'minsheng-mysql', 'sh', '-c', `MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot -N -e "SELECT COUNT(*) FROM ${NEW_DB}.perf_run; SELECT COUNT(*) FROM ${NEW_DB}.perf_metric;"`],
    { cwd: REPO_ROOT, encoding: 'utf8', timeout: 30000 },
  );
  if (verify.status !== 0) throw new Error(`校验 ${NEW_DB} 失败：${verify.stderr || verify.stdout}`);
  console.log(`[block] 新库 ${NEW_DB} 已就绪（perf_run/perf_metric 当前行数）：\n${(verify.stdout || '').trim()}`);
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--prepare-db')) {
    await prepareDb();
    return;
  }
  const block = argValue(argv, '--block', null);
  if (!block || !['acc', 'cred', 'prod', 'profile', 'trade', 'delivery', 'gateway', 'stub'].includes(block)) {
    throw new Error('必须指定 --block <acc|cred|prod|profile|trade|delivery|gateway|stub>，或 --prepare-db');
  }
  const biz = argv.includes('--biz');
  const dryRun = argv.includes('--dry-run');
  const probeOnly = argv.includes('--probe');
  const overwrite = argv.includes('--overwrite');
  const levelsText = argValue(argv, '--levels', '4,8,16,32,64,128');
  const ramp = Number(argValue(argv, '--ramp', '5'));
  const duration = Number(argValue(argv, '--duration', '60'));
  const suffix = parseSuffix(argValue(argv, '--suffix', '20261228b'));
  const rawRootArg = argValue(argv, '--raw-root', null);
  const rawRoot = rawRootArg ? path.resolve(REPO_ROOT, rawRootArg) : DEFAULT_RAW_ROOT;
  const probePathsArg = argValue(argv, '--probe-paths', '');
  const probePaths = probePathsArg ? probePathsArg.split(';').map((p) => p.trim()).filter(Boolean) : [];
  if (!Number.isFinite(ramp) || ramp < 0 || !Number.isFinite(duration) || duration < 1) throw new Error('--ramp/--duration 非法');
  await runBlock({
    block, biz, levels: parseLevels(levelsText), ramp, duration, suffix, rawRoot, overwrite, dryRun, probeOnly, probePaths,
  });
}

main().catch((error) => {
  console.error(`[block] 失败：${error.message}`);
  process.exit(1);
});
