package com.msz.profile.infrastructure.crypto;

import java.util.LinkedHashMap;
import java.util.Map;
import javax.crypto.SecretKey;

/**
 * 固定密钥提供者（design D3）：密钥由 {@code PROFILE_CRYPTO_KEY} 单值 Base64 解码后装配，
 * 生产 KMS 适配另留实现（与 CRED 同款）。
 *
 * <p>构造即校验：keyId 非空且只含字母/数字/下划线/短横线（保证 {@code keyId:iv:ct} 密文格式
 * 可切分）、密钥集非空、每把密钥恰为 32 字节（AES-256）、当前 keyId 必须在密钥集内。
 * 任一不满足抛 {@link IllegalArgumentException}，由装配层转成启动失败。</p>
 */
public final class FixedKeyProvider implements KeyProvider {

    /** AES-256 密钥长度（字节）。 */
    private static final int AES_256_KEY_BYTES = 32;

    private final String currentKeyId;
    private final Map<String, SecretKey> keys;

    public FixedKeyProvider(String currentKeyId, Map<String, SecretKey> keys) {
        if (currentKeyId == null || currentKeyId.isBlank()) {
            throw new IllegalArgumentException("keyId 不能为空");
        }
        if (!isPlainKeyId(currentKeyId)) {
            throw new IllegalArgumentException("keyId 只允许字母、数字、下划线与短横线: " + currentKeyId);
        }
        if (keys == null || keys.isEmpty()) {
            throw new IllegalArgumentException("密钥集不能为空");
        }
        Map<String, SecretKey> copy = new LinkedHashMap<>();
        keys.forEach((keyId, key) -> {
            if (keyId == null || keyId.isBlank()) {
                throw new IllegalArgumentException("密钥集的 keyId 不能为空");
            }
            if (key == null || key.getEncoded() == null || key.getEncoded().length != AES_256_KEY_BYTES) {
                throw new IllegalArgumentException("密钥 " + keyId + " 必须是 32 字节（AES-256）");
            }
            copy.put(keyId, key);
        });
        if (!copy.containsKey(currentKeyId)) {
            throw new IllegalArgumentException("当前 keyId 不在密钥集内: " + currentKeyId);
        }
        this.currentKeyId = currentKeyId;
        this.keys = copy;
    }

    @Override
    public String currentKeyId() {
        return currentKeyId;
    }

    @Override
    public SecretKey key(String keyId) {
        return keyId == null ? null : keys.get(keyId);
    }

    private static boolean isPlainKeyId(String keyId) {
        return keyId.chars().allMatch(c -> c < 128
                && (Character.isLetterOrDigit(c) || c == '_' || c == '-'));
    }
}