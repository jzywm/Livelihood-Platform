package com.msz.cred.domain.model;

import java.util.Locale;
import java.util.Optional;

/**
 * 证照状态（{@code certificate.cert_status}，取值逐字对齐 {@code services/cred/docs/er.md} §6.6 第 362 行）。
 *
 * <p>取值 = {@code VALID / EXPIRING / EXPIRED / UNDER_REVIEW}（DDL 默认 {@code VALID}）。写入时由
 * {@code valid_to} 推导，临期/年检每日扫描更新（er.md §3 状态机条）；推导规则见
 * {@link com.msz.cred.domain.service.CertificatePolicy}。</p>
 *
 * <p>纯枚举：无 Spring / JDBC / Servlet 依赖（G-06 域层边界），库内取值即 {@link #code()}。</p>
 */
public enum CertStatus {

    /** 有效。 */
    VALID,
    /** 临期（距到期 ≤ 阈值天数，阈值待标定，见 {@code CertificatePolicy}）。 */
    EXPIRING,
    /** 已过期。 */
    EXPIRED,
    /** 核验中（人工核验期间与有效态并存，er.md §6.6）。 */
    UNDER_REVIEW;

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
    public static Optional<CertStatus> from(String raw) {
        if (raw == null || raw.isBlank()) {
            return Optional.empty();
        }
        String normalized = raw.trim().toUpperCase(Locale.ROOT);
        for (CertStatus status : values()) {
            if (status.name().equals(normalized)) {
                return Optional.of(status);
            }
        }
        return Optional.empty();
    }
}