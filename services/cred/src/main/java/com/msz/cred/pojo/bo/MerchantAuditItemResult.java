package com.msz.cred.pojo.bo;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;

/**
 * 监管核验列表项结果（一店一档快照 + 证照状态推导，design D9）。
 *
 * <p><b>两条数据源路径共用一个投影</b>（design D2）：</p>
 * <ul>
 *   <li>{@code auditStatus} 缺省：走 {@code merchant_archive}，{@code auditStatus}/{@code licenseNo}/
 *       {@code legalPerson}/{@code submittedAt} 四字段按 {@code null} 返回（该表无此四列）；</li>
 *   <li>{@code auditStatus} 有值：走 {@code merchant} 表按核验状态分页，四字段由 {@code merchant}
 *       行的 {@code audit_status}/{@code license_no}（脱敏）/{@code legal_person}（脱敏）/
 *       {@code created_at} 填充。</li>
 * </ul>
 */
public record MerchantAuditItemResult(
        String merchantId,
        String name,
        String industry,
        String certStatus,
        BigDecimal creditScore,
        List<String> anomalyTags,
        LocalDateTime updatedAt,
        String auditStatus,
        String licenseNo,
        String legalPerson,
        LocalDateTime submittedAt) {
}
