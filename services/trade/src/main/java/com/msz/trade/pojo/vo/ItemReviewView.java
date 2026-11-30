package com.msz.trade.pojo.vo;

import java.time.LocalDateTime;

/**
 * 单品评价条目（内部读通道 {@code GET /trade/internal/items/{itemId}/reviews}；
 * 与 PROD 契约 {@code ItemReviewView} 字段名 / 类型 / 必填性逐字一致，PROD 侧直传不二次映射）。
 *
 * <p><b>字段口径</b>：{@code reviewId} 为 {@code trev_} 前缀互评号；{@code orderId} 为
 * {@code O_} 前缀订单号；{@code content} 无评价内容时回空串（契约类型是 {@code string}，
 * 不输出 {@code null} 以免 PROD 侧前端拿到 null 崩溃）；{@code buyerNameMasked} 已脱敏
 * （R-03，不透出买家真名/账号）；{@code createdAt} 为评价提交时刻（UTC 墙钟，ISO-8601 字符串）。</p>
 *
 * @param reviewId        评价编号（{@code trev_} 前缀）
 * @param orderId         关联订单号
 * @param rating          评分 1~5
 * @param content         评价内容（无内容回空串）
 * @param buyerNameMasked 买家昵称（已脱敏）
 * @param createdAt       评价提交时间
 */
public record ItemReviewView(
        String reviewId,
        String orderId,
        int rating,
        String content,
        String buyerNameMasked,
        LocalDateTime createdAt) {
}