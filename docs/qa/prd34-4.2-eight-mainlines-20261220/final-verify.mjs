#!/usr/bin/env node
// W138 收尾计数与门禁核验：只读本目录证据、任务文件、aicore 日志、截图目录与 git，不启动/停止/修改任何服务。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, '../../..')
const read = (p) => fs.readFileSync(p, 'utf8')
const json = (p) => JSON.parse(read(path.join(here, p)))
const lines = (p) => read(path.join(here, p)).split(/\r?\n/)
const urlLines = (file, suffix) => lines(file)
  .map((line, i) => ({ line, n: i + 1 }))
  .filter(({ line }) => line.includes('"url": "') && line.includes(suffix))
  .map(({ n }) => n)
const countStatus = (requests) => {
  const out = {}
  for (const r of requests) {
    const key = r.status === undefined ? 'noStatus' : String(r.status)
    out[key] = (out[key] || 0) + 1
  }
  return out
}

const groups = [
  '01-login', '02-home', '03-shop-profile', '04-order',
  '05-orders-rankings', '06-mine', '07-assistant', '08-merchant-ocr',
]
const h5Total = { n: 0, status: {} }
const mpTotal = { n: 0, status: {} }
console.log('W138 final verification (read-only)')
console.log(`runAt=${new Date().toISOString()}`)
console.log(`evidenceDir=${here}`)
console.log('')
console.log('== 1. H5 八组请求计数（各 requests-H5.json）==')
for (const g of groups) {
  const j = json(`${g}/requests-H5.json`)
  const rs = Array.isArray(j) ? j : j.pages.flatMap((p) => p.requests || [])
  const st = countStatus(rs)
  h5Total.n += rs.length
  for (const [k, v] of Object.entries(st)) h5Total.status[k] = (h5Total.status[k] || 0) + v
  console.log(`${g.padEnd(19)} n=${rs.length} ${JSON.stringify(st)}`)
}
console.log(`H5 total=${h5Total.n} status=${JSON.stringify(h5Total.status)}`)
console.log('')
console.log('== 2. MP 八组主流程请求计数（各 requests-MP.json）==')
for (const g of groups) {
  const j = json(`${g}/requests-MP.json`)
  const rs = j.pages.flatMap((p) => p.requests || [])
  const st = countStatus(rs)
  mpTotal.n += rs.length
  for (const [k, v] of Object.entries(st)) mpTotal.status[k] = (mpTotal.status[k] || 0) + v
  console.log(`${g.padEnd(19)} n=${rs.length} ${JSON.stringify(st)}`)
}
console.log(`MP main total=${mpTotal.n} status=${JSON.stringify(mpTotal.status)}（不含 08 选图脚本 2 条）`)
console.log('')
console.log('== 3. AI 实际请求与推荐卡 ==')
console.log(`H5  POST /assist/recommend url line(s)=${urlLines('07-assistant/requests-H5.json', '/assist/recommend').join(',')}`)
console.log(`H5  POST /assist/chat      url line(s)=${urlLines('07-assistant/requests-H5.json', '/assist/chat').join(',')}`)
const h5chat = json('07-assistant/requests-H5.json').find((r) => r.method === 'POST' && /\/assist\/chat$/.test(r.url))
const h5chatBody = JSON.parse(h5chat.responseBody)
const h5assistant = json('h5-walk.json').findings.steps.find((s) => s.step === 'assistant')
console.log(`H5  chat status=${h5chat.status} recommendations=${h5chatBody.data.recommendations.length} actions=${h5chatBody.data.actions.length} UI_recommendCards=${h5assistant.recommendCards}`)
console.log(`H5  /assist/recommend groups=${h5assistant.recommendTotal.map((r) => r.group).join(',')}（首页加载；07 组该次为进入助手前的首页加载）`)
console.log(`MP  POST /assist/recommend url line(s)=${urlLines('07-assistant/requests-MP.json', '/assist/recommend').join(',')}`)
console.log(`MP  POST /assist/chat      url line(s)=${urlLines('07-assistant/requests-MP.json', '/assist/chat').join(',')}`)
const mp07 = json('07-assistant/requests-MP.json')
const mpReply = mp07.pages.find((p) => p.page === 'assistant-reply')
const mpchat = mpReply.requests.find((r) => r.method === 'POST' && /\/assist\/chat$/.test(r.url))
console.log(`MP  chat status=${mpchat.status} recommendations=${mpchat.resBody.data.recommendations.length} actions=${mpchat.resBody.data.actions.length} UI_recommendCardCount=${mpReply.extra.recommendCardCount} actionLabelCount=${mpReply.extra.actionLabelCount}`)
console.log(`MP  assistant-welcome notes=${mp07.pages.find((p) => p.page === 'assistant-welcome').notes}`)
console.log('')
console.log('== 4. OCR 实际请求与 aicore mock ==')
console.log(`H5  /aicore/ocr/uploads url line(s)=${urlLines('08-merchant-ocr/requests-H5.json', '/aicore/ocr/uploads').join(',')}`)
console.log(`H5  OSS url line(s)=${urlLines('08-merchant-ocr/requests-H5.json', 'oss.example.com').join(',')}`)
console.log(`H5  exact POST /aicore/ocr (not uploads) occurrences=${(read(path.join(here, '08-merchant-ocr/requests-H5.json')).match(/\/aicore\/ocr"/g) || []).length}`)
const mpocr = json('08-merchant-ocr/mp-ocr.json')
const attempt = mpocr.attempts[0]
console.log(`MP  uploads url line(s)=${urlLines('08-merchant-ocr/mp-ocr.json', '/aicore/ocr/uploads').join(',')}`)
console.log(`MP  OSS url line(s)=${urlLines('08-merchant-ocr/mp-ocr.json', 'oss.example.com').join(',')}`)
console.log(`MP  exact POST /aicore/ocr (not uploads) occurrences=${(read(path.join(here, '08-merchant-ocr/mp-ocr.json')).match(/\/aicore\/ocr"/g) || []).length}`)
console.log(`MP  requestsCount=${attempt.requestsCount} uploadsArray=${attempt.uploads.length} uploadAttempts=${attempt.uploadAttempts.length} ocrCalls=${attempt.ocrCalls.length}`)
console.log(`MP  ocrCalls line=${lines('08-merchant-ocr/mp-ocr.json').findIndex((l) => l.includes('"ocrCalls"')) + 1}`)
const aicoreLog = path.resolve(repo, '.tmp/handover-launch/logs/aicore.log')
if (fs.existsSync(aicoreLog)) {
  const al = read(aicoreLog).split(/\r?\n/)
  console.log(`aicore.log line 1052 mock: ${al[1051].includes('env=dev') && al[1051].includes('mock') ? 'HIT env=dev mock' : 'CHECK'}`)
  console.log(`aicore.log line 1055 provider: ${al[1054].includes('provider=mock') && al[1054].includes('ocr') ? 'HIT provider=mock ocr 通道=已装配' : 'CHECK'}`)
  console.log(`aicore.log line 1054 imageSource warning: ${al[1053].includes('InMemoryImageSource') ? 'HIT InMemoryImageSource 注册表为空' : 'CHECK'}`)
} else {
  console.log('aicore.log NOT FOUND')
}
console.log('')
console.log('== 5. 截图与目视状态 ==')
const shotDir = path.resolve(repo, '成果/03-测试截图')
const shots = fs.readdirSync(shotDir).filter((f) => f.startsWith('PRD34-4.2-')).sort()
console.log(`screenshots=${shots.length} H5=${shots.filter((f) => f.endsWith('-H5.png')).length} MP=${shots.filter((f) => f.endsWith('-MP.png')).length}`)
const indexText = read(path.join(here, 'INDEX.md'))
const indexShots = [...indexText.matchAll(/^\| \d{2} \| (PRD34-4\.2-[^| ]+) \|.*\| (未经目视核对|已目视核对) \|$/gm)]
console.log(`INDEX.md screenshot rows=${indexShots.length} marked 未经目视核对=${indexShots.filter((m) => m[2] === '未经目视核对').length}`)
console.log(`INDEX.md screenshot index covers all=${indexShots.length === shots.length && shots.every((f) => indexShots.some((m) => m[1] === f))}`)
console.log(`same-bytes H5 OCR pair: ${shots.includes('PRD34-4.2-08-ocr-after-upload-H5.png') && shots.includes('PRD34-4.2-08-ocr-submit-result-H5.png') ? 'present' : 'missing'}`)
console.log('')
console.log('== 6. 4.2 状态与 worktree ==')
const taskLine = read(path.resolve(repo, 'openspec/changes/add-handover-package-and-perf-dashboard/tasks.md')).split(/\r?\n/).find((l) => l.startsWith('- [') && l.includes(' 4.2 '))
console.log(`tasks 4.2: ${taskLine.slice(0, 10).trim()} ${taskLine.includes('- [ ] 4.2') ? 'UNCHECKED' : 'CHECKED'}`)
try {
  const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8' }).trim()
  const porcelain = execFileSync('git', ['status', '--porcelain'], { cwd: repo, encoding: 'utf8' }).split(/\r?\n/).filter(Boolean).length
  console.log(`HEAD=${head}`)
  console.log(`git status --porcelain lines=${porcelain}`)
} catch (e) {
  console.log(`git check unavailable: ${e.message}`)
}
console.log('')
console.log('== 7. 环境 before/after ==')
const before = json('env-before.json')
const after = json('env-after.json')
const svc = (e) => Object.fromEntries(e.backend.map((b) => [b.svc, `${b.pid}/${b.startTime}`]))
const sb = svc(before)
const sa = svc(after)
console.log(`backend samePidStart=${Object.keys(sb).every((k) => sb[k] === sa[k])} services=${Object.keys(sb).length}`)
console.log(`before=${before.at} after=${after.at}`)
console.log(`H5 pid/start same=${before.h5Pid1436.pid === after.h5Pid1436.pid && before.h5Pid1436.start === after.h5Pid1436.start} pid=${before.h5Pid1436.pid}`)
console.log(`H5 5173 before=${before.h5.http.status}/${before.h5.http.size}/${before.h5.http.sha256}`)
console.log(`H5 5173 after =${after.h5.http.status}/${after.h5.http.size}/${after.h5.http.sha256}`)
console.log(`routes ready before=${before.routes.allReady} after=${after.routes.allReady} count=${after.routes.count}`)
console.log(`9420 before=${before.port9420} after=${after.port9420}; 18888 before=${before.port18888} after=${after.port18888}`)
