package com.msz.trade.pojo.vo;

/**
 * 互评提交结果（openapi.yaml {@code TradeReviewResult}，只有 {@code reviewId}）。
 *
 * <p>{@code reviewId} 形态为 {@code "trev_" + review_id}（Ruling 2；与
 * {@code trade_review.review_id} 的雪花 BIGINT 一一对应，API 侧只暴露带前缀字符串）。</p>
 *
 * @param reviewId 互评号（{@code trev_} 前缀）
 */
public record TradeReviewResultView(String reviewId) {
}