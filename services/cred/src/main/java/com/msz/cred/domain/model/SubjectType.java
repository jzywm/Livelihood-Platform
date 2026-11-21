package com.msz.cred.domain.model;

import java.util.Locale;
import java.util.Optional;

/**
 * 信用分/榜单主体类型（{@code subject_type}，取值逐字对齐 {@code services/cred/docs/er.md} §6.7 第 371 行、
 * §6.8 第 388 行）。
 *
 * <p>三值并集来自两处列定义：{@code credit_score.subject_type} 与 {@code redblack.subject_type} 均为
 * {@code MERCHANT/PERSON/SUPPLIER}；{@code certificate.subject_type} 只有 {@code MERCHANT/PERSON}
 * （er.md §6.6 第 355 行，供应商证照归 TRACE T-01），故证照列<b>不得</b>写入 {@link #SUPPLIER}。</p>
 *
 * <p>纯枚举：无 Spring / JDBC / Servlet 依赖（G-06 域层边界），库内取值即 {@link #code()}。</p>
 */
public enum SubjectType {

    /** 商户（{@code merchant.merchant_id}，API 输出 {@code m_} 前缀）。 */
    MERCHANT,
    /** 人员（{@code person.person_id}，API 输出 {@code p_} 前缀）。 */
    PERSON,
    /** 供应商（引用 TRACE {@code supplier_id}，只读引用；仅信用分/榜单，证照不落本表）。 */
    SUPPLIER;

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
    public static Optional<SubjectType> from(String raw) {
        if (raw == null || raw.isBlank()) {
            return Optional.empty();
        }
        String normalized = raw.trim().toUpperCase(Locale.ROOT);
        for (SubjectType type : values()) {
            if (type.name().equals(normalized)) {
                return Optional.of(type);
            }
        }
        return Optional.empty();
    }
}