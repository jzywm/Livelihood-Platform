package com.msz.cred.pojo.dto;

/**
 * 未成年人禁购标记入参（CRED-09，契约 {@code AgeGateRequest}，openapi.yaml:929-936）。
 *
 * <p>{@code restricted} 契约 {@code required}（缺失 → 1001）：{@code true} 打标记 /
 * {@code false} 移除标记。</p>
 */
public record AgeGateRequest(Boolean restricted) {
}