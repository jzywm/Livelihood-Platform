package com.msz.prod.pojo.vo;

import java.util.List;

/**
 * 供应商主页响应（契约 {@code SupplierProfileResult}）。
 *
 * <p>{@code qualifications} 固定为空数组（C-09 后无资质权威源）；{@code creditDims} 可为空数组
 * （主体存在但信用维度缺项），与「无信用记录」区分；{@code items} 为在售商品，元素复用
 * {@link MarketItemView}，不建第二套 schema。</p>
 *
 * <p>本类只承载数据、不含业务方法（G-08）。</p>
 */
public record SupplierProfileResultView(
        SupplierProfileView supplierProfile,
        List<CreditDimensionView> creditDims,
        List<QualificationView> qualifications,
        List<MarketItemView> items) {
}