package com.msz.cred.domain.model;

import java.util.Locale;
import java.util.Optional;

/**
 * 核验状态（{@code audit_status} 列，取值逐字对齐 {@code services/cred/docs/er.md} §6）。
 *
 * <p><b>取值来源</b>：{@code merchant.audit_status} / {@code person.audit_status} 为
 * {@code PENDING/APPROVED/REJECTED}（er.md §6.1 第 286 行、§6.5 第 344 行）；{@code certificate.audit_status}
 * 另含 {@code EXPIRED}（§6.6 第 361 行，健康证到期自动态）。本枚举取两者并集，故 {@link #EXPIRED}
 * <b>仅供证照列使用</b>，商户/人员核验不得写入该值。</p>
 *
 * <p>状态机（er.md §3「状态机」条）：{@code PENDING → APPROVED / REJECTED}；证照另可因到期转
 * {@code EXPIRED}。迁移边不硬编码在本枚举内——是否允许由用例层按状态机判定。</p>
 *
 * <p>纯枚举：无 Spring / JDBC / Servlet 依赖（G-06 域层边界），库内取值即 {@link #code()}。</p>
 */
public enum AuditStatus {

    /** 待核验（DDL 默认值 {@code PENDING}）。 */
    PENDING,
    /** 核验通过。 */
    APPROVED,
    /** 核验驳回。 */
    REJECTED,
    /** 已到期（仅 {@code certificate.audit_status}：健康证到期自动态）。 */
    EXPIRED;

    /** 库内/契约字面量（与 DDL {@code ENUM} 取值逐字一致，用于回写与响应）。 */
    public String code() {
        return name();
    }

    /**
     * 宽松解析：去首尾空白、大小写不敏感（筛选入参来自查询串，避免前端大小写差异误杀）。
     *
     * @param raw 契约取值（可空）
     * @return 命中返回；空值或未知取值返回 {@link Optional#empty()}，错误码由调用方决定
     */
    public static Optional<AuditStatus> from(String raw) {
        if (raw == null || raw.isBlank()) {
            return Optional.empty();
        }
        String normalized = raw.trim().toUpperCase(Locale.ROOT);
        for (AuditStatus status : values()) {
            if (status.name().equals(normalized)) {
                return Optional.of(status);
            }
        }
        return Optional.empty();
    }
}