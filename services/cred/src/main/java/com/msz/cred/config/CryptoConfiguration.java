package com.msz.cred.config;

import com.msz.cred.infrastructure.crypto.AesGcmCipher;
import com.msz.cred.infrastructure.crypto.EncryptedStringTypeHandler;
import com.msz.cred.infrastructure.crypto.FixedKeyProvider;
import com.msz.cred.infrastructure.crypto.HmacSignature;
import com.msz.cred.infrastructure.crypto.KeyProvider;
import java.util.Base64;
import java.util.Map;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * 加密与指纹装配（design D5）：L1/L2 密文列、{@code license_no_hash} 指纹的唯一出入口。
 *
 * <p>密钥只从环境变量注入（{@code CRED_CRYPTO_KEY} / {@code CRED_HMAC_KEY}，E-28，均为 32 字节
 * Base64），仓库内不落真值。缺失或非法时**启动即失败**并写明「禁用明文落库（R-03）」：
 * 允许缺密钥启动等于把 R-03 红线降级成可选项。</p>
 *
 * <p>本类不新增 {@code cred.*} 配置项（design D9 口径）：密钥沿用 {@link CredProperties} 既有
 * 的 {@code cryptoKey} / {@code hmacKey} 字段，keyId 为类内常量。</p>
 */
@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties(CredProperties.class)
public class CryptoConfiguration {

    /** 密文头部 keyId：本变更只装配一把密钥；轮换时改此常量，不新增配置项。 */
    static final String KEY_ID = "k1";

    private static final String AES_ALGORITHM = "AES";
    private static final int AES_256_KEY_BYTES = 32;
    private static final int HMAC_KEY_BYTES = 32;
    private static final String RED_LINE = "禁用明文落库（R-03）";

    @Bean
    public KeyProvider credKeyProvider(CredProperties properties) {
        byte[] key = decodeKey(properties.getCryptoKey(), "CRED_CRYPTO_KEY", AES_256_KEY_BYTES, "AES-256");
        return new FixedKeyProvider(KEY_ID, Map.of(KEY_ID, new SecretKeySpec(key, AES_ALGORITHM)));
    }

    @Bean
    public AesGcmCipher aesGcmCipher(KeyProvider credKeyProvider) {
        return new AesGcmCipher(credKeyProvider);
    }

    @Bean
    public HmacSignature hmacSignature(CredProperties properties) {
        return new HmacSignature(decodeKey(
                properties.getHmacKey(), "CRED_HMAC_KEY", HMAC_KEY_BYTES, "HMAC-SHA256"));
    }

    @Bean
    public EncryptedStringTypeHandler encryptedStringTypeHandler(AesGcmCipher aesGcmCipher) {
        return new EncryptedStringTypeHandler(aesGcmCipher);
    }

    /** 32 字节 Base64 密钥解码；缺失或非法一律启动失败，绝不退化为明文路径。 */
    private static byte[] decodeKey(String value, String envName, int expectedBytes, String algorithm) {
        if (value == null || value.isBlank()) {
            throw new IllegalStateException(
                    envName + " 未配置：L1/L2 字段拒绝降级为明文，" + RED_LINE);
        }
        byte[] decoded;
        try {
            decoded = Base64.getDecoder().decode(value.trim());
        } catch (IllegalArgumentException e) {
            throw new IllegalStateException(
                    envName + " 非法：必须是 " + expectedBytes + " 字节 Base64（" + algorithm + "），"
                            + RED_LINE, e);
        }
        if (decoded.length != expectedBytes) {
            throw new IllegalStateException(
                    envName + " 非法：Base64 解码后 " + decoded.length + " 字节，必须是 "
                            + expectedBytes + " 字节（" + algorithm + "），" + RED_LINE);
        }
        return decoded;
    }
}