package com.msz.cred.pojo.vo;

/**
 * 一店一档聚合视图（契约 {@code MerchantDetail}，openapi.yaml:788-799）。
 *
 * <p><b>固定四块（design D12 / 口径 P-20）</b>：{@code archive} + {@code priceList} +
 * {@code commitment} + {@code ageGate}；不实现本人视图分叉、不加溯源/后厨入口标识字段。
 * {@code commitment} 在商户从未标注时为 {@code null}（契约未把它列为 required，不臆造状态）。</p>
 */
public record MerchantDetailView(
        MerchantArchiveView archive,
        PriceListView priceList,
        CommitmentView commitment,
        AgeGateView ageGate) {
}