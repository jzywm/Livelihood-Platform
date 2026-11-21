package com.msz.cred.infrastructure.crypto;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.Arrays;
import java.util.Map;
import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 1.2 验收（1）(2)(3)：AES-256-GCM 密文可解回明文、随机 IV、keyId 不匹配即受控失败。
 *
 * <p>全部为纯 JVM 单测，不依赖 MySQL / Redis。对应 design D5 与 spec「脱敏输出与分级授权」。</p>
 */
class AesGcmCipherTest {

    @Test
    @DisplayName("密文可解回明文：中文、空串、长文本边界")
    void roundTripKeepsPlaintext() {
        AesGcmCipher cipher = cipher("k1", (byte) 11);

        String chinese = "张三丰";
        String empty = "";
        String longText = "信用档案".repeat(1000) + "abc".repeat(2000);
        String idNo = "110101199001011234";

        assertThat(cipher.decrypt(cipher.encrypt(chinese))).isEqualTo(chinese);
        assertThat(cipher.decrypt(cipher.encrypt(empty))).isEqualTo(empty);
        assertThat(cipher.decrypt(cipher.encrypt(longText))).isEqualTo(longText);
        assertThat(cipher.decrypt(cipher.encrypt(idNo))).isEqualTo(idNo);
    }

    @Test
    @DisplayName("同明文两次加密密文不同（随机 IV），但都能解回原明文")
    void samePlaintextTwiceProducesDifferentCiphertext() {
        AesGcmCipher cipher = cipher("k1", (byte) 12);
        String plaintext = "91130100MA0A1B2C3D";

        String first = cipher.encrypt(plaintext);
        String second = cipher.encrypt(plaintext);

        assertThat(first).isNotEqualTo(second);
        assertThat(cipher.decrypt(first)).isEqualTo(plaintext);
        assertThat(cipher.decrypt(second)).isEqualTo(plaintext);
    }

    @Test
    @DisplayName("密文带 keyId 且不含明文")
    void ciphertextCarriesKeyIdAndHidesPlaintext() {
        AesGcmCipher cipher = cipher("k1", (byte) 13);
        String plaintext = "13812345678";

        String ciphertext = cipher.encrypt(plaintext);

        assertThat(ciphertext.split(":", 3)).hasSize(3);
        assertThat(ciphertext).startsWith("k1:");
        assertThat(ciphertext).doesNotContain(plaintext);
    }

    @Test
    @DisplayName("错 keyId 解密受控失败（抛 IllegalStateException，不返回乱码明文）")
    void wrongKeyIdDecryptFailsControlled() {
        AesGcmCipher writer = cipher("k1", (byte) 14);
        String ciphertext = writer.encrypt("secret-payload");

        // 读侧只有另一把密钥：密文头部 keyId 查不到密钥 → 受控异常，不返回任何明文
        AesGcmCipher reader = cipher("k2", (byte) 15);

        assertThatThrownBy(() -> reader.decrypt(ciphertext))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("k1");
    }

    @Test
    @DisplayName("null 透传（未落库字段不参与加解密）")
    void nullPassthrough() {
        AesGcmCipher cipher = cipher("k1", (byte) 16);

        assertThat(cipher.encrypt(null)).isNull();
        assertThat(cipher.decrypt(null)).isNull();
    }

    @Test
    @DisplayName("密文被篡改 → 受控失败（GCM 认证失败，不返回明文）")
    void tamperedCiphertextFailsControlled() {
        AesGcmCipher cipher = cipher("k1", (byte) 17);
        String ciphertext = cipher.encrypt("tamper-me");
        char last = ciphertext.charAt(ciphertext.length() - 1);
        String tampered = ciphertext.substring(0, ciphertext.length() - 1) + (last == 'A' ? 'B' : 'A');

        assertThatThrownBy(() -> cipher.decrypt(tampered))
                .isInstanceOf(IllegalStateException.class);
    }

    @Test
    @DisplayName("密文格式非法（缺 keyId/iv/ct 三段）→ 受控失败")
    void malformedCiphertextFailsControlled() {
        AesGcmCipher cipher = cipher("k1", (byte) 18);

        assertThatThrownBy(() -> cipher.decrypt("k1:only-two-parts"))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("非法密文格式");
    }

    @Test
    @DisplayName("非法 base64 密文体 → 受控失败")
    void invalidBase64FailsControlled() {
        AesGcmCipher cipher = cipher("k1", (byte) 19);

        assertThatThrownBy(() -> cipher.decrypt("k1:!!!:!!!"))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("base64");
    }

    @Test
    @DisplayName("加密时当前 keyId 无密钥 → IllegalArgumentException（装配错误）")
    void encryptWithoutCurrentKeyFails() {
        KeyProvider broken = new KeyProvider() {
            @Override
            public String currentKeyId() {
                return "k9";
            }

            @Override
            public SecretKey key(String keyId) {
                return null;
            }
        };

        assertThatThrownBy(() -> new AesGcmCipher(broken).encrypt("x"))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("k9");
    }

    private static AesGcmCipher cipher(String keyId, byte seed) {
        return new AesGcmCipher(new FixedKeyProvider(keyId, Map.of(keyId, aesKey(seed))));
    }

    static SecretKey aesKey(byte seed) {
        byte[] bytes = new byte[32];
        Arrays.fill(bytes, seed);
        return new SecretKeySpec(bytes, "AES");
    }
}