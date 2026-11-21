package com.msz.cred.pojo.bo;

import java.math.BigDecimal;
import java.util.List;

/**
 * 一店一档公示块结果（{@code merchant_archive} 行 + 脱敏后的证照信息）。
 */
public record MerchantArchiveResult(
        String merchantId,
        String name,
        String category,
        MerchantLicenseInfo license,
        List<String> punishments,
        List<String> inspections,
        BigDecimal complaintRate,
        BigDecimal reviewRate,
        BigDecimal creditScore,
        List<String> anomalyTags) {
}