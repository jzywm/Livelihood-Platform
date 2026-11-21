package com.msz.cred.domain.model;

import java.util.Locale;

/**
 * 平台六方角色（与网关 {@code JwtAuthFilter} 的 {@code X-User-Role} 取值一致）。
 *
 * <p>CRED 只做角色识别与越权拦截，不实现角色授予；未知角色一律视为无权限。</p>
 */
public enum Role {
    CONSUMER,
    MERCHANT,
    SUPPLIER,
    WORKER,
    REGULATOR,
    OPERATOR;

    /**
     * 解析角色头；空白、未知或大小写不匹配均抛 {@link IllegalArgumentException}，
     * 由调用方按 403 + 2002 处理。
     */
    public static Role from(String raw) {
        if (raw == null || raw.isBlank()) {
            throw new IllegalArgumentException("角色头为空");
        }
        try {
            return Role.valueOf(raw.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException e) {
            throw new IllegalArgumentException("未知角色: " + raw, e);
        }
    }
}