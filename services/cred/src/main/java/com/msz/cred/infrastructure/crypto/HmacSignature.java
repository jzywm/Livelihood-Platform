package com.msz.cred.infrastructure.crypto;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.util.HexFormat;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

/**
 * 指纹签名器（design D5）：{@code license_no_hash = HMAC-SHA256(hmacKey, license_no)}。
 *
 * <p>输出小写十六进制（64 字符，正好落在 {@code er.md} §6 的 varchar(64) 指纹列）。指纹列只用于
 * 库内比对（入驻去重），永不出现在任何响应里。密钥来自 {@code CRED_HMAC_KEY}（32 字节 Base64），
 * 长度不足即 {@link IllegalArgumentException}，由装配层转成启动失败——不允许「无密钥就明文比对」。</p>
 */
public final class HmacSignature {

    private static final String ALGORITHM = "HmacSHA256";
    private static final int MIN_KEY_BYTES = 32;

    private final SecretKeySpec key;

    public HmacSignature(byte[] key) {
        if (key == null || key.length < MIN_KEY_BYTES) {
            throw new IllegalArgumentException("HMAC-SHA256 密钥至少 32 字节");
        }
        this.key = new SecretKeySpec(key.clone(), ALGORITHM);
    }

    /**
     * 计算指纹：同输入同输出、异输入异输出；null 透传 null（空串是合法输入，指纹为定值）。
     */
    public String fingerprint(String input) {
        if (input == null) {
            return null;
        }
        try {
            Mac mac = Mac.getInstance(ALGORITHM);
            mac.init(key);
            return HexFormat.of().formatHex(mac.doFinal(input.getBytes(StandardCharsets.UTF_8)));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("HMAC-SHA256 不可用", e);
        }
    }
}