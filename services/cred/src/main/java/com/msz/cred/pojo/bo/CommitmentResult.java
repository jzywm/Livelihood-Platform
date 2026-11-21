package com.msz.cred.pojo.bo;

import java.time.LocalDateTime;

/**
 * 未成年人禁入承诺结果（{@code status} + {@code updatedAt}；撤销原因留痕但不入契约，故不在此返回）。
 */
public record CommitmentResult(String status, LocalDateTime updatedAt) {
}