#!/usr/bin/env node
/**
 * 停止由 start-demo.mjs 启动的进程。
 * 只回收 state.json 中记录的 PID，不杀外部已有服务。
 */
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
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
  console.error('[stop-demo] 未找到仓库根目录（pnpm-workspace.yaml）。')
  process.exit(1)
}

const stateDir = process.env.HANDOVER_STATE_DIR
  ? path.resolve(process.env.HANDOVER_STATE_DIR)
  : path.join(repoRoot, '.tmp', 'handover-launch')
const stateFile = path.join(stateDir, 'state.json')

const log = (...args) => console.log('[stop-demo]', ...args)

function loadState() {
  if (!fs.existsSync(stateFile)) return null
  return JSON.parse(fs.readFileSync(stateFile, 'utf8'))
}

function saveState(state) {
  fs.mkdirSync(stateDir, { recursive: true })
  const tmp = `${stateFile}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2))
  fs.rmSync(stateFile, { force: true })
  fs.renameSync(tmp, stateFile)
}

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

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function stopPid(pid) {
  if (!isAlive(pid)) return true
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], {
      stdio: 'ignore',
      windowsHide: true,
    })
  } else {
    try {
      process.kill(pid, 'SIGTERM')
    } catch {
      // 进程可能已退出。
    }
    await sleep(1000)
    if (isAlive(pid)) {
      try {
        process.kill(pid, 'SIGKILL')
      } catch {
        // 忽略。
      }
    }
  }
  for (let i = 0; i < 20; i += 1) {
    if (!isAlive(pid)) return true
    await sleep(500)
  }
  return !isAlive(pid)
}

const state = loadState()
if (!state || !state.services || Object.keys(state.services).length === 0) {
  if (state && state.depsStarted) {
    log('回收由本脚本启动的 MySQL/Redis ...')
    const r = spawnSync(
      'docker',
      ['compose', '-f', 'infra/docker-compose.yml', 'stop', 'mysql', 'redis'],
      { cwd: repoRoot, stdio: 'inherit', windowsHide: true },
    )
    if (r.status !== 0) {
      console.error('[stop-demo] 依赖回收失败，请手动检查 docker compose。')
      process.exit(1)
    }
    fs.rmSync(stateFile, { force: true })
  }
  log('没有由 start-demo 启动并记录的进程。')
  process.exit(0)
}

let failed = 0
const remaining = {}
const entries = Object.entries(state.services).sort((a, b) => b[0].localeCompare(a[0]))

for (const [name, info] of entries) {
  const { pid, port } = info
  if (!pid || !isAlive(pid)) {
    log(`${name}: 进程已不存在，清理状态。`)
    continue
  }
  log(`停止 ${name}（PID ${pid}，端口 ${port}）...`)
  const stopped = await stopPid(pid)
  let portClosed = true
  if (port) {
    for (let i = 0; i < 20; i += 1) {
      portClosed = !(await isPortOpen(Number(port)))
      if (portClosed) break
      await sleep(500)
    }
  }
  if (stopped && portClosed) {
    log(`${name}: 已停止，端口 ${port} 已释放。`)
  } else {
    failed += 1
    remaining[name] = info
    console.error(
      `[stop-demo] ${name}: 未完全回收（进程存活=${isAlive(pid)}, 端口仍监听=${!portClosed}），保留状态。`,
    )
  }
}

if (state.depsStarted && Object.keys(remaining).length === 0) {
  log('回收由本脚本启动的 MySQL/Redis ...')
  const r = spawnSync(
    'docker',
    ['compose', '-f', 'infra/docker-compose.yml', 'stop', 'mysql', 'redis'],
    { cwd: repoRoot, stdio: 'inherit', windowsHide: true },
  )
  if (r.status !== 0) {
    console.error('[stop-demo] 依赖回收失败，请手动检查 docker compose。')
    failed += 1
  }
}

if (Object.keys(remaining).length === 0 && failed === 0) {
  fs.rmSync(stateFile, { force: true })
  log('全部由本包启动的进程已回收；外部已有服务未被停止。')
  process.exit(0)
} else {
  state.services = remaining
  saveState(state)
  console.error(`[stop-demo] 有 ${failed} 个对象未完全回收，状态已保留，可重试。`)
  process.exit(1)
}
