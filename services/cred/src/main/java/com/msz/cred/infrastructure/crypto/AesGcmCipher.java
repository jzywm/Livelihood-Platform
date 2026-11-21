package com.msz.cred.infrastructure.crypto;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.Objects;
import javax.crypto.AEADBadTagException;
import javax.crypto.Cipher;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * AES-256-GCM 加解密器（design D5）：随机 12 字节 IV、128 bit 认证标签、密文自带 keyId。
 *
 * <p>密文格式：{@code keyId + ":" + base64(iv) + ":" + base64(ciphertext)}。keyId 写在密文里，
 * 解密按密文自带的 keyId 取钥，所以换钥过渡期的旧密文仍可解；keyId 不存在则受控失败，
 * 绝不返回不可信明文。</p>
 *
 * <p>列容量（{@code er.md} §6 密文列，keyId 取 {@code "k1"}，密文长度 = 20 + 4*ceil((L+16)/3)，
 * L 为明文字节数）：{@code legal_person} / {@code name} 的 varchar(64) 可容纳明文 ≤17 字节
 * （中文 ≤5 字）；{@code contact} 的 varchar(100) 可容纳 ≤44 字节；{@code license_no} /
 * {@code id_no} 的 varchar(255) 可容纳 ≤158 字节。</p>
 */
public final class AesGcmCipher {

    private static final int IV_LENGTH = 12;
    private static final int TAG_BITS = 128;
    private static final String TRANSFORMATION = "AES/GCM/NoPadding";
    private static final String SEPARATOR = ":";

    private final KeyProvider keys;
    private final SecureRandom random = new SecureRandom();

    public AesGcmCipher(KeyProvider keys) {
        this.keys = Objects.requireNonNull(keys, "keys");
    }

    /**
     * 加密：随机 IV + AES-256-GCM，输出 {@code keyId:base64(iv):base64(ct)}；null 透传 null。
     *
     * @throws IllegalArgumentException 当前 keyId 在密钥集内不存在（装配错误）
     */
    public String encrypt(String plaintext) {
        if (plaintext == null) {
            return null;
        }
        String keyId = keys.currentKeyId();
        SecretKey key = keys.key(keyId);
        if (key == null) {
            throw new IllegalArgumentException("当前 keyId 无对应密钥: " + keyId);
        }
        byte[] iv = new byte[IV_LENGTH];
        random.nextBytes(iv);
        byte[] ciphertext = encrypt(key, iv, plaintext.getBytes(StandardCharsets.UTF_8));
        return keyId + SEPARATOR
                + Base64.getEncoder().encodeToString(iv) + SEPARATOR
                + Base64.getEncoder().encodeToString(ciphertext);
    }

    /**
     * 解密：从密文头部取 keyId 对应密钥；null 透传 null。
     *
     * @throws IllegalStateException 密文格式非法、keyId 无对应密钥、或密文被篡改/密钥不匹配
     */
    public String decrypt(String ciphertext) {
        if (ciphertext == null) {
            return null;
        }
        String[] parts = ciphertext.split(SEPARATOR, 3);
        if (parts.length != 3) {
            throw new IllegalStateException("非法密文格式：应为 keyId:iv:ciphertext");
        }
        SecretKey key = keys.key(parts[0]);
        if (key == null) {
            throw new IllegalStateException("密文 keyId 无对应密钥（密文与当前密钥不匹配）: " + parts[0]);
        }
        byte[] iv = decode(parts[1]);
        byte[] ciphertextBytes = decode(parts[2]);
        try {
            Cipher cipher = Cipher.getInstance(TRANSFORMATION);
            cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(TAG_BITS, iv));
            return new String(cipher.doFinal(ciphertextBytes), StandardCharsets.UTF_8);
        } catch (AEADBadTagException e) {
            // GCM 认证失败：密钥不匹配或密文被篡改，绝不返回不可信明文
            throw new IllegalStateException("AES-256-GCM 解密失败（密钥不匹配或密文被篡改）", e);
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("AES-256-GCM 解密失败", e);
        }
    }

    private byte[] encrypt(SecretKey key, byte[] iv, byte[] plaintext) {
        try {
            Cipher cipher = Cipher.getInstance(TRANSFORMATION);
            cipher.init(Cipher.ENCRYPT_MODE, key, new GCMParameterSpec(TAG_BITS, iv));
            return cipher.doFinal(plaintext);
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("AES-256-GCM 加密失败", e);
        }
    }

    private static byte[] decode(String value) {
        try {
            return Base64.getDecoder().decode(value);
        } catch (IllegalArgumentException e) {
            throw new IllegalStateException("非法 base64 密文", e);
        }
    }
}