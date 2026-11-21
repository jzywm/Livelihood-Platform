package com.msz.cred.infrastructure.crypto;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 1.2 验收（5）：HMAC-SHA256 十六进制指纹——同输入同输出、异输入异输出、32 字节密钥校验。
 *
 * <p>指纹只用于 {@code license_no_hash} 库内比对（design D5），不依赖 MySQL / Redis。</p>
 */
class HmacSignatureTest {

    private static final byte[] KEY = key((byte) 31);
    private static final byte[] OTHER_KEY = key((byte) 32);

    @Test
    @DisplayName("同输入同输出（同一签名器与不同实例均稳定）")
    void sameInputProducesSameFingerprint() {
        HmacSignature signature = new HmacSignature(KEY);
        String licenseNo = "91130100MA0A1B2C3D";

        String first = signature.fingerprint(licenseNo);
        String second = signature.fingerprint(licenseNo);

        assertThat(first).isEqualTo(second);
        assertThat(first).isEqualTo(new HmacSignature(KEY).fingerprint(licenseNo));
    }

    @Test
    @DisplayName("异输入异输出（单字符差异即不同）")
    void differentInputProducesDifferentFingerprint() {
        HmacSignature signature = new HmacSignature(KEY);

        String base = signature.fingerprint("91130100MA0A1B2C3D");
        String other = signature.fingerprint("91130100MA0A1B2C3E");
        String differentLength = signature.fingerprint("91130100MA0A1B2C3");

        assertThat(base).isNotEqualTo(other);
        assertThat(base).isNotEqualTo(differentLength);
    }

    @Test
    @DisplayName("指纹为 64 字符小写十六进制（对齐 varchar(64) 指纹列）")
    void fingerprintIsLowercaseSha256Hex() {
        String fingerprint = new HmacSignature(KEY).fingerprint("李*华");

        assertThat(fingerprint).hasSize(64).matches("[0-9a-f]{64}");
    }

    @Test
    @DisplayName("空串是合法输入且指纹定值；null 透传 null")
    void emptyAndNullInput() {
        HmacSignature signature = new HmacSignature(KEY);

        assertThat(signature.fingerprint("")).hasSize(64).isEqualTo(signature.fingerprint(""));
        assertThat(signature.fingerprint(null)).isNull();
    }

    @Test
    @DisplayName("换密钥即换指纹（指纹不可跨密钥复用）")
    void differentKeyProducesDifferentFingerprint() {
        String licenseNo = "91130100MA0A1B2C3D";

        assertThat(new HmacSignature(KEY).fingerprint(licenseNo))
                .isNotEqualTo(new HmacSignature(OTHER_KEY).fingerprint(licenseNo));
    }

    @Test
    @DisplayName("密钥缺失或不足 32 字节 → IllegalArgumentException（装配层转启动失败）")
    void rejectsWeakKey() {
        assertThatThrownBy(() -> new HmacSignature(null))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("32 字节");
        assertThatThrownBy(() -> new HmacSignature(new byte[31]))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("32 字节");
        assertThatThrownBy(() -> new HmacSignature("short".getBytes(StandardCharsets.UTF_8)))
                .isInstanceOf(IllegalArgumentException.class);
    }

    private static byte[] key(byte seed) {
        byte[] bytes = new byte[32];
        Arrays.fill(bytes, seed);
        return bytes;
    }
}