package com.msz.cred.pojo.bo;

import java.time.LocalDateTime;

/**
 * 未成年人禁购标记结果（{@code age_gate_restricted} + 标记时间）。
 */
public record AgeGateResult(boolean restricted, LocalDateTime updatedAt) {
}