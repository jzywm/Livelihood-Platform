#!/usr/bin/env node
/**
 * W166 证据目录密钥/口令扫描（临时工具；无既有扫描脚本可用时随证据交付以便复核）
 * 用法：node tools/scan-secrets.mjs <证据目录>
 * 输出：secret-scan.json、secret-scan.log；命中只记文件/规则/行号，不打印命中值。
 * 不读取、不生成任何真实密钥；只做文本模式匹配。
 */
import { readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join, relative, resolve, basename } from 'node:path'

const root = resolve(process.argv[2] ?? '.')
const excludedNames = new Set([
  'secret-scan.json',
  'secret-scan.log',
  'SHA256SUMS.txt',
  'SHA256SUMS.verify.log',
])

const rules = [
  { name: 'jwt', re: /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g },
  { name: 'bearer-token', re: /Bearer\s+[A-Za-z0-9._~+/=-]{16,}/g },
  {
    name: 'password-assignment',
    re: /\b(?:password|passwd|pwd|MYSQL_ROOT_PASSWORD|MYSQL_PWD)\s*[:=]\s*(?!REDACTED|\$\{)[^\s"'`]{1,}/gi,
  },
  {
    name: 'secret-assignment',
    re: /\b(?:secret|client_secret|access_secret|CRED_HMAC_KEY|CRED_CRYPTO_KEY|PROFILE_CRYPTO_KEY|HANDOVER_JWT_SECRET|HANDOVER_INTERNAL_TOKEN|HANDOVER_CALLBACK_SECRET)\s*[:=]\s*(?!REDACTED|\$\{)[^\s"'`]{1,}/gi,
  },
  {
    name: 'token-assignment',
    re: /\b(?:token|access_token|refresh_token|authToken)\s*[:=]\s*(?!REDACTED|\$\{)[^\s"'`]{1,}/gi,
  },
  {
    name: 'access-key-assignment',
    re: /\b(?:access_key|secret_key|accessKey|secretKey)\s*[:=]\s*(?!REDACTED|\$\{)[^\s"'`]{1,}/gi,
  },
  { name: 'aws-access-key', re: /AKIA[0-9A-Z]{16}/g },
  { name: 'private-key-header', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g },
  { name: 'bcrypt-hash', re: /\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}/g },
]

async function walk(dir) {
  const out = []
  for (const name of await readdir(dir)) {
    const p = join(dir, name)
    const s = await stat(p)
    if (s.isDirectory()) out.push(...(await walk(p)))
    else if (s.isFile() && !excludedNames.has(basename(p))) out.push(p)
  }
  return out
}

const absFiles = (await walk(root)).sort()
const files = absFiles.map((p) => relative(root, p).split('\\').join('/'))
const hits = []

for (const abs of absFiles) {
  const rel = relative(root, abs).split('\\').join('/')
  const text = await readFile(abs, 'utf8')
  for (const { name, re } of rules) {
    re.lastIndex = 0
    for (const m of text.matchAll(re)) {
      const line = text.slice(0, m.index).split('\n').length
      hits.push({ file: rel, rule: name, line })
    }
  }
}

const json = {
  generatedAt: new Date().toISOString(),
  scope: relative(process.cwd(), root).split('\\').join('/') + '（递归，常规文件）',
  excluded: [...excludedNames],
  filesScanned: files.length,
  files,
  ruleNames: rules.map((r) => r.name),
  hitsCount: hits.length,
  hits,
  note: '只记录文件/规则/行号，不记录命中值；未读取或写入任何真实密钥。',
}
const log = [
  'W166 证据目录密钥/口令扫描',
  'scope=' + json.scope,
  'excluded=' + json.excluded.join(','),
  'ruleNames=' + json.ruleNames.join(','),
  ...files.map((f) => 'FILE ' + f),
  'scannedFiles=' + json.filesScanned + ' hits=' + hits.length,
  ...hits.map((h) => 'HIT ' + h.file + ':' + h.line + ' ' + h.rule),
  'EXIT=' + (hits.length === 0 ? 0 : 1),
].join('\n') + '\n'

await writeFile(join(root, 'secret-scan.json'), JSON.stringify(json, null, 2) + '\n', 'utf8')
await writeFile(join(root, 'secret-scan.log'), log, 'utf8')
console.log('scannedFiles=' + json.filesScanned + ' hits=' + hits.length)
process.exit(hits.length === 0 ? 0 : 1)
