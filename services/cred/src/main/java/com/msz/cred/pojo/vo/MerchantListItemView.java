package com.msz.cred.pojo.vo;

import java.math.BigDecimal;

/**
 * 找好店列表项视图（契约 {@code MerchantListItem}，openapi.yaml:646-679）。
 *
 * <p><b>P-18 口径（design D12）</b>：契约无商品卡/位置/自定义排序字段，本视图<b>不</b>补这些字段；
 * 调用方不得以「缺字段」判定 CRED 未实现。</p>
 *
 * <p>{@code name} 取一店一档的脱敏公示名（R-03），{@code creditScore}/{@code reviewRate}/
 * {@code complaintRate} 为 decimal 的数值投影。</p>
 */
public record MerchantListItemView(
        String merchantId,
        String name,
        String category,
        BigDecimal creditScore,
        BigDecimal reviewRate,
        BigDecimal complaintRate) {
}