#!/usr/bin/env node
/**
 * change add-merchant-item-chain · tasks 1.1
 * 独立幂等数据前置脚本：补 `prod.supplier_binding (1002, s_0001, ACTIVE)`、新增
 * `acc.account 1005`（演示账号，MERCHANT / REALNAMED / ACTIVE）。
 *
 * 边界（与 PRD 35 §8.1 / design D5 一致）：
 * - 只新增两行，不修改 1001/1002/1003 的任何字段，不动既有 4 行绑定，不动 cred.merchant；
 * - 1005 的实名字段（real_name / id_no）直接从 1002 行同构复制（复制密文，不落明文姓名/证件号）；
 * - 不写明文口令：acc.account 表没有 password / password_hash 列（登录为「手机号 + 人机验证」，
 *   无口令字段；1002 也没有可复制的密码哈希）。本脚本复制的是 1002 的实名字段密文，并为 1005
 *   生成独立的手机号密文与 mobile_hash（HMAC-SHA256 指纹，等同登录查账户用的哈希）；
 * - 业务登录配置（演示口令/鉴权/验证码）一律不碰。
 *
 * 幂等：
 * - 两条 DML 均为 `INSERT ... SELECT ... WHERE NOT EXISTS`（目标行已存在时不写），
 *   执行前后再核对行数与受影响行，第二次执行变更行数必须为 0；
 * - 密文用与 `scripts/seed-demo-data.mjs` 相同的 AES-256-GCM 确定性派生（标签含 account_id）；
 * - 执行前先校验既有行与目标行状态，不匹配即失败退出、不写库；
 * - 执行前后各取一次行数与受保护行（既有账号/商户/binding）哈希，第二次执行变更行数必须为 0。
 *
 * 用法（密码只经环境变量传入，不写进仓库/命令行）：
 *   MYSQL_PWD=... node scripts/seed-merchant-item-chain-precond.mjs --apply
 *   MYSQL_PWD=... node scripts/seed-merchant-item-chain-precond.mjs --verify
 *   node scripts/seed-merchant-item-chain-precond.mjs --sql   # 只输出 SQL，不连库
 * 环境变量：MYSQL_CONTAINER（默认 minsheng-mysql）、MYSQL_USER（默认 root）、MYSQL_PWD。
 *
 * 演示账号口径（仅本地/演示环境）：account_id=1005，手机号 13800005555，
 * 角色 MERCHANT，实名 REALNAMED，钱包 ACTIVE；验收记录必须写明 1005 是演示账号。
 */

import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'

const MYSQL_CONTAINER = process.env.MYSQL_CONTAINER ?? 'minsheng-mysql'
const MYSQL_USER = process.env.MYSQL_USER ?? 'root'

/** 与 scripts/seed-demo-data.mjs 相同：32 字节 0x01..0x20，仅限本地测试数据。 */
const TEST_KEY = Buffer.from(Array.from({ length: 32 }, (_, i) => i + 1))
const ACC_FINGERPRINT_SECRET = 'acc-fingerprint-test-secret'

const ACCOUNT_ID = 1005
const MOBILE = '13800005555'
const SOURCE_ACCOUNT_ID = 1002
const BINDING_ACCOUNT_ID = 1002
const BINDING_SUPPLIER_ID = 's_0001'
const BINDING_STATUS = 'ACTIVE'
/** 固定时间戳，保证第二次执行行内容一致。 */
const FIXED_TS = '2026-12-21 00:00:00.000'

const gcmEncrypt = (domain, label, plain) => {
  const iv = crypto.createHash('sha256').update(`${domain}:demo-seed:v1:${label}`).digest().subarray(0, 12)
  const cipher = crypto.createCipheriv('aes-256-gcm', TEST_KEY, iv)
  const ciphertext = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final(), cipher.getAuthTag()])
  return `${iv.toString('base64')}:${ciphertext.toString('base64')}`
}

const mobileCipher = gcmEncrypt('acc', `account.${ACCOUNT_ID}.mobile`, MOBILE)
const mobileHash = crypto.createHmac('sha256', ACC_FINGERPRINT_SECRET).update(MOBILE).digest('hex')

/** SQL 字符串字面量：单引号双写、反斜杠转义。 */
const q = (value) => `'${String(value).replace(/\\/g, '\\\\').replace(/'/g, "''")}'`

const buildSql = () => {
  const lines = [
    '-- add-merchant-item-chain · tasks 1.1 演示数据前置（幂等，仅新增两行）',
    '-- 1005 为演示账号；实名字段密文从 1002 行复制，登录密码/鉴权配置不在本脚本范围。',
    'SET NAMES utf8mb4;',
    'START TRANSACTION;',
    '',
    '-- 1) 新增演示账号 1005（MERCHANT / REALNAMED / ACTIVE）；real_name、id_no 同构复制 1002 行密文',
    'INSERT INTO acc.account (account_id, mobile, role, real_name_status, wallet_status, real_name, id_no, mobile_hash, created_at)',
    'SELECT 1005, ' + q(mobileCipher) + ", 'MERCHANT', 'REALNAMED', 'ACTIVE',",
    `  (SELECT real_name FROM acc.account WHERE account_id = ${SOURCE_ACCOUNT_ID}),`,
    `  (SELECT id_no FROM acc.account WHERE account_id = ${SOURCE_ACCOUNT_ID}),`,
    '  ' + q(mobileHash) + ', ' + q(FIXED_TS),
    'FROM DUAL',
    `WHERE NOT EXISTS (SELECT 1 FROM acc.account WHERE account_id = ${ACCOUNT_ID})`,
    `  AND NOT EXISTS (SELECT 1 FROM acc.account WHERE mobile_hash = ${q(mobileHash)})`,
    `  AND EXISTS (SELECT 1 FROM acc.account WHERE account_id = ${SOURCE_ACCOUNT_ID});`,
    '',
    '-- 2) 补 prod.supplier_binding (1002, s_0001, ACTIVE)；主键 account_id，已存在时不写',
    'INSERT INTO prod.supplier_binding (account_id, supplier_id, status, created_at, updated_at)',
    `SELECT ${BINDING_ACCOUNT_ID}, ${q(BINDING_SUPPLIER_ID)}, ${q(BINDING_STATUS)}, ${q(FIXED_TS)}, ${q(FIXED_TS)}`,
    'FROM DUAL',
    `WHERE NOT EXISTS (SELECT 1 FROM prod.supplier_binding WHERE account_id = ${BINDING_ACCOUNT_ID});`,
    '',
    'COMMIT;',
    '',
  ]
  return lines.join('\n')
}

const sql = buildSql()
if (sql.includes(MOBILE)) throw new Error('SQL 中出现明文演示手机号，拒绝输出')

const mysqlArgs = ['exec']
if (process.env.MYSQL_PWD !== undefined) mysqlArgs.push('-e', 'MYSQL_PWD')
mysqlArgs.push('-i', MYSQL_CONTAINER, 'mysql', '-u', MYSQL_USER, '--default-character-set=utf8mb4', '-N', '-B')

const runQuery = (querySql) => {
  const result = spawnSync('docker', [...mysqlArgs, '-e', querySql], {
    encoding: 'utf8',
    env: process.env,
    maxBuffer: 16 * 1024 * 1024,
  })
  if (result.error) throw result.error
  if (result.status !== 0) {
    throw new Error(`MySQL 查询失败（exit=${result.status}）: ${(result.stderr ?? '').trim()}`)
  }
  return (result.stdout ?? '')
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter((line) => line.length > 0)
}

const runSqlInput = (inputSql) => {
  const result = spawnSync('docker', mysqlArgs, {
    encoding: 'utf8',
    input: inputSql,
    env: process.env,
    maxBuffer: 16 * 1024 * 1024,
  })
  if (result.error) throw result.error
  if (result.status !== 0) {
    throw new Error(`MySQL 执行失败（exit=${result.status}）: ${(result.stderr ?? '').trim()}`)
  }
}

const scalar = (querySql) => {
  const rows = runQuery(querySql)
  if (rows.length !== 1) throw new Error(`断言查询应返回 1 行，实际 ${rows.length} 行`)
  return rows[0]
}

const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex')

/** 受保护行：既有账号（不含 1005）、全部 cred.merchant、既有绑定（不含本次新增的 1002 行）。 */
const snapshotProtected = () => {
  const accounts = runQuery(
    `SELECT * FROM acc.account WHERE account_id <> ${ACCOUNT_ID} ORDER BY account_id`,
  )
  const merchants = runQuery('SELECT * FROM cred.merchant ORDER BY merchant_id')
  const bindings = runQuery(
    `SELECT * FROM prod.supplier_binding WHERE NOT (account_id = ${BINDING_ACCOUNT_ID} AND supplier_id = ${q(BINDING_SUPPLIER_ID)}) ORDER BY account_id`,
  )
  return {
    accountRows: accounts.length,
    accountSha256: sha256(accounts.join('\n')),
    merchantRows: merchants.length,
    merchantSha256: sha256(merchants.join('\n')),
    bindingRows: bindings.length,
    bindingSha256: sha256(bindings.join('\n')),
  }
}

const readState = () => ({
  accountTotal: Number(scalar('SELECT COUNT(*) FROM acc.account')),
  bindingTotal: Number(scalar('SELECT COUNT(*) FROM prod.supplier_binding')),
  merchantTotal: Number(scalar('SELECT COUNT(*) FROM cred.merchant')),
  account1005: Number(scalar(`SELECT COUNT(*) FROM acc.account WHERE account_id = ${ACCOUNT_ID}`)),
  binding1002: Number(
    scalar(
      `SELECT COUNT(*) FROM prod.supplier_binding WHERE account_id = ${BINDING_ACCOUNT_ID} AND supplier_id = ${q(BINDING_SUPPLIER_ID)} AND status = ${q(BINDING_STATUS)}`,
    ),
  ),
  binding1002Any: Number(scalar(`SELECT COUNT(*) FROM prod.supplier_binding WHERE account_id = ${BINDING_ACCOUNT_ID}`)),
})

const passwordColumnCount = () => {
  const rows = runQuery(
    "SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = 'acc' AND TABLE_NAME = 'account' AND COLUMN_NAME IN ('password', 'password_hash')",
  )
  return Number(rows[0])
}

const precheck = () => {
  if (passwordColumnCount() !== 0) {
    throw new Error('acc.account 出现 password/password_hash 列，账号模型已变化，请先复核本脚本')
  }
  console.log('[precond] 表结构检查：acc.account 无 password/password_hash 列（与 1002 行一致的账号模型，登录为手机号 + 人机验证，无明/密文口令可写）')

  const source = runQuery(
    `SELECT CONCAT_WS('|', role, real_name_status, wallet_status, IF(closed_at IS NULL, 'NULL', 'CLOSED'), LENGTH(real_name), LENGTH(id_no)) FROM acc.account WHERE account_id = ${SOURCE_ACCOUNT_ID}`,
  )
  if (source.length !== 1) throw new Error(`缺少源账号 ${SOURCE_ACCOUNT_ID}`)
  const [role, realNameStatus, walletStatus, closed, realNameLen, idNoLen] = source[0].split('|')
  if (role !== 'MERCHANT' || realNameStatus !== 'REALNAMED' || walletStatus !== 'ACTIVE' || closed !== 'NULL') {
    throw new Error(`源账号 ${SOURCE_ACCOUNT_ID} 状态不符合预期: ${source[0]}`)
  }
  if (Number(realNameLen) < 1 || Number(idNoLen) < 1) {
    throw new Error(`源账号 ${SOURCE_ACCOUNT_ID} 实名字段为空，无法复制`)
  }

  const any1002 = Number(scalar(`SELECT COUNT(*) FROM prod.supplier_binding WHERE account_id = ${BINDING_ACCOUNT_ID}`))
  const targetBinding = Number(
    scalar(
      `SELECT COUNT(*) FROM prod.supplier_binding WHERE account_id = ${BINDING_ACCOUNT_ID} AND supplier_id = ${q(BINDING_SUPPLIER_ID)} AND status = ${q(BINDING_STATUS)}`,
    ),
  )
  if (any1002 > 0 && targetBinding !== any1002) {
    throw new Error(`account_id=${BINDING_ACCOUNT_ID} 已有不同供应商/状态的绑定行，拒绝覆盖`)
  }
  const hashConflict = runQuery(
    `SELECT account_id FROM acc.account WHERE mobile_hash = ${q(mobileHash)} AND account_id <> ${ACCOUNT_ID}`,
  )
  if (hashConflict.length > 0) {
    throw new Error(`mobile_hash 与既有账号冲突: account_id=${hashConflict.join(',')}`)
  }

  const existing = runQuery(
    `SELECT CONCAT_WS('|', role, real_name_status, wallet_status, mobile_hash, IF(closed_at IS NULL, 'NULL', 'CLOSED'), IF(real_name = (SELECT real_name FROM acc.account WHERE account_id = ${SOURCE_ACCOUNT_ID}), 1, 0), IF(id_no = (SELECT id_no FROM acc.account WHERE account_id = ${SOURCE_ACCOUNT_ID}), 1, 0)) FROM acc.account WHERE account_id = ${ACCOUNT_ID}`,
  )
  if (existing.length > 0) {
    const [eRole, eRn, eWallet, eHash, eClosed, eNameSame, eIdSame] = existing[0].split('|')
    if (
      eRole !== 'MERCHANT' ||
      eRn !== 'REALNAMED' ||
      eWallet !== 'ACTIVE' ||
      eHash !== mobileHash ||
      eClosed !== 'NULL' ||
      eNameSame !== '1' ||
      eIdSame !== '1'
    ) {
      throw new Error(`账号 ${ACCOUNT_ID} 已存在但内容与预期不一致，拒绝覆盖: ${existing[0]}`)
    }
  }
}

const printState = (label, state) => {
  console.log(
    `[precond] ${label} acc.account=${state.accountTotal}（1005=${state.account1005}） ` +
      `prod.supplier_binding=${state.bindingTotal}（(1002,s_0001,ACTIVE)=${state.binding1002}，account 1002 任意绑定=${state.binding1002Any}） ` +
      `cred.merchant=${state.merchantTotal}`,
  )
}

const printProtected = (label, protectedRows) => {
  console.log(
    `[precond] ${label} 受保护行 acc.account(不含1005)=${protectedRows.accountRows} sha256=${protectedRows.accountSha256} ` +
      `cred.merchant=${protectedRows.merchantRows} sha256=${protectedRows.merchantSha256} ` +
      `supplier_binding(不含本次新增行)=${protectedRows.bindingRows} sha256=${protectedRows.bindingSha256}`,
  )
}

const assertUnchanged = (before, after) => {
  for (const key of ['accountRows', 'accountSha256', 'merchantRows', 'merchantSha256', 'bindingRows', 'bindingSha256']) {
    if (before[key] !== after[key]) throw new Error(`受保护行发生变化: ${key}: ${before[key]} -> ${after[key]}`)
  }
}

const main = () => {
  const args = process.argv.slice(2)
  const allowed = new Set(['--apply', '--verify', '--sql'])
  for (const arg of args) {
    if (!allowed.has(arg)) {
      console.error(`未知参数: ${arg}`)
      console.error('用法: node scripts/seed-merchant-item-chain-precond.mjs [--apply|--verify|--sql]')
      process.exit(2)
    }
  }
  if (args.length > 1) {
    console.error('一次只能指定一个模式')
    process.exit(2)
  }
  const mode = args.includes('--sql') ? 'sql' : args.includes('--verify') ? 'verify' : 'apply'
  if (mode === 'sql') {
    process.stdout.write(sql)
    return
  }

  console.log(`[precond] mode=${mode} 演示账号=${ACCOUNT_ID} 手机号=${MOBILE}（演示号段） 绑定=(${BINDING_ACCOUNT_ID},${BINDING_SUPPLIER_ID},${BINDING_STATUS})`)
  console.log('[precond] 说明：本脚本只新增 acc.account 1005 与 prod.supplier_binding (1002,s_0001,ACTIVE)，不改任何既有行；1005 为演示账号。')

  precheck()
  const before = readState()
  const protectedBefore = snapshotProtected()
  printState('执行前', before)
  printProtected('执行前', protectedBefore)

  let insertedAccount = 0
  let insertedBinding = 0
  if (mode === 'apply') {
    runSqlInput(sql)
    const after = readState()
    insertedAccount = after.account1005 - before.account1005
    insertedBinding = after.binding1002 - before.binding1002
    console.log(`[precond] 本次变更行数：acc.account 1005=${insertedAccount}，prod.supplier_binding (1002,s_0001,ACTIVE)=${insertedBinding}，合计=${insertedAccount + insertedBinding}`)
    printState('执行后', after)
  }

  const final = readState()
  const protectedAfter = snapshotProtected()
  if (final.account1005 !== 1) throw new Error('acc.account 1005 未落地')
  if (final.binding1002 !== 1) throw new Error('prod.supplier_binding (1002,s_0001,ACTIVE) 未落地')
  if (final.binding1002Any !== 1) throw new Error('account_id=1002 存在额外绑定行')
  assertUnchanged(protectedBefore, protectedAfter)
  printProtected('执行后', protectedAfter)
  if (mode === 'apply') {
    printState('执行后（终态）', final)
    console.log(`[precond] apply 通过：本次写入 ${insertedAccount + insertedBinding} 行；受保护行哈希前后一致。`)
  } else {
    console.log('[precond] verify 通过：目标两行存在，受保护行数量与哈希一致（verify 不写库）。')
  }
  console.log('[precond] 备注：本脚本未触碰鉴权、验证码、演示登录配置与业务代码；1005 为演示账号。')
}

try {
  main()
} catch (error) {
  console.error(`[precond] 失败：${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
}
