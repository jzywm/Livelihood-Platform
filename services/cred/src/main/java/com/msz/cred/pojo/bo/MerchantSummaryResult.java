package com.msz.cred.pojo.bo;

import java.math.BigDecimal;

/**
 * 找好店列表项结果（一店一档快照投影，{@code MerchantArchiveDao.selectPage} 行 → 本记录）。
 */
public record MerchantSummaryResult(
        String merchantId,
        String name,
        String category,
        BigDecimal creditScore,
        BigDecimal reviewRate,
        BigDecimal complaintRate) {
}