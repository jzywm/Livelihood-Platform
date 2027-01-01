package com.msz.cred.pojo.vo;

import java.time.LocalDateTime;

/**
 * 商户核验审核响应视图（契约 {@code MerchantReviewResult}，openapi.yaml:756 起）。
 *
 * @param merchantId  对外商户号（{@code m_} 前缀）
 * @param auditStatus 迁移后的核验状态（{@code APPROVED}/{@code REJECTED}）
 * @param reviewedAt  本次审核时间
 */
public record MerchantReviewView(String merchantId, String auditStatus, LocalDateTime reviewedAt) {
}
