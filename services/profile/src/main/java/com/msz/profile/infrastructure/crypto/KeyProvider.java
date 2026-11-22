package com.msz.profile.infrastructure.crypto;

import javax.crypto.SecretKey;

/**
 * 加密密钥提供者（design D3）：生产走 KMS 适配实现，本地/测试用 {@link FixedKeyProvider}。
 *
 * <p>{@link #currentKeyId()} 是加密时写进密文头部的 keyId，解密侧从密文自带 keyId 取钥，
 * 因此换钥过渡期旧密文仍可解，无需按密钥集轮询尝试。与 CRED 的 {@code KeyProvider} 同构。</p>
 */
public interface KeyProvider {

    /** 当前用于加密的 keyId（加密时写入密文头部）。 */
    String currentKeyId();

    /** 返回 keyId 对应的对称密钥，不存在返回 null。 */
    SecretKey key(String keyId);
}