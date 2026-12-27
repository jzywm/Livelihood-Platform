#!/usr/bin/env node
/**
 * 演示种子封装：复用仓库 scripts/seed-demo-data.mjs。
 *
 * 口令只从环境变量 MYSQL_PWD 继承，脚本不读取、不写入、不打印口令。
 */
import fs from 'node:fs'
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
  console.error('[seed-demo] 未找到仓库根目录（pnpm-workspace.yaml）；请从仓库内运行。')
  process.exit(1)
}

if (!process.env.MYSQL_PWD) {
  console.error(
    '[seed-demo] 缺少环境变量 MYSQL_PWD；本脚本不写入口令，请先在当前 shell 设置后重试。',
  )
  process.exit(1)
}

const seedScript = path.join(repoRoot, 'scripts', 'seed-demo-data.mjs')
if (!fs.existsSync(seedScript)) {
  console.error(`[seed-demo] 未找到种子脚本：${seedScript}`)
  process.exit(1)
}

const result = spawnSync(process.execPath, [seedScript, ...process.argv.slice(2)], {
  cwd: repoRoot,
  env: process.env,
  stdio: 'inherit',
  windowsHide: true,
})

if (result.error) {
  console.error(`[seed-demo] 启动种子脚本失败：${result.error.message}`)
  process.exit(1)
}
process.exit(result.status ?? 1)
