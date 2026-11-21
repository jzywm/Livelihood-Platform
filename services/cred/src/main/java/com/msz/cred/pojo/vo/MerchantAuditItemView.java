package com.msz.cred.pojo.vo;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;

/**
 * 监管核验列表项视图（契约 {@code MerchantAuditItem}，openapi.yaml:689-720）。
 *
 * <p>{@code industry} 同义复用 {@code merchant_archive.category}（`er.md` §6.1 第 280 行）；
 * {@code certStatus} 为 {@code CertStatus} 字面量，由营业执照有效期按 design D9 推导；
 * {@code anomalyTags} 与 {@code updatedAt} 取一店一档快照。</p>
 */
public record MerchantAuditItemView(
        String merchantId,
        String name,
        String industry,
        String certStatus,
        BigDecimal creditScore,
        List<String> anomalyTags,
        LocalDateTime updatedAt) {
}