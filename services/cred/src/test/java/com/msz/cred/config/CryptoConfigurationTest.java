package com.msz.cred.config;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.cred.infrastructure.crypto.AesGcmCipher;
import com.msz.cred.infrastructure.crypto.EncryptedStringTypeHandler;
import com.msz.cred.infrastructure.crypto.HmacSignature;
import com.msz.cred.infrastructure.crypto.KeyProvider;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Base64;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;

/**
 * 任务 1.2 验收（4）：密钥缺失或非法时**启动即失败**，异常消息必须写明「禁用明文落库（R-03）」。
 *
 * <p>用 {@link ApplicationContextRunner} 只起装配层（不依赖 MySQL / Redis），
 * 密钥按 E-28 口径为 32 字节 Base64。</p>
 */
class CryptoConfigurationTest {

    private static final byte[] CRYPTO_KEY = filled((byte) 41, 32);
    private static final byte[] HMAC_KEY = filled((byte) 42, 32);

    private static final String VALID_CRYPTO_KEY = Base64.getEncoder().encodeToString(CRYPTO_KEY);
    private static final String VALID_HMAC_KEY = Base64.getEncoder().encodeToString(HMAC_KEY);

    @Test
    @DisplayName("CRED_CRYPTO_KEY 缺失 → 容器启动失败，消息含「禁用明文落库（R-03）」")
    void missingCryptoKeyFailsStartup() {
        runner().run(context -> {
            assertThat(context).hasFailed();
            assertThat(rootCauseOf(context.getStartupFailure()))
                    .isInstanceOf(IllegalStateException.class)
                    .hasMessageContaining("CRED_CRYPTO_KEY")
                    .hasMessageContaining("禁用明文落库（R-03）");
        });
    }

    @Test
    @DisplayName("CRED_CRYPTO_KEY 为空串 → 启动失败（不允许空白兜底）")
    void blankCryptoKeyFailsStartup() {
        runner().withPropertyValues("cred.crypto-key=  ", "cred.hmac-key=" + VALID_HMAC_KEY)
                .run(context -> {
                    assertThat(context).hasFailed();
                    assertThat(messagesOf(context.getStartupFailure()))
                            .contains("CRED_CRYPTO_KEY")
                            .contains("禁用明文落库（R-03）");
                });
    }

    @Test
    @DisplayName("CRED_CRYPTO_KEY 非 Base64（.env.example 占位值）→ 启动失败")
    void placeholderCryptoKeyFailsStartup() {
        runner().withPropertyValues("cred.crypto-key=your_crypto_key", "cred.hmac-key=" + VALID_HMAC_KEY)
                .run(context -> {
                    assertThat(context).hasFailed();
                    assertThat(messagesOf(context.getStartupFailure()))
                            .contains("CRED_CRYPTO_KEY 非法")
                            .contains("禁用明文落库（R-03）");
                });
    }

    @Test
    @DisplayName("CRED_CRYPTO_KEY 解码后非 32 字节 → 启动失败（AES-256 长度硬校验）")
    void wrongLengthCryptoKeyFailsStartup() {
        String sixteenBytes = Base64.getEncoder().encodeToString(filled((byte) 43, 16));

        runner().withPropertyValues("cred.crypto-key=" + sixteenBytes, "cred.hmac-key=" + VALID_HMAC_KEY)
                .run(context -> {
                    assertThat(context).hasFailed();
                    assertThat(messagesOf(context.getStartupFailure()))
                            .contains("16 字节")
                            .contains("禁用明文落库（R-03）");
                });
    }

    @Test
    @DisplayName("CRED_HMAC_KEY 缺失 → 容器启动失败，消息含「禁用明文落库（R-03）」")
    void missingHmacKeyFailsStartup() {
        runner().withPropertyValues("cred.crypto-key=" + VALID_CRYPTO_KEY)
                .run(context -> {
                    assertThat(context).hasFailed();
                    assertThat(rootCauseOf(context.getStartupFailure()))
                            .isInstanceOf(IllegalStateException.class)
                            .hasMessageContaining("CRED_HMAC_KEY")
                            .hasMessageContaining("禁用明文落库（R-03）");
                });
    }

    @Test
    @DisplayName("CRED_HMAC_KEY 解码后不足 32 字节 → 启动失败")
    void shortHmacKeyFailsStartup() {
        String shortKey = Base64.getEncoder().encodeToString(filled((byte) 44, 8));

        runner().withPropertyValues("cred.crypto-key=" + VALID_CRYPTO_KEY, "cred.hmac-key=" + shortKey)
                .run(context -> {
                    assertThat(context).hasFailed();
                    assertThat(messagesOf(context.getStartupFailure()))
                            .contains("CRED_HMAC_KEY 非法")
                            .contains("禁用明文落库（R-03）");
                });
    }

    @Test
    @DisplayName("合法密钥：密文/指纹/TypeHandler 四个 Bean 全部装配可用")
    void validKeysWireCryptoBeans() {
        runner().withPropertyValues(
                        "cred.crypto-key=" + VALID_CRYPTO_KEY,
                        "cred.hmac-key=" + VALID_HMAC_KEY)
                .run(context -> {
                    assertThat(context).hasNotFailed();
                    KeyProvider keyProvider = context.getBean(KeyProvider.class);
                    AesGcmCipher cipher = context.getBean(AesGcmCipher.class);
                    HmacSignature signature = context.getBean(HmacSignature.class);
                    EncryptedStringTypeHandler handler = context.getBean(EncryptedStringTypeHandler.class);

                    assertThat(keyProvider.currentKeyId()).isEqualTo(CryptoConfiguration.KEY_ID);
                    String ciphertext = cipher.encrypt("91130100MA0A1B2C3D");
                    assertThat(ciphertext).startsWith(CryptoConfiguration.KEY_ID + ":");
                    assertThat(cipher.decrypt(ciphertext)).isEqualTo("91130100MA0A1B2C3D");
                    assertThat(signature.fingerprint("91130100MA0A1B2C3D"))
                            .hasSize(64)
                            .isEqualTo(signature.fingerprint("91130100MA0A1B2C3D"));
                    assertThat(handler).isNotNull();
                });
    }

    private static ApplicationContextRunner runner() {
        return new ApplicationContextRunner().withUserConfiguration(CryptoConfiguration.class);
    }

    private static byte[] filled(byte seed, int length) {
        byte[] bytes = new byte[length];
        Arrays.fill(bytes, seed);
        return bytes;
    }

    private static Throwable rootCauseOf(Throwable failure) {
        Throwable current = failure;
        while (current.getCause() != null && current.getCause() != current) {
            current = current.getCause();
        }
        return current;
    }

    private static String messagesOf(Throwable failure) {
        List<String> messages = new ArrayList<>();
        for (Throwable current = failure; current != null; current = current.getCause()) {
            messages.add(current.getMessage() == null ? "" : current.getMessage());
        }
        return String.join(" | ", messages);
    }
}