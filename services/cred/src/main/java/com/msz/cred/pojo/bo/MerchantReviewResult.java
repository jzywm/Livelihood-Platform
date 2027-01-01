package com.msz.cred.pojo.bo;

import java.time.LocalDateTime;

/**
 * 商户核验审核结果（应用层返回值，contract {@code MerchantReviewResult}）。
 *
 * @param merchantId  对外商户号（{@code m_} 前缀）
 * @param auditStatus 迁移后的核验状态（{@code APPROVED}/{@code REJECTED}）
 * @param reviewedAt  本次审核落库时间（UTC 语义，接入层按契约时区输出）
 */
public record MerchantReviewResult(String merchantId, String auditStatus, LocalDateTime reviewedAt) {
}
