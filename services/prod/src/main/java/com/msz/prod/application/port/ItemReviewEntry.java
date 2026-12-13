package com.msz.prod.application.port;

/**
 * 单条商品评价的只读快照（PRD-5，契约 {@code ItemReviewView}）。
 *
 * <p>字段与 TRADE 内部读通道 {@code GET /trade/internal/items/{itemId}/reviews} 的条目
 * <b>同形</b>（design D5）：PROD 只直传、不二次映射。评价写入归 TRADE（D23），
 * 本服务不自存评价副本。</p>
 *
 * @param reviewId        评价编号
 * @param orderId         关联订单号
 * @param rating          评分（1~5）
 * @param content         评价内容（前端按纯文本转义渲染）
 * @param buyerNameMasked 买家昵称（已由 TRADE 脱敏，PROD 不透出真名）
 * @param createdAt       评价提交时间（ISO-8601 字面量，原样直传）
 */
public record ItemReviewEntry(
        String reviewId,
        String orderId,
        int rating,
        String content,
        String buyerNameMasked,
        String createdAt) {
}