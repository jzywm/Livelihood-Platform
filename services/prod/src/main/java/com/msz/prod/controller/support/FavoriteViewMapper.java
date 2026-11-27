package com.msz.prod.controller.support;

import com.msz.prod.pojo.bo.FavoriteSummary;
import com.msz.prod.pojo.vo.FavoriteItemView;

/**
 * {@code FavoriteSummary} → {@link FavoriteItemView} 的视图映射。
 *
 * <p>{@code createdAt} 输出 ISO-8601（契约 {@code format: date-time}）；本类不做归属判定
 * （{@code account_id} 下推已在用例完成）。</p>
 */
public final class FavoriteViewMapper {

    private FavoriteViewMapper() {
    }

    /** 单行映射。 */
    public static FavoriteItemView toView(FavoriteSummary summary) {
        return new FavoriteItemView(
                summary.favoriteId(),
                summary.targetType(),
                summary.targetId(),
                summary.name(),
                summary.createdAt() == null ? null : summary.createdAt().toString());
    }
}