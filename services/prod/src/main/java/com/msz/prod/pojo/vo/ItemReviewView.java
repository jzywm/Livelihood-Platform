package com.msz.prod.pojo.vo;

import com.fasterxml.jackson.annotation.JsonInclude;

/**
 * 单品评价条目（契约 {@code ItemReviewView}，PRD-5）。
 *
 * <p>字段与 TRADE 内部读通道同形（D5），PROD 直传不二次映射；{@code buyerNameMasked}
 * 已由 TRADE 脱敏（R-03），PROD 不透出买家真名。{@code content} 由前端按纯文本转义渲染。</p>
 *
 * <p>本类只承载数据、不含业务方法（G-08）。</p>
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record ItemReviewView(
        String reviewId,
        String orderId,
        int rating,
        String content,
        String buyerNameMasked,
        String createdAt) {
}