package com.msz.cred.infrastructure.crypto;

import java.sql.CallableStatement;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import org.apache.ibatis.type.BaseTypeHandler;
import org.apache.ibatis.type.JdbcType;

/**
 * 加密字符串 TypeHandler（design D5）：落库走 AES-256-GCM 加密、读取解密、null 透传。
 *
 * <p>与 {@code acc} 同形态，依赖显式构造注入 {@link AesGcmCipher}，经 MyBatis 实例注册。
 * 不提供无参构造：MyBatis 类级注册无法注入依赖，会留下首次调用即 NPE 的死路径。
 * 适用列见 {@code er.md} §6 的「密文」列（{@code license_no}、{@code legal_person}、
 * {@code contact}、{@code person.name}、{@code person.id_no}）。</p>
 */
public class EncryptedStringTypeHandler extends BaseTypeHandler<String> {

    private final AesGcmCipher cipher;

    public EncryptedStringTypeHandler(AesGcmCipher cipher) {
        this.cipher = cipher;
    }

    @Override
    public void setNonNullParameter(PreparedStatement ps, int i, String parameter, JdbcType jdbcType)
            throws SQLException {
        ps.setString(i, cipher.encrypt(parameter));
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

    private String decrypt(String ciphertext) {
        return ciphertext == null ? null : cipher.decrypt(ciphertext);
    }
}