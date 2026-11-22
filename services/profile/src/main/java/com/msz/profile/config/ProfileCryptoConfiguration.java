package com.msz.profile.config;

import com.msz.profile.infrastructure.crypto.AesGcmCipher;
import com.msz.profile.infrastructure.crypto.EncryptedStringTypeHandler;
import com.msz.profile.infrastructure.crypto.FixedKeyProvider;
import com.msz.profile.infrastructure.crypto.KeyProvider;
import java.util.Base64;
import java.util.Map;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * 画像标签加密装配（design D3）：L1 高敏感密文列（{@code profile.tags} / {@code profile.sources}）
 * 的唯一出入口。
 *
 * <p>密钥只从环境变量注入（{@code PROFILE_CRYPTO_KEY}，32 字节 Base64，与 CRED 的
 * {@code CRED_CRYPTO_KEY} 同口径），仓库内不落真值。缺失或非法时 <b>启动即失败</b>并写明
 * 「画像标签拒绝降级为明文」：允许缺密钥启动等于把 er.md §6.1 的密文要求降级成可选项。</p>
 *
 * <p>本类不新增 {@code profile.*} 配置项（design D3 口径）：密钥沿用
 * {@link ProfileProperties} 既有的 {@code cryptoKey} 字段，keyId 为类内常量。</p>
 */
@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties(ProfileProperties.class)
public class ProfileCryptoConfiguration {

    /** 密文头部 keyId：本变更只装配一把密钥；轮换时改此常量，不新增配置项。 */
    static final String KEY_ID = "k1";

    private static final String AES_ALGORITHM = "AES";
    private static final int AES_256_KEY_BYTES = 32;
    private static final String RED_LINE = "画像标签拒绝降级为明文（er.md §6.1 tags 密文）";

    @Bean
    public KeyProvider profileKeyProvider(ProfileProperties properties) {
        byte[] key = decodeKey(properties.getCryptoKey());
        return new FixedKeyProvider(KEY_ID, Map.of(KEY_ID, new SecretKeySpec(key, AES_ALGORITHM)));
    }

    @Bean
    public AesGcmCipher aesGcmCipher(KeyProvider profileKeyProvider) {
        return new AesGcmCipher(profileKeyProvider);
    }

    /**
     * 密文 TypeHandler：{@code tags} / {@code sources} 是 JSON 列，按 JSON 字符串承载密文
     * （MySQL JSON 列不接受裸密文，详见 {@link EncryptedStringTypeHandler} 的类注释）。
     */
    @Bean
    public EncryptedStringTypeHandler encryptedStringTypeHandler(AesGcmCipher aesGcmCipher) {
        return new EncryptedStringTypeHandler(aesGcmCipher, true);
    }

    /** 32 字节 Base64 密钥解码；缺失或非法一律启动失败，绝不退化为明文路径。 */
    private static byte[] decodeKey(String value) {
        if (value == null || value.isBlank()) {
            throw new IllegalStateException("PROFILE_CRYPTO_KEY 未配置：L1 标签字段" + RED_LINE);
        }
        byte[] decoded;
        try {
            decoded = Base64.getDecoder().decode(value.trim());
        } catch (IllegalArgumentException e) {
            throw new IllegalStateException(
                    "PROFILE_CRYPTO_KEY 非法：必须是 32 字节 Base64（AES-256），" + RED_LINE, e);
        }
        if (decoded.length != AES_256_KEY_BYTES) {
            throw new IllegalStateException(
                    "PROFILE_CRYPTO_KEY 非法：Base64 解码后 " + decoded.length + " 字节，必须是 "
                            + AES_256_KEY_BYTES + " 字节（AES-256），" + RED_LINE);
        }
        return decoded;
    }
}