package com.msz.cred.application.merchant;

import com.msz.cred.config.CredProperties;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.util.Base64;
import java.util.HexFormat;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.stereotype.Service;

/**
 * {@link MerchantLicenseFingerprint} 的默认实现：HmacSHA256 + {@code cred.hmac-key}（32 字节 Base64）。
 *
 * <p><b>与 design D5 的关系</b>：算法与 {@code infrastructure/crypto/HmacSignature} 逐字一致
 * （同一 env 键 {@code CRED_HMAC_KEY}、同一最小长度、同一小写十六进制输出）；本类之所以不直接复用
 * 该实现，是因为 07 号 §2.5 / G-05 禁止 {@code application/} import {@code infrastructure}
 * （写域内无法把 Bean 注册进 {@code config/}）。见 {@link MerchantLicenseFingerprint} 的 DEVIATION 说明。</p>
 *
 * <p><b>密钥缺失即失败</b>：缺值或非法时构造抛 {@link IllegalStateException}（Spring 启动失败），
 * 与 design D5「禁用明文落库（R-03）」同口径——绝不退化为明文比对。</p>
 */
@Service
public class HmacMerchantLicenseFingerprint implements MerchantLicenseFingerprint {

    private static final String ALGORITHM = "HmacSHA256";
    private static final int MIN_KEY_BYTES = 32;

    private final SecretKeySpec key;

    public HmacMerchantLicenseFingerprint(CredProperties properties) {
        this.key = new SecretKeySpec(decode(properties.getHmacKey()), ALGORITHM);
    }

    @Override
    public String fingerprint(String licenseNo) {
        if (licenseNo == null || licenseNo.isBlank()) {
            throw new IllegalArgumentException("营业执照号为空，无法计算入驻幂等指纹");
        }
        try {
            Mac mac = Mac.getInstance(ALGORITHM);
            mac.init(key);
            return HexFormat.of().formatHex(mac.doFinal(licenseNo.trim().getBytes(StandardCharsets.UTF_8)));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("HmacSHA256 不可用", e);
        }
    }

    private static byte[] decode(String value) {
        if (value == null || value.isBlank()) {
            throw new IllegalStateException(
                    "CRED_HMAC_KEY 未配置：L1/L2 字段拒绝降级为明文，禁用明文落库（R-03）");
        }
        byte[] decoded;
        try {
            decoded = Base64.getDecoder().decode(value.trim());
        } catch (IllegalArgumentException e) {
            throw new IllegalStateException(
                    "CRED_HMAC_KEY 非法：必须是 32 字节 Base64（HmacSHA256），禁用明文落库（R-03）", e);
        }
        if (decoded.length < MIN_KEY_BYTES) {
            throw new IllegalStateException(
                    "CRED_HMAC_KEY 非法：Base64 解码后不足 32 字节，禁用明文落库（R-03）");
        }
        return decoded;
    }
}