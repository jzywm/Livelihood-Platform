package com.msz.prod.controller.support;

import com.msz.prod.pojo.bo.MarketItemSummary;
import com.msz.prod.pojo.vo.MarketItemView;
import java.util.List;

/**
 * {@code MarketItemSummary} → {@link MarketItemView} 的视图映射（唯一落点）。
 *
 * <p>价格走 {@link PriceText#format} 输出字符串小数；{@code traceComplete} 恒 {@code false}
 * （C-09 裁剪后无溯源数据源，design D6 第 1 条）；{@code itemId} 已在用例内加 {@code item_} 前缀。
 * 映射不引入契约外字段。</p>
 */
public final class MarketItemViewMapper {

    private MarketItemViewMapper() {
    }

    /** 单行映射。 */
    public static MarketItemView toView(MarketItemSummary summary) {
        return new MarketItemView(
                summary.itemId(),
                summary.name(),
                summary.category(),
                PriceText.format(summary.price()),
                summary.unit(),
                summary.supplierName(),
                summary.creditScore(),
                false,
                summary.imageKeys());
    }

    /** 列表映射（保持原顺序）。 */
    public static List<MarketItemView> toViews(List<MarketItemSummary> summaries) {
        return summaries.stream().map(MarketItemViewMapper::toView).toList();
    }
}