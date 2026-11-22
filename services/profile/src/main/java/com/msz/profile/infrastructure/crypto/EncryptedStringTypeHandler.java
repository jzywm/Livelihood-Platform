package com.msz.profile.infrastructure.crypto;

import java.sql.CallableStatement;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import org.apache.ibatis.type.BaseTypeHandler;
import org.apache.ibatis.type.JdbcType;

/**
 * 加密字符串 TypeHandler（design D3）：落库走 AES-256-GCM 加密、读取解密、null 透传。
 *
 * <p>与 CRED 的 {@code EncryptedStringTypeHandler} 同构造形态，依赖显式构造注入
 * {@link AesGcmCipher}，经 MyBatis 实例注册；不提供无参构造，避免类级注册留下首次调用即 NPE
 * 的死路径。</p>
 *
 * <p><b>JSON 列口径（本服务与 CRED 的唯一差异）</b>：{@code er.md} §6.1 把 {@code tags} /
 * {@code sources} 定成 {@code JSON} 列，而 MySQL 的 JSON 列会校验入参必须是合法 JSON 文本；
 * 裸密文 {@code k1:...} 不是合法 JSON，直接写会被服务端拒绝（ERROR 3140）。因此本服务把密文
 * 作为 <b>JSON 字符串</b> 存放（写入加首尾双引号，读取先剥引号再解密），列类型保持
 * {@code JSON} 不变、库内仍是密文。密文字母表（keyId 限 {@code [A-Za-z0-9_-]}、base64 含
 * {@code +/=}）不含双引号与反斜杠，故无需转义。</p>
 *
 * <p>{@code jsonStringEncoded = false} 保留 CRED 的裸字符串口径，便于后续对非 JSON 密文列复用。</p>
 */
public class EncryptedStringTypeHandler extends BaseTypeHandler<String> {

    private final AesGcmCipher cipher;
    private final boolean jsonStringEncoded;

    /** CRED 同款：裸密文字符串列（列类型为 varchar/text）。 */
    public EncryptedStringTypeHandler(AesGcmCipher cipher) {
        this(cipher, false);
    }

    /**
     * @param cipher            加解密器（由装配层注入，不能由 MyBatis 反射无参构造）
     * @param jsonStringEncoded {@code true} = 列类型为 JSON、密文按 JSON 字符串存放
     */
    public EncryptedStringTypeHandler(AesGcmCipher cipher, boolean jsonStringEncoded) {
        this.cipher = cipher;
        this.jsonStringEncoded = jsonStringEncoded;
    }

    @Override
    public void setNonNullParameter(PreparedStatement ps, int i, String parameter, JdbcType jdbcType)
            throws SQLException {
        ps.setString(i, encode(cipher.encrypt(parameter)));
    }

    @Override
    public String getNullableResult(ResultSet rs, String columnName) throws SQLException {
        return decrypt(rs.getString(columnName));
    }

    @Override
    public String getNullableResult(ResultSet rs, int columnIndex) throws SQLException {
        return decrypt(rs.getString(columnIndex));
    }

    @Override
    public String getNullableResult(CallableStatement cs, int columnIndex) throws SQLException {
        return decrypt(cs.getString(columnIndex));
    }

    /** 写入侧的 JSON 字符串包装：{@code "k1:..."}；非 JSON 列原样返回。 */
    private String encode(String ciphertext) {
        return jsonStringEncoded ? "\"" + ciphertext + "\"" : ciphertext;
    }

    /** 读取侧先剥掉 JSON 字符串的双引号，再交给 AES-GCM 解密；null 透传。 */
    private String decrypt(String stored) {
        if (stored == null) {
            return null;
        }
        String ciphertext = stored;
        if (jsonStringEncoded && stored.length() >= 2
                && stored.charAt(0) == '"' && stored.charAt(stored.length() - 1) == '"') {
            ciphertext = stored.substring(1, stored.length() - 1);
        }
        return cipher.decrypt(ciphertext);
    }
}