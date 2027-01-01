package com.msz.prod.pojo.vo;

import com.fasterxml.jackson.annotation.JsonInclude;

/**
 * 待审核商品一行响应（{@code ItemReviewTaskPage.list[]}，契约 {@code ItemReviewTaskItem}）。
 *
 * <p>字段与契约逐条对齐：{@code price} 字符串小数、{@code createdAt} 为 ISO-8601 字符串。
 * 本类只承载数据、不含业务方法（G-08）。</p>
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record ItemReviewTaskItemView(
        String itemId,
        String name,
        String category,
        String price,
        String unit,
        String createdAt) {
}
