package com.msz.cred.pojo.vo;

import java.time.LocalDateTime;

/**
 * 未成年人禁购标记视图（契约 {@code AgeGateResult}，openapi.yaml:937-947）。
 *
 * <p>{@code restricted} 对应 {@code merchant.age_gate_restricted}，{@code updatedAt} 对应
 * {@code merchant.age_gate_updated_at}（标记时间留痕）。</p>
 */
public record AgeGateView(boolean restricted, LocalDateTime updatedAt) {
}