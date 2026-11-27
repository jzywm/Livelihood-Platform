package com.msz.prod.pojo.vo;

/**
 * 商品详情响应（契约 {@code ItemDetailResult}）：{@code item} + {@code supplierProfile}。
 *
 * <p>本类只承载数据、不含业务方法（G-08）。</p>
 */
public record ItemDetailResultView(ItemDetailView item, SupplierProfileView supplierProfile) {
}