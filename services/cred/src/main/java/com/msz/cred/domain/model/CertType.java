package com.msz.cred.domain.model;

import java.util.Locale;
import java.util.Optional;

/**
 * 证照类型（{@code certificate.cert_type}，取值逐字对齐 {@code services/cred/docs/er.md} §6.6 第 357 行）。
 *
 * <p>四值与 openapi 字段同义：{@code LICENSE}＝license（营业执照）、{@code PERMIT}＝permit（许可证）、
 * {@code HEALTH_CERT}＝healthCert（健康证）、{@code SKILL_CERT}＝skillCerts（技能证）。供应商证照归
 * TRACE T-01，不落本表（er.md §6.6）。</p>
 *
 * <p>纯枚举：无 Spring / JDBC / Servlet 依赖（G-06 域层边界），库内取值即 {@link #code()}。</p>
 */
public enum CertType {

    /** 营业执照。 */
    LICENSE,
    /** 许可证。 */
    PERMIT,
    /** 健康证。 */
    HEALTH_CERT,
    /** 技能证。 */
    SKILL_CERT;

    /** 库内/契约字面量（与 DDL {@code ENUM} 取值逐字一致，用于回写与响应）。 */
    public String code() {
        return name();
    }

    /**
     * 宽松解析：去首尾空白、大小写不敏感。
     *
     * @param raw 契约取值（可空）
     * @return 命中返回；空值或未知取值返回 {@link Optional#empty()}，错误码由调用方决定
     */
    public static Optional<CertType> from(String raw) {
        if (raw == null || raw.isBlank()) {
            return Optional.empty();
        }
        String normalized = raw.trim().toUpperCase(Locale.ROOT);
        for (CertType type : values()) {
            if (type.name().equals(normalized)) {
                return Optional.of(type);
            }
        }
        return Optional.empty();
    }
}