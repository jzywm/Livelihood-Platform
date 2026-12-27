#!/usr/bin/env node
/**
 * 为证据目录生成 SHA256SUMS.txt（node:crypto）。
 * 用法：node tools/make-sha256sums.mjs <证据目录>
 * 覆盖除 SHA256SUMS.txt 与 SHA256SUMS.verify.log 之外的全部常规文件。
 */
import { readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { join, relative, resolve, basename } from 'node:path'

const root = resolve(process.argv[2] ?? '.')
const skip = new Set(['SHA256SUMS.txt', 'SHA256SUMS.verify.log'])

async function walk(dir) {
  const out = []
  for (const name of await readdir(dir)) {
    const p = join(dir, name)
    const s = await stat(p)
    if (s.isDirectory()) out.push(...(await walk(p)))
    else if (s.isFile() && !skip.has(basename(p))) out.push(p)
  }
  return out
}

const files = (await walk(root)).sort((a, b) => {
  const ra = relative(root, a).split('\\').join('/')
  const rb = relative(root, b).split('\\').join('/')
  return ra < rb ? -1 : ra > rb ? 1 : 0
})

const lines = []
for (const abs of files) {
  const rel = relative(root, abs).split('\\').join('/')
  const hash = createHash('sha256').update(await readFile(abs)).digest('hex')
  lines.push(hash + '  ' + rel)
}
await writeFile(join(root, 'SHA256SUMS.txt'), lines.join('\n') + '\n', 'utf8')
console.log('filesHashed=' + files.length)
console.log('wrote=' + join(root, 'SHA256SUMS.txt'))
