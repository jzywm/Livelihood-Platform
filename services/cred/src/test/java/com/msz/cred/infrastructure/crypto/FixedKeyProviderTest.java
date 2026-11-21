package com.msz.cred.infrastructure.crypto;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.Map;
import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 1.2：{@link FixedKeyProvider} 的装配期校验（keyId 格式、AES-256 密钥长度、当前 keyId 存在）。
 */
class FixedKeyProviderTest {

    @Test
    @DisplayName("合法密钥集：currentKeyId 与按 keyId 取钥都可用，未知 keyId 返回 null")
    void exposesCurrentAndLookupKeys() {
        SecretKey key = aesKey((byte) 21);
        FixedKeyProvider provider = new FixedKeyProvider("k1", Map.of("k1", key));

        assertThat(provider.currentKeyId()).isEqualTo("k1");
        assertThat(provider.key("k1")).isSameAs(key);
        assertThat(provider.key("k9")).isNull();
        assertThat(provider.key(null)).isNull();
    }

    @Test
    @DisplayName("多把密钥：保留全部 keyId，当前只用其一（轮换过渡期旧密文可解）")
    void keepsAllKeysForRotation() {
        Map<String, SecretKey> keys = new LinkedHashMap<>();
        keys.put("k1", aesKey((byte) 22));
        keys.put("k2", aesKey((byte) 23));
        FixedKeyProvider provider = new FixedKeyProvider("k2", keys);

        assertThat(provider.currentKeyId()).isEqualTo("k2");
        assertThat(provider.key("k1")).isSameAs(keys.get("k1"));
        assertThat(provider.key("k2")).isSameAs(keys.get("k2"));
    }

    @Test
    @DisplayName("空 keyId / 含分隔符 keyId 被拒（保证 keyId:iv:ct 可切分）")
    void rejectsBlankOrDelimitedKeyId() {
        Map<String, SecretKey> keys = Map.of("k1", aesKey((byte) 24));

        assertThatThrownBy(() -> new FixedKeyProvider(" ", keys))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> new FixedKeyProvider(null, keys))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> new FixedKeyProvider("k:1", Map.of("k:1", aesKey((byte) 24))))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    @DisplayName("密钥集为空 / 密钥非 32 字节 / 当前 keyId 不在集合内 都被拒")
    void rejectsInvalidKeyMaterial() {
        assertThatThrownBy(() -> new FixedKeyProvider("k1", Map.of()))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> new FixedKeyProvider("k1", null))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> new FixedKeyProvider("k1", Map.of("k1", aesKey((byte) 25, 16))))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("32 字节");
        assertThatThrownBy(() -> new FixedKeyProvider("k2", Map.of("k1", aesKey((byte) 25))))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("k2");
    }

    private static SecretKey aesKey(byte seed) {
        return aesKey(seed, 32);
    }

    private static SecretKey aesKey(byte seed, int length) {
        byte[] bytes = new byte[length];
        Arrays.fill(bytes, seed);
        return new SecretKeySpec(bytes, "AES");
    }
}