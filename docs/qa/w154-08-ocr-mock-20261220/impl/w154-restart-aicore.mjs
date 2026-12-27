/**
 * W154 临时启动脚本：只重启 aicore（8083），仅在本次进程环境临时注入
 * AICORE_MOCK_OBJECT_STORE_BASE_URL=http://127.0.0.1:8083。
 * 等价复制 scripts/handover/start-demo.mjs 的 aicore env 组装与 detached 启动方式；
 * 不修改 start-demo.mjs、不落盘持久配置、不打印任何密钥。
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import http from 'node:http'
import { spawn, spawnSync } from 'node:child_process'

const root = process.cwd()
const stateFile = path.join(root, '.tmp', 'handover-launch', 'state.json')
const secretsFile = path.join(root, '.tmp', 'handover-launch', 'secrets.json')
const logFile = path.join(root, '.tmp', 'handover-launch', 'logs', 'aicore.log')
const launchTmpDir = path.join(root, '.tmp', 'handover-launch', 'tmp')
const h5Index = path.join(root, '成果', '06-启动包', 'h5', 'index.html')
const aicoreDir = path.join(root, 'services', 'aicore')
const python = path.join(aicoreDir, '.venv', 'Scripts', 'python.exe')
const MOCK_URL = 'http://127.0.0.1:8083'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function listeners() {
  const out = spawnSync('netstat', ['-ano'], { encoding: 'utf8' })
  const text = out.stdout || ''
  const result = {}
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*TCP\s+(\S+):(\d+)\s+\S+\s+LISTENING\s+(\d+)\s*$/)
    if (!m) continue
    const port = Number(m[2])
    if (port >= 8080 && port <= 8088 || port === 5173) {
      result[String(port)] = { address: m[1], pid: Number(m[3]) }
    }
  }
  return result
}

function snapshot(state, label) {
  const h5 = fs.readFileSync(h5Index)
  return {
    label,
    at: new Date().toISOString(),
    services: Object.fromEntries(
      Object.entries(state.services).map(([name, s]) => [
        name,
        { pid: s.pid, port: s.port, startedAt: s.startedAt },
      ]),
    ),
    listeners: listeners(),
    h5: { size: h5.length, sha256: crypto.createHash('sha256').update(h5).digest('hex') },
  }
}

function alive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

async function waitPortClosed(port, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const l = listeners()
    if (!l[String(port)]) return true
    await sleep(500)
  }
  return false
}

function getHealth() {
  return new Promise((resolve) => {
    const req = http.get(`${MOCK_URL}/health`, (res) => {
      let body = ''
      res.setEncoding('utf8')
      res.on('data', (c) => (body += c))
      res.on('end', () => resolve({ status: res.statusCode, body }))
    })
    req.on('error', (e) => resolve({ status: 0, error: e.code || String(e) }))
    req.setTimeout(3000, () => req.destroy(new Error('timeout')))
  })
}

async function waitHealth(timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const h = await getHealth()
    if (h.status === 200) return h
    await sleep(1000)
  }
  return getHealth()
}

const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'))
const secrets = JSON.parse(fs.readFileSync(secretsFile, 'utf8'))
const compose = fs.readFileSync(path.join(root, 'infra', 'docker-compose.yml'), 'utf8')
const m = compose.match(/MYSQL_ROOT_PASSWORD:\s*\$\{MYSQL_ROOT_PASSWORD:-([^}]+)\}/)
if (!m) throw new Error('无法从 docker-compose.yml 读取本机 MySQL 默认口令变量')
const mysqlPwd = m[1]
if (!secrets.internalToken) throw new Error('secrets.json 缺少 internalToken')
const old = state.services.aicore
if (!old || !old.pid) throw new Error('state.json 缺少 aicore')
if (!alive(old.pid)) throw new Error(`旧 aicore PID ${old.pid} 不在存活状态`)
const before = snapshot(state, 'before')
const logSizeBefore = fs.existsSync(logFile) ? fs.statSync(logFile).size : 0

// 只终止旧 aicore 进程树（venv launcher → uvicorn 子进程）。
const kill = spawnSync('taskkill', ['/PID', String(old.pid), '/T', '/F'], { encoding: 'utf8' })
if (kill.status !== 0) throw new Error(`taskkill 失败（status=${kill.status}）`)
if (!(await waitPortClosed(8083, 20000))) throw new Error('旧 aicore 退出后 8083 未释放')
const oldStillAlive = alive(old.pid)

// 等价 envBuilders.aicore（setIfEmpty 的默认值；当前进程无 AICORE_* 环境变量）。
const env = {
  ...process.env,
  AICORE_APP_NAME: 'aicore',
  AICORE_ENV: 'dev',
  AICORE_LOG_LEVEL: 'INFO',
  AICORE_MYSQL_HOST: '127.0.0.1',
  AICORE_MYSQL_PORT: '3307',
  AICORE_MYSQL_USER: 'root',
  AICORE_MYSQL_PASSWORD: mysqlPwd,
  AICORE_MYSQL_DATABASE: 'aicore',
  AICORE_MYSQL_POOL_SIZE: '5',
  AICORE_MYSQL_MAX_OVERFLOW: '10',
  AICORE_MYSQL_READONLY_HOST: '127.0.0.1',
  AICORE_MYSQL_READONLY_PORT: '3307',
  AICORE_REDIS_HOST: '127.0.0.1',
  AICORE_REDIS_PORT: '6379',
  AICORE_REDIS_DB: '0',
  AICORE_PROVIDER: 'mock',
  AICORE_DEEPSEEK_API_KEY: '',
  AICORE_INTERNAL_TOKEN: secrets.internalToken,
  AICORE_DAILY_QUOTA_PER_ACCOUNT: '1000',
  AICORE_DAILY_BUDGET_TOTAL: '100000',
  AICORE_MOCK_OBJECT_STORE_BASE_URL: MOCK_URL,
  PYTHONPATH: path.join(root, 'services', 'aicore', 'src'),
  PYTHONUNBUFFERED: '1',
  TMP: launchTmpDir,
  TEMP: launchTmpDir,
  TMPDIR: launchTmpDir,
}
const args = ['-m', 'uvicorn', 'aicore.main:app', '--host', '127.0.0.1', '--port', '8083']
const fd = fs.openSync(logFile, 'a')
fs.writeSync(
  fd,
  `\n--- ${new Date().toISOString()} start aicore (W154 temp env: AICORE_MOCK_OBJECT_STORE_BASE_URL=${MOCK_URL}) ---\n` +
    `cmd: ${python}\nargs: ${args.join(' ')}\n`,
)
const child = spawn(python, args, {
  cwd: aicoreDir,
  env,
  detached: true,
  stdio: ['ignore', fd, fd],
  windowsHide: true,
})
fs.closeSync(fd)
if (!child.pid) throw new Error('aicore 启动失败：未获得 PID')
child.unref()

const startedAt = new Date().toISOString()
const health = await waitHealth(60000)
state.services.aicore = {
  pid: child.pid,
  port: 8083,
  startedAt,
  log: '.tmp\\handover-launch\\logs\\aicore.log',
}
fs.writeFileSync(stateFile, JSON.stringify(state, null, 2) + '\n')
await sleep(1500)
const after = snapshot(state, 'after')
const logText = fs.readFileSync(logFile, 'utf8').slice(logSizeBefore)
const logLines = logText.split(/\r?\n/).filter((l) => l.trim().length > 0)
const evidence = {
  command:
    'taskkill /PID <old> /T /F; spawn services/aicore/.venv/Scripts/python.exe -m uvicorn aicore.main:app --host 127.0.0.1 --port 8083 (detached, 等价 start-demo.mjs env + 临时 AICORE_MOCK_OBJECT_STORE_BASE_URL)',
  injectedEnv: { AICORE_MOCK_OBJECT_STORE_BASE_URL: MOCK_URL },
  old: { pid: old.pid, port: old.port, startedAt: old.startedAt },
  oldStillAlive,
  new: { pid: child.pid, startedAt, listener: after.listeners['8083'] || null },
  health,
  before,
  after,
  aicoreStartupLogLines: logLines,
}
fs.writeFileSync(
  path.join(root, '.tmp', 'w154-restart-evidence.json'),
  JSON.stringify(evidence, null, 2) + '\n',
)
console.log('RESTART_OK')
console.log(
  JSON.stringify(
    {
      oldPid: old.pid,
      oldStillAlive,
      newPid: child.pid,
      newStartedAt: startedAt,
      listener8083: after.listeners['8083'] || null,
      healthStatus: health.status,
      othersUnchanged:
        JSON.stringify(before.services) === JSON.stringify(after.services) &&
        JSON.stringify(before.listeners) === JSON.stringify(after.listeners),
      h5Unchanged: JSON.stringify(before.h5) === JSON.stringify(after.h5),
    },
    null,
    2,
  ),
)
