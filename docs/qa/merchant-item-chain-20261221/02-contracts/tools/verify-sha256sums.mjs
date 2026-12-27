#!/usr/bin/env node
/**
 * 逐文件校验 SHA256SUMS.txt。
 * 用法：node tools/verify-sha256sums.mjs <证据目录>
 */
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { join, resolve } from 'node:path'

const root = resolve(process.argv[2] ?? '.')
const text = await readFile(join(root, 'SHA256SUMS.txt'), 'utf8')
const lines = text.split('\n').filter(Boolean)
let ok = 0
let fail = 0
for (const line of lines) {
  const m = /^([0-9a-f]{64})  (.+)$/.exec(line)
  if (!m) {
    console.log('FAIL malformed: ' + line)
    fail++
    continue
  }
  const actual = createHash('sha256').update(await readFile(join(root, m[2]))).digest('hex')
  if (actual === m[1]) {
    ok++
    console.log('OK  ' + m[2])
  } else {
    fail++
    console.log('FAIL ' + m[2])
  }
}
console.log('TOTAL ' + lines.length + ' VERIFIED ' + ok + (fail === 0 ? ' ALL_OK' : ' FAILED ' + fail))
process.exit(fail === 0 ? 0 : 1)
