package com.msz.cred.infrastructure.crypto;

import static org.assertj.core.api.Assertions.assertThat;

import java.lang.reflect.Proxy;
import java.sql.CallableStatement;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.util.Arrays;
import java.util.HashMap;
import java.util.Map;
import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;
import org.apache.ibatis.type.JdbcType;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 1.2 / spec「脱敏输出与分级授权」：MyBatis 加密 TypeHandler——落库写密文、读取解回明文、null 透传。
 *
 * <p>用 {@link Proxy} 伪造 JDBC 对象，不需要真实 MySQL。</p>
 */
class EncryptedStringTypeHandlerTest {

    private static final String KEY_ID = "k1";

    @Test
    @DisplayName("setNonNullParameter 落库为密文（不含明文，可解回）")
    void setNonNullParameterStoresCiphertext() throws Exception {
        AesGcmCipher cipher = cipher();
        EncryptedStringTypeHandler handler = new EncryptedStringTypeHandler(cipher);
        String plaintext = "91130100MA0A1B2C3D";

        Map<Integer, String> params = new HashMap<>();

        handler.setNonNullParameter(fakePreparedStatement(params), 1, plaintext, JdbcType.VARCHAR);

        String stored = params.get(1);
        assertThat(stored).isNotNull();
        assertThat(stored).startsWith(KEY_ID + ":");
        assertThat(stored).doesNotContain(plaintext);
        assertThat(cipher.decrypt(stored)).isEqualTo(plaintext);
    }

    @Test
    @DisplayName("三个 getNullableResult 重载都解回明文（含中文）")
    void getNullableResultDecryptsAllOverloads() throws Exception {
        AesGcmCipher cipher = cipher();
        EncryptedStringTypeHandler handler = new EncryptedStringTypeHandler(cipher);
        String plaintext = "李四华";
        String ciphertext = cipher.encrypt(plaintext);

        assertThat(handler.getNullableResult(fakeResultSet(ciphertext), "name")).isEqualTo(plaintext);
        assertThat(handler.getNullableResult(fakeResultSet(ciphertext), 1)).isEqualTo(plaintext);
        assertThat(handler.getNullableResult(fakeCallableStatement(ciphertext), 1)).isEqualTo(plaintext);
    }

    @Test
    @DisplayName("null 列值透传 null（不加密空值）")
    void nullPassthrough() throws Exception {
        EncryptedStringTypeHandler handler = new EncryptedStringTypeHandler(cipher());

        assertThat(handler.getNullableResult(fakeResultSet(null), "name")).isNull();
        assertThat(handler.getNullableResult(fakeResultSet(null), 1)).isNull();
        assertThat(handler.getNullableResult(fakeCallableStatement(null), 1)).isNull();
    }

    private static AesGcmCipher cipher() {
        byte[] bytes = new byte[32];
        Arrays.fill(bytes, (byte) 42);
        SecretKey key = new SecretKeySpec(bytes, "AES");
        return new AesGcmCipher(new FixedKeyProvider(KEY_ID, Map.of(KEY_ID, key)));
    }

    private static PreparedStatement fakePreparedStatement(Map<Integer, String> sink) {
        return (PreparedStatement) Proxy.newProxyInstance(
                PreparedStatement.class.getClassLoader(),
                new Class<?>[] {PreparedStatement.class},
                (proxy, method, args) -> {
                    if ("setString".equals(method.getName()) && args != null && args.length == 2) {
                        sink.put((Integer) args[0], (String) args[1]);
                        return null;
                    }
                    return defaultReturn(method.getReturnType());
                });
    }

    private static ResultSet fakeResultSet(String value) {
        return (ResultSet) Proxy.newProxyInstance(
                ResultSet.class.getClassLoader(),
                new Class<?>[] {ResultSet.class},
                (proxy, method, args) -> "getString".equals(method.getName())
                        ? value
                        : defaultReturn(method.getReturnType()));
    }

    private static CallableStatement fakeCallableStatement(String value) {
        return (CallableStatement) Proxy.newProxyInstance(
                CallableStatement.class.getClassLoader(),
                new Class<?>[] {CallableStatement.class},
                (proxy, method, args) -> "getString".equals(method.getName())
                        ? value
                        : defaultReturn(method.getReturnType()));
    }

    private static Object defaultReturn(Class<?> type) {
        if (!type.isPrimitive()) {
            return null;
        }
        if (type == boolean.class) {
            return false;
        }
        if (type == double.class || type == float.class) {
            return 0.0d;
        }
        if (type == char.class) {
            return '\0';
        }
        if (type == long.class) {
            return 0L;
        }
        return 0;
    }
}