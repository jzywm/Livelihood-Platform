/**
 * 加密适配（design D3）：画像标签的 AES-256-GCM 加解密、MyBatis 密文 TypeHandler 与密钥提供者。
 *
 * <p>与 CRED / ACC 的 {@code infrastructure/crypto} 同构：密钥只从环境变量注入
 * （{@code PROFILE_CRYPTO_KEY}，32 字节 Base64），仓库内不落真实值；业务代码不接触加解密，
 * 由 {@code EncryptedStringTypeHandler} 在持久化边界完成。查询只按 {@code account_id}，
 * 密文不参与检索（design D3）。</p>
 */
package com.msz.profile.infrastructure.crypto;