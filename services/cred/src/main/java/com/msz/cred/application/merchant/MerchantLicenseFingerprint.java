package com.msz.cred.application.merchant;

/**
 * {@code license_no_hash} 指纹端口（入驻幂等键的计算处，design D5）。
 *
 * <p><b>为什么需要本接口</b>：入驻去重只靠 {@code uk_license_no(license_no_hash)}——密文列
 * {@code merchant.license_no} 无法按值检索（design 风险项），指纹是唯一可比对的辅助列。本接口把
 * 「算法 + 密钥来源」与用例解耦，便于单测注入定值指纹。</p>
 *
 * <p><b>实现落点说明（DEVIATION，需父 agent 裁决）</b>：design D5 指定的
 * {@code infrastructure/crypto/HmacSignature} 位于 {@code infrastructure}，而 07 号 §2.5 / G-05 禁止
 * {@code application/} import {@code infrastructure}；{@code @Value} 也读不到 relaxed 绑定后的
 * {@code CRED_HMAC_KEY}。故默认实现
 * {@link HmacMerchantLicenseFingerprint} 的密钥经 {@code CredProperties#getHmacKey()}（既有的
 * {@code cred.hmac-key} 字段）读取，算法与 {@code HmacSignature} 逐字一致（HmacSHA256 / 小写十六进制 /
 * 同一密钥 / 同一最小长度校验），**绝不退化为明文比对**。TODO(P-xx)：待 {@code application/port}
 * 增加指纹端口后，默认实现改为注入端口、删除对 {@code config} 的引用。</p>
 */
public interface MerchantLicenseFingerprint {

    /**
     * 计算营业执照指纹。
     *
     * @param licenseNo 营业执照统一社会信用代码明文（不得为空白）
     * @return 64 位小写十六进制 HMAC-SHA256 指纹（varchar(64)，永不出现在任何响应中）
     */
    String fingerprint(String licenseNo);
}