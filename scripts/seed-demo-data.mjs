#!/usr/bin/env node
/**
 * PRD 34（add-handover-package-and-perf-dashboard）· tasks 2.3
 * 演示环境幂等种子：ACC 三个可用测试号 + CRED 一店一档 + PROD 商品/秒杀所需演示数据。
 *
 * 覆盖范围（均为本地演示数据，禁止用于生产）：
 * - acc.account：1001/1002/1003 三个测试号（CONSUMER / MERCHANT / REGULATOR），均已实名、ACTIVE；
 * - cred.merchant：2001~2008 共 8 家 APPROVED 商户，2004 归属演示商户号 1002；
 * - cred.merchant_archive / cred.price_list：8 家商户均有档案与已发布价目表；
 * - cred.person / cred.credit_score：1001 对应从业人员档案与信用分，8 家商户均有信用分；
 * - cred.redblack：3 条可展示记录（红榜 2、黑榜 1）。
 * - prod.item / prod.sku：演示商品 item_9001（LISTED，供应商 s_0001）及 2 个规格
 *   （sku_97001 售罄、sku_97002 可售），供商品详情 / 下单主线取数；
 * - prod.seckill_activity / prod.seckill_sku：演示秒杀 act9001（长期有效）及 1 个秒杀规格，
 *   供首页「秒杀会场」入口形成可点击的下单路径（商品详情入口在商品列表交付前置灰，属前端口径；
 *   本次不改前端，也不伪造商品列表）。
 * 不写 trade 订单/托管/事件、delivery 配送单、acc 钱包流水、aicore OCR 任务与 ai_task 分片表：
 * 这些数据必须在 4.2 走查时由真实下单/支付/OCR 流程动态产生，不能用种子冒充。
 * 秒杀规格重跑时保留 sold / version（不重置已发生的试跑进度）；如需还原初始库存，应先清对应
 * 演示库的秒杀 Redis 键再重跑本脚本。
 * 不写 cred.commitment（未成年人承诺数据不在本单范围，前端对 null 已按“不展示”处理）。
 *
 * 幂等做法：
 * - 所有行使用固定主键/唯一键，`INSERT ... ON DUPLICATE KEY UPDATE`；
 * - 密文用确定性 IV（按字段标签派生），重复执行后行内容也保持一致；
 * - 执行前核对表是否存在、主键/唯一键是否与其他数据冲突；执行后在事务内核对阈值；
 * - 单次执行全部 DML 在同一事务中，失败回滚。
 *
 * 用法（密码只经环境变量传入，不写进仓库/命令行）：
 *   MYSQL_PWD=... node scripts/seed-demo-data.mjs --apply
 *   MYSQL_PWD=... node scripts/seed-demo-data.mjs --verify
 *   node scripts/seed-demo-data.mjs --sql > seed.sql   # 只输出 SQL，不连库
 * 环境变量：MYSQL_CONTAINER（默认 minsheng-mysql）、MYSQL_USER（默认 root）、MYSQL_PWD。
 *
 * 容器模式（8.3b 容器包复走；不把任何密钥写进仓库、脚本、命令行参数或输出）：
 *   MYSQL_CONTAINER=<容器库容器名> CRED_CONTAINER=<容器 cred 容器名> MYSQL_PWD=... node scripts/seed-demo-data.mjs --apply
 *   - CRED_CONTAINER 非空时，运行期通过 docker exec 从该容器读取 CRED_CRYPTO_KEY / CRED_HMAC_KEY，
 *     仅在 Node 进程内存中使用，不打印、不写文件；CRED 密文与牌照指纹改用容器同源密钥
 *     （密文仍为 k1:base64(iv):base64(ct+tag)，牌照指纹为真实 HMAC-SHA256），消除宿主/容器密钥不一致的 500。
 *   - 未设置 CRED_CONTAINER 时完全保持原有宿主测试密钥行为（ACC/CRED 均用本地 TEST_KEY，`--sql` 用法不变）。
 *
 * 测试号沿用仓库既有演示号段口径（1380000xxxx，ACC test-plan / PC mock 同源），
 * 均为明显演示号码；姓名、证件号、商户名、证照号全部为“演示/DEMO”前缀的构造数据。
 */

import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'

const SEED_TS = '2026-12-17 00:00:00.000'
const MYSQL_CONTAINER = process.env.MYSQL_CONTAINER ?? 'minsheng-mysql'
const MYSQL_USER = process.env.MYSQL_USER ?? 'root'
const CRED_CONTAINER = (process.env.CRED_CONTAINER ?? '').trim()

/** 与本地 ACC/CRED 联调密钥一致：32 字节 0x01..0x20；仅限本地测试数据。 */
const TEST_KEY = Buffer.from(Array.from({ length: 32 }, (_, i) => i + 1))
const ACC_FINGERPRINT_SECRET = 'acc-fingerprint-test-secret'
const CRED_CIPHER_KEY_ID = 'k1'
const DEMO_MOBILE_PREFIX = '1380000'

/**
 * 仅容器模式使用：从运行中的 cred 容器环境读取密钥。
 * 错误信息只包含变量名与退出码，不包含任何密钥值；返回值只在当前 Node 进程内存中保存。
 */
const readCredContainerKey = (name) => {
  const result = spawnSync('docker', ['exec', CRED_CONTAINER, 'sh', '-c', `printf %s "$${name}"`], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024,
    windowsHide: true,
  })
  if (result.error) throw new Error(`无法通过 docker exec 读取 ${name}：${result.error.message}`)
  if (result.status !== 0 || !result.stdout) {
    throw new Error(`无法从 CRED_CONTAINER 读取 ${name}（exit=${result.status}）`)
  }
  const decoded = Buffer.from(result.stdout, 'base64')
  if (decoded.length !== 32) throw new Error(`${name} 解码后长度不符合要求（期望 32 字节）`)
  return decoded
}

const CRED_AES_KEY = CRED_CONTAINER ? readCredContainerKey('CRED_CRYPTO_KEY') : TEST_KEY
const CRED_HMAC_KEY = CRED_CONTAINER ? readCredContainerKey('CRED_HMAC_KEY') : null

const gcmEncrypt = (key, domain, label, plain) => {
  const iv = crypto.createHash('sha256').update(`${domain}:demo-seed:v1:${label}`).digest().subarray(0, 12)
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv)
  const ciphertext = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final(), cipher.getAuthTag()])
  return { iv: iv.toString('base64'), ciphertext: ciphertext.toString('base64') }
}

/** ACC 密文：base64(iv):base64(ciphertext+tag)，与 AesGcmCipher 一致。 */
const encryptAcc = (label, plain) => {
  const { iv, ciphertext } = gcmEncrypt(TEST_KEY, 'acc', label, plain)
  return `${iv}:${ciphertext}`
}

/** CRED 密文：k1:base64(iv):base64(ciphertext+tag)，与 AesGcmCipher 一致。 */
const encryptCred = (label, plain) => {
  const { iv, ciphertext } = gcmEncrypt(CRED_AES_KEY, 'cred', label, plain)
  return `${CRED_CIPHER_KEY_ID}:${iv}:${ciphertext}`
}

/** 容器模式下用容器 CRED_HMAC_KEY 生成真实牌照指纹；宿主默认模式维持原种子占位值不变。 */
const licenseNoHashFor = (merchantId, licenseNo) =>
  CRED_HMAC_KEY
    ? crypto.createHmac('sha256', CRED_HMAC_KEY).update(licenseNo).digest('hex')
    : `seed-hash-merchant-${merchantId}`

const mobileHash = (mobile) =>
  crypto.createHmac('sha256', ACC_FINGERPRINT_SECRET).update(mobile).digest('hex')

/** SQL 字符串字面量：单引号双写、反斜杠转义，配合 utf8mb4 连接使用。 */
const q = (value) => `'${String(value).replace(/\\/g, '\\\\').replace(/'/g, "''")}'`
const qJson = (value) => q(JSON.stringify(value))

const accounts = [
  {
    accountId: 1001,
    mobile: '13800001111',
    role: 'CONSUMER',
    realName: '演示用户·消费端',
    idNo: 'DEMO-ID-0001',
  },
  {
    accountId: 1002,
    mobile: '13800002222',
    role: 'MERCHANT',
    realName: '演示用户·商户端',
    idNo: 'DEMO-ID-0002',
  },
  {
    accountId: 1003,
    mobile: '13800003333',
    role: 'REGULATOR',
    realName: '演示用户·监管端',
    idNo: 'DEMO-ID-0003',
  },
].map((account) => ({ ...account, mobileHash: mobileHash(account.mobile) }))

const priceItemsByCategory = {
  餐饮: [
    { name: '演示招牌牛肉面', spec: '大碗', unit: '份', price: '28.00' },
    { name: '演示番茄鸡蛋面', spec: '小碗', unit: '份', price: '18.00' },
    { name: '演示凉拌黄瓜', spec: '常规', unit: '份', price: '12.00' },
  ],
  零售: [
    { name: '演示装饮用矿泉水', spec: '550ml', unit: '瓶', price: '2.00' },
    { name: '演示抽纸', spec: '3层*100抽', unit: '包', price: '6.50' },
    { name: '演示东北大米', spec: '5kg', unit: '袋', price: '39.90' },
  ],
  生活服务: [
    { name: '演示基础理发', spec: '普通剪发', unit: '次', price: '35.00' },
    { name: '演示洗吹造型', spec: '标准', unit: '次', price: '20.00' },
    { name: '演示修眉', spec: '单次', unit: '次', price: '15.00' },
  ],
}

const merchants = [
  { merchantId: 2001, accountId: 2002, name: '演示·安康面馆', category: '餐饮', score: 92.5 },
  { merchantId: 2002, accountId: 2003, name: '演示·邻里便利店', category: '零售', score: 88.0 },
  { merchantId: 2003, accountId: 2004, name: '演示·清爽理发店', category: '生活服务', score: 76.0 },
  { merchantId: 2004, accountId: 1002, name: '演示·明厨小馆', category: '餐饮', score: 90.5 },
  { merchantId: 2005, accountId: 2101, name: '演示·惠民生鲜', category: '零售', score: 86.0 },
  { merchantId: 2006, accountId: 2102, name: '演示·便民维修', category: '生活服务', score: 82.0 },
  { merchantId: 2007, accountId: 2103, name: '演示·诚信粮油', category: '零售', score: 94.0 },
  { merchantId: 2008, accountId: 2104, name: '演示·康养推拿', category: '生活服务', score: 79.5 },
].map((merchant, index) => {
  const seq = String(index + 1).padStart(2, '0')
  const licenseNo = `DEMO-LIC-2026-${merchant.merchantId}`
  return {
    ...merchant,
    licenseNo,
    licenseNoHash: licenseNoHashFor(merchant.merchantId, licenseNo),
    // cred.merchant.legal_person 为 varchar(64)，密文格式占 20 字符前缀 + base64 填充，
    // 明文 UTF-8 长度必须 ≤17 字节；这里用 11 字节的“演示人NN”避免 1406。
    legalPerson: `演示人${seq}`,
    scope: `演示经营范围：${merchant.category}服务（本地演示数据）`,
    contact: `演示联系方式${seq}`,
    priceListId: 4000 + index + 1,
    complaintRate: index % 3 === 0 ? 0.5 : 0.2,
    reviewRate: index % 3 === 0 ? 0.98 : 0.95,
    items: priceItemsByCategory[merchant.category],
  }
})

const redblackRows = [
  {
    redblackId: 5001,
    subjectType: 'MERCHANT',
    subjectId: 2001,
    name: '演示·安康面馆',
    listType: 'RED',
    score: 92.5,
    reason: '演示数据：连续检查合格',
    category: '餐饮',
  },
  {
    redblackId: 5002,
    subjectType: 'MERCHANT',
    subjectId: 2003,
    name: '演示·清爽理发店',
    listType: 'BLACK',
    score: 76.0,
    reason: '演示数据：检查不合格，整改中',
    category: '生活服务',
  },
  {
    redblackId: 5003,
    subjectType: 'MERCHANT',
    subjectId: 2007,
    name: '演示·诚信粮油',
    listType: 'RED',
    score: 94.0,
    reason: '演示数据：连续检查合格',
    category: '零售',
  },
]

const personRow = {
  personId: 3001,
  accountId: 1001,
  // cred.person.name 为 varchar(64)，明文 UTF-8 长度必须 ≤17 字节。
  name: '演示用户',
  idNo: 'DEMO-ID-0001',
  occupation: '消费者',
}

/**
 * 商品/秒杀演示数据：固定主键，供 4.2「下单」主线走查。
 * - item_9001 / sku_97001、sku_97002 沿用仓库既有商品详情样本号段；商品名统一带「演示·」前缀；
 * - 供应商 s_0001 已在迁移种子中存在 ACTIVE 的 supplier_binding（账户 100001），本脚本只校验不新建；
 * - 秒杀活动长期有效，便于任意演示日期从首页「秒杀会场」进入并下单。
 */
const productItems = [
  {
    itemId: 9001,
    supplierId: 's_0001',
    category: '零售',
    batchId: 'DEMO-BATCH-0001',
    name: '演示·有机小米',
    spec: '50kg/袋',
    price: '12.80',
    unit: '袋',
  },
]

const productSkus = [
  { skuId: 97001, itemId: 9001, spec: '10kg/袋', price: '12.80', stock: 0 },
  { skuId: 97002, itemId: 9001, spec: '50kg/袋', price: '15.00', stock: 120 },
]

const seckillActivity = {
  activityId: 'act9001',
  itemId: 'item_9001',
  seckillPrice: '9.90',
  purchaseLimit: 2,
  startAt: '2026-01-01 00:00:00.000',
  endAt: '2099-12-31 23:59:59.000',
}

const seckillSkus = [
  { seckillSkuId: 97003, activityId: 'act9001', spec: '50kg/袋', stock: 20, sold: 0 },
]

/** 执行前静态校验：生成的数据本身满足演示口径与数量要求。 */
const assertSeedData = () => {
  if (accounts.length < 3) throw new Error('可用测试号少于 3 个')
  if (new Set(accounts.map((a) => a.accountId)).size !== accounts.length) throw new Error('测试号 accountId 重复')
  if (new Set(accounts.map((a) => a.mobileHash)).size !== accounts.length) throw new Error('测试号 mobileHash 重复')
  if (!accounts.some((a) => a.role === 'CONSUMER')) throw new Error('缺少 CONSUMER 测试号')
  if (!accounts.some((a) => a.role === 'MERCHANT')) throw new Error('缺少 MERCHANT 测试号')
  if (!accounts.some((a) => a.role === 'REGULATOR')) throw new Error('缺少 REGULATOR 测试号')
  for (const account of accounts) {
    if (!/^1[3-9]\d{9}$/.test(account.mobile)) throw new Error(`测试号格式非法: ${account.accountId}`)
    if (!account.mobile.startsWith(DEMO_MOBILE_PREFIX)) throw new Error(`测试号不在演示号段: ${account.accountId}`)
    if (!account.realName.startsWith('演示')) throw new Error(`账号姓名缺少演示前缀: ${account.accountId}`)
    if (!account.idNo.startsWith('DEMO-ID-')) throw new Error(`账号证件号缺少演示前缀: ${account.accountId}`)
  }
  if (merchants.length < 8) throw new Error('merchant 数据少于 8 条')
  if (new Set(merchants.map((m) => m.merchantId)).size !== merchants.length) throw new Error('merchantId 重复')
  if (new Set(merchants.map((m) => m.accountId)).size !== merchants.length) throw new Error('商户归属 accountId 重复')
  if (new Set(merchants.map((m) => m.licenseNoHash)).size !== merchants.length) throw new Error('licenseNoHash 重复')
  for (const merchant of merchants) {
    if (!merchant.name.startsWith('演示·')) throw new Error(`商户名缺少演示前缀: ${merchant.merchantId}`)
    if (!merchant.licenseNo.startsWith('DEMO-LIC-')) throw new Error(`证照号缺少演示前缀: ${merchant.merchantId}`)
    if (!merchant.legalPerson.startsWith('演示')) throw new Error(`负责人缺少演示前缀: ${merchant.merchantId}`)
    if (Buffer.byteLength(merchant.legalPerson, 'utf8') > 17) {
      throw new Error(`负责人明文超出 cred.merchant.legal_person 密文列上限: ${merchant.merchantId}`)
    }
  }
  if (Buffer.byteLength(personRow.name, 'utf8') > 17) {
    throw new Error('从业人员姓名明文超出 cred.person.name 密文列上限')
  }
  if (!merchants.some((m) => m.accountId === 1002)) throw new Error('演示商户号未绑定商户')
  if (merchants.filter((m) => Array.isArray(m.items) && m.items.length > 0).length < 1) {
    throw new Error('没有带价目表的商户')
  }
  if (redblackRows.length < 1) throw new Error('红黑榜少于 1 条')
  if (!redblackRows.some((r) => r.listType === 'RED') || !redblackRows.some((r) => r.listType === 'BLACK')) {
    throw new Error('红黑榜缺少红榜或黑榜样本')
  }
  if (productItems.length < 1) throw new Error('商品数据少于 1 条')
  if (new Set(productItems.map((item) => item.itemId)).size !== productItems.length) throw new Error('itemId 重复')
  const itemById = new Map(productItems.map((item) => [item.itemId, item]))
  for (const item of productItems) {
    if (!item.name.startsWith('演示·')) throw new Error(`商品名缺少演示前缀: ${item.itemId}`)
    if (!/^\d+(\.\d{2})?$/.test(item.price)) throw new Error(`商品价格格式非法: ${item.itemId}`)
    if (!/^s_\w+$/.test(item.supplierId)) throw new Error(`商品供应商号形态非法: ${item.itemId}`)
  }
  if (productSkus.length < 1) throw new Error('SKU 数据少于 1 条')
  if (new Set(productSkus.map((sku) => sku.skuId)).size !== productSkus.length) throw new Error('skuId 重复')
  if (new Set(productSkus.map((sku) => `${sku.itemId}:${sku.spec}`)).size !== productSkus.length) {
    throw new Error('(itemId, spec) 重复')
  }
  for (const sku of productSkus) {
    if (!itemById.has(sku.itemId)) throw new Error(`SKU 引用了不存在的商品: ${sku.skuId}`)
    if (!/^\d+(\.\d{2})?$/.test(sku.price)) throw new Error(`SKU 价格格式非法: ${sku.skuId}`)
    if (!Number.isInteger(sku.stock) || sku.stock < 0) throw new Error(`SKU 库存非法: ${sku.skuId}`)
  }
  if (!productSkus.some((sku) => sku.stock > 0)) throw new Error('没有可售 SKU（stock > 0）')
  if (!itemById.has(Number(seckillActivity.itemId.replace(/^item_/, '')))) {
    throw new Error('秒杀活动引用了不存在的商品')
  }
  if (!Number.isInteger(seckillActivity.purchaseLimit) || seckillActivity.purchaseLimit < 1) {
    throw new Error('秒杀限购数非法')
  }
  if (!/^\d+(\.\d{2})?$/.test(seckillActivity.seckillPrice)) throw new Error('秒杀价格格式非法')
  if (!(Date.parse(seckillActivity.startAt) < Date.parse(seckillActivity.endAt))) {
    throw new Error('秒杀活动时间窗口非法')
  }
  if (seckillSkus.length < 1) throw new Error('秒杀规格少于 1 条')
  if (new Set(seckillSkus.map((sku) => sku.seckillSkuId)).size !== seckillSkus.length) {
    throw new Error('seckillSkuId 重复')
  }
  if (new Set(seckillSkus.map((sku) => `${sku.activityId}:${sku.spec}`)).size !== seckillSkus.length) {
    throw new Error('(activityId, spec) 重复')
  }
  for (const sku of seckillSkus) {
    if (sku.activityId !== seckillActivity.activityId) throw new Error(`秒杀规格引用了不存在的活动: ${sku.seckillSkuId}`)
    if (!Number.isInteger(sku.stock) || sku.stock < 0) throw new Error(`秒杀库存非法: ${sku.seckillSkuId}`)
    if (!Number.isInteger(sku.sold) || sku.sold < 0) throw new Error(`秒杀已售数非法: ${sku.seckillSkuId}`)
  }
  if (!seckillSkus.some((sku) => sku.stock > 0)) throw new Error('没有可售秒杀规格')
}

const buildSql = () => {
  assertSeedData()
  const lines = [
    '-- PRD 34 / add-handover-package-and-perf-dashboard · 演示环境种子（幂等）',
    '-- 仅用于本地/演示包；不用于生产。全部为演示构造数据，手机号在演示号段，姓名/证件号/商户名带演示前缀。',
    '-- 执行前断言与执行后校验由 scripts/seed-demo-data.mjs 完成；本文件只包含幂等 DML。',
    'SET NAMES utf8mb4;',
    'START TRANSACTION;',
    '',
    '-- 1) ACC 三个可用测试号（已实名、钱包 ACTIVE、未注销）',
    'INSERT INTO acc.account (account_id, mobile, role, real_name_status, wallet_status, real_name, id_no, mobile_hash, created_at)',
    'VALUES',
    ...accounts.map((account, index) => {
      const values = [
        account.accountId,
        q(encryptAcc(`account.${account.accountId}.mobile`, account.mobile)),
        q(account.role),
        q('REALNAMED'),
        q('ACTIVE'),
        q(encryptAcc(`account.${account.accountId}.real_name`, account.realName)),
        q(encryptAcc(`account.${account.accountId}.id_no`, account.idNo)),
        q(account.mobileHash),
        q(SEED_TS),
      ].join(', ')
      return `  (${values})${index === accounts.length - 1 ? '' : ','}`
    }),
    'ON DUPLICATE KEY UPDATE mobile = VALUES(mobile), role = VALUES(role), real_name_status = VALUES(real_name_status),',
    "  wallet_status = 'ACTIVE', real_name = VALUES(real_name), id_no = VALUES(id_no),",
    '  mobile_hash = VALUES(mobile_hash), closed_at = NULL, close_reason = NULL;',
    '',
    '-- 2) CRED 商户主数据（8 家 APPROVED；2004 归属演示商户号 1002）',
    'INSERT INTO cred.merchant (merchant_id, account_id, name, category, license_no, license_no_hash, legal_person, scope, contact, audit_status, created_at, updated_at)',
    'VALUES',
    ...merchants.map((merchant, index) => {
      const values = [
        merchant.merchantId,
        merchant.accountId,
        q(encryptCred(`merchant.${merchant.merchantId}.name`, merchant.name)),
        q(merchant.category),
        q(encryptCred(`merchant.${merchant.merchantId}.license_no`, merchant.licenseNo)),
        q(merchant.licenseNoHash),
        q(encryptCred(`merchant.${merchant.merchantId}.legal_person`, merchant.legalPerson)),
        q(encryptCred(`merchant.${merchant.merchantId}.scope`, merchant.scope)),
        q(encryptCred(`merchant.${merchant.merchantId}.contact`, merchant.contact)),
        q('APPROVED'),
        q(SEED_TS),
        q(SEED_TS),
      ].join(', ')
      return `  (${values})${index === merchants.length - 1 ? '' : ','}`
    }),
    'ON DUPLICATE KEY UPDATE account_id = VALUES(account_id), name = VALUES(name), category = VALUES(category),',
    '  license_no = VALUES(license_no), license_no_hash = VALUES(license_no_hash), legal_person = VALUES(legal_person),',
    '  scope = VALUES(scope), contact = VALUES(contact), audit_status = VALUES(audit_status), updated_at = VALUES(updated_at);',
    '',
    '-- 3) 一店一档（每家商户均有档案；license_json 为已脱敏演示快照）',
    'INSERT INTO cred.merchant_archive (merchant_id, name, category, license_json, punishments, inspections, complaint_rate, review_rate, credit_score, anomaly_tags, price_version, updated_at)',
    'VALUES',
    ...merchants.map((merchant, index) => {
      const values = [
        merchant.merchantId,
        q(merchant.name),
        q(merchant.category),
        qJson({ licenseNo: `DEMO-LIC-2026-****`, validTo: '2028-12-31' }),
        qJson(['演示数据：无行政处罚记录']),
        qJson(['演示数据：2026 年季度检查合格']),
        merchant.complaintRate.toFixed(2),
        merchant.reviewRate.toFixed(2),
        merchant.score.toFixed(2),
        qJson(['演示数据：暂无异常']),
        1,
        q(SEED_TS),
      ].join(', ')
      return `  (${values})${index === merchants.length - 1 ? '' : ','}`
    }),
    'ON DUPLICATE KEY UPDATE name = VALUES(name), category = VALUES(category), license_json = VALUES(license_json),',
    '  punishments = VALUES(punishments), inspections = VALUES(inspections), complaint_rate = VALUES(complaint_rate),',
    '  review_rate = VALUES(review_rate), credit_score = VALUES(credit_score), anomaly_tags = VALUES(anomaly_tags),',
    '  price_version = VALUES(price_version), updated_at = VALUES(updated_at);',
    '',
    '-- 4) 价目表（8 家商户各 1 个 PUBLISHED 版本，version=1）',
    'INSERT INTO cred.price_list (price_list_id, merchant_id, version, items, status, updated_by, created_at, updated_at)',
    'VALUES',
    ...merchants.map((merchant, index) => {
      const values = [
        merchant.priceListId,
        merchant.merchantId,
        1,
        qJson(merchant.items),
        q('PUBLISHED'),
        merchant.accountId,
        q(SEED_TS),
        q(SEED_TS),
      ].join(', ')
      return `  (${values})${index === merchants.length - 1 ? '' : ','}`
    }),
    'ON DUPLICATE KEY UPDATE merchant_id = VALUES(merchant_id), version = VALUES(version), items = VALUES(items),',
    '  status = VALUES(status), updated_by = VALUES(updated_by), updated_at = VALUES(updated_at);',
    '',
    '-- 5) 我的档案：消费端演示账号对应从业人员档案',
    'INSERT INTO cred.person (person_id, account_id, name, id_no, occupation, audit_status, created_at, updated_at)',
    'VALUES',
    `  (${personRow.personId}, ${personRow.accountId}, ${q(encryptCred('person.3001.name', personRow.name))}, ${q(encryptCred('person.3001.id_no', personRow.idNo))}, ${q(personRow.occupation)}, ${q('APPROVED')}, ${q(SEED_TS)}, ${q(SEED_TS)})`,
    'ON DUPLICATE KEY UPDATE account_id = VALUES(account_id), name = VALUES(name), id_no = VALUES(id_no),',
    '  occupation = VALUES(occupation), audit_status = VALUES(audit_status), updated_at = VALUES(updated_at);',
    '',
    '-- 6) 信用分：8 家商户 + 消费端从业人员',
    'INSERT INTO cred.credit_score (subject_type, subject_id, score, dims, deductions, trusted, version, updated_source, updated_at)',
    'VALUES',
    ...merchants.map((merchant) => {
      const dims = [
        { name: '基础合规', weight: 0.6, score: Math.min(100, merchant.score + 2) },
        { name: '经营行为', weight: 0.4, score: merchant.score },
      ]
      const deductions =
        merchant.score < 80
          ? [{ reason: '演示数据：一次检查不合格', points: 4.0, at: '2026-11-01T10:00:00Z', appealable: true }]
          : []
      const values = [
        q('MERCHANT'),
        merchant.merchantId,
        merchant.score.toFixed(2),
        qJson(dims),
        qJson(deductions),
        merchant.score >= 80 ? 1 : 0,
        1,
        q('SEED'),
        q(SEED_TS),
      ].join(', ')
      // 其后还有 PERSON 一行，所以每个商户行都要带逗号。
      return `  (${values}),`
    }),
    `  (${[q('PERSON'), personRow.personId, '85.00', qJson([{ name: '基础合规', weight: 0.6, score: 88 }, { name: '经营行为', weight: 0.4, score: 80.5 }]), qJson([{ reason: '演示数据：一次超时未履约', points: 3.0, at: '2026-11-20T10:00:00Z', appealable: true }]), 1, 1, q('SEED'), q(SEED_TS)].join(', ')})`,
    'ON DUPLICATE KEY UPDATE score = VALUES(score), dims = VALUES(dims), deductions = VALUES(deductions),',
    '  trusted = VALUES(trusted), version = VALUES(version), updated_source = VALUES(updated_source), updated_at = VALUES(updated_at);',
    '',
    '-- 7) 红黑榜（红榜 2 条、黑榜 1 条，均可展示）',
    'INSERT INTO cred.redblack (redblack_id, subject_type, subject_id, name, list_type, score, reason, category, effective_at, updated_at)',
    'VALUES',
    ...redblackRows.map((row, index) => {
      const values = [
        row.redblackId,
        q(row.subjectType),
        row.subjectId,
        q(row.name),
        q(row.listType),
        row.score.toFixed(2),
        q(row.reason),
        q(row.category),
        q(SEED_TS),
        q(SEED_TS),
      ].join(', ')
      return `  (${values})${index === redblackRows.length - 1 ? '' : ','}`
    }),
    'ON DUPLICATE KEY UPDATE subject_type = VALUES(subject_type), subject_id = VALUES(subject_id), name = VALUES(name),',
    '  list_type = VALUES(list_type), score = VALUES(score), reason = VALUES(reason), category = VALUES(category),',
    '  effective_at = VALUES(effective_at), updated_at = VALUES(updated_at);',
    '',
    '-- 8) PROD 演示商品（LISTED，供应商 s_0001 的 ACTIVE 绑定由迁移种子提供）',
    'INSERT INTO prod.item (item_id, supplier_id, category, batch_id, name, spec, price, unit, image_keys, report_keys, status, reviewed_at, reviewed_by, created_at, updated_at)',
    'VALUES',
    ...productItems.map((item, index) => {
      const values = [
        item.itemId,
        q(item.supplierId),
        q(item.category),
        q(item.batchId),
        q(item.name),
        q(item.spec),
        item.price,
        q(item.unit),
        qJson([]),
        qJson([]),
        q('LISTED'),
        q(SEED_TS),
        q('seed-demo-data'),
        q(SEED_TS),
        q(SEED_TS),
      ].join(', ')
      return `  (${values})${index === productItems.length - 1 ? '' : ','}`
    }),
    "ON DUPLICATE KEY UPDATE supplier_id = VALUES(supplier_id), category = VALUES(category), batch_id = VALUES(batch_id),",
    '  name = VALUES(name), spec = VALUES(spec), price = VALUES(price), unit = VALUES(unit), image_keys = VALUES(image_keys),',
    "  report_keys = VALUES(report_keys), status = 'LISTED', reviewed_at = VALUES(reviewed_at), reviewed_by = VALUES(reviewed_by),",
    '  delisted_at = NULL, delist_reason = NULL, updated_at = VALUES(updated_at);',
    '',
    '-- 9) PROD 演示商品规格（一个售罄、一个可售；库存/价格为演示值）',
    'INSERT INTO prod.sku (sku_id, item_id, spec, price, stock, version, created_at, updated_at)',
    'VALUES',
    ...productSkus.map((sku, index) => {
      const values = [
        sku.skuId,
        sku.itemId,
        q(sku.spec),
        sku.price,
        sku.stock,
        0,
        q(SEED_TS),
        q(SEED_TS),
      ].join(', ')
      return `  (${values})${index === productSkus.length - 1 ? '' : ','}`
    }),
    'ON DUPLICATE KEY UPDATE item_id = VALUES(item_id), spec = VALUES(spec), price = VALUES(price), stock = VALUES(stock),',
    '  updated_at = VALUES(updated_at);',
    '',
    '-- 10) PROD 演示秒杀活动（存储 status=ONGOING，实际状态由服务按时间窗派生；长期有效）',
    'INSERT INTO prod.seckill_activity (activity_id, item_id, seckill_price, purchase_limit, status, start_at, end_at, created_at, updated_at)',
    'VALUES',
    `  (${[
      q(seckillActivity.activityId),
      q(seckillActivity.itemId),
      seckillActivity.seckillPrice,
      seckillActivity.purchaseLimit,
      q('ONGOING'),
      q(seckillActivity.startAt),
      q(seckillActivity.endAt),
      q(SEED_TS),
      q(SEED_TS),
    ].join(', ')})`,
    "ON DUPLICATE KEY UPDATE item_id = VALUES(item_id), seckill_price = VALUES(seckill_price), purchase_limit = VALUES(purchase_limit),",
    "  status = 'ONGOING', start_at = VALUES(start_at), end_at = VALUES(end_at), updated_at = VALUES(updated_at);",
    '',
    '-- 11) PROD 演示秒杀规格（重跑保留 sold / version，避免重置已发生的试跑进度）',
    'INSERT INTO prod.seckill_sku (seckill_sku_id, activity_id, spec, stock, sold, version, created_at, updated_at)',
    'VALUES',
    ...seckillSkus.map((sku, index) => {
      const values = [
        sku.seckillSkuId,
        q(sku.activityId),
        q(sku.spec),
        sku.stock,
        sku.sold,
        0,
        q(SEED_TS),
        q(SEED_TS),
      ].join(', ')
      return `  (${values})${index === seckillSkus.length - 1 ? '' : ','}`
    }),
    'ON DUPLICATE KEY UPDATE activity_id = VALUES(activity_id), spec = VALUES(spec), stock = VALUES(stock),',
    '  updated_at = VALUES(updated_at);',
    '',
    'COMMIT;',
    '',
  ]
  return lines.join('\n')
}

const sql = buildSql()

/** 静态防泄露断言：SQL 中不得出现演示号码明文，所有测试号只以指纹/密文出现。 */
for (const account of accounts) {
  if (sql.includes(account.mobile)) throw new Error(`SQL 中出现明文测试号: ${account.accountId}`)
}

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

const accIds = accounts.map((a) => a.accountId)
const accHashes = accounts.map((a) => a.mobileHash)
const accHashList = accHashes.map(q).join(', ')
const merchantIds = merchants.map((m) => m.merchantId)
const merchantAccountList = merchants.map((m) => m.accountId).join(', ')
const merchantLicenseHashes = merchants.map((m) => m.licenseNoHash)
const productItemIds = productItems.map((item) => item.itemId)
const productItemIdList = productItemIds.join(',')
const productItemById = new Map(productItems.map((item) => [String(item.itemId), item]))
const productSkuIds = productSkus.map((sku) => sku.skuId)
const seckillActivityIds = [seckillActivity.activityId]
const seckillSkuIds = seckillSkus.map((sku) => sku.seckillSkuId)
const productSpecList = productSkus.map((sku) => q(sku.spec)).join(', ')
const seckillSpecList = seckillSkus.map((sku) => q(sku.spec)).join(', ')

const precheck = () => {
  const requiredTables = [
    'acc.account',
    'cred.merchant',
    'cred.merchant_archive',
    'cred.price_list',
    'cred.person',
    'cred.credit_score',
    'cred.redblack',
    'prod.supplier_binding',
    'prod.item',
    'prod.sku',
    'prod.seckill_activity',
    'prod.seckill_sku',
  ]
  const present = runQuery(
    "SELECT CONCAT(table_schema,'.',table_name) FROM information_schema.tables WHERE " +
      "(table_schema='acc' AND table_name='account') OR " +
      "(table_schema='cred' AND table_name IN ('merchant','merchant_archive','price_list','person','credit_score','redblack')) OR " +
      "(table_schema='prod' AND table_name IN ('supplier_binding','item','sku','seckill_activity','seckill_sku'))",
  )
  const missing = requiredTables.filter((t) => !present.includes(t))
  if (missing.length > 0) throw new Error(`缺少表（请先完成迁移）: ${missing.join(', ')}`)

  const accountConflicts = runQuery(
    `SELECT CONCAT(account_id, ':', COALESCE(mobile_hash, 'NULL')) FROM acc.account ` +
      `WHERE (account_id IN (${accIds.join(',')}) AND mobile_hash NOT IN (${accHashList})) ` +
      `OR (mobile_hash IN (${accHashList}) AND account_id NOT IN (${accIds.join(',')}))`,
  )
  if (accountConflicts.length > 0) {
    throw new Error(`测试号数据冲突（account_id 与 mobile_hash 已被其他行占用）: ${accountConflicts.join('; ')}`)
  }

  const existingMerchants = runQuery(
    `SELECT CONCAT(merchant_id, ':', account_id) FROM cred.merchant WHERE merchant_id IN (${merchantIds.join(',')})`,
  )
  const merchantAccountById = new Map(merchants.map((m) => [String(m.merchantId), String(m.accountId)]))
  for (const row of existingMerchants) {
    const [id, accountId] = row.split(':')
    if (merchantAccountById.get(id) !== accountId) {
      throw new Error(`商户 ${id} 已归属账户 ${accountId}，与本种子 ${merchantAccountById.get(id)} 冲突`)
    }
  }
  const foreignAccountUse = runQuery(
    `SELECT CONCAT(merchant_id, ':', account_id) FROM cred.merchant ` +
      `WHERE account_id IN (${merchantAccountList}) AND merchant_id NOT IN (${merchantIds.join(',')})`,
  )
  if (foreignAccountUse.length > 0) {
    throw new Error(`商户归属 account_id 已被其他商户占用: ${foreignAccountUse.join('; ')}`)
  }
  const foreignLicenseUse = runQuery(
    `SELECT merchant_id FROM cred.merchant WHERE license_no_hash IN (${merchantLicenseHashes.map(q).join(',')}) ` +
      `AND merchant_id NOT IN (${merchantIds.join(',')})`,
  )
  if (foreignLicenseUse.length > 0) {
    throw new Error(`license_no_hash 已被其他商户占用: ${foreignLicenseUse.join(', ')}`)
  }

  const priceListConflicts = runQuery(
    `SELECT CONCAT(price_list_id, ':', merchant_id, ':', version) FROM cred.price_list ` +
      `WHERE (price_list_id IN (${merchants.map((m) => m.priceListId).join(',')}) ` +
      `AND CONCAT(merchant_id, ':', version) NOT IN (${merchants.map((m) => q(`${m.merchantId}:1`)).join(',')})) ` +
      `OR (merchant_id IN (${merchantIds.join(',')}) AND version = 1 ` +
      `AND price_list_id NOT IN (${merchants.map((m) => m.priceListId).join(',')}))`,
  )
  if (priceListConflicts.length > 0) {
    throw new Error(`价目表主键/唯一键冲突: ${priceListConflicts.join('; ')}`)
  }

  const personConflicts = runQuery(
    `SELECT CONCAT(person_id, ':', account_id) FROM cred.person WHERE person_id = ${personRow.personId} OR account_id = ${personRow.accountId}`,
  )
  for (const row of personConflicts) {
    const [personId, accountId] = row.split(':')
    if (personId !== String(personRow.personId) || accountId !== String(personRow.accountId)) {
      throw new Error(`从业人员档案主键/唯一键冲突: ${row}`)
    }
  }

  const redblackConflicts = runQuery(
    `SELECT CONCAT(redblack_id, ':', subject_type, ':', subject_id) FROM cred.redblack ` +
      `WHERE (redblack_id IN (${redblackRows.map((r) => r.redblackId).join(',')}) ` +
      `AND CONCAT(subject_type, ':', subject_id) NOT IN (${redblackRows.map((r) => q(`${r.subjectType}:${r.subjectId}`)).join(',')})) ` +
      `OR (CONCAT(subject_type, ':', subject_id) IN (${redblackRows.map((r) => q(`${r.subjectType}:${r.subjectId}`)).join(',')}) ` +
      `AND redblack_id NOT IN (${redblackRows.map((r) => r.redblackId).join(',')}))`,
  )
  if (redblackConflicts.length > 0) {
    throw new Error(`红黑榜主键/唯一键冲突: ${redblackConflicts.join('; ')}`)
  }

  // PROD 商品依赖既有供应商绑定；本种子只校验，不新建绑定（归属/账户解析属业务数据）。
  const activeSupplierBinding = Number(
    scalar(
      "SELECT COUNT(*) FROM prod.supplier_binding WHERE supplier_id = 's_0001' AND status = 'ACTIVE'",
    ),
  )
  if (activeSupplierBinding < 1) {
    throw new Error('precheck 失败：prod.supplier_binding 缺少 s_0001 的 ACTIVE 绑定（迁移种子未就绪）')
  }

  const existingItems = runQuery(`SELECT CONCAT(item_id, ':', supplier_id) FROM prod.item WHERE item_id IN (${productItemIdList})`)
  for (const row of existingItems) {
    const [itemId, supplierId] = row.split(':')
    if (productItemById.get(itemId)?.supplierId !== supplierId) {
      throw new Error(`商品 ${itemId} 已归属供应商 ${supplierId}，与本种子 ${productItemById.get(itemId)?.supplierId} 冲突`)
    }
  }

  const skuIdConflicts = runQuery(
    `SELECT CONCAT(sku_id, ':', item_id) FROM prod.sku WHERE sku_id IN (${productSkuIds.join(',')})`,
  )
  const skuItemById = new Map(productSkus.map((sku) => [String(sku.skuId), String(sku.itemId)]))
  for (const row of skuIdConflicts) {
    const [skuId, itemId] = row.split(':')
    if (skuItemById.get(skuId) !== itemId) {
      throw new Error(`SKU ${skuId} 已归属商品 ${itemId}，与本种子 ${skuItemById.get(skuId)} 冲突`)
    }
  }
  const skuUniqueConflicts = runQuery(
    `SELECT sku_id FROM prod.sku WHERE item_id IN (${productItemIdList}) AND spec IN (${productSpecList}) ` +
      `AND sku_id NOT IN (${productSkuIds.join(',')})`,
  )
  if (skuUniqueConflicts.length > 0) {
    throw new Error(`商品规格唯一键冲突（uk_item_spec）: ${skuUniqueConflicts.join(', ')}`)
  }

  const existingActivities = runQuery(
    `SELECT CONCAT(activity_id, ':', item_id) FROM prod.seckill_activity WHERE activity_id IN (${seckillActivityIds.map(q).join(',')})`,
  )
  for (const row of existingActivities) {
    const [activityId, itemId] = row.split(':')
    if (itemId !== seckillActivity.itemId) {
      throw new Error(`秒杀活动 ${activityId} 已关联商品 ${itemId}，与本种子 ${seckillActivity.itemId} 冲突`)
    }
  }
  const seckillSkuIdConflicts = runQuery(
    `SELECT CONCAT(seckill_sku_id, ':', activity_id) FROM prod.seckill_sku WHERE seckill_sku_id IN (${seckillSkuIds.join(',')})`,
  )
  const seckillActivityBySku = new Map(seckillSkus.map((sku) => [String(sku.seckillSkuId), String(sku.activityId)]))
  for (const row of seckillSkuIdConflicts) {
    const [skuId, activityId] = row.split(':')
    if (seckillActivityBySku.get(skuId) !== activityId) {
      throw new Error(`秒杀规格 ${skuId} 已归属活动 ${activityId}，与本种子 ${seckillActivityBySku.get(skuId)} 冲突`)
    }
  }
  const seckillUniqueConflicts = runQuery(
    `SELECT seckill_sku_id FROM prod.seckill_sku WHERE activity_id IN (${seckillActivityIds.map(q).join(',')}) ` +
      `AND spec IN (${seckillSpecList}) AND seckill_sku_id NOT IN (${seckillSkuIds.join(',')})`,
  )
  if (seckillUniqueConflicts.length > 0) {
    throw new Error(`秒杀规格唯一键冲突（uk_activity_spec）: ${seckillUniqueConflicts.join(', ')}`)
  }
}

const readCounts = () => ({
  merchant: Number(scalar('SELECT COUNT(*) FROM cred.merchant')),
  merchantArchive: Number(scalar('SELECT COUNT(*) FROM cred.merchant_archive')),
  priceList: Number(scalar('SELECT COUNT(*) FROM cred.price_list')),
  person: Number(scalar('SELECT COUNT(*) FROM cred.person')),
  creditScore: Number(scalar('SELECT COUNT(*) FROM cred.credit_score')),
  redblack: Number(scalar('SELECT COUNT(*) FROM cred.redblack')),
  account: Number(scalar('SELECT COUNT(*) FROM acc.account')),
  accountAvailable: Number(
    scalar("SELECT COUNT(*) FROM acc.account WHERE closed_at IS NULL AND wallet_status = 'ACTIVE'"),
  ),
  seededAccounts: Number(
    scalar(
      `SELECT COUNT(*) FROM acc.account WHERE mobile_hash IN (${accHashList}) ` +
        "AND closed_at IS NULL AND wallet_status = 'ACTIVE' AND real_name_status = 'REALNAMED'",
    ),
  ),
  seededMerchantsApproved: Number(
    scalar(
      `SELECT COUNT(*) FROM cred.merchant WHERE merchant_id IN (${merchantIds.join(',')}) AND audit_status = 'APPROVED'`,
    ),
  ),
  seededPriceLists: Number(
    scalar(`SELECT COUNT(*) FROM cred.price_list WHERE price_list_id IN (${merchants.map((m) => m.priceListId).join(',')})`),
  ),
  seededRedblack: Number(
    scalar(`SELECT COUNT(*) FROM cred.redblack WHERE redblack_id IN (${redblackRows.map((r) => r.redblackId).join(',')})`),
  ),
  item: Number(scalar('SELECT COUNT(*) FROM prod.item')),
  sku: Number(scalar('SELECT COUNT(*) FROM prod.sku')),
  seededItemsListed: Number(
    scalar(
      `SELECT COUNT(*) FROM prod.item WHERE item_id IN (${productItemIdList}) AND status = 'LISTED' ` +
        "AND supplier_id = 's_0001'",
    ),
  ),
  seededSkus: Number(scalar(`SELECT COUNT(*) FROM prod.sku WHERE sku_id IN (${productSkuIds.join(',')})`)),
  seededAvailableSkus: Number(
    scalar(`SELECT COUNT(*) FROM prod.sku WHERE sku_id IN (${productSkuIds.join(',')}) AND stock > 0`),
  ),
  seckillActivity: Number(scalar('SELECT COUNT(*) FROM prod.seckill_activity')),
  seckillSku: Number(scalar('SELECT COUNT(*) FROM prod.seckill_sku')),
  seededSeckillActivities: Number(
    scalar(
      `SELECT COUNT(*) FROM prod.seckill_activity WHERE activity_id IN (${seckillActivityIds.map(q).join(',')}) ` +
        "AND item_id = 'item_9001' AND status = 'ONGOING' AND end_at > NOW()",
    ),
  ),
  seededSeckillSkus: Number(
    scalar(`SELECT COUNT(*) FROM prod.seckill_sku WHERE seckill_sku_id IN (${seckillSkuIds.join(',')})`),
  ),
})

const postcheck = (counts) => {
  if (counts.merchant < 8) throw new Error(`执行后 cred.merchant=${counts.merchant}，未达到 8`)
  if (counts.seededMerchantsApproved !== 8) {
    throw new Error(`执行后种子商户 APPROVED 数=${counts.seededMerchantsApproved}，应为 8`)
  }
  if (counts.accountAvailable < 3) throw new Error(`执行后可用测试号=${counts.accountAvailable}，少于 3`)
  if (counts.seededAccounts !== 3) throw new Error(`执行后种子测试号可用数=${counts.seededAccounts}，应为 3`)
  if (counts.priceList < 1 || counts.seededPriceLists !== 8) {
    throw new Error(`执行后价目表数据不完整（total=${counts.priceList}, seeded=${counts.seededPriceLists}）`)
  }
  if (counts.redblack < 1 || counts.seededRedblack !== 3) {
    throw new Error(`执行后红黑榜数据不完整（total=${counts.redblack}, seeded=${counts.seededRedblack}）`)
  }
  if (counts.merchantArchive < 8) throw new Error(`执行后 merchant_archive=${counts.merchantArchive}，少于 8`)
  const demoOwner = Number(
    scalar(
      "SELECT COUNT(*) FROM cred.merchant WHERE merchant_id = 2004 AND account_id = 1002 AND audit_status = 'APPROVED'",
    ),
  )
  if (demoOwner !== 1) throw new Error('演示商户号 1002 未绑定 APPROVED 商户')
  const roles = runQuery(
    `SELECT DISTINCT role FROM acc.account WHERE mobile_hash IN (${accHashList}) ` +
      "AND closed_at IS NULL AND wallet_status = 'ACTIVE' ORDER BY role",
  )
  if (roles.join(',') !== 'CONSUMER,MERCHANT,REGULATOR') {
    throw new Error(`执行后测试号角色覆盖不完整: ${roles.join(',')}`)
  }
  if (counts.seededItemsListed !== productItems.length) {
    throw new Error(`执行后种子商品 LISTED 数=${counts.seededItemsListed}，应为 ${productItems.length}`)
  }
  if (counts.seededSkus !== productSkus.length) {
    throw new Error(`执行后种子 SKU 数=${counts.seededSkus}，应为 ${productSkus.length}`)
  }
  if (counts.seededAvailableSkus < 1) throw new Error('执行后种子 SKU 无可用库存（stock > 0）')
  if (counts.seededSeckillActivities !== seckillActivityIds.length) {
    throw new Error(`执行后种子秒杀活动数=${counts.seededSeckillActivities}，应为 ${seckillActivityIds.length}`)
  }
  if (counts.seededSeckillSkus !== seckillSkus.length) {
    throw new Error(`执行后种子秒杀规格数=${counts.seededSeckillSkus}，应为 ${seckillSkus.length}`)
  }
}

const printCounts = (label, counts) => {
  console.log(
    `[seed-demo-data] ${label} ` +
      `cred.merchant=${counts.merchant} merchant_archive=${counts.merchantArchive} price_list=${counts.priceList} ` +
      `person=${counts.person} credit_score=${counts.creditScore} redblack=${counts.redblack} ` +
      `acc.account=${counts.account} acc可用账号=${counts.accountAvailable} 种子可用测试号=${counts.seededAccounts} ` +
      `prod.item=${counts.item} prod.sku=${counts.sku} 种子LISTED商品=${counts.seededItemsListed} ` +
      `种子SKU=${counts.seededSkus} 种子可售SKU=${counts.seededAvailableSkus} ` +
      `prod.seckill_activity=${counts.seckillActivity} prod.seckill_sku=${counts.seckillSku} ` +
      `种子秒杀活动=${counts.seededSeckillActivities} 种子秒杀规格=${counts.seededSeckillSkus}`,
  )
}

const printDemoAccounts = () => {
  for (const account of accounts) {
    console.log(`  - ${account.mobile}（${account.role}，account_id=${account.accountId}，已实名）`)
  }
}

const main = () => {
  const args = process.argv.slice(2)
  const allowed = new Set(['--apply', '--verify', '--sql'])
  for (const arg of args) {
    if (!allowed.has(arg)) {
      console.error(`未知参数: ${arg}`)
      console.error('用法: node scripts/seed-demo-data.mjs [--apply|--verify|--sql]')
      process.exit(2)
    }
  }
  if (args.includes('--sql') && (args.includes('--apply') || args.includes('--verify'))) {
    console.error('--sql 不能与 --apply/--verify 同时使用')
    process.exit(2)
  }
  const mode = args.includes('--sql') ? 'sql' : args.includes('--verify') ? 'verify' : 'apply'
  if (mode === 'sql') {
    process.stdout.write(sql)
    return
  }
  precheck()
  const before = readCounts()
  printCounts('执行前', before)
  if (mode === 'apply') {
    runSqlInput(sql)
  }
  const after = readCounts()
  printCounts('执行后', after)
  postcheck(after)
  console.log(`[seed-demo-data] ${mode === 'apply' ? '执行' : '校验'}通过；演示测试号：`)
  printDemoAccounts()
  console.log('[seed-demo-data] 说明：以上号码仅用于本地/演示环境，生产默认关闭演示登录。')
}

try {
  main()
} catch (error) {
  console.error(`[seed-demo-data] 失败：${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
}
