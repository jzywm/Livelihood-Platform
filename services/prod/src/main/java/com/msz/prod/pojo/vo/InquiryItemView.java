package com.msz.prod.pojo.vo;

import com.fasterxml.jackson.annotation.JsonInclude;

/**
 * 供应商询价收件箱一行响应（{@code InquiryPage.list[]}，契约 {@code InquiryItem}）。
 *
 * <p>契约必填 {@code inquiryId}/{@code supplierId}/{@code content}/{@code status}/
 * {@code createdAt}；{@code itemId}/{@code quantity}/{@code budget}/{@code respondedAt}
 * 为可选字段（{@link JsonInclude.Include#NON_NULL}，空值不输出）。
 * {@code status} 只有 {@code PENDING}/{@code RESPONDED}；{@code respondedAt} 只在
 * {@code RESPONDED} 时非空。本类只承载数据、不含业务方法（G-08）。</p>
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record InquiryItemView(
        String inquiryId,
        String supplierId,
        String itemId,
        String content,
        String quantity,
        String budget,
        String status,
        String createdAt,
        String respondedAt) {
}