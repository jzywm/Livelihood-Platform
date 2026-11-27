package com.msz.prod.controller.support;

import com.msz.prod.pojo.bo.CreditDimValue;
import com.msz.prod.pojo.bo.SupplierProfileSummary;
import com.msz.prod.pojo.vo.CreditDimensionView;
import com.msz.prod.pojo.vo.SupplierProfileView;
import java.util.List;

/**
 * 供应商画像/信用构成的视图映射（商品详情与供应商主页共用，只有这一处）。
 *
 * <p>{@code trusted} 已在应用层按 {@code creditScore >= 85} 派生，这里不重复比较阈值；
 * {@code reviewRate} 无数据源，不构造字段；{@code redblackStatus} 取自 {@code RedBlackStatus.name()}
 * （无记录 {@code NONE}）。</p>
 */
public final class SupplierProfileViewMapper {

    private SupplierProfileViewMapper() {
    }

    /** 供应商画像映射。 */
    public static SupplierProfileView toView(SupplierProfileSummary summary) {
        return new SupplierProfileView(
                summary.supplierId(),
                summary.name(),
                summary.category(),
                summary.creditScore(),
                summary.trusted(),
                summary.redblackStatus(),
                summary.itemCount());
    }

    /** 信用构成映射（空列表照原样返回）。 */
    public static List<CreditDimensionView> toViews(List<CreditDimValue> dimensions) {
        return dimensions.stream()
                .map(dimension -> new CreditDimensionView(
                        dimension.name(), dimension.weight(), dimension.score()))
                .toList();
    }
}