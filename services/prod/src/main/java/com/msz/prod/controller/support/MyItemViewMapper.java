package com.msz.prod.controller.support;

import com.msz.prod.pojo.bo.MyItemSummary;
import com.msz.prod.pojo.vo.MyItemView;

/**
 * {@code MyItemSummary} → {@link MyItemView} 的视图映射。
 *
 * <p>价格字符串化；{@code createdAt} 输出 ISO-8601（契约 {@code format: date-time}）。
 * 本类不参与归属/状态判定（用例已做完）。</p>
 */
public final class MyItemViewMapper {

    private MyItemViewMapper() {
    }

    /** 单行映射。 */
    public static MyItemView toView(MyItemSummary summary) {
        return new MyItemView(
                summary.itemId(),
                summary.name(),
                summary.category(),
                PriceText.format(summary.price()),
                summary.unit(),
                summary.status(),
                summary.createdAt() == null ? null : summary.createdAt().toString());
    }
}