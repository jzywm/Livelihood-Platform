package com.msz.profile.config;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.profile.infrastructure.crypto.AesGcmCipher;
import com.msz.profile.infrastructure.crypto.EncryptedStringTypeHandler;
import com.msz.profile.infrastructure.crypto.KeyProvider;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Base64;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;

/**
 * 任务 2.2 验收（2）：{@code PROFILE_CRYPTO_KEY} 缺失或非法时<b>启动即失败</b>，异常消息必须写明
 * 「画像标签拒绝降级为明文」；合法密钥时四个加密 Bean 全部可装配。
 *
 * <p>用 {@link ApplicationContextRunner} 只起装配层（不依赖 MySQL / Redis），
 * 密钥按与 CRED 同口径的 32 字节 Base64。</p>
 */
class ProfileCryptoConfigurationTest {

    private static final byte[] CRYPTO_KEY = filled((byte) 41, 32);
    private static final String VALID_CRYPTO_KEY = Base64.getEncoder().encodeToString(CRYPTO_KEY);

    @Test
    @DisplayName("PROFILE_CRYPTO_KEY 缺失 → 容器启动失败，消息含「拒绝降级为明文」")
    void missingCryptoKeyFailsStartup() {
        runner().run(context -> {
            assertThat(context).hasFailed();
            assertThat(rootCauseOf(context.getStartupFailure()))
                    .isInstanceOf(IllegalStateException.class)
                    .hasMessageContaining("PROFILE_CRYPTO_KEY")
                    .hasMessageContaining("画像标签拒绝降级为明文");
        });
    }

    @Test
    @DisplayName("PROFILE_CRYPTO_KEY 为空串 → 启动失败（不允许空白兜底）")
    void blankCryptoKeyFailsStartup() {
        runner().withPropertyValues("profile.crypto-key=  ").run(context -> {
            assertThat(context).hasFailed();
            assertThat(messagesOf(context.getStartupFailure()))
                    .contains("PROFILE_CRYPTO_KEY")
                    .contains("画像标签拒绝降级为明文");
        });
    }

    @Test
    @DisplayName("PROFILE_CRYPTO_KEY 非 Base64（占位值）→ 启动失败")
    void placeholderCryptoKeyFailsStartup() {
        runner().withPropertyValues("profile.crypto-key=your_crypto_key").run(context -> {
            assertThat(context).hasFailed();
            assertThat(messagesOf(context.getStartupFailure()))
                    .contains("PROFILE_CRYPTO_KEY 非法")
                    .contains("画像标签拒绝降级为明文");
        });
    }

    @Test
    @DisplayName("PROFILE_CRYPTO_KEY 解码后非 32 字节 → 启动失败（AES-256 长度硬校验）")
    void wrongLengthCryptoKeyFailsStartup() {
        String sixteenBytes = Base64.getEncoder().encodeToString(filled((byte) 43, 16));

        runner().withPropertyValues("profile.crypto-key=" + sixteenBytes).run(context -> {
            assertThat(context).hasFailed();
            assertThat(messagesOf(context.getStartupFailure()))
                    .contains("16 字节")
                    .contains("画像标签拒绝降级为明文");
        });
    }

    @Test
    @DisplayName("合法密钥：KeyProvider / AesGcmCipher / 密文 TypeHandler 三个 Bean 装配可用")
    void validKeyWiresCryptoBeans() {
        runner().withPropertyValues("profile.crypto-key=" + VALID_CRYPTO_KEY).run(context -> {
            assertThat(context).hasNotFailed();
            KeyProvider keyProvider = context.getBean(KeyProvider.class);
            AesGcmCipher cipher = context.getBean(AesGcmCipher.class);
            EncryptedStringTypeHandler handler = context.getBean(EncryptedStringTypeHandler.class);

            assertThat(keyProvider.currentKeyId()).isEqualTo(ProfileCryptoConfiguration.KEY_ID);
            String ciphertext = cipher.encrypt("[{\"dim\":\"CITY\",\"value\":\"上海\"}]");
            assertThat(ciphertext).startsWith(ProfileCryptoConfiguration.KEY_ID + ":");
            assertThat(cipher.decrypt(ciphertext)).isEqualTo("[{\"dim\":\"CITY\",\"value\":\"上海\"}]");
            assertThat(handler).isNotNull();
        });
    }

    @Test
    @DisplayName("同一密钥两次启动：密文可跨实例解密（keyId 自带于密文头部）")
    void ciphertextIsDecryptableAcrossInstances() {
        String plaintext = "[{\"dim\":\"AGE_BAND\",\"value\":\"35-44\"}]";
        String[] ciphertext = new String[1];

        runner().withPropertyValues("profile.crypto-key=" + VALID_CRYPTO_KEY)
                .run(context -> ciphertext[0] = context.getBean(AesGcmCipher.class).encrypt(plaintext));
        runner().withPropertyValues("profile.crypto-key=" + VALID_CRYPTO_KEY)
                .run(context -> assertThat(context.getBean(AesGcmCipher.class).decrypt(ciphertext[0]))
                        .isEqualTo(plaintext));
    }

    private static ApplicationContextRunner runner() {
        return new ApplicationContextRunner().withUserConfiguration(ProfileCryptoConfiguration.class);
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