package com.msz.prod.controller.support;

import com.msz.prod.pojo.bo.ItemReviewTaskItem;
import com.msz.prod.pojo.vo.ItemReviewTaskItemView;
import java.util.List;

/**
 * {@code ItemReviewTaskItem} → {@link ItemReviewTaskItemView} 的视图映射。
 *
 * <p>价格字符串化（两位小数）；{@code createdAt} 输出 ISO-8601。本类不参与角色/归属判定。</p>
 */
public final class ItemReviewTaskViewMapper {

    private ItemReviewTaskViewMapper() {
    }

    /** 列表映射。 */
    public static List<ItemReviewTaskItemView> toViews(List<ItemReviewTaskItem> items) {
        return items.stream().map(ItemReviewTaskViewMapper::toView).toList();
    }

    /** 单行映射。 */
    public static ItemReviewTaskItemView toView(ItemReviewTaskItem item) {
        return new ItemReviewTaskItemView(
                item.itemId(),
                item.name(),
                item.category(),
                PriceText.format(item.price()),
                item.unit(),
                item.createdAt() == null ? null : item.createdAt().toString());
    }
}
