package com.msz.cred.domain.model;

import java.util.Locale;
import java.util.Optional;

/**
 * 价格公示状态（{@code price_list.status}，取值逐字对齐 {@code services/cred/docs/er.md} §6.3 第 317 行）。
 *
 * <p><b>三个值都保留，但本变更只写 {@link #PUBLISHED}</b>（design D15）：{@code PUT .../price} 成功即落
 * {@code PUBLISHED}；{@link #DRAFT} 与 {@link #DISPUTED} 是 DDL 预留值，openapi {@code PriceListResult}
 * 未暴露 {@code status}，其置位来源（TICKET D-02 争议成立事件）尚未定档——故本枚举**不提供**任何
 * 迁移/置位方法，避免出现契约外的状态写入路径（er.md §5.7「价格公示状态机是否入 openapi」仍为待评审项）。</p>
 *
 * <p>纯枚举：无 Spring / JDBC / Servlet 依赖（G-06 域层边界），库内取值即 {@link #code()}。</p>
 */
public enum PriceStatus {

    /** 草稿（DDL 默认值；本变更不写入）。 */
    DRAFT,
    /** 已公示（本变更唯一写入值，design D15）。 */
    PUBLISHED,
    /** 争议中（本变更不写入；待 TICKET 事件口径定档）。 */
    DISPUTED;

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
    public static Optional<PriceStatus> from(String raw) {
        if (raw == null || raw.isBlank()) {
            return Optional.empty();
        }
        String normalized = raw.trim().toUpperCase(Locale.ROOT);
        for (PriceStatus status : values()) {
            if (status.name().equals(normalized)) {
                return Optional.of(status);
            }
        }
        return Optional.empty();
    }
}