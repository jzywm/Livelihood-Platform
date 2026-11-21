package com.msz.cred.pojo.bo;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;

/**
 * 监管核验列表项结果（一店一档快照 + 证照状态推导，design D9）。
 */
public record MerchantAuditItemResult(
        String merchantId,
        String name,
        String industry,
        String certStatus,
        BigDecimal creditScore,
        List<String> anomalyTags,
        LocalDateTime updatedAt) {
}