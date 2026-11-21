package com.msz.cred.pojo.vo;

import java.time.LocalDateTime;

/**
 * 未成年人禁入承诺视图（契约 {@code CommitmentResult}，openapi.yaml:916-928）。
 *
 * <p>{@code status} 取值 {@code COMMITTED/REVOKED}。撤销原因落库留痕（{@code commitment.reason}），
 * 但契约未暴露该字段，故本视图不返回 {@code reason}。</p>
 */
public record CommitmentView(String status, LocalDateTime updatedAt) {
}