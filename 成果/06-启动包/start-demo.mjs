#!/usr/bin/env node
/**
 * 本机演示统一启动脚本。
 *
 * 原则：
 * - 幂等：端口已在监听视为外部已有服务，跳过且不杀；只启动缺失服务。
 * - 可回收：只把本脚本启动的 PID 记入 .tmp/handover-launch/state.json。
 * - 不落密钥：CRED_HMAC_KEY / CRED_CRYPTO_KEY 只从环境继承；
 *   其他运行期令牌仅在 .tmp/handover-launch/secrets.json 生成。
 */
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))

function findRepoRoot(startDir) {
  let dir = startDir
  for (let i = 0; i < 8; i += 1) {
    if (fs.existsSync(path.join(dir, 'pnpm-workspace.yaml'))) return dir
    const parent = path.dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return null
}

const repoRoot = findRepoRoot(scriptDir)
if (!repoRoot) {
  console.error('[start-demo] 未找到仓库根目录（pnpm-workspace.yaml）。')
  process.exit(1)
}
if (!process.env.MYSQL_PWD) {
  console.error(
    '[start-demo] 缺少环境变量 MYSQL_PWD。请先在当前 shell 设置 MySQL root 口令（本脚本不写入口令）。',
  )
  process.exit(1)
}

const stateDir = process.env.HANDOVER_STATE_DIR
  ? path.resolve(process.env.HANDOVER_STATE_DIR)
  : path.join(repoRoot, '.tmp', 'handover-launch')
const logsDir = path.join(stateDir, 'logs')
const stateFile = path.join(stateDir, 'state.json')
const secretsFile = path.join(stateDir, 'secrets.json')
const healthTimeoutMs = Number(process.env.HANDOVER_HEALTH_TIMEOUT_MS || 240000)
// 子进程必须使用持久临时目录：调用方（如 win_bash 的一次性会话）退出后，
// 其 TMP/TEMP 目录会被清理，Tomcat 在该目录创建临时目录时会报 NoSuchFileException。
const launchTmpDir = path.join(stateDir, 'tmp')

fs.mkdirSync(logsDir, { recursive: true })
fs.mkdirSync(launchTmpDir, { recursive: true })

const log = (...args) => console.log('[start-demo]', ...args)
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function sanitize(text) {
  let out = String(text || '')
  for (const value of [
    process.env.MYSQL_PWD,
    process.env.CRED_HMAC_KEY,
    process.env.CRED_CRYPTO_KEY,
    process.env.PROFILE_CRYPTO_KEY,
  ]) {
    if (value) out = out.split(value).join('***')
  }
  return out
}

function loadJson(file) {
  if (!fs.existsSync(file)) return null
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}

function saveState() {
  fs.mkdirSync(stateDir, { recursive: true })
  const tmp = `${stateFile}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2))
  fs.rmSync(stateFile, { force: true })
  fs.renameSync(tmp, stateFile)
}

function getSecrets() {
  const saved = loadJson(secretsFile) || {}
  let changed = false
  const ensure = (key, generate) => {
    if (!saved[key]) {
      saved[key] = generate()
      changed = true
    }
  }
  ensure('jwtSecret', () => crypto.randomBytes(48).toString('base64url'))
  ensure('internalToken', () => crypto.randomBytes(32).toString('base64url'))
  ensure('profileCryptoKey', () => crypto.randomBytes(32).toString('base64'))
  ensure('callbackSecret', () => crypto.randomBytes(32).toString('base64url'))
  if (changed) {
    fs.mkdirSync(stateDir, { recursive: true })
    fs.writeFileSync(secretsFile, JSON.stringify(saved, null, 2), { mode: 0o600 })
    log('已在 .tmp/handover-launch/secrets.json 生成运行期令牌（不打印值）。')
  }
  return saved
}

const state = loadJson(stateFile) || { version: 1, depsStarted: false, services: {} }
if (!state.services) state.services = {}
const secrets = getSecrets()

function isAlive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error.code === 'EPERM'
  }
}

function isPortOpen(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host: '127.0.0.1' })
    const done = (value) => {
      socket.destroy()
      resolve(value)
    }
    socket.setTimeout(800)
    socket.once('connect', () => done(true))
    socket.once('timeout', () => done(false))
    socket.once('error', () => done(false))
  })
}

function runCapture(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd || repoRoot,
    env: options.env || process.env,
    encoding: 'utf8',
    windowsHide: true,
    timeout: options.timeout || 180000,
  })
  if (result.error) throw new Error(`${command} 执行失败：${result.error.message}`)
  if (result.status !== 0) {
    const raw = `${result.stdout || ''}\n${result.stderr || ''}`.trim()
    const tail = sanitize(raw).split(/\r?\n/).slice(-12).join('\n')
    throw new Error(`${command} ${args.slice(0, 4).join(' ')} 退出码 ${result.status}：\n${tail}`)
  }
  return result.stdout || ''
}

function appendLog(file, text) {
  fs.appendFileSync(file, sanitize(text))
}

async function waitPort(port, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await isPortOpen(port)) return true
    await sleep(500)
  }
  return false
}

const JDBC_QUERY =
  'useUnicode=true&characterEncoding=utf8&serverTimezone=UTC&useSSL=false&allowPublicKeyRetrieval=true'

function mysqlUrl(database) {
  return `jdbc:mysql://127.0.0.1:3307/${database}?${JDBC_QUERY}`
}

function setIfEmpty(env, key, value) {
  if (env[key] === undefined || env[key] === '') env[key] = value
}

const internalToken = process.env.HANDOVER_INTERNAL_TOKEN || secrets.internalToken
const jwtSecret =
  process.env.ACC_JWT_SECRET || process.env.GATEWAY_JWT_SECRET || secrets.jwtSecret

const envBuilders = {
  // 演示实名通道替身（仅本地演示、非生产）：ACC 缺省 acc.channel.realname-base-url=http://localhost:9999
  'realname-demo'(env) {
    setIfEmpty(env, 'PORT', '9999')
    setIfEmpty(env, 'HOST', '127.0.0.1')
    setIfEmpty(env, 'ACC_BASE_URL', 'http://127.0.0.1:8080')
    setIfEmpty(env, 'ACC_INTERNAL_TOKEN', internalToken)
    setIfEmpty(env, 'ACC_CALLBACK_SECRET', secrets.callbackSecret)
    return env
  },
  acc(env) {
    setIfEmpty(env, 'SERVER_PORT', '8080')
    setIfEmpty(
      env,
      'ACC_DB_URL',
      `jdbc:mariadb://127.0.0.1:3307/acc?useUnicode=true&characterEncoding=utf8&serverTimezone=UTC&useSSL=false&allowPublicKeyRetrieval=true`,
    )
    setIfEmpty(env, 'ACC_DB_USER', 'root')
    setIfEmpty(env, 'ACC_DB_PASSWORD', process.env.MYSQL_PWD)
    setIfEmpty(env, 'ACC_SESSION_STORE', 'redis')
    setIfEmpty(env, 'ACC_REDIS_HOST', '127.0.0.1')
    setIfEmpty(env, 'ACC_REDIS_PORT', '6379')
    env.ACC_REDIS_PASSWORD = env.ACC_REDIS_PASSWORD ?? ''
    setIfEmpty(env, 'ACC_CAPTCHA_TEST_MODE', 'true')
    setIfEmpty(env, 'ACC_JWT_SECRET', jwtSecret)
    setIfEmpty(env, 'ACC_INTERNAL_TOKEN', internalToken)
    setIfEmpty(env, 'ACC_CALLBACK_SECRET', secrets.callbackSecret)
    return env
  },
  cred(env) {
    setIfEmpty(env, 'SERVER_PORT', '8085')
    setIfEmpty(env, 'SPRING_PROFILES_ACTIVE', 'dev')
    setIfEmpty(env, 'CRED_DB_URL', mysqlUrl('cred'))
    setIfEmpty(env, 'CRED_DB_USER', 'root')
    setIfEmpty(env, 'CRED_DB_PASSWORD', process.env.MYSQL_PWD)
    setIfEmpty(env, 'CRED_REDIS_URI', 'redis://127.0.0.1:6379/0')
    setIfEmpty(env, 'CRED_ACC_BASE_URL', 'http://127.0.0.1:8080')
    setIfEmpty(env, 'CRED_AICORE_BASE_URL', 'http://127.0.0.1:8083')
    setIfEmpty(env, 'CRED_INTERNAL_TOKEN', internalToken)
    if (!env.CRED_HMAC_KEY || !env.CRED_CRYPTO_KEY) {
      throw new Error(
        '启动 cred 需要环境变量 CRED_HMAC_KEY、CRED_CRYPTO_KEY（不得写入脚本或成果包）；' +
          '若复用 seed-demo-data.mjs 的本地种子，请使其与脚本中的本地测试密钥一致。',
      )
    }
    return env
  },
  prod(env) {
    setIfEmpty(env, 'SERVER_PORT', '8086')
    setIfEmpty(env, 'PROD_DB_URL', mysqlUrl('prod'))
    setIfEmpty(env, 'PROD_DB_USER', 'root')
    setIfEmpty(env, 'PROD_DB_PASSWORD', process.env.MYSQL_PWD)
    setIfEmpty(env, 'PROD_REDIS_URI', 'redis://127.0.0.1:6379/0')
    setIfEmpty(env, 'PROD_CRED_BASE_URL', 'http://127.0.0.1:8085')
    setIfEmpty(env, 'PROD_AICORE_BASE_URL', 'http://127.0.0.1:8083')
    setIfEmpty(env, 'PROD_TRADE_BASE_URL', 'http://127.0.0.1:8087')
    setIfEmpty(env, 'PROD_CRED_INTERNAL_TOKEN', internalToken)
    setIfEmpty(env, 'PROD_AICORE_INTERNAL_TOKEN', internalToken)
    setIfEmpty(env, 'PROD_INTERNAL_TOKEN', internalToken)
    setIfEmpty(env, 'PROD_DEP_STUB', 'false')
    return env
  },
  profile(env) {
    setIfEmpty(env, 'SERVER_PORT', '8088')
    setIfEmpty(env, 'PROFILE_DB_URL', mysqlUrl('profile'))
    setIfEmpty(env, 'PROFILE_DB_USER', 'root')
    setIfEmpty(env, 'PROFILE_DB_PASSWORD', process.env.MYSQL_PWD)
    setIfEmpty(env, 'PROFILE_INTERNAL_TOKEN', internalToken)
    setIfEmpty(
      env,
      'PROFILE_CRYPTO_KEY',
      process.env.PROFILE_CRYPTO_KEY || secrets.profileCryptoKey,
    )
    setIfEmpty(env, 'PROFILE_CRED_BASE_URL', 'http://127.0.0.1:8085')
    setIfEmpty(env, 'PROFILE_AICORE_BASE_URL', 'http://127.0.0.1:8083')
    setIfEmpty(env, 'PROFILE_REDIS_URI', 'redis://127.0.0.1:6379/0')
    setIfEmpty(env, 'PROFILE_INSTANCE_ID', 'profile-local')
    return env
  },
  aicore(env) {
    setIfEmpty(env, 'AICORE_APP_NAME', 'aicore')
    setIfEmpty(env, 'AICORE_ENV', 'dev')
    setIfEmpty(env, 'AICORE_LOG_LEVEL', 'INFO')
    setIfEmpty(env, 'AICORE_MYSQL_HOST', '127.0.0.1')
    setIfEmpty(env, 'AICORE_MYSQL_PORT', '3307')
    setIfEmpty(env, 'AICORE_MYSQL_USER', 'root')
    setIfEmpty(env, 'AICORE_MYSQL_PASSWORD', process.env.MYSQL_PWD)
    setIfEmpty(env, 'AICORE_MYSQL_DATABASE', 'aicore')
    setIfEmpty(env, 'AICORE_MYSQL_POOL_SIZE', '5')
    setIfEmpty(env, 'AICORE_MYSQL_MAX_OVERFLOW', '10')
    setIfEmpty(env, 'AICORE_MYSQL_READONLY_HOST', '127.0.0.1')
    setIfEmpty(env, 'AICORE_MYSQL_READONLY_PORT', '3307')
    setIfEmpty(env, 'AICORE_REDIS_HOST', '127.0.0.1')
    setIfEmpty(env, 'AICORE_REDIS_PORT', '6379')
    setIfEmpty(env, 'AICORE_REDIS_DB', '0')
    setIfEmpty(env, 'AICORE_PROVIDER', 'mock')
    setIfEmpty(env, 'AICORE_DEEPSEEK_API_KEY', '')
    setIfEmpty(env, 'AICORE_INTERNAL_TOKEN', internalToken)
    setIfEmpty(env, 'AICORE_DAILY_QUOTA_PER_ACCOUNT', '1000')
    setIfEmpty(env, 'AICORE_DAILY_BUDGET_TOTAL', '100000')
    return env
  },
  assist(env) {
    setIfEmpty(env, 'ASSIST_ENV', 'local')
    setIfEmpty(env, 'ASSIST_LOG_LEVEL', 'INFO')
    setIfEmpty(env, 'ASSIST_PORT', '8082')
    setIfEmpty(env, 'ASSIST_REDIS_URL', 'redis://127.0.0.1:6379/3')
    setIfEmpty(env, 'ASSIST_NACOS_ENABLED', 'false')
    setIfEmpty(env, 'ASSIST_INTERNAL_TOKEN', internalToken)
    setIfEmpty(env, 'ASSIST_PROFILE_BASE_URL', 'http://127.0.0.1:8088')
    setIfEmpty(env, 'ASSIST_PROFILE_PATH', '/profile/internal/profile')
    setIfEmpty(env, 'ASSIST_LLM_API_KEY', '')
    return env
  },
  trade(env) {
    setIfEmpty(env, 'SERVER_PORT', '8087')
    setIfEmpty(env, 'TRADE_DB_URL', mysqlUrl('trade'))
    setIfEmpty(env, 'TRADE_DB_USER', 'root')
    setIfEmpty(env, 'TRADE_DB_PASSWORD', process.env.MYSQL_PWD)
    setIfEmpty(env, 'TRADE_REDIS_URI', 'redis://127.0.0.1:6379/0')
    setIfEmpty(env, 'TRADE_INTERNAL_TOKEN', internalToken)
    setIfEmpty(env, 'TRADE_PROD_BASE_URL', 'http://127.0.0.1:8086')
    setIfEmpty(env, 'TRADE_CRED_BASE_URL', 'http://127.0.0.1:8085')
    setIfEmpty(env, 'TRADE_PROFILE_BASE_URL', 'http://127.0.0.1:8088')
    setIfEmpty(env, 'TRADE_DELIVERY_BASE_URL', 'http://127.0.0.1:8084')
    return env
  },
  delivery(env) {
    setIfEmpty(env, 'SERVER_PORT', '8084')
    setIfEmpty(env, 'DELIVERY_DB_URL', mysqlUrl('delivery'))
    setIfEmpty(env, 'DELIVERY_DB_USER', 'root')
    setIfEmpty(env, 'DELIVERY_DB_PASSWORD', process.env.MYSQL_PWD)
    setIfEmpty(env, 'DELIVERY_REDIS_URI', 'redis://127.0.0.1:6379/0')
    setIfEmpty(env, 'DELIVERY_INTERNAL_TOKEN', internalToken)
    return env
  },
  gateway(env) {
    setIfEmpty(env, 'SERVER_PORT', '8081')
    setIfEmpty(env, 'GATEWAY_STORE', 'redis')
    setIfEmpty(env, 'GATEWAY_REDIS_HOST', '127.0.0.1')
    setIfEmpty(env, 'GATEWAY_REDIS_PORT', '6379')
    env.GATEWAY_REDIS_PASSWORD = env.GATEWAY_REDIS_PASSWORD ?? ''
    setIfEmpty(env, 'GATEWAY_JWT_SECRET', jwtSecret)
    setIfEmpty(env, 'GATEWAY_PERF_ENABLED', 'true')
    setIfEmpty(env, 'GATEWAY_PERF_DB_URL', mysqlUrl('perf'))
    setIfEmpty(env, 'GATEWAY_PERF_DB_USERNAME', 'root')
    setIfEmpty(env, 'GATEWAY_PERF_DB_PASSWORD', process.env.MYSQL_PWD)
    setIfEmpty(env, 'GATEWAY_ACC_URI', 'http://127.0.0.1:8080')
    setIfEmpty(env, 'GATEWAY_ASSIST_URI', 'http://127.0.0.1:8082')
    setIfEmpty(env, 'GATEWAY_AICORE_URI', 'http://127.0.0.1:8083')
    setIfEmpty(env, 'GATEWAY_CRED_URI', 'http://127.0.0.1:8085')
    setIfEmpty(env, 'GATEWAY_DELIVERY_URI', 'http://127.0.0.1:8084')
    setIfEmpty(env, 'GATEWAY_PROD_URI', 'http://127.0.0.1:8086')
    setIfEmpty(env, 'GATEWAY_TRADE_URI', 'http://127.0.0.1:8087')
    setIfEmpty(env, 'GATEWAY_PROFILE_URI', 'http://127.0.0.1:8088')
    return env
  },
}

/**
 * 演示实名通道替身脚本路径：优先用同目录副本（06 启动包内），
 * 其次用仓库 scripts/ 下的唯一源文件（scripts/handover 启动时）。
 */
function demoRealnameScript() {
  const candidates = [
    path.join(scriptDir, 'demo-realname-channel.mjs'),
    path.join(repoRoot, 'scripts', 'demo-realname-channel.mjs'),
  ]
  return candidates.find((file) => fs.existsSync(file)) || candidates[0]
}

function pythonExecutable(serviceDir) {
  const win = path.join(serviceDir, '.venv', 'Scripts', 'python.exe')
  const posix = path.join(serviceDir, '.venv', 'bin', 'python')
  if (fs.existsSync(win)) return win
  if (fs.existsSync(posix)) return posix
  return process.platform === 'win32' ? 'python' : 'python3'
}

function pythonPath(env, serviceName) {
  const src = path.join(repoRoot, 'services', serviceName, 'src')
  env.PYTHONPATH = env.PYTHONPATH ? `${src}${path.delimiter}${env.PYTHONPATH}` : src
  env.PYTHONUNBUFFERED = '1'
  return env
}

const SERVICES = [
  {
    name: 'realname-demo',
    port: 9999,
    health: { path: '/health', statuses: [200] },
    command: () => {
      const script = demoRealnameScript()
      if (!fs.existsSync(script)) {
        throw new Error(
          `realname-demo 的脚本不存在：${script}；请确认 scripts/demo-realname-channel.mjs 或 06 启动包同名副本存在。`,
        )
      }
      return {
        cmd: process.execPath,
        args: [script],
        cwd: scriptDir,
        env: envBuilders['realname-demo']({ ...process.env }),
      }
    },
  },
  {
    name: 'acc',
    port: 8080,
    health: { path: '/acc/captcha', statuses: [200] },
    command: () => ({
      cmd: 'java',
      args: [
        '-Dfile.encoding=UTF-8',
        '-jar',
        path.join(repoRoot, 'services', 'acc', 'target', 'acc-0.1.0-SNAPSHOT.jar'),
      ],
      cwd: repoRoot,
      env: envBuilders.acc({ ...process.env }),
    }),
  },
  {
    name: 'cred',
    port: 8085,
    health: { path: '/cred/merchants?page=1&size=1', statuses: [200, 401] },
    command: () => ({
      cmd: 'java',
      args: [
        '-Dfile.encoding=UTF-8',
        '-jar',
        path.join(repoRoot, 'services', 'cred', 'target', 'cred-0.1.0-SNAPSHOT.jar'),
      ],
      cwd: repoRoot,
      env: envBuilders.cred({ ...process.env }),
    }),
  },
  {
    name: 'prod',
    port: 8086,
    health: { path: '/health', statuses: [200] },
    command: () => ({
      cmd: 'java',
      args: [
        '-Dfile.encoding=UTF-8',
        '-jar',
        path.join(repoRoot, 'services', 'prod', 'target', 'prod-0.1.0-SNAPSHOT.jar'),
      ],
      cwd: repoRoot,
      env: envBuilders.prod({ ...process.env }),
    }),
  },
  {
    name: 'profile',
    port: 8088,
    health: { path: '/health', statuses: [200] },
    command: () => ({
      cmd: 'java',
      args: [
        '-Dfile.encoding=UTF-8',
        '-jar',
        path.join(repoRoot, 'services', 'profile', 'target', 'profile-0.1.0-SNAPSHOT.jar'),
      ],
      cwd: repoRoot,
      env: envBuilders.profile({ ...process.env }),
    }),
  },
  {
    name: 'aicore',
    port: 8083,
    health: { path: '/health', statuses: [200] },
    beforeStart: () => migrateAicore(),
    command: () => {
      const serviceDir = path.join(repoRoot, 'services', 'aicore')
      const env = pythonPath(envBuilders.aicore({ ...process.env }), 'aicore')
      return {
        cmd: pythonExecutable(serviceDir),
        args: ['-m', 'uvicorn', 'aicore.main:app', '--host', '127.0.0.1', '--port', '8083'],
        cwd: serviceDir,
        env,
      }
    },
  },
  {
    name: 'assist',
    port: 8082,
    health: { path: '/assist/health', statuses: [200] },
    command: () => {
      const serviceDir = path.join(repoRoot, 'services', 'assist')
      const env = pythonPath(envBuilders.assist({ ...process.env }), 'assist')
      return {
        cmd: pythonExecutable(serviceDir),
        args: ['-m', 'uvicorn', 'assist.main:app', '--host', '127.0.0.1', '--port', '8082'],
        cwd: serviceDir,
        env,
      }
    },
  },
  {
    name: 'trade',
    port: 8087,
    health: { path: '/health', statuses: [200] },
    command: () => ({
      cmd: 'java',
      args: [
        '-Dfile.encoding=UTF-8',
        '-jar',
        path.join(repoRoot, 'services', 'trade', 'target', 'trade-0.1.0-SNAPSHOT.jar'),
      ],
      cwd: repoRoot,
      env: envBuilders.trade({ ...process.env }),
    }),
  },
  {
    name: 'delivery',
    port: 8084,
    health: { path: '/health', statuses: [200] },
    command: () => ({
      cmd: 'java',
      args: [
        '-Dfile.encoding=UTF-8',
        '-jar',
        path.join(repoRoot, 'services', 'delivery', 'target', 'delivery-0.1.0-SNAPSHOT.jar'),
      ],
      cwd: repoRoot,
      env: envBuilders.delivery({ ...process.env }),
    }),
  },
  {
    name: 'gateway',
    port: 8081,
    health: { path: '/gateway/health', statuses: [200] },
    command: () => ({
      cmd: 'java',
      args: [
        '-Dfile.encoding=UTF-8',
        '-jar',
        path.join(repoRoot, 'services', 'gateway', 'target', 'gateway-0.1.0-SNAPSHOT.jar'),
      ],
      cwd: repoRoot,
      env: envBuilders.gateway({ ...process.env }),
    }),
  },
]

function migrateAicore() {
  const serviceDir = path.join(repoRoot, 'services', 'aicore')
  const env = pythonPath(envBuilders.aicore({ ...process.env }), 'aicore')
  const python = pythonExecutable(serviceDir)
  const logFile = path.join(logsDir, 'aicore-migrate.log')
  // 与 services/aicore/scripts/apply_ddl.py:65、Dockerfile CMD 同口径：按 UTC 计算当月 yyyyMM。
  const now = new Date()
  const shardMonth = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, '0')}`
  appendLog(logFile, `\n--- ${new Date().toISOString()} alembic upgrade head ---\n`)
  log('执行 aicore 数据库迁移（alembic upgrade head）...')
  const result = spawnSync(python, ['-m', 'alembic', '-c', 'alembic.ini', '-x', `shard_month=${shardMonth}`, 'upgrade', 'head'], {
    cwd: serviceDir,
    env,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 180000,
  })
  appendLog(logFile, `${result.stdout || ''}\n${result.stderr || ''}`)
  if (result.error) throw new Error(`aicore 迁移失败：${result.error.message}`)
  if (result.status !== 0) {
    const tail = sanitize(`${result.stdout || ''}\n${result.stderr || ''}`)
      .trim()
      .split(/\r?\n/)
      .slice(-8)
      .join('\n')
    throw new Error(`aicore 迁移失败（退出码 ${result.status}），详见 ${logFile}：\n${tail}`)
  }
  log('aicore 数据库迁移完成。')
}

async function probeHealth(service) {
  const url = `http://127.0.0.1:${service.port}${service.health.path}`
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(5000),
      headers: { Accept: 'application/json' },
    })
    if (!service.health.statuses.includes(response.status)) return false
    if (response.status === 200) {
      const contentType = response.headers.get('content-type') || ''
      if (contentType.includes('json')) {
        const body = await response.json()
        if (body && typeof body === 'object' && 'code' in body && body.code !== 0) {
          return false
        }
      }
    }
    return true
  } catch {
    return false
  }
}

async function waitHealthy(service, pid, logFile) {
  const deadline = Date.now() + healthTimeoutMs
  while (Date.now() < deadline) {
    if (!isAlive(pid)) throw new Error(`${service.name} 启动后退出，详见 ${logFile}`)
    if (await probeHealth(service)) return
    await sleep(1000)
  }
  throw new Error(`${service.name} 健康检查超时（${healthTimeoutMs} ms），详见 ${logFile}`)
}

function readLogTail(logFile, lines = 10) {
  if (!fs.existsSync(logFile)) return ''
  const content = fs.readFileSync(logFile, 'utf8')
  const tail = sanitize(content).trim().split(/\r?\n/).slice(-lines).join('\n')
  return tail
}

async function startOne(service, logFile) {
  const existing = state.services[service.name]
  if (existing && isAlive(existing.pid)) {
    if (await isPortOpen(service.port)) {
      log(`${service.name} 已在运行（本脚本 PID ${existing.pid}），跳过。`)
      return
    }
    throw new Error(
      `${service.name} 的 PID ${existing.pid} 仍存活但端口 ${service.port} 未监听；请先执行 stop-demo.mjs。`,
    )
  }
  if (existing) {
    delete state.services[service.name]
    saveState()
  }
  if (await isPortOpen(service.port)) {
    log(`${service.name}（端口 ${service.port}）已有外部服务在运行，跳过，不杀进程。`)
    return
  }
  if (service.beforeStart) await service.beforeStart()

  const spec = service.command()
  spec.env = {
    ...(spec.env || process.env),
    TMP: launchTmpDir,
    TEMP: launchTmpDir,
    TMPDIR: launchTmpDir,
  }
  if (path.isAbsolute(spec.cmd) && !fs.existsSync(spec.cmd)) {
    throw new Error(`${service.name} 的启动程序不存在：${spec.cmd}`)
  }
  const args = spec.args || []
  if (service.name !== 'aicore' && service.name !== 'assist' && service.name !== 'h5') {
    const jar = args[args.indexOf('-jar') + 1]
    if (jar && !fs.existsSync(jar)) {
      throw new Error(
        `${service.name} 的 jar 不存在：${jar}；请先在仓库根目录构建后端（例如 mvn -pl services/${service.name} -am -DskipTests package）。`,
      )
    }
  }
  for (const name of ['aicore', 'assist']) {
    if (service.name === name) {
      const python = spec.cmd
      if (!python.endsWith('python.exe') && !python.endsWith('python') && !python.endsWith('python3')) {
        throw new Error(`${name} 的 Python 解释器不可用：${python}`)
      }
    }
  }

  log(`启动 ${service.name} ...`)
  const fd = fs.openSync(logFile, 'a')
  fs.writeSync(
    fd,
    `\n--- ${new Date().toISOString()} start ${service.name} ---\n` +
      `cmd: ${spec.cmd}\nargs: ${args.join(' ')}\n`,
  )
  const child = spawn(spec.cmd, args, {
    cwd: spec.cwd || repoRoot,
    env: spec.env || process.env,
    detached: true,
    stdio: ['ignore', fd, fd],
    windowsHide: true,
  })
  fs.closeSync(fd)
  if (!child.pid) throw new Error(`${service.name} 启动失败：未获得 PID。`)
  child.unref()

  state.services[service.name] = {
    pid: child.pid,
    port: service.port,
    startedAt: new Date().toISOString(),
    log: path.relative(repoRoot, logFile),
  }
  saveState()
  log(`等待 ${service.name} 健康检查 ${service.health.path} ...`)
  try {
    await waitHealthy(service, child.pid, logFile)
  } catch (error) {
    if (!isAlive(child.pid)) {
      delete state.services[service.name]
      saveState()
    }
    const tail = readLogTail(logFile)
    const hint = /no main manifest attribute|没有主清单属性/.test(tail)
      ? `\n提示：${service.name} 的 jar 不是可执行的 Spring Boot 包；请在仓库根目录执行：` +
        `mvn -q -pl services/${service.name} -am -DskipTests package`
      : ''
    throw new Error(`${error.message}${hint}\n${tail}`)
  }
  log(`${service.name} 已就绪（PID ${child.pid}）。`)
}

async function ensureDependencies() {
  const mysqlUp = await isPortOpen(3307)
  const redisUp = await isPortOpen(6379)
  if (mysqlUp && redisUp) {
    log('MySQL 3307 / Redis 6379 已监听，跳过 docker compose。')
    return
  }
  log('MySQL/Redis 未全部就绪，执行 docker compose up -d mysql redis ...')
  const env = { ...process.env, MYSQL_ROOT_PASSWORD: process.env.MYSQL_PWD }
  runCapture('docker', ['compose', '-f', 'infra/docker-compose.yml', 'up', '-d', 'mysql', 'redis'], {
    env,
    timeout: 300000,
  })
  state.depsStarted = true
  saveState()
  if (!(await waitPort(3307, 60000)) || !(await waitPort(6379, 60000))) {
    throw new Error('MySQL/Redis 启动后端口未监听；请检查 Docker Desktop。')
  }
  log('MySQL / Redis 已就绪。')
}

function ensureDatabases() {
  const container = process.env.MYSQL_CONTAINER || 'minsheng-mysql'
  const databases = ['acc', 'cred', 'perf', 'prod', 'trade', 'profile', 'delivery', 'aicore']
  const sql = databases
    .map((db) => `CREATE DATABASE IF NOT EXISTS \`${db}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;`)
    .join(' ')
  runCapture(
    'docker',
    ['exec', '-i', '-e', 'MYSQL_PWD', container, 'mysql', '-uroot', '-N', '-e', sql],
    { env: { ...process.env }, timeout: 60000 },
  )
  log('数据库检查完成（缺失库已创建）。')
}

async function startH5() {
  const index = path.join(scriptDir, 'h5', 'index.html')
  const service = {
    name: 'h5',
    port: Number(process.env.H5_PORT || 5173),
    health: { path: '/', statuses: [200] },
    command: () => ({
      cmd: process.execPath,
      args: [path.join(scriptDir, 'serve-h5.mjs')],
      cwd: scriptDir,
      env: { ...process.env, H5_PORT: String(process.env.H5_PORT || 5173) },
    }),
  }
  if (!fs.existsSync(index)) {
    log('H5 产物缺失：06-启动包/h5/index.html 不存在，跳过 H5 静态站，不宣称可验收。')
    return false
  }
  await startOne(service, path.join(logsDir, 'h5.log'))
  return true
}

async function main() {
  await ensureDependencies()
  ensureDatabases()
  log(`仓库根目录：${repoRoot}`)
  log(
    '启动顺序：realname-demo（仅本地演示替身）→ acc → cred → prod → profile → aicore → assist → trade → delivery → gateway → h5',
  )
  for (const service of SERVICES) {
    await startOne(service, path.join(logsDir, `${service.name}.log`))
  }
  const h5Started = await startH5()

  console.log('\n[状态]')
  let backendsReady = true
  for (const service of SERVICES) {
    const portUp = await isPortOpen(service.port)
    const healthy = portUp ? await probeHealth(service) : false
    const ours = state.services[service.name]
    const source = ours && isAlive(ours.pid) ? `本脚本 PID ${ours.pid}` : portUp ? '外部已有' : '未运行'
    console.log(
      `  ${service.name.padEnd(8)} ${String(service.port).padEnd(5)} ${source.padEnd(18)} ${
        healthy ? '健康' : '未就绪'
      }`,
    )
    if (!healthy) backendsReady = false
  }
  const h5Port = Number(process.env.H5_PORT || 5173)
  const h5Healthy = h5Started ? await probeHealth({
    port: h5Port,
    health: { path: '/', statuses: [200] },
  }) : false
  console.log(`  ${'h5'.padEnd(8)} ${String(h5Port).padEnd(5)} ${h5Started ? '本脚本静态站' : '未构建'} ${h5Healthy ? '健康' : '未就绪'}`)

  if (backendsReady && h5Healthy) {
    log('9 个业务后端服务、演示实名替身（仅本地演示）与 H5 全部健康，可以验收。')
  } else if (backendsReady && !h5Healthy) {
    log('9 个业务后端服务与演示实名替身已健康；H5 静态站未就绪或产物缺失，因此不打印“可以验收”。')
  } else {
    log('存在未就绪服务，未通过健康检查，不打印“可以验收”。')
    process.exitCode = 1
  }
  log('停止请执行：node "成果/06-启动包/stop-demo.mjs"')
}

main().catch((error) => {
  console.error(`[start-demo] 失败：${sanitize(error.message)}`)
  process.exitCode = 1
})
