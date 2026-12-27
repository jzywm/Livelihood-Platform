#!/usr/bin/env node
/**
 * W146 / 07 AI 助手线：H5 捕获日志脱敏 + 全证据目录泄漏复扫。
 *
 * 原始 CDP 抓包中 responseBody/responseBodyRaw 含登录返回的令牌；
 * 本脚本在落盘证据内原地脱敏（Authorization 统一为 [REDACTED]，
 * 令牌只保留长度），然后扫描证据目录中的文本文件确认无 JWT / 验证码令牌残留。
 * 不修改 h5/walk.json 的结构；02-walk.mjs 生成的聚合计数是“未按方法过滤”的原始值，
 * 方法过滤后的结论见 h5/05-summary.mjs 输出。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const requestsPath = path.join(here, 'requests.json')
const requests = JSON.parse(fs.readFileSync(requestsPath, 'utf8'))

// 用拼接避免脚本本身出现令牌前缀字面量，便于对证据目录做整目录扫描。
const JWT_PREFIX = String.fromCharCode(101, 121, 74) // e y J
const CT_PREFIX = String.fromCharCode(99, 116, 95) // c t _
const JWT_RE_PREFIX = new RegExp(`${JWT_PREFIX}[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+`, 'g')
const JWT_RE_ANY = new RegExp(`${JWT_PREFIX}[A-Za-z0-9_-]{8,}`, 'g')
const CT_RE = new RegExp(`${CT_PREFIX}\\d{10,}`, 'g')
const SENSITIVE_KEYS = new Set([
  'accesstoken', 'refreshtoken', 'verifytoken', 'captchatoken', 'token',
  'authorization', 'password', 'passwd', 'secret', 'apikey', 'sessionkey', 'set-cookie',
])

const counts = { authorizationHeaders: 0, tokenFields: 0, jwtPatternsInStrings: 0, ctPatternsInStrings: 0 }

function redactString(value) {
  let s = value
  s = s.replace(
    /("(?:accessToken|refreshToken|verifyToken|captchaToken|token|authorization|password|secret|apiKey|sessionKey)"\s*:\s*)"([^"]*)"/gi,
    (m, head, val) => {
      counts.tokenFields += 1
      return val.startsWith('[REDACTED') ? `${head}"${val}"` : `${head}"[REDACTED:length=${val.length}]"`
    },
  )
  s = s.replace(new RegExp(`Bearer\\s+(?!\\[REDACTED)[A-Za-z0-9._~+/=-]{10,}`, 'g'), () => {
    counts.authorizationHeaders += 1
    return 'Bearer [REDACTED]'
  })
  const beforeJwt = s
  s = s.replace(JWT_RE_PREFIX, () => {
    counts.jwtPatternsInStrings += 1
    return '[REDACTED:jwt]'
  })
  if (s === beforeJwt) {
    s = s.replace(JWT_RE_ANY, () => {
      counts.jwtPatternsInStrings += 1
      return '[REDACTED:jwt]'
    })
  }
  s = s.replace(CT_RE, (m) => {
    counts.ctPatternsInStrings += 1
    return `[REDACTED:length=${m.length}]`
  })
  return s
}

function walk(value, key) {
  if (Array.isArray(value)) return value.map((item) => walk(item, ''))
  if (value && typeof value === 'object') {
    const out = {}
    for (const [k, v] of Object.entries(value)) out[k] = walk(v, k)
    return out
  }
  if (typeof value !== 'string') return value
  const k = key.toLowerCase()
  if (k === 'authorization') {
    counts.authorizationHeaders += 1
    return '[REDACTED]'
  }
  if (SENSITIVE_KEYS.has(k)) {
    counts.tokenFields += 1
    return value.startsWith('[REDACTED') ? value : `[REDACTED:length=${value.length}]`
  }
  return redactString(value)
}

const sanitized = walk(requests, '')
fs.writeFileSync(requestsPath, JSON.stringify(sanitized, null, 2) + '\n')

function listFiles(dir, out = []) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name)
    const st = fs.statSync(p)
    if (st.isDirectory()) listFiles(p, out)
    else out.push(p)
  }
  return out
}

const TEXT_EXT = new Set(['.json', '.md', '.txt', '.log', '.mjs', '.js', '.html', '.css', '.yaml', '.yml', '.csv'])
const scan = []
for (const file of listFiles(root)) {
  if (path.basename(file) === '04-redact.mjs' || path.basename(file) === 'scan-secrets.txt') continue
  if (!TEXT_EXT.has(path.extname(file).toLowerCase())) continue
  const text = fs.readFileSync(file, 'utf8')
  const jwtHits = (text.match(JWT_RE_PREFIX) || []).length + (text.match(JWT_RE_ANY) || []).length
  const ctHits = (text.match(CT_RE) || []).length
  if (jwtHits || ctHits) {
    scan.push({ file: path.relative(root, file).replace(/\\/g, '/'), jwtHits, ctHits })
  }
}

const report = {
  generatedAt: new Date().toISOString(),
  requestsFile: 'h5/requests.json',
  requestsCount: sanitized.length,
  redactionsAppliedInThisRun: counts,
  scan: {
    scope: '证据目录内所有文本类文件（.json/.md/.txt/.log/.mjs/.js/.html/.css/.yaml/.yml/.csv），跳过本脚本与扫描结果文件本身及图片',
    hitFiles: scan,
    totalHits: scan.reduce((n, x) => n + x.jwtHits + x.ctHits, 0),
    interpretation: 'JWT 前缀与验证码令牌前缀零命中说明当前证据文本中无对应明文令牌残留。',
  },
}
fs.writeFileSync(path.join(here, 'redaction-report.json'), JSON.stringify(report, null, 2) + '\n')
fs.writeFileSync(
  path.join(here, 'scan-secrets.txt'),
  [
    `生成时间: ${report.generatedAt}`,
    `目标: h5/requests.json（${sanitized.length} 条请求）`,
    `本次脱敏计数: Authorization 头/值=${counts.authorizationHeaders}，令牌字段=${counts.tokenFields}，字符串内 JWT 模式=${counts.jwtPatternsInStrings}，验证码令牌模式=${counts.ctPatternsInStrings}`,
    `扫描范围: ${report.scan.scope}`,
    `命中文件数: ${scan.length}`,
    `命中总数: ${report.scan.totalHits}`,
    ...scan.map((x) => `  ${x.file}: jwt=${x.jwtHits}, ct=${x.ctHits}`),
    '',
  ].join('\n'),
)
console.log(JSON.stringify(report, null, 2))
if (report.scan.totalHits !== 0) process.exitCode = 1
