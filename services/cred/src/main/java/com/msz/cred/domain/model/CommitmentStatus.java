package com.msz.cred.domain.model;

import java.util.Locale;
import java.util.Optional;

/**
 * 未成年人禁入承诺标注状态（{@code commitment.status}，取值逐字对齐
 * {@code services/cred/docs/er.md} §6.4 第 330 行）。
 *
 * <p>取值 = {@code COMMITTED / REVOKED}；状态机 {@code COMMITTED ⇄ REVOKED}（er.md §3），撤销须留痕
 * （{@code commitment.reason} 必填）且仅本人/监管可改（2002）。承诺类型 M1 固定「未成年人禁入」，
 * 由 {@code commitment.commit_type} 承载，不在本枚举内。</p>
 *
 * <p>纯枚举：无 Spring / JDBC / Servlet 依赖（G-06 域层边界），库内取值即 {@link #code()}。</p>
 */
public enum CommitmentStatus {

    /** 已标注。 */
    COMMITTED,
    /** 已撤销。 */
    REVOKED;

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
    public static Optional<CommitmentStatus> from(String raw) {
        if (raw == null || raw.isBlank()) {
            return Optional.empty();
        }
        String normalized = raw.trim().toUpperCase(Locale.ROOT);
        for (CommitmentStatus status : values()) {
            if (status.name().equals(normalized)) {
                return Optional.of(status);
            }
        }
        return Optional.empty();
    }
}