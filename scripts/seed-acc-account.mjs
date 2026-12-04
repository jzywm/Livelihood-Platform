#!/usr/bin/env node
/**
 * 生成「可直接登录」的 ACC 账户种子 SQL（变更 enable-acc-real-datasource 的联调辅助）。
 *
 * 为什么需要它：`account` 表的 `mobile` / `real_name` / `id_no` 都是**字段级 AES-GCM 密文**
 * （格式 `base64(iv):base64(ciphertext+tag)`，密钥来自 `AccConfiguration.testKey()` 的
 * `0x01..0x20` 测试密钥，仅限本地联调），明文行读出来会直接抛「非法密文格式」。
 * 注册接口又依赖实名通道（本地不可用会回 4001），所以本地无法用注册建号。
 *
 * 用法：
 *   node scripts/seed-acc-account.mjs [手机号] [accountId] > seed.sql
 *   docker exec -i minsheng-mysql mysql -uroot -pchangeme acc < seed.sql
 *
 * 安全边界：只用于本地联调库；测试密钥与测试账户 MUST NOT 出现在任何部署环境。
 */

import crypto from 'node:crypto'

const mobile = process.argv[2] ?? '13800001111'
const accountId = process.argv[3] ?? '1001'

/** 与 `AccConfiguration.testKey()` 一致：32 字节 0x01..0x20 */
const key = Buffer.from(Array.from({ length: 32 }, (_, i) => i + 1))

/** 与 `AesGcmCipher` 一致：base64(iv) + ":" + base64(ciphertext || tag)，IV 12 字节 */
const encrypt = (plain) => {
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv)
  const ciphertext = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final(), cipher.getAuthTag()])
  return `${iv.toString('base64')}:${ciphertext.toString('base64')}`
}

/** 与 `HmacFingerprint(FINGERPRINT_SECRET)` 一致：HmacSHA256 十六进制 */
const mobileHash = crypto
  .createHmac('sha256', 'acc-fingerprint-test-secret')
  .update(mobile)
  .digest('hex')

process.stdout.write(
  [
    '-- 本地联调种子（测试密钥 + 测试账户，禁止用于任何部署环境）',
    `DELETE FROM account WHERE mobile_hash='${mobileHash}';`,
    'INSERT INTO account (account_id,mobile,role,real_name_status,wallet_status,real_name,id_no,mobile_hash)',
    `VALUES (${accountId},'${encrypt(mobile)}','CONSUMER','REALNAMED','ACTIVE',` +
      `'${encrypt('测试用户')}','${encrypt('110101199001011234')}','${mobileHash}');`,
    '',
  ].join('\n'),
)