package com.msz.cred.pojo.bo;

/**
 * 一店一档聚合结果（design D12 / P-20：固定 archive + priceList + commitment + ageGate 四块）。
 *
 * <p>{@code commitment} 可为 {@code null}（商户从未标注禁入承诺时如实缺省，不臆造状态）。</p>
 */
public record MerchantDetailResult(
        MerchantArchiveResult archive,
        PriceListResult priceList,
        CommitmentResult commitment,
        AgeGateResult ageGate) {
}