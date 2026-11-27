package com.msz.prod.pojo.vo;

import com.fasterxml.jackson.annotation.JsonInclude;

/**
 * 我的收藏一行响应（{@code FavoritePage.list[]}，契约 {@code FavoriteItem}）。
 *
 * <p>必填 {@code favoriteId}/{@code targetType}/{@code targetId}/{@code createdAt}；
 * {@code name} 为收藏时的名称快照（可空）。时间按 ISO-8601 字符串输出
 * （契约 {@code format: date-time}）。本类只承载数据、不含业务方法（G-08）。</p>
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record FavoriteItemView(
        String favoriteId,
        String targetType,
        String targetId,
        String name,
        String createdAt) {
}