#!/usr/bin/env node
/**
 * 生成容器交付演示用的环境变量文件（默认 infra/.env.handover）。
 *
 * 生成 7 个必填变量（与 infra/docker-compose.handover.yml 文件头一一对应）：
 *   - MYSQL_ROOT_PASSWORD：24 字节随机 base64url（避免 $ # 等会被 .env 解析干扰的字符）；
 *   - HANDOVER_JWT_SECRET / HANDOVER_INTERNAL_TOKEN / HANDOVER_CALLBACK_SECRET：32 字节随机十六进制；
 *   - CRED_HMAC_KEY / CRED_CRYPTO_KEY / PROFILE_CRYPTO_KEY：32 字节随机值的 Base64
 *     （解码后恰好 32 字节，满足三个服务的密钥长度校验）。
 *
 * 约束：
 *   - 不打印任何密钥值；只打印输出路径与变量名列表。
 *   - 幂等：目标文件已存在时默认不覆盖（退出码 0）；只有显式 --force 才重新生成。
 *   - 仅本地演示用途；生成的文件被 .gitignore 的 `.env.*` 规则忽略，不得提交。
 *
 * 用法（仓库根目录）：
 *   node scripts/gen-handover-env.mjs
 *   node scripts/gen-handover-env.mjs --force
 *   node scripts/gen-handover-env.mjs --out infra/.env.handover
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const args = process.argv.slice(2)
const force = args.includes('--force')
let outArg = 'infra/.env.handover'
for (let i = 0; i < args.length; i += 1) {
  if (args[i] === '--out' && args[i + 1]) outArg = args[i + 1]
}
const outPath = path.resolve(repoRoot, outArg)
const relOut = path.relative(repoRoot, outPath).split(path.sep).join('/')

if (!force && fs.existsSync(outPath)) {
  console.log(`[gen-handover-env] 已存在，未覆盖：${relOut}（如需重新生成请加 --force）`)
  process.exit(0)
}

const hex32 = () => crypto.randomBytes(32).toString('hex')
const b64of32 = () => crypto.randomBytes(32).toString('base64')
const mysqlPassword = crypto.randomBytes(24).toString('base64url')

const lines = [
  '# 民生甄选 · 容器交付演示（HANDOVER）环境变量（由 scripts/gen-handover-env.mjs 生成）',
  '# ⚠️ 仅本地演示，非生产；7 个值均为随机生成的演示密钥，请勿复用到生产或共享环境。',
  '# 用法：docker compose -f infra/docker-compose.handover.yml --env-file infra/.env.handover up -d --build',
  '# 该文件已被 .gitignore 的 .env.* 规则忽略，不要提交。',
  '',
  `MYSQL_ROOT_PASSWORD="${mysqlPassword}"`,
  `HANDOVER_JWT_SECRET="${hex32()}"`,
  `HANDOVER_INTERNAL_TOKEN="${hex32()}"`,
  `HANDOVER_CALLBACK_SECRET="${hex32()}"`,
  `CRED_HMAC_KEY="${b64of32()}"`,
  `CRED_CRYPTO_KEY="${b64of32()}"`,
  `PROFILE_CRYPTO_KEY="${b64of32()}"`,
  '',
  '# ---- 可选：默认保持演示登录关闭、端口 8081 / 5173 ----',
  'DEMO_LOGIN_ENABLED=false',
  'DEMO_LOGIN_CODE=',
  'DEMO_LOGIN_MOBILES=',
  'HANDOVER_GATEWAY_PORT=8081',
  'HANDOVER_H5_PORT=5173',
  '',
]

fs.mkdirSync(path.dirname(outPath), { recursive: true })
fs.writeFileSync(outPath, lines.join('\n'), { encoding: 'utf8', mode: 0o600 })
console.log(`[gen-handover-env] 已生成：${relOut}`)
console.log(
  '[gen-handover-env] 已写入 7 个必填变量：MYSQL_ROOT_PASSWORD, HANDOVER_JWT_SECRET, HANDOVER_INTERNAL_TOKEN, ' +
    'HANDOVER_CALLBACK_SECRET, CRED_HMAC_KEY, CRED_CRYPTO_KEY, PROFILE_CRYPTO_KEY（值不打印）',
)
