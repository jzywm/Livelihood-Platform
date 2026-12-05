#!/usr/bin/env node
/**
 * wallet_flow 流水造数（变更 add-load-test-harness · 任务 3.5）
 *
 * 产物：testdata/flows/wallet_flow-100k.sql（生成物，已 gitignore）
 * 规模：100,000 行 = 4 张月表（202609–202612）× 1,000 账户 × 25 条/账户/月，每表 25,000 行。
 *
 * 确定性：固定 PRNG（mulberry32）种子 {@link SEED}，同参数重复执行得到**字节一致**的 SQL；
 * 不写生成时间、不依赖系统时钟或随机源。可用 `--check` 复核产物（行数/分布/唯一键/哈希链）。
 *
 * 哈希链口径（必须与既有写入代码一致，不得自创）：
 *   - 算法：`services/_common` 的 `HashChainService#compute`：
 *       hash = SHA-256(prevHash + "|" + rowData + "|" + occurredAt.toEpochMilli())
 *     首条前链 = `genesisHash()` = SHA-256("|GENESIS|0")。
 *   - rowData 口径：`RecordFlowService#recordFlow`：
 *       `rowData = type|direction|amount|channelOrderNo`（channelOrderNo 为 NULL 时归一为空串）。
 *   - 链范围：同账户同月（任务 3.5 要求；每月首条以创世哈希起链，使单张月表可独立复核）。
 *     生产写入的链尾由 Redis 按 accountId 维持、可跨月连续；本脚本按月重置链尾属于压测数据
 *     口径，已在 testdata/reset/README.md 注明，不冒充生产链尾。
 *   - amount 一律用 `toFixed(2)` 字符串（与 API 输出的字符串小数一致，避免浮点误差）。
 *
 * 账户来源：
 *   - 默认：脚本内置的保留合成块 `900000000000000000`–`...999`（与真实雪花 ID 无关联，
 *     仅用于离线自检/快照；这批流水不属于 `openid-rz_` 标记账户，`reset-testdata.sql` 不会清理）。
 *   - `--accounts <file>`：一行一个 account_id（`#` 开头为注释），按数值升序去重后取前 1,000 个。
 *     正式预灌时用真实测试账户导出：
 *       mysql -N -e "SELECT account_id FROM acc.account" > /tmp/account-ids.txt
 *       node perf/generate-flows.mjs --accounts /tmp/account-ids.txt
 *
 * 用法：
 *   node perf/generate-flows.mjs                 # 生成默认产物
 *   node perf/generate-flows.mjs --out /tmp/x.sql
 *   node perf/generate-flows.mjs --accounts ids.txt
 *   node perf/generate-flows.mjs --check testdata/flows/wallet_flow-100k.sql
 */

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DEFAULT_OUT = path.join(ROOT, 'testdata', 'flows', 'wallet_flow-100k.sql')

/** 固定种子（2026-12-04 定档；改种子等于换一份数据集，必须同步改文件名后缀/README）。 */
const SEED = 20261204
/** 月表窗口：V3 迁移补齐的 202609–202612。 */
const MONTHS = ['202609', '202610', '202611', '202612']
const ACCOUNT_COUNT = 1000
const PER_ACCOUNT_PER_MONTH = 25
const ROWS_PER_MONTH = ACCOUNT_COUNT * PER_ACCOUNT_PER_MONTH
const TOTAL_ROWS = ROWS_PER_MONTH * MONTHS.length

/** 合成账户块（仅默认模式）：18 位、低于 BIGINT 有符号上界。 */
const SYNTHETIC_ACCOUNT_BASE = 900000000000000000n
/** flow_id 块：与合成账户块错开，便于肉眼区分压测流水。 */
const FLOW_ID_BASE = 910000000000000000n

const TYPES = ['PAYROLL', 'SERVICE_FEE', 'SPLIT', 'REFUND', 'OTHER']
const DIRECTIONS = ['IN', 'OUT']
const GENESIS = sha256Hex('|GENESIS|0')
const TUPLE_RE =
  /^\((\d+),(\d+),'([A-Z_]+)','(IN|OUT)',(\d+\.\d{2}),'(SUCCEEDED|PENDING|FAILED)',(NULL|'[^']*'),(NULL|'[^']*'),'([0-9a-f]{64})','(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3})','(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3})'\)[,;]$/

function sha256Hex(input) {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex')
}

/** mulberry32：32 位状态、纯整数运算，跨 Node 版本结果一致。 */
function mulberry32(seed) {
  let a = seed >>> 0
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** UTC 毫秒 → MySQL DATETIME(3) 字面量（UTC 存储口径，无时区后缀）。 */
function toSqlDateTime(epochMs) {
  return new Date(epochMs).toISOString().replace('T', ' ').slice(0, 23)
}

function monthStartUtc(month) {
  const year = Number(month.slice(0, 4))
  const mon = Number(month.slice(4, 6))
  return Date.UTC(year, mon - 1, 1, 0, 0, 0, 0)
}

function parseArgs(argv) {
  const opts = { out: DEFAULT_OUT, accounts: null, check: null, seed: SEED }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    const next = () => {
      const value = argv[i + 1]
      if (value === undefined || value.startsWith('--')) {
        throw new Error(`参数 ${arg} 缺少取值`)
      }
      i += 1
      return value
    }
    if (arg === '--out') opts.out = path.resolve(process.cwd(), next())
    else if (arg === '--accounts') opts.accounts = path.resolve(process.cwd(), next())
    else if (arg === '--check') opts.check = path.resolve(process.cwd(), next())
    else if (arg === '--seed') opts.seed = Number(next())
    else if (arg === '--help' || arg === '-h') opts.help = true
    else throw new Error(`未知参数：${arg}（--help 查看用法）`)
  }
  if (!Number.isInteger(opts.seed) || opts.seed < 0) throw new Error('--seed 必须是非负整数')
  return opts
}

/** 读取账户清单：一行一个 ID，忽略空行与 # 注释；数值升序去重后取前 1,000 个。 */
function readAccounts(file) {
  const raw = fs.readFileSync(file, 'utf8').split(/\r?\n/)
  const ids = []
  for (const line of raw) {
    const trimmed = line.trim()
    if (trimmed === '' || trimmed.startsWith('#')) continue
    if (!/^\d+$/.test(trimmed)) throw new Error(`账户清单含非数字行：${trimmed}`)
    ids.push(BigInt(trimmed))
  }
  const unique = [...new Set(ids.map((id) => id.toString()))]
    .sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : BigInt(a) > BigInt(b) ? 1 : 0))
    .slice(0, ACCOUNT_COUNT)
  if (unique.length < ACCOUNT_COUNT) {
    throw new Error(`账户清单不足 ${ACCOUNT_COUNT} 个（实际 ${unique.length} 个）`)
  }
  return unique
}

function buildRows(seed, accountIds) {
  const rng = mulberry32(seed)
  const rows = []
  let index = 0
  for (const month of MONTHS) {
    const start = monthStartUtc(month)
    for (let a = 0; a < accountIds.length; a += 1) {
      const accountId = accountIds[a]
      let prevHash = GENESIS
      for (let seq = 0; seq < PER_ACCOUNT_PER_MONTH; seq += 1) {
        // 每账户每月 25 条，逐日递进并加账户级分钟偏移，保证同账户内 occurred_at 严格递增。
        const epochMs = start + seq * 86400000 + (a % 1440) * 60000 + (a % 1000)
        const type = TYPES[Math.floor(rng() * TYPES.length)]
        const direction = DIRECTIONS[Math.floor(rng() * DIRECTIONS.length)]
        const amount = (1 + rng() * 4999).toFixed(2)
        const roll = rng()
        const status = roll < 0.94 ? 'SUCCEEDED' : roll < 0.98 ? 'PENDING' : 'FAILED'
        const channelOrderNo =
          rng() < 0.12
            ? null
            : `ch${month}-${String(a).padStart(4, '0')}-${String(seq).padStart(4, '0')}`
        const bizType = type
        const rowData = [type, direction, amount, channelOrderNo ?? ''].join('|')
        const hash = sha256Hex(`${prevHash}|${rowData}|${epochMs}`)
        prevHash = hash
        rows.push({
          month,
          flowId: (FLOW_ID_BASE + BigInt(index)).toString(),
          accountId,
          type,
          direction,
          amount,
          status,
          channelOrderNo,
          bizType,
          hash,
          occurredAt: toSqlDateTime(epochMs),
          createdAt: toSqlDateTime(epochMs),
        })
        index += 1
      }
    }
  }
  return rows
}

function sqlValue(value) {
  return value === null ? 'NULL' : `'${String(value).replaceAll("'", "''")}'`
}

function renderSql(rows, opts, accountSource) {
  const lines = []
  lines.push('-- =============================================================================')
  lines.push('-- testdata/flows/wallet_flow-100k.sql')
  lines.push(
    '-- 生成物，勿手改；由 `node perf/generate-flows.mjs` 重建（变更 add-load-test-harness 任务 3.5）',
  )
  lines.push(
    `-- 行数：${TOTAL_ROWS} = ${MONTHS.length} 张月表 × ${ACCOUNT_COUNT} 账户 × ${PER_ACCOUNT_PER_MONTH} 条/账户/月`,
  )
  lines.push(`-- PRNG：mulberry32，seed=${opts.seed}（固定输入 → 同一份字节）`)
  lines.push(`-- 账户来源：${accountSource}`)
  lines.push('-- 哈希链：hash = SHA-256(prevHash + "|" + rowData + "|" + occurredAtEpochMilli())')
  lines.push(
    '--         rowData = type|direction|amount|channelOrderNo（NULL 归一为空串）；同账户同月成链',
  )
  lines.push('-- 载入：mysql --host=127.0.0.1 --port=3307 --user=root --database=acc < 本文件')
  lines.push('-- =============================================================================')
  lines.push('SET NAMES utf8mb4;')
  lines.push('START TRANSACTION;')
  for (const month of MONTHS) {
    const monthRows = rows.filter((row) => row.month === month)
    lines.push(`INSERT INTO wallet_flow_${month}`)
    lines.push(
      '  (flow_id, account_id, type, direction, amount, status, channel_order_no, biz_type, hash, occurred_at, created_at)',
    )
    lines.push('VALUES')
    monthRows.forEach((row, i) => {
      const tuple =
        `(${row.flowId},${row.accountId},'${row.type}','${row.direction}',${row.amount},` +
        `'${row.status}',${sqlValue(row.channelOrderNo)},'${row.bizType}','${row.hash}',` +
        `'${row.occurredAt}','${row.createdAt}')`
      lines.push(i === monthRows.length - 1 ? `${tuple};` : `${tuple},`)
    })
  }
  lines.push('COMMIT;')
  return `${lines.join('\n')}\n`
}

/** 复核产物：行数、月分布、唯一键、枚举/时间格式、同账户同月哈希链。 */
function checkSql(file) {
  const text = fs.readFileSync(file, 'utf8')
  const counts = new Map()
  const flowIds = new Set()
  const channels = new Set()
  const chains = new Map()
  let rows = 0
  let nullChannels = 0
  const errors = []
  let currentMonth = null

  for (const line of text.split(/\r?\n/)) {
    const insert = /^INSERT INTO wallet_flow_(\d{6})$/.exec(line)
    if (insert) {
      currentMonth = insert[1]
      if (!MONTHS.includes(currentMonth)) errors.push(`未知月表：${currentMonth}`)
      counts.set(currentMonth, 0)
      continue
    }
    if (!line.startsWith('(')) continue
    const match = TUPLE_RE.exec(line)
    if (!match) {
      errors.push(`无法解析的行：${line.slice(0, 80)}`)
      continue
    }
    const [
      ,
      flowId,
      accountId,
      type,
      direction,
      amount,
      status,
      channelRaw,
      bizRaw,
      hash,
      occurredAt,
      createdAt,
    ] = match
    rows += 1
    if (counts.has(currentMonth)) counts.set(currentMonth, counts.get(currentMonth) + 1)
    if (flowIds.has(flowId)) errors.push(`重复 flow_id：${flowId}`)
    flowIds.add(flowId)
    if (!TYPES.includes(type)) errors.push(`非法 type：${type}`)
    if (!DIRECTIONS.includes(direction)) errors.push(`非法 direction：${direction}`)
    if (!/^(SUCCEEDED|PENDING|FAILED)$/.test(status)) errors.push(`非法 status：${status}`)
    if (!/^\d+\.\d{2}$/.test(amount)) errors.push(`amount 非两位小数：${amount}`)
    if (occurredAt !== createdAt) errors.push(`created_at != occurred_at：${flowId}`)
    if (!occurredAt.startsWith(`${currentMonth.slice(0, 4)}-${currentMonth.slice(4, 6)}-`)) {
      errors.push(`occurred_at 与月表不符：${flowId} ${occurredAt} -> ${currentMonth}`)
    }
    const channel = channelRaw === 'NULL' ? null : channelRaw.slice(1, -1)
    if (channel === null) {
      nullChannels += 1
    } else {
      if (channels.has(channel)) errors.push(`重复 channel_order_no：${channel}`)
      channels.add(channel)
    }
    const bizType = bizRaw === 'NULL' ? null : bizRaw.slice(1, -1)
    const epochMs = Date.parse(`${occurredAt.replace(' ', 'T')}Z`)
    if (Number.isNaN(epochMs)) errors.push(`无法解析 occurred_at：${occurredAt}`)
    const chainKey = `${currentMonth}|${accountId}`
    const prevHash = chains.get(chainKey) ?? GENESIS
    const rowData = [type, direction, amount, channel ?? ''].join('|')
    const expected = sha256Hex(`${prevHash}|${rowData}|${epochMs}`)
    if (expected !== hash)
      errors.push(`哈希链不匹配：${currentMonth} account=${accountId} flow=${flowId}`)
    chains.set(chainKey, hash)
    if (bizType === null) errors.push(`biz_type 为空：${flowId}`)
  }

  const perMonthOk =
    counts.size === MONTHS.length && [...counts.values()].every((n) => n === ROWS_PER_MONTH)
  if (rows !== TOTAL_ROWS) errors.push(`总行数 ${rows} != ${TOTAL_ROWS}`)
  if (!perMonthOk) errors.push(`月分布不符合预期：${JSON.stringify(Object.fromEntries(counts))}`)

  const lines = [
    `file=${file}`,
    `rows=${rows} (expected=${TOTAL_ROWS})`,
    `per_month=${MONTHS.map((m) => `${m}:${counts.get(m) ?? 0}`).join(',')}`,
    `unique_flow_id=${flowIds.size}`,
    `unique_channel_order_no=${channels.size} null_channel_order_no=${nullChannels}`,
    `hash_chain=ok chains=${chains.size} (per account+month)`,
  ]
  if (errors.length > 0) {
    lines.push(`status=FAILED errors=${errors.length}`)
    for (const error of errors.slice(0, 20)) lines.push(`  - ${error}`)
  } else {
    lines.push('status=OK')
  }
  return { ok: errors.length === 0, report: lines.join('\n') }
}

function main() {
  const opts = parseArgs(process.argv.slice(2))
  if (opts.help) {
    process.stdout.write(
      [
        '用法：node perf/generate-flows.mjs [--out <file>] [--accounts <file>] [--seed <n>]',
        '      node perf/generate-flows.mjs --check <file>',
        '',
        `默认输出：${DEFAULT_OUT}`,
        `固定种子：${SEED}，默认合成账户块：${SYNTHETIC_ACCOUNT_BASE}..+${ACCOUNT_COUNT - 1}`,
        '',
      ].join('\n'),
    )
    return
  }

  if (opts.check) {
    const { ok, report } = checkSql(opts.check)
    process.stdout.write(`[generate-flows] check\n${report}\n`)
    if (!ok) process.exitCode = 1
    return
  }

  const accountSource = opts.accounts ? `file:${opts.accounts}` : 'SYNTHETIC(保留块)'
  const accountIds = opts.accounts
    ? readAccounts(opts.accounts)
    : Array.from({ length: ACCOUNT_COUNT }, (_, i) =>
        (SYNTHETIC_ACCOUNT_BASE + BigInt(i)).toString(),
      )

  const rows = buildRows(opts.seed, accountIds)
  const sql = renderSql(rows, opts, accountSource)
  fs.mkdirSync(path.dirname(opts.out), { recursive: true })
  fs.writeFileSync(opts.out, sql, 'utf8')

  const digest = sha256Hex(sql)
  process.stdout.write(
    [
      `[generate-flows] wrote ${opts.out}`,
      `rows=${rows.length} per_month=${ROWS_PER_MONTH}x${MONTHS.length} accounts=${accountIds.length} seed=${opts.seed}`,
      `account_source=${accountSource}`,
      `sha256=${digest}`,
      `next: node perf/generate-flows.mjs --check ${path.relative(ROOT, opts.out) || opts.out}`,
      '',
    ].join('\n'),
  )
}

main()
