package com.msz.prod.pojo.vo;

import com.fasterxml.jackson.annotation.JsonInclude;

/**
 * 我的商品一行响应（{@code ItemPage.list[]}，契约 {@code ItemListItem}）。
 *
 * <p>字段与契约逐条对齐：{@code price} 字符串小数、{@code status} 五值字面量、
 * {@code createdAt} 为 ISO-8601 字符串（契约 {@code format: date-time}）。
 * 不含信用分/溯源字段（契约 {@code ItemListItem} 没有）。</p>
 *
 * <p>本类只承载数据、不含业务方法（G-08）。</p>
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record MyItemView(
        String itemId,
        String name,
        String category,
        String price,
        String unit,
        String status,
        String createdAt) {
}