package com.msz.delivery.pojo.vo;

/**
 * 内部建单响应视图（契约 {@code InternalOrderCreateResult}：{@code {orderId, status}}）。
 *
 * <p>首次建单与同一 {@code tradeOrderId} 重放都返回本视图：重放时 {@code orderId} / {@code status}
 * 取首次落库的那张单（spec「同一交易单重复建单」），调用方据此判定「已受理」。</p>
 *
 * <p>{@code status} 本期恒为 {@code DELIVERING}（design D4）：建单即配送中，
 * {@code PENDING_PAYMENT}/{@code PENDING_ACCEPT}/{@code PREPARING}/{@code READY} 四态本期不可达。</p>
 *
 * @param orderId 配送单号（{@code D-} 前缀业务号）
 * @param status  配送单状态（本期恒为 {@code DELIVERING}）
 */
public record InternalOrderView(String orderId, String status) {
}