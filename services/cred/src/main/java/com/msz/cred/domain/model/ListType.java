package com.msz.cred.domain.model;

import java.util.Locale;
import java.util.Optional;

/**
 * 红黑榜类型（{@code redblack.list_type}，取值逐字对齐 {@code services/cred/docs/er.md} §6.8 第 391 行）。
 *
 * <p>上榜阈值已定档（er.md §5.7，2026-09-11）：信用分 ≥85 红榜、&lt;60 黑榜，其余落榜；判定规则见
 * {@link com.msz.cred.domain.service.CreditScorePolicy#listTypeOf}。同一主体至多一条榜单记录
 * （{@code uk(subject_type, subject_id)}）。</p>
 *
 * <p>纯枚举：无 Spring / JDBC / Servlet 依赖（G-06 域层边界），库内取值即 {@link #code()}。</p>
 */
public enum ListType {

    /** 红榜。 */
    RED,
    /** 黑榜。 */
    BLACK;

    /** 库内/契约字面量（与 DDL {@code ENUM} 取值逐字一致，用于回写与响应）。 */
    public String code() {
        return name();
    }

    /**
     * 宽松解析：去首尾空白、大小写不敏感（{@code GET /cred/redblack} 的 {@code type}/{@code listType} 入参）。
     *
     * @param raw 契约取值（可空）
     * @return 命中返回；空值或未知取值返回 {@link Optional#empty()}，错误码由调用方决定
     */
    public static Optional<ListType> from(String raw) {
        if (raw == null || raw.isBlank()) {
            return Optional.empty();
        }
        String normalized = raw.trim().toUpperCase(Locale.ROOT);
        for (ListType type : values()) {
            if (type.name().equals(normalized)) {
                return Optional.of(type);
            }
        }
        return Optional.empty();
    }
}