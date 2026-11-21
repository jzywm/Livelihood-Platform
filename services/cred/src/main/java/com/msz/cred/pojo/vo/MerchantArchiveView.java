package com.msz.cred.pojo.vo;

import java.math.BigDecimal;
import java.util.List;

/**
 * 一店一档公示视图（契约 {@code MerchantArchive}，openapi.yaml:730-787）。
 *
 * <p><b>脱敏硬口径（R-03 / design D5）</b>：本视图不含 {@code legal_person}、{@code license_no_hash}
 * 以及任何明文证件号——法人姓名仅以「不出现」表达，证照号只经 {@link MerchantLicenseView} 的脱敏形态
 * 输出。</p>
 *
 * <p><b>P-20 口径（design D12）</b>：不做本人视图分叉、不加入口标识字段；本视图只承载契约已有字段。</p>
 */
public record MerchantArchiveView(
        String merchantId,
        String name,
        String category,
        MerchantLicenseView license,
        List<String> punishments,
        List<String> inspections,
        BigDecimal complaintRate,
        BigDecimal reviewRate,
        BigDecimal creditScore,
        List<String> anomalyTags) {
}