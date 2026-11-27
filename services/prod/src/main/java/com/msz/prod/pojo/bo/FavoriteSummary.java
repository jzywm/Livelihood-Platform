package com.msz.prod.pojo.bo;

import java.time.Instant;

/**
 * 我的收藏一行（用例输出；跨月归并后的单行）。
 *
 * <p>字段与契约 {@code FavoriteItem} 一一对应（{@code name} 可空、{@code createdAt}
 * 在视图层转 ISO-8601 字符串）。本类只承载数据、不含业务方法（G-08）。</p>
 */
public record FavoriteSummary(
        String favoriteId,
        String targetType,
        String targetId,
        String name,
        Instant createdAt) {
}